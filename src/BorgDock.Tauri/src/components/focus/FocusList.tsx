import clsx from 'clsx';
import { CircleCheck, Info } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { AiUsageSignal } from '@/components/ai-usage/AiUsageSignal';
import { CiFailuresSignal } from '@/components/ci-failures/CiFailuresSignal';
import { DispatchBand } from '@/components/dispatch/DispatchBand';
import { RailCard } from '@/components/layout/rail-blocks';
import { DiskSignal } from '@/components/machines';
import { TasksSignal } from '@/components/notes/TasksSignal';
import { PrRow } from '@/components/pr/PrRow';
import { prRowKey } from '@/components/pr/pr-card-data';
import { Flyout } from '@/components/shared/Flyout';
import { Button } from '@/components/shared/primitives';
import {
  bucketFor,
  countBuckets,
  FOCUS_BUCKET_LABEL,
  FOCUS_BUCKETS,
  type FocusBucketContext,
  type FocusFilter,
  focusKey,
  focusSetOf,
  isSnoozed,
  mergedTodayKeys,
  staleAfterDaysOf,
  whyFor,
} from '@/services/focus-bucket';
import { bringBack } from '@/services/focus-later';
import { explainZeroScore } from '@/services/focus-summary';
import { useOnboardingStore } from '@/stores/onboarding-store';
import { myReviewRequestedAt, usePrStore } from '@/stores/pr-store';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useUiStore } from '@/stores/ui-store';
import type { PullRequestWithChecks } from '@/types';
import { flip } from '@/utils/motion';
import { minuteNow } from '@/utils/relative-time';
import { BumpCount } from './BumpCount';

/** Rows `flip()` follows in the Focus list. */
const FOCUS_ROW_SELECTOR = '[data-key]';

/** The tabs, in order; "Everything" resets the filter. */
const TABS: ReadonlyArray<{ value: FocusFilter; label: string }> = [
  ...FOCUS_BUCKETS.map((b) => ({ value: b, label: FOCUS_BUCKET_LABEL[b] })),
  { value: 'all', label: 'Everything' },
];

interface ExcludedReason {
  reason: string;
  count: number;
}

/** "6 left out": the open PRs Focus leaves out, by reason, in a card. */
function LeftOut({ excluded, total }: { excluded: ExcludedReason[]; total: number }) {
  const count = excluded.reduce((sum, item) => sum + item.count, 0);
  if (count === 0) return null;
  const label = `${count} left out`;
  return (
    <Flyout
      label={label}
      placement="below"
      width={340}
      className="bd-focus-leftout"
      card={() => (
        <RailCard title="Left out of Focus" footer={<span>They stay in Pull requests.</span>}>
          <p className="bd-focus-leftout__sentence">
            Focus shows {total - count} of {total} open pull requests.
          </p>
          <ul className="bd-focus-leftout__reasons">
            {excluded.map((item) => (
              <li key={item.reason}>
                <b>{item.count}</b> {item.reason.toLowerCase()}
              </li>
            ))}
          </ul>
        </RailCard>
      )}
    >
      <Info size={13} strokeWidth={2} aria-hidden="true" />
      {label}
    </Flyout>
  );
}

interface FocusTabsProps {
  value: FocusFilter;
  counts: Record<FocusFilter, number>;
  onChange: (filter: FocusFilter) => void;
  aside: ReactNode;
}

/**
 * FocusTabs — Needs you / Waiting on others / Ready to merge / Stale /
 * Everything with their counts, the Pull requests tabs' look. Picking one
 * filters the list. They stick under the toolbar while the page scrolls.
 */
export function FocusTabs({ value, counts, onChange, aside }: FocusTabsProps) {
  return (
    <div className="bd-prl-views bd-focus-tabs">
      <div className="bd-prl-tabs" role="tablist" aria-label="Filter Focus">
        {TABS.map((t) => {
          const on = t.value === value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={on}
              className={clsx('bd-prl-tab', on && 'bd-prl-tab--on')}
              data-focus-filter={t.value}
              onClick={() => {
                if (!on) onChange(t.value);
              }}
            >
              {t.value !== 'all' && <i className="bd-focus-dot" aria-hidden="true" />}
              {t.label}
              <BumpCount value={counts[t.value]} className="bd-prl-tab__count" />
            </button>
          );
        })}
      </div>
      {aside}
    </div>
  );
}

/** The Focus data: the PRs, the bucket context, the counts. */
function useFocusModel() {
  const { pullRequests, closed, username, teams, timestamps } = usePrStore(
    useShallow((s) => ({
      pullRequests: s.pullRequests,
      closed: s.closedPullRequests,
      username: s.username,
      teams: s.teams,
      timestamps: s.reviewRequestTimestamps,
    })),
  );
  const focusPrs = usePrStore((s) => s.focusPrs());
  const staleSetting = useSettingsStore((s) => s.settings.ui?.staleAfterDays);
  const snoozes = useUiStore((s) => s.focusSnoozes);
  const now = minuteNow();
  const staleAfterDays = staleAfterDaysOf(staleSetting);

  const ctx = useMemo<FocusBucketContext>(
    () => ({
      username,
      teams,
      now,
      staleAfterDays,
      snoozedUntil: snoozes,
      reviewRequestedAt: (pr) => myReviewRequestedAt(pr, username, timestamps),
    }),
    [username, teams, now, staleAfterDays, snoozes, timestamps],
  );
  const prs = useMemo(
    () => focusSetOf(focusPrs, pullRequests, username, teams),
    [focusPrs, pullRequests, username, teams],
  );
  const counts = useMemo(() => countBuckets(prs, ctx), [prs, ctx]);
  return { pullRequests, closed, prs, ctx, counts, now };
}

/** The open PRs Focus leaves out, by reason. */
function excludedReasons(
  all: readonly PullRequestWithChecks[],
  shown: readonly PullRequestWithChecks[],
  username: string,
  teams: readonly string[],
): ExcludedReason[] {
  const inFocus = new Set(shown.map(focusKey));
  const reasons = new Map<string, number>();
  for (const pr of all) {
    if (inFocus.has(focusKey(pr))) continue;
    const reason = explainZeroScore(pr, username, teams);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  return [...reasons.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

function FocusEmpty({ filtered }: { filtered: boolean }) {
  return (
    <div className="bd-wb-empty" data-focus-empty="">
      <CircleCheck size={28} strokeWidth={1.5} aria-hidden="true" />
      <p>{filtered ? 'Nothing in this bucket right now.' : 'Nothing needs your attention.'}</p>
    </div>
  );
}

/** What a Focus row adds to the PR row: its reason, and "Bring back" when snoozed. */
interface RowExtras {
  why: string;
  repo: string;
  snoozed: boolean;
  meta: ReactNode;
  action: ReactNode | undefined;
}

interface FocusListPaneProps {
  prs: PullRequestWithChecks[];
  ctx: FocusBucketContext;
  counts: Record<FocusFilter, number>;
  now: number;
  aside: ReactNode;
}

/**
 * The tabs, then the Focus PRs as PR rows (same click, keys and action slot
 * as the Pull requests list) with the reason in the meta line. A filter
 * change FLIPs the rows.
 */
function FocusListPane({ prs, ctx, counts, now, aside }: FocusListPaneProps) {
  const filter = useUiStore((s) => s.focusFilter);
  const [requested, setRequested] = useState<FocusFilter | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const token = useRef(0);
  useEffect(
    () => () => {
      token.current++;
    },
    [],
  );

  const rows = filter === 'all' ? prs : prs.filter((pr) => bucketFor(pr, ctx) === filter);

  // The meta line and the extra action per row, reused while they read the
  // same, so the memoised rows only re-render when their own text changes.
  const cache = useRef(new Map<string, RowExtras>());
  const extrasFor = (pr: PullRequestWithChecks): RowExtras => {
    const key = prRowKey(pr.pullRequest);
    const why = whyFor(pr, ctx);
    const snoozed = isSnoozed(pr, ctx) && bucketFor(pr, ctx) === 'wait';
    const repo = pr.pullRequest.repoName;
    const hit = cache.current.get(key);
    if (hit && hit.why === why && hit.repo === repo && hit.snoozed === snoozed) return hit;
    const next: RowExtras = {
      why,
      repo,
      snoozed,
      meta: (
        <>
          <em>{repo}</em> · <span data-focus-reason="">{why}</span>
        </>
      ),
      action: snoozed ? (
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Bring #${pr.pullRequest.number} back to Needs you`}
          data-row-action="unsnooze"
          onClick={(e) => {
            e.stopPropagation();
            bringBack(pr);
          }}
        >
          Bring back
        </Button>
      ) : undefined,
    };
    cache.current.set(key, next);
    return next;
  };

  const handleChange = useCallback(
    (next: FocusFilter) => {
      const mine = ++token.current;
      const leaving = rows
        .filter((pr) => next !== 'all' && bucketFor(pr, ctx) !== next)
        .map((pr) => prRowKey(pr.pullRequest));
      setRequested(next);
      void flip(
        listRef.current,
        () => {
          if (mine !== token.current) return;
          flushSync(() => {
            useUiStore.getState().setFocusFilter(next);
            setRequested(null);
          });
        },
        FOCUS_ROW_SELECTOR,
        { leaving },
      );
    },
    [rows, ctx],
  );

  return (
    <>
      <FocusTabs
        value={requested ?? filter}
        counts={counts}
        onChange={handleChange}
        aside={aside}
      />
      <div ref={listRef} className="bd-wb-list bd-focus-list" data-density="comfortable">
        {rows.length === 0 ? (
          <FocusEmpty filtered={filter !== 'all'} />
        ) : (
          rows.map((pr) => {
            const extras = extrasFor(pr);
            return (
              <PrRow
                key={prRowKey(pr.pullRequest)}
                prWithChecks={pr}
                density="comfortable"
                now={now}
                keepSection
                meta={extras.meta}
                extraAction={extras.action}
              />
            );
          })
        )}
      </div>
    </>
  );
}

/** Keeps `--bd-focus-bar-h` on `root` at the toolbar's height, so the tabs stick right under it. */
function useBarHeight(root: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const rootEl = root.current;
    const barEl = bar.current;
    if (!rootEl || !barEl) return;
    const update = () => rootEl.style.setProperty('--bd-focus-bar-h', `${barEl.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(barEl);
    return () => observer.disconnect();
  }, [root, bar]);
}

/**
 * FocusList — the Focus section (design: design/focus-overview/mockups.html).
 *
 * - The toolbar: one pill per thing outside the PR list that wants you (an AI
 *   account out of usage, a full disk, shared CI failures on your PRs, today's
 *   tasks), then the "Merged today" tally and Start Quick Review. It stays put
 *   while the page scrolls.
 * - Dispatch's states as tiles (`DispatchBand`); a tile opens its items here.
 * - The tabs (sticky under the toolbar), "N left out", and the ranked rows
 *   with a reason each. The whole section scrolls as one page.
 */
export function FocusList() {
  const { pullRequests, closed, prs, ctx, counts, now } = useFocusModel();
  const needsMyReview = usePrStore((s) => s.needsMyReview());
  const startSession = useQuickReviewStore((s) => s.startSession);
  const dismissBadge = useOnboardingStore((s) => s.dismissBadge);
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  useBarHeight(rootRef, barRef);

  useEffect(() => {
    dismissBadge('focus-mode');
  }, [dismissBadge]);

  const excluded = useMemo(
    () => excludedReasons(pullRequests, prs, ctx.username, ctx.teams ?? []),
    [pullRequests, prs, ctx],
  );
  const mergedToday = mergedTodayKeys(closed, now, ctx.username).length;
  const queue = needsMyReview.length > 0 ? needsMyReview : prs;

  return (
    <div ref={rootRef} className="bd-wb-prs bd-focus-wb">
      <h1 className="sr-only">Focus</h1>
      <header ref={barRef} className="bd-focus-bar">
        <div className="bd-focus-signals">
          <AiUsageSignal />
          <DiskSignal />
          <CiFailuresSignal />
          <TasksSignal />
        </div>
        <span className="bd-focus-done" data-merged-today={mergedToday}>
          Merged today
          <BumpCount value={mergedToday} className="bd-focus-done__count" />
        </span>
        {queue.length > 0 && (
          <Button
            variant="primary"
            size="md"
            className="bd-focus-review"
            aria-label={`Start Quick Review, ${queue.length} pull requests`}
            onClick={() => {
              dismissBadge('review-mode');
              startSession(queue);
            }}
          >
            Start Quick Review
            <span className="bd-focus-review__count">{queue.length}</span>
          </Button>
        )}
      </header>
      <DispatchBand />
      <FocusListPane
        prs={prs}
        ctx={ctx}
        counts={counts}
        now={now}
        aside={<LeftOut excluded={excluded} total={pullRequests.length} />}
      />
    </div>
  );
}
