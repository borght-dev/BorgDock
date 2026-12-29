import { getCurrentWindow } from '@tauri-apps/api/window';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import clsx from 'clsx';
import { FocusTrap } from 'focus-trap-react';
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  GitCommitHorizontal,
  History,
  ListOrdered,
  Maximize2,
  MessageSquare,
  Minimize2,
  Square,
  UserRound,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { PlanAction } from '@/components/plan/PlanAction';
import { PlanReader } from '@/components/plan/PlanReader';
import type { PlanScroller } from '@/components/plan/plan-place';
import { checkCountsFor, prRowKey } from '@/components/pr/pr-card-data';
import { DiffFileSection } from '@/components/pr-detail/diff/DiffFileSection';
import { DiffSearchContext } from '@/components/pr-detail/diff/diff-search';
import { ImageDiff } from '@/components/pr-detail/diff/ImageDiff';
import {
  type HtmlView,
  hasEarlierVersion,
  RenderedHtml,
  type RenderedHtmlHandle,
} from '@/components/pr-detail/diff/RenderedHtml';
import { RENDERED_STOP, RenderedMarkdown } from '@/components/pr-detail/diff/RenderedMarkdown';
import { LinkedWorkItemBadge } from '@/components/pr-detail/LinkedWorkItemBadge';
import { DetailDialog } from '@/components/shared/DetailDialog';
import { ImageViewer } from '@/components/shared/ImageViewer';
import { Button, checkBarSummary, IconButton, Seg2 } from '@/components/shared/primitives';
import { usePrConversation } from '@/hooks/usePrConversation';
import { usePrefetchReviewSnapshot } from '@/hooks/usePrefetchReviewSnapshot';
import { usePrReviewThreads } from '@/hooks/usePrReviewThreads';
import { useQuickReviewDocument } from '@/hooks/useQuickReviewDocument';
import { type QuickReviewKeymap, useQuickReviewKeyboard } from '@/hooks/useQuickReviewKeyboard';
import { keepFileText } from '@/hooks/useRenderedFile';
import { useResizableWidth } from '@/hooks/useResizableWidth';
import { useReviewCommits } from '@/hooks/useReviewCommits';
import { useReviewReadiness } from '@/hooks/useReviewReadiness';
import { useReviewSearch } from '@/hooks/useReviewSearch';
import { useReviewSince } from '@/hooks/useReviewSince';
import { useRunFit } from '@/hooks/useRunFit';
import { useWorkItemLinks } from '@/hooks/useWorkItemLinks';
import { authorCandidates, type RunFit } from '@/services/author-run';
import { nextFromAuthor, readRunReports, startAuthorRun } from '@/services/author-run-session';
import { authorKindOf } from '@/services/comment-authors';
import { hasHiddenLines } from '@/services/diff-context';
import { useE2eStore } from '@/services/e2e/load';
import { isImagePath } from '@/services/github/images';
import { postComment } from '@/services/github/mutations';
import { getClientForRepo } from '@/services/github/singleton';
import { showSection } from '@/services/navigation';
import { type PlanLink, planLinksOf } from '@/services/plans/links';
import { openPlanWindow } from '@/services/plans/read';
import { isWalkThrough } from '@/services/pr-grouping';
import type { ApprovalMerge } from '@/services/pr-review';
import {
  isGeneratedPath,
  markGeneratedReviewed,
  orderQuickReviewPrs,
  type ReviewCommentDraft,
  type ReviewEvent,
  reviewLineAnchor,
  reviewProgress,
  unreviewedLabel,
} from '@/services/quick-review';
import { type GateRow, gateRows, gateTab, stackedOnOf } from '@/services/quick-review-gate';
import { canRender } from '@/services/rendered-file';
import {
  type GuideBreak,
  type GuideBreakLine,
  guideEntryFor,
  guideGroups,
} from '@/services/review-guide';
import { classifyNoise } from '@/services/review-noise';
import { firstProofMedia, type ProofImage } from '@/services/review-proof';
import { queuedOpenPrs } from '@/services/review-queue';
import { hunkOfHit, hunksOf, type SearchHit } from '@/services/review-search';
import { reviewSignals } from '@/services/review-signals';
import { reviewVerb } from '@/services/review-since';
import {
  countsByFile,
  countThreads,
  lineAnchor,
  openThreadOrder,
  placeThreads,
  shownAnchors,
  stepThread,
  threadStatus,
} from '@/services/review-threads';
import { heldByChangeRequest } from '@/services/standing-reviews';
import { useCiFailuresStore } from '@/stores/ci-failures-store';
import { usePrStore } from '@/stores/pr-store';
import { usePrViewStore } from '@/stores/pr-view-store';
import { type ReviewDecision, useQuickReviewStore } from '@/stores/quick-review-store';
import { ensureReviewGuide, guideKey, useReviewGuideStore } from '@/stores/review-guide-store';
import { useReviewQueueStore } from '@/stores/review-queue-store';
import { useSettingsStore } from '@/stores/settings-store';
import { toastError } from '@/stores/toast-store';
import type { DiffLine, PullRequestWithChecks, ReviewThread } from '@/types';
import { motionMs, motionOK } from '@/utils/motion';
import { formatAgo } from '@/utils/relative-time';
import {
  getReviewDraftStorageWarning,
  subscribeReviewDraftStorage,
} from '@/utils/review-draft-storage';
import { ApproveButton, QuickReviewCard } from './QuickReviewCard';
import { QuickReviewChecks } from './QuickReviewChecks';
import { QuickReviewComment } from './QuickReviewComment';
import { CommitDiff, CommitHead, QuickReviewCommitList } from './QuickReviewCommits';
import {
  CARD_TABS,
  CONTEXT_TABS,
  type ContextTab,
  PLAN_TABS,
  QuickReviewContext,
} from './QuickReviewContext';
import { QuickReviewDecisionBar } from './QuickReviewDecisionBar';
import { QuickReviewDiscussion } from './QuickReviewDiscussion';
import { QuickReviewFinish } from './QuickReviewFinish';
import { QuickReviewGate } from './QuickReviewGate';
import {
  ChapterStrip,
  GuideBreakMark,
  GuideBreakStrip,
  QuickReviewGuideSection,
  type ReadingOrder,
  ReadingOrderSwitch,
} from './QuickReviewGuide';
import { QuickReviewNavigation } from './QuickReviewNavigation';
import { foldKey, noiseFolds } from './QuickReviewNoise';
import { QuickReviewFiles } from './QuickReviewOverview';
import { QuickReviewPrHeader } from './QuickReviewPrHeader';
import { proofCount, proofsFor, QuickReviewProof } from './QuickReviewProof';
import { RenderedHtmlStrip, RenderedMarkdownStrip } from './QuickReviewRendered';
import { QuickReviewSearchField } from './QuickReviewSearch';
import { ReviewSignalChips } from './QuickReviewSignals';
import { QuickReviewSummary } from './QuickReviewSummary';
import {
  QuickReviewThread,
  QuickReviewThreadsElsewhere,
  type ThreadContext,
} from './QuickReviewThread';
import { holdApproval, undoHeldApproval, useHeldApproval } from './quick-review-approval';
import { commentTabCount } from './quick-review-comments';
import './quick-review.css';

/** How long a decided card takes to fly off the deck (`.qr-card--gone-*`). */
const FLING_MS = 420;
/** How many cards peek behind the top one. */
const PEEKS = 2;
const FULLSCREEN_KEY = 'borgdock-quick-review-fullscreen';
/** How the walk shows a file: its changes, all of it with the changes marked, or as the page it is. */
type FileView = 'diff' | 'full' | 'rendered';
const WRAP_LINES_KEY = 'borgdock-quick-review-wrap-lines';
const RENDERED_KEY = 'borgdock-quick-review-rendered';
const HTML_FIT_KEY = 'borgdock-quick-review-html-fit';
const SPLIT_DIFF_KEY = 'borgdock-quick-review-split-diff';
const CONTEXT_OPEN_KEY = 'borgdock-quick-review-context-open';
const TREE_WIDTH_KEY = 'borgdock-quick-review-tree-width';
const SIDE_WIDTH_KEY = 'borgdock-quick-review-side-width';
/** The diff never gets narrower than this while either column is dragged. */
const PANE_MIN_WIDTH = 420;
const ORDER_KEY = 'borgdock-quick-review-order';
const ORDERS: readonly ReadingOrder[] = ['guide', 'folders', 'commits'];

function readOrder(): ReadingOrder {
  try {
    const value = localStorage.getItem(ORDER_KEY);
    return ORDERS.find((order) => order === value) ?? 'guide';
  } catch {
    return 'guide';
  }
}
/**
 * Below this window width the walk opens with its context panel folded to
 * the rail, so the diff keeps room for the file name and the code; the same
 * width as the narrow layout in quick-review.css.
 */
const NARROW_WALK = '(max-width: 1280px)';

function narrowWindow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_WALK).matches;
}

function readReviewPreference(key: string, fallback = false): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

function writeReviewPreference(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    return;
  }
}

function FullscreenButton({ fullscreen, onToggle }: { fullscreen: boolean; onToggle: () => void }) {
  const Icon = fullscreen ? Minimize2 : Maximize2;
  const label = fullscreen ? 'Exit full screen' : 'Full screen';
  return (
    <IconButton
      icon={<Icon size={14} aria-hidden="true" />}
      tooltip={label}
      aria-label={label}
      aria-pressed={fullscreen}
      onClick={onToggle}
    />
  );
}

async function toggleWindowMaximize() {
  try {
    await getCurrentWindow().toggleMaximize();
  } catch (error) {
    console.error('Could not maximize or restore the BorgDock window', error);
  }
}

type FlingDirection = 'left' | 'right';

interface LeavingCard {
  pr: PullRequestWithChecks;
  dir: FlingDirection;
  id: number;
}

function prKey(pr: PullRequestWithChecks): string {
  return prRowKey(pr.pullRequest);
}

/** Approved and commented reviews fly right; "Review later" flies left. */
function flingFor(decision: ReviewDecision): FlingDirection {
  return decision === 'skipped' ? 'left' : 'right';
}

/**
 * The deck's motion after a decision: the decided card is kept for
 * `FLING_MS` so it can fly off (not under reduced motion), and the cards
 * behind it rise one slot. Going back or starting a new session does neither.
 */
function useDeckMotion(
  queue: PullRequestWithChecks[],
  index: number,
  complete: boolean,
  decisions: Map<string, ReviewDecision>,
) {
  const [leaving, setLeaving] = useState<LeavingCard | null>(null);
  const [rising, setRising] = useState(false);
  const previous = useRef({ queue, index, complete });
  const timer = useRef<number | undefined>(undefined);
  const flings = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const before = previous.current;
    previous.current = { queue, index, complete };
    if (before.queue !== queue) {
      setLeaving(null);
      setRising(false);
      return;
    }
    const advanced = index === before.index + 1 || (complete && !before.complete);
    if (!advanced) {
      if (index < before.index) setRising(false);
      return;
    }
    setRising(true);
    const pr = queue[before.index];
    const decision = pr ? decisions.get(prKey(pr)) : undefined;
    if (!pr || !decision || !motionOK()) return;
    flings.current += 1;
    setLeaving({ pr, dir: flingFor(decision), id: flings.current });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLeaving(null), FLING_MS + 50);
  }, [queue, index, complete, decisions]);

  return { leaving, rising };
}

/**
 * Mounted while `open`, and for `ms` after it closes so the closing
 * animation can run (`closing`). Instant under reduced motion.
 */
function usePresence(open: boolean, ms: number): 'open' | 'closing' | 'closed' {
  const [phase, setPhase] = useState<'open' | 'closing' | 'closed'>(open ? 'open' : 'closed');
  useEffect(() => {
    if (open) {
      setPhase('open');
      return;
    }
    if (!motionOK()) {
      setPhase('closed');
      return;
    }
    setPhase((p) => (p === 'closed' ? 'closed' : 'closing'));
    const timer = window.setTimeout(() => setPhase('closed'), ms);
    return () => window.clearTimeout(timer);
  }, [open, ms]);
  if (open) return 'open';
  return phase === 'open' ? 'closing' : phase;
}

/** A card behind the top one, or the one flying off: the header is all it shows. */
function GhostCard({
  pr,
  depth,
  gone,
}: {
  pr: PullRequestWithChecks;
  depth?: number;
  gone?: FlingDirection;
}) {
  return (
    <div
      className={clsx('qr-card', 'qr-card--ghost', gone && `qr-card--gone-${gone}`)}
      data-i={gone ? 'x' : String(depth)}
      aria-hidden="true"
    >
      <QuickReviewPrHeader pr={pr} detail={pr.pullRequest} />
    </div>
  );
}

/** Focus to the walk's current file in the tree, or to Mark reviewed when there is none. */
function focusCurrentFile(walk: HTMLElement | null) {
  const target =
    walk?.querySelector<HTMLElement>('.qr-file[aria-current]') ??
    walk?.querySelector<HTMLElement>('.qr-mark');
  target?.focus();
}

/** The line of shortcuts under the dialog: each key with what it does. */
function Shortcuts({ keys }: { keys: ReadonlyArray<readonly [string, string]> }) {
  return (
    <span className="qr-shortcuts">
      {keys.map(([key, action]) => (
        <span key={key}>
          <kbd>{key}</kbd> {action}
        </span>
      ))}
    </span>
  );
}

/**
 * QuickReviewOverlay — Quick Review over whichever view is on top
 * (docs/plans/ui-overhaul-workbench.md, phase 4, after the iteration 2 mockup;
 * the file walk after design/quick-review-v2).
 *
 * A deck of cards, one per PR: the current one on top, the next two peeking
 * behind. The card summarises the PR (files by folder, what is left to
 * review, CI); "Review files" turns it into a file walk: the PR's header and
 * description above, the tree, the diff and a context panel with the proof
 * beside it. Marking the last file turns the walk's footer into the
 * decision bar. Approving moves on at once and posts the review when its
 * Undo toast runs out; the next PR opens where the last one was decided (on
 * the card or in the walk). The overlay scales in from 0.96 and fades
 * (`--motion-base`, `--ease-out`) and reverses on close; every movement
 * collapses to instant under reduced motion.
 */
export function QuickReviewOverlay() {
  const state = useQuickReviewStore((s) => s.state);
  const queue = useQuickReviewStore((s) => s.queue);
  const index = useQuickReviewStore((s) => s.currentIndex);
  const decisions = useQuickReviewStore((s) => s.decisions);
  const activity = useQuickReviewStore((s) => s.activity);
  const run = useQuickReviewStore((s) => s.run);
  const fromQueue = useQuickReviewStore((s) => s.fromQueue);
  const reviewQueue = useReviewQueueStore((s) => s.queue);
  const needsMyReview = usePrStore((s) => s.needsMyReview());
  const prs = usePrStore((s) => s.pullRequests);
  const username = usePrStore((s) => s.username);
  const e2eEntries = useE2eStore((s) => s.entries);
  const ciGroups = useCiFailuresStore((s) => s.groups);
  const [closing, setClosing] = useState(false);
  const [fullscreen, setFullscreen] = useState(() => readReviewPreference(FULLSCREEN_KEY));
  const [walking, setWalking] = useState(false);
  const handledInRun = useRef(new Set<string>());
  const closeTimer = useRef<number | undefined>(undefined);
  const deck = useDeckMotion(queue, index, state === 'complete', decisions);

  function toggleFullscreen() {
    const next = !fullscreen;
    setFullscreen(next);
    writeReviewPreference(FULLSCREEN_KEY, next);
  }

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  // Ended from elsewhere (or reopened) while the close animation ran.
  useEffect(() => {
    if (state === 'idle') {
      window.clearTimeout(closeTimer.current);
      handledInRun.current.clear();
      setClosing(false);
      setWalking(false);
    }
  }, [state]);

  const requestClose = useCallback(() => {
    if (useQuickReviewStore.getState().state === 'submitting') return;
    if (!motionOK()) {
      useQuickReviewStore.getState().endSession();
      return;
    }
    setClosing(true);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(
      () => {
        setClosing(false);
        useQuickReviewStore.getState().endSession();
      },
      motionMs('--motion-base', 200),
    );
  }, []);

  const current = queue[index];
  const complete = state === 'complete';
  const walkingOwn = !complete && !!current && isWalkThrough(current, username);
  const reviewedKeys = new Set([
    ...Object.keys(activity),
    ...handledInRun.current,
    ...queue.map(prKey),
  ]);
  const lastAuthor = queue.length === 1 ? queue[0]?.pullRequest.authorLogin : undefined;
  // The end of my queue offers the rest of the queue, not other PRs.
  const continueAuthor = complete && !fromQueue ? (run?.author ?? lastAuthor) : undefined;
  const nextPr =
    complete && !fromQueue
      ? orderQuickReviewPrs(
          [...new Map([...needsMyReview, ...prs].map((pr) => [prKey(pr), pr])).values()].filter(
            (pr) =>
              (!continueAuthor ||
                pr.pullRequest.authorLogin.toLowerCase() !== continueAuthor.toLowerCase()) &&
              authorCandidates([pr], pr.pullRequest.authorLogin, username).length > 0 &&
              pr.pullRequest.mergeable !== false &&
              !heldByChangeRequest(pr.pullRequest, username),
          ),
        ).find((pr) => !reviewedKeys.has(prKey(pr)))
      : undefined;
  const authorNext = continueAuthor
    ? nextFromAuthor(
        { prs, entries: e2eEntries, groups: ciGroups },
        continueAuthor,
        username,
        reviewedKeys,
      )
    : undefined;
  useEffect(() => {
    if (!continueAuthor) return;
    const { pullRequests, username: me } = usePrStore.getState();
    void readRunReports(authorCandidates(pullRequests, continueAuthor, me), pullRequests);
  }, [continueAuthor]);
  const upNext = complete ? undefined : queue[index + 1];
  const markHandled = () => {
    queue.forEach((pr) => {
      handledInRun.current.add(prKey(pr));
    });
  };
  const reviewNext = () => {
    if (!nextPr) return;
    markHandled();
    useQuickReviewStore.getState().startSinglePr(nextPr);
  };
  const reviewAuthorNext = () => {
    if (!authorNext) return;
    markHandled();
    void startAuthorRun(authorNext, new Set(handledInRun.current));
  };
  // Queued PRs still open that this session did not approve or comment on.
  const queueLeft =
    complete && fromQueue
      ? queuedOpenPrs(reviewQueue, prs).filter((pr) => {
          const decision = decisions.get(prKey(pr));
          return decision !== 'approved' && decision !== 'commented';
        })
      : [];
  const reviewQueueLeft = () => {
    if (queueLeft.length === 0) return;
    markHandled();
    useQuickReviewStore.getState().startQueue(queueLeft);
  };
  const openQueueTab = () => {
    requestClose();
    usePrViewStore.getState().showQueue();
    void showSection('prs');
  };
  const preferAuthor =
    authorNext && (authorNext.overallStatus === 'green' || nextPr?.overallStatus !== 'green');
  const enterNext =
    queueLeft.length > 0
      ? reviewQueueLeft
      : preferAuthor
        ? reviewAuthorNext
        : nextPr
          ? reviewNext
          : undefined;
  useQuickReviewKeyboard(
    complete && !closing
      ? {
          Escape: requestClose,
          z: undoHeldApproval,
          ...(enterNext ? { Enter: enterNext } : {}),
        }
      : undefined,
  );

  if (state === 'idle') return null;
  const decided = complete ? queue.length : index;
  const busy = state === 'submitting';
  return (
    <FocusTrap
      focusTrapOptions={{
        allowOutsideClick: true,
        escapeDeactivates: false,
        initialFocus: '[data-overlay="quick-review"]',
        fallbackFocus: '[data-overlay="quick-review"]',
        tabbableOptions: { displayCheck: 'none' },
      }}
    >
      <div className="qr-overlay" data-state={closing ? 'closing' : 'open'}>
        <button
          type="button"
          tabIndex={-1}
          className="qr-backdrop"
          aria-label="Close Quick Review"
          disabled={busy}
          onClick={requestClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={walkingOwn ? 'Walk-through' : 'Quick Review'}
          tabIndex={-1}
          data-overlay="quick-review"
          className="qr-dialog"
          data-complete={complete ? 'true' : undefined}
          data-fullscreen={fullscreen}
        >
          <div className="qr-titlebar">
            <h2 className="qr-heading">{walkingOwn ? 'Walk-through' : 'Quick review'}</h2>
            {run && (
              <span className="qr-run" title={`${run.author}'s open PRs, oldest first`}>
                <UserRound size={13} strokeWidth={2.25} aria-hidden="true" />
                {run.author} · oldest first
                {run.filling && <span className="qr-muted"> · finding the rest…</span>}
              </span>
            )}
            {fromQueue && (
              <span className="qr-run" title="Your review queue, in the order you put it">
                <ListOrdered size={13} strokeWidth={2.25} aria-hidden="true" />
                Your queue · your order
              </span>
            )}
            {upNext && (
              <span className="qr-upnext" title={upNext.pullRequest.title}>
                Up next{' '}
                <b>
                  #{upNext.pullRequest.number} {upNext.pullRequest.title}
                </b>
              </span>
            )}
            {queue.length > 1 && (
              <span className="qr-prog">
                <span>
                  PR {Math.min(index + 1, queue.length)} / {queue.length}
                </span>
                <span className="qr-bar" aria-hidden="true">
                  <i style={{ width: `${(decided / Math.max(queue.length, 1)) * 100}%` }} />
                </span>
              </span>
            )}
            {index > 0 && !complete && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                leading={<ChevronLeft size={14} aria-hidden="true" />}
                onClick={() => useQuickReviewStore.getState().goBack()}
              >
                Previous PR
              </Button>
            )}
            {walking && !complete && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                trailing={<ChevronRight size={14} aria-hidden="true" />}
                onClick={() => useQuickReviewStore.getState().advance('skipped')}
              >
                {walkingOwn ? 'Later' : 'Review later'}
              </Button>
            )}
            <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />
            <IconButton
              icon={<Square size={12} strokeWidth={2.25} aria-hidden="true" />}
              tooltip="Maximize or restore BorgDock window"
              aria-label="Maximize or restore BorgDock window"
              onClick={toggleWindowMaximize}
            />
            <IconButton
              icon={<X size={12} strokeWidth={2.25} aria-hidden="true" />}
              tooltip="Close"
              aria-label="Close"
              disabled={busy}
              onClick={requestClose}
            />
          </div>
          {complete ? (
            <>
              <div className="qr-body">
                <div className="qr-stage">
                  <div className="qr-deck">
                    <div className="qr-card qr-summary" data-i="0">
                      <QuickReviewSummary
                        queue={queue}
                        decisions={decisions}
                        activity={fromQueue ? undefined : Object.values(activity)}
                        nextPr={nextPr}
                        onNext={reviewNext}
                        authorNext={authorNext}
                        held={run?.held ?? []}
                        onAuthorNext={reviewAuthorNext}
                        onClose={requestClose}
                        queueMode={
                          fromQueue
                            ? {
                                left: queueLeft.length,
                                onReviewLeft: reviewQueueLeft,
                                onOpenQueue: openQueueTab,
                              }
                            : undefined
                        }
                      />
                    </div>
                    {deck.leaving && (
                      <GhostCard
                        key={deck.leaving.id}
                        pr={deck.leaving.pr}
                        gone={deck.leaving.dir}
                      />
                    )}
                  </div>
                </div>
              </div>
              <footer className="qr-footer">
                <Shortcuts
                  keys={[
                    ...(queueLeft.length > 0
                      ? [['Enter', `review the ${queueLeft.length} left`] as const]
                      : []),
                    ...(queueLeft.length > 0
                      ? []
                      : preferAuthor
                        ? [['Enter', `next from ${authorNext.pullRequest.authorLogin}`] as const]
                        : nextPr
                          ? [['Enter', 'review next PR'] as const]
                          : []),
                    ['Esc', 'close'],
                  ]}
                />
              </footer>
            </>
          ) : (
            current && (
              <QuickReviewWorkspace
                key={prKey(current)}
                pr={current}
                peeks={queue.slice(index + 1, index + 1 + PEEKS)}
                leaving={deck.leaving}
                rising={deck.rising}
                closing={closing}
                startInWalk={walking}
                onWalkingChange={setWalking}
                onClose={requestClose}
              />
            )
          )}
        </div>
      </div>
    </FocusTrap>
  );
}

/** The approve button that merges too, and what it does after the approval. */
export interface MergeOffer {
  intent: ApprovalMerge;
  label: string;
  /** Said in the Undo toast: "Approving #12 · auto-merge on". */
  followUp: string;
  /** Why merging past red checks is fine. */
  hint?: string;
}

/**
 * A PR red only from failures that are not its doing merges with admin
 * rights; otherwise auto-merge, unless it is already on.
 */
export function mergeOfferFor(fit: RunFit, autoMergeEnabled: boolean): MergeOffer | null {
  if (fit.kind === 'ready' && fit.bypass)
    return {
      intent: 'bypass',
      label: 'Approve & merge',
      followUp: 'then merges as admin',
      hint: `${fit.bypass}. Merges with admin rights, past the failing checks.`,
    };
  if (autoMergeEnabled) return null;
  return { intent: 'auto', label: 'Approve & auto-merge', followUp: 'auto-merge on' };
}

type Mode = 'card' | 'walk' | 'compose';
type Scope = 'since' | 'all';

interface WorkspaceProps {
  pr: PullRequestWithChecks;
  /** The next PRs of the queue, drawn behind the top card. */
  peeks: PullRequestWithChecks[];
  /** The card that was just decided, flying off. */
  leaving: LeavingCard | null;
  /** The deck just moved up a card. */
  rising: boolean;
  /** The overlay is animating out: no more keys. */
  closing: boolean;
  /** The previous PR was decided in the walk: open this one there too. */
  startInWalk: boolean;
  onWalkingChange: (walking: boolean) => void;
  onClose: () => void;
}

function QuickReviewWorkspace({
  pr,
  peeks,
  leaving,
  rising,
  closing,
  startInWalk,
  onWalkingChange,
  onClose,
}: WorkspaceProps) {
  const storageWarning = useSyncExternalStore(
    subscribeReviewDraftStorage,
    getReviewDraftStorageWarning,
  );
  const {
    document: doc,
    update,
    snapshot,
    loading,
    loadError,
    stale,
    reload,
    prepare,
    submit,
  } = useQuickReviewDocument(pr.pullRequest);
  const state = useQuickReviewStore((s) => s.state);
  const error = useQuickReviewStore((s) => s.error);
  const requireAllFiles = useSettingsStore(
    (s) => s.settings.ui.quickReviewRequireAllFiles ?? false,
  );
  const heldApproval = useHeldApproval();
  const [mode, setMode] = useState<Mode>(startInWalk ? 'walk' : 'card');
  const [wrapLines, setWrapLines] = useState(() => readReviewPreference(WRAP_LINES_KEY));
  /** Markdown, HTML and SVG files open as the page they are; `E` shows their diff. */
  const [rendered, setRendered] = useState(() => readReviewPreference(RENDERED_KEY, true));
  const [htmlView, setHtmlView] = useState<HtmlView>('after');
  const [htmlFit, setHtmlFit] = useState(() => readReviewPreference(HTML_FIT_KEY, true));
  /** Files that could not be rendered, with the reason: they show their diff. */
  const [unrenderable, setUnrenderable] = useState<Record<string, string>>({});
  /** A file a draft was jumped to: its diff shows once, whatever the preference. */
  const [diffOnce, setDiffOnce] = useState<string | null>(null);
  /** The file shown whole, its changes in place. The next file opens as its diff again. */
  const [fullFile, setFullFile] = useState<string | null>(null);
  /** The changes a rendered Markdown file marks, and the one last stepped to. */
  const [stops, setStops] = useState<{ key: string; count: number; at: number } | null>(null);
  const [proofViewer, setProofViewer] = useState<ProofImage[] | null>(null);
  const htmlRef = useRef<RenderedHtmlHandle>(null);
  const [splitDiff, setSplitDiff] = useState(() => readReviewPreference(SPLIT_DIFF_KEY));
  const [contextOpen, setContextOpen] = useState(
    () => !narrowWindow() && readReviewPreference(CONTEXT_OPEN_KEY, true),
  );
  const [contextTab, setContextTab] = useState<ContextTab>('proof');
  /** The plan has the diff's place as well as its own. */
  const [planExpanded, setPlanExpanded] = useState(false);
  const planRef = useRef<PlanScroller>(null);
  /** The card panel's tab once chosen; until then the worst row of "Before you approve" picks it. */
  const [cardTab, setCardTab] = useState<ContextTab | null>(null);
  const [describing, setDescribing] = useState(false);
  const [scope, setScope] = useState<Scope>('since');
  const [order, setOrder] = useState<ReadingOrder>(readOrder);
  usePrefetchReviewSnapshot(snapshot && !loading ? peeks[0]?.pullRequest : undefined, {
    guide: true,
  });
  const [commitSha, setCommitSha] = useState<string | null>(null);
  const [openedFolds, setOpenedFolds] = useState<ReadonlySet<string>>(() => new Set());
  const [reattachId, setReattachId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [endNotice, setEndNotice] = useState('');
  const [commentsPopup, setCommentsPopup] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const threadsStripRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const walkRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // The context panel's left edge widens it; the file list gives way to it.
  const sideWidth = useResizableWidth(walkRef, {
    storageKey: SIDE_WIDTH_KEY,
    defaultWidth: 340,
    minWidth: 280,
    maxWidth: 960,
    // The diff keeps its minimum and the file list its narrowest width.
    reserve: PANE_MIN_WIDTH + 200,
    label: 'Context panel width',
    edge: 'start',
    measure: () => walkRef.current?.querySelector('.qr-side')?.getBoundingClientRect().width,
  });
  const treeWidth = useResizableWidth(walkRef, {
    storageKey: TREE_WIDTH_KEY,
    defaultWidth: 262,
    minWidth: 200,
    maxWidth: 640,
    // The diff keeps its minimum and the context panel (or its rail) its own column.
    reserve: PANE_MIN_WIDTH + (contextOpen ? sideWidth.width : 50),
    label: 'File list width',
    measure: () => walkRef.current?.querySelector('.qr-tree')?.getBoundingClientRect().width,
  });
  const endBodyRef = useRef<HTMLTextAreaElement>(null);
  const lastMode = useRef<Mode>('card');
  const pendingWalk = useRef(startInWalk);
  const focusDecision = useRef(false);
  const sinceApplied = useRef(false);
  const approveReasonId = useId();
  const walkPhase = usePresence(mode === 'walk', motionMs('--motion-push', 260));

  const detail = snapshot?.pr ?? pr.pullRequest;
  /** My own PR, or a merged or closed one: walked through like a review, never approved or blocked. */
  const own = usePrStore((s) => isWalkThrough(pr, s.username));
  const fit = useRunFit(pr);
  /** The base branch's required checks for this head: the card, its list and the Checks tab. */
  const readiness = useReviewReadiness(detail);
  const mergeOffer = mergeOfferFor(fit, !!detail.autoMergeEnabled);
  const client = getClientForRepo(detail.repoOwner, detail.repoName);
  const conversation = usePrConversation(detail, true);
  const loadedThreads = usePrReviewThreads(detail, true);
  /** The PR's review threads; a reply also reloads the comments the card counts. */
  const reviewThreads = {
    ...loadedThreads,
    reply: async (threadId: string, body: string) => {
      await loadedThreads.reply(threadId, body);
      conversation.reload();
    },
  };
  /** The thread `T` or a thread's place on the Comments tab last went to. `at` counts the jumps. */
  const [threadFocus, setThreadFocus] = useState<{ id: string; at: number } | null>(null);
  const commentAuthors = useSettingsStore((s) => s.settings.commentAuthors);
  const proofs = proofsFor(detail);
  const plans = planLinksOf(detail.body ?? '');
  const walkTabs = plans.length ? PLAN_TABS : CONTEXT_TABS;
  /** The panel's tab; Plan only while the description still links to one. */
  const shownTab = walkTabs.includes(contextTab) ? contextTab : 'proof';
  const planOpen = contextOpen && shownTab === 'plan';
  const planWide = planOpen && planExpanded;
  const links = useWorkItemLinks(detail);
  const workItems = new Map(links.workItems.map((item) => [item.id, item]));
  const since = useReviewSince(snapshot);
  const changed = since?.files ? new Set(since.files.map((f) => f.filename)) : null;
  const sinceScoped = !!changed && scope === 'since';

  const files = snapshot?.files ?? [];
  const paths = files.map((f) => f.filename);
  const guideEntry = useReviewGuideStore((s) =>
    snapshot ? (s.entries[guideKey(snapshot.pr)] ?? null) : null,
  );
  const guide = guideEntry?.status === 'ready' ? guideEntry.guide : null;
  const guided = order === 'guide' && !!guide;
  const breaks = guide?.breaks ?? [];
  /** How many breaks quote a line of each file: the tree marks them. */
  const breakCounts = new Map<string, number>();
  for (const item of breaks)
    if (item.at) breakCounts.set(item.at.path, (breakCounts.get(item.at.path) ?? 0) + 1);
  const repo = useSettingsStore((s) =>
    s.settings.repos.find(
      (r) =>
        r.owner.toLowerCase() === detail.repoOwner.toLowerCase() &&
        r.name.toLowerCase() === detail.repoName.toLowerCase(),
    ),
  );
  const signals = snapshot ? reviewSignals(paths, repo?.reviewSignals) : [];
  /** The quoted line a break's cite went to: highlighted and scrolled into view. `at` counts the opens. */
  const [breakTarget, setBreakTarget] = useState<(GuideBreakLine & { at: number }) | null>(null);
  const walkGroups = (guided ? guideGroups(guide, files) : (snapshot?.groups ?? []))
    .map((group) =>
      sinceScoped ? { ...group, files: group.files.filter((f) => changed.has(f.filename)) } : group,
    )
    .filter((group) => group.files.length > 0);
  const walkFiles = walkGroups.flatMap((group) => group.files);
  /** On a re-review limited to changes since: the file with just those, when they have a patch. */
  function sinceVersionOf(path: string | undefined) {
    return sinceScoped ? since?.files?.find((f) => f.filename === path && f.patch) : undefined;
  }
  const search = useReviewSearch(
    walkFiles.map((f) => sinceVersionOf(f.filename) ?? f),
    { owner: detail.repoOwner, repo: detail.repoName, sha: snapshot?.pr.headSha ?? '' },
  );
  const noise = classifyNoise(files);
  const commitsView = order === 'commits';
  const reviewCommits = useReviewCommits(detail, commitsView, commitSha);
  const commitList = reviewCommits.commits?.status === 'ready' ? reviewCommits.commits.value : [];
  const commitIndex = commitList.findIndex((c) => c.sha === commitSha);
  const commit = commitList[commitIndex];
  const commitFiles = reviewCommits.files?.status === 'ready' ? reviewCommits.files.value : null;
  const commitsRead = new Set(doc.commitsRead ?? []);
  const progress = reviewProgress(paths, doc.reviewed);
  const walkProgress = reviewProgress(
    walkFiles.map((f) => f.filename),
    doc.reviewed,
  );
  const reviewed = new Set(doc.reviewed);
  const fileIndex = walkFiles.findIndex((f) => f.filename === doc.step);
  const prFile = walkFiles[fileIndex];
  const sinceFile = sinceVersionOf(prFile?.filename);
  const file = sinceFile ?? prFile;
  const fileNoise = file
    ? (sinceFile && since?.files ? classifyNoise(since.files) : noise).get(file.filename)
    : undefined;
  const chapter = guided && prFile ? guideEntryFor(guide, prFile.filename) : null;
  const renderKind = file && !commitsView ? canRender(file) : null;
  /** A picture with no text to read: always drawn, never as a diff. */
  const rasterImage = !!file && !commitsView && isImagePath(file.filename) && renderKind !== 'svg';
  const renderKey = file ? `${file.filename}:${doc.headSha}` : '';
  const renderFailure = renderKind ? unrenderable[renderKey] : undefined;
  /** The file shows as its page, unless the full file is on top of it. */
  const opensRendered =
    !!renderKind && rendered && !renderFailure && !!doc.headSha && diffOnce !== file?.filename;
  const renderedVisible = opensRendered && fullFile !== file?.filename;
  /** Something other than the text diff is on screen: no lines to wrap, split or comment on. */
  const richDiffVisible = rasterImage || renderedVisible;
  const htmlVisible = renderedVisible && renderKind === 'html';
  const fileHunks = file ? hunksOf(file) : [];
  /** The diff leaves some of the file out; a new or deleted file is already whole. */
  const hasFullFile = !!file && !commitsView && !rasterImage && hasHiddenLines(fileHunks);
  const fileView: FileView = renderedVisible
    ? 'rendered'
    : hasFullFile && fullFile === file.filename
      ? 'full'
      : 'diff';
  const fileViews: Array<{ value: FileView; label: string }> = [
    { value: 'diff', label: 'Diff' },
    ...(hasFullFile ? [{ value: 'full' as const, label: 'Full file' }] : []),
    ...(renderKind ? [{ value: 'rendered' as const, label: 'Rendered' }] : []),
  ];
  const proofMedia = firstProofMedia(proofs);
  /** The breaks that cite the shown file. */
  const fileBreaks = prFile ? breaks.filter((item) => item.at?.path === prFile.filename) : [];
  // Breaks under the line they quote; not on an interdiff, whose line numbers differ.
  const breakMarks = new Map<string, GuideBreak[]>();
  if (!sinceFile)
    for (const item of fileBreaks) {
      if (!item.at) continue;
      const key = `${item.at.side}:${item.at.line}`;
      breakMarks.set(key, [...(breakMarks.get(key) ?? []), item]);
    }
  function breakMarksFor(line: DiffLine): GuideBreak[] | null {
    if (!breakMarks.size) return null;
    const key =
      line.type === 'delete'
        ? `old:${line.oldLineNumber}`
        : line.newLineNumber !== undefined
          ? `new:${line.newLineNumber}`
          : null;
    return (key && breakMarks.get(key)) || null;
  }
  const commentsByLine = new Map<string, ReviewCommentDraft[]>();
  for (const comment of doc.comments) {
    if (comment.outdated || comment.path !== file?.filename) continue;
    const key = `${comment.side}:${comment.line}`;
    const list = commentsByLine.get(key) ?? [];
    list.push(comment);
    commentsByLine.set(key, list);
  }
  // Review threads already on the PR: under their lines when the diff shows them, else above it.
  const fileThreadList =
    file && !commitsView ? reviewThreads.threads.filter((t) => t.filePath === file.filename) : [];
  const fileThreads = placeThreads(
    fileThreadList,
    file && !richDiffVisible ? shownAnchors(fileHunks.flatMap((h) => h.lines)) : null,
    !!sinceFile,
  );
  const fileThreadCounts = countThreads(fileThreadList);
  const threadSummary = [
    fileThreadCounts.open && `${fileThreadCounts.open} open`,
    fileThreadCounts.outdated && `${fileThreadCounts.outdated} outdated`,
    fileThreadCounts.resolved && `${fileThreadCounts.resolved} resolved`,
  ]
    .filter(Boolean)
    .join(' · ');
  const threadCounts = countThreads(reviewThreads.threads);
  const threadContext: ThreadContext = {
    prAuthor: detail.authorLogin,
    kindOf: (login) => authorKindOf(login, commentAuthors),
    actions: reviewThreads,
  };
  const busy = state === 'submitting';
  const ready = !!snapshot && !loading && !loadError && !stale;
  const allReviewed = ready && progress.left === 0;
  const missingFileReview = requireAllFiles && progress.left > 0;
  const unreadyComments = doc.comments.some((c) => !c.saved || c.outdated || !c.body.trim());
  const checks = checkBarSummary(checkCountsFor(pr)).state;

  /** Why a review with this decision cannot be submitted yet, or null. */
  function issueFor(event: ReviewEvent): string | null {
    if (!snapshot || loading) return 'Wait for the latest files to finish loading.';
    if (loadError) return 'Reload the files before submitting.';
    if (stale) return 'Reload files before submitting this review.';
    if (event === 'APPROVE' && missingFileReview) return unreviewedLabel(progress.left);
    if (unreadyComments)
      return 'Save or delete unfinished drafts and reattach outdated comments before submitting.';
    if (event === 'REQUEST_CHANGES' && !doc.body.trim())
      return 'Add an overall comment before requesting changes.';
    if (event === 'COMMENT' && !doc.body.trim() && doc.comments.length === 0)
      return 'Add an overall or inline comment before submitting.';
    if (detail.state.toLowerCase() !== 'open') return 'This PR is no longer open.';
    return null;
  }
  /** On my own PR the composer only comments: GitHub refuses the author's verdict. */
  const composedEvent: ReviewEvent = own ? 'COMMENT' : doc.event;
  const submitIssue = issueFor(composedEvent);
  /**
   * Why Approve is not possible yet, in a few words for the line under the
   * card's actions. The same checks as `issueFor('APPROVE')`, and the one
   * predicate the button and the → key both read.
   */
  function approveBlocker(): string | null {
    if (loadError) return "Files didn't load";
    if (!snapshot || loading) return 'Files are still loading';
    if (stale) return 'New changes: reload the files';
    if (missingFileReview) return unreviewedLabel(progress.left);
    if (unreadyComments) return 'Unsaved or outdated drafts';
    if (detail.state.toLowerCase() !== 'open') return 'PR is not open';
    return null;
  }
  const approveIssue = approveBlocker();
  const filesFirst = !allReviewed || (!own && !!approveIssue);

  useEffect(() => onWalkingChange(mode === 'walk'), [mode, onWalkingChange]);

  // Every order asks the summary agent for this head's guide: the card's
  // "What could break" comes from it. Only Guide order reads files in its chapters.
  useEffect(() => {
    if (snapshot) void ensureReviewGuide(snapshot);
  }, [snapshot]);

  // A break's cite puts the quoted line in the middle of the diff.
  const breakTargetFile = file?.filename;
  useEffect(() => {
    if (!breakTarget || mode !== 'walk' || breakTargetFile !== breakTarget.path) return;
    const kind =
      breakTarget.side === 'old' ? '[data-line-kind="del"]' : ':not([data-line-kind="del"])';
    const frame = requestAnimationFrame(() => {
      mainRef.current
        ?.querySelector<HTMLElement>(`tr${kind}[data-line-no="${breakTarget.line}"]`)
        ?.scrollIntoView?.({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [breakTarget, mode, breakTargetFile]);

  // A thread jumped to (T, or its place on the Comments tab) comes into view:
  // under its line in the diff, or in the strip of threads above it.
  const threadFocusFile = file?.filename;
  const threadsRead = loadedThreads.threads.length;
  useEffect(() => {
    // Once the thread's file is on screen and the threads are read.
    if (!threadFocus || mode !== 'walk' || !threadsRead || !threadFocusFile) return;
    const selector = `[data-thread-id="${CSS.escape(threadFocus.id)}"]`;
    const frame = requestAnimationFrame(() => {
      const inDiff = mainRef.current?.querySelector<HTMLElement>(selector);
      if (inDiff) inDiff.scrollIntoView?.({ block: 'center' });
      else
        threadsStripRef.current
          ?.querySelector<HTMLElement>(selector)
          ?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [threadFocus, mode, threadFocusFile, threadsRead]);

  // A guide written while you read in folders reorders the tree: start it
  // at its first file not reviewed yet. A cached guide keeps your place.
  const guideStatus = guideEntry?.status;
  const lastGuideStatus = useRef(guideStatus);
  useEffect(() => {
    const written = lastGuideStatus.current === 'loading' && guideStatus === 'ready';
    lastGuideStatus.current = guideStatus;
    if (!written || order !== 'guide') return;
    const top = walkFiles.find((f) => !reviewed.has(f.filename)) ?? walkFiles[0];
    if (top && top.filename !== doc.step) go(top.filename);
  });

  // Commits order opens on the first commit not read yet.
  useEffect(() => {
    if (!commitList.length || commitList.some((c) => c.sha === commitSha)) return;
    setCommitSha((commitList.find((c) => !commitsRead.has(c.sha)) ?? commitList[0])?.sha ?? null);
  });

  // Focus follows the view: into the tree when the walk opens, back to the
  // button that opened it when the walk closes.
  useEffect(() => {
    const before = lastMode.current;
    lastMode.current = mode;
    if (before === mode) return;
    if (mode === 'walk') focusCurrentFile(walkRef.current);
    else if (mode === 'card') {
      const selector = before === 'walk' ? '.qr-files-btn' : '.qr-write';
      stageRef.current?.querySelector<HTMLElement>(selector)?.focus();
    }
  }, [mode]);

  // The previous PR was decided in the walk: this one opens there as soon
  // as its files are in.
  useEffect(() => {
    if (!pendingWalk.current || !ready || files.length === 0) return;
    pendingWalk.current = false;
    openWalk();
    focusCurrentFile(walkRef.current);
  });

  // On a re-review, the files nothing touched since the last review keep
  // that review: they start out marked, and the walk moves to a changed file
  // if it opened on another one before GitHub answered.
  useEffect(() => {
    if (!since?.files || !snapshot || sinceApplied.current) return;
    sinceApplied.current = true;
    const touched = new Set(since.files.map((f) => f.filename));
    const kept = snapshot.files.map((f) => f.filename).filter((path) => !touched.has(path));
    const firstChanged =
      snapshot.files.find((f) => touched.has(f.filename) && !doc.reviewed.includes(f.filename)) ??
      snapshot.files.find((f) => touched.has(f.filename));
    update((d) => ({
      ...d,
      reviewed: [...new Set([...d.reviewed, ...kept])],
      step: d.step === null || touched.has(d.step) ? d.step : (firstChanged?.filename ?? null),
    }));
  });

  // Marking the last file hands the keyboard to the decision bar.
  useEffect(() => {
    if (!focusDecision.current || !allReviewed) return;
    focusDecision.current = false;
    walkRef.current?.querySelector<HTMLElement>('.qr-decide--go')?.focus();
  });

  function go(path: string | null) {
    update((d) => ({ ...d, step: path }));
    // Going to a file is asking to see it.
    setPlanExpanded(false);
    mainRef.current?.scrollTo?.(0, 0);
  }
  /** A file named in the context panel (a comment, a failing test); ignored when the PR doesn't change it. */
  function openFileFromContext(path: string) {
    if (!paths.includes(path)) return;
    if (sinceScoped && !changed?.has(path)) setScope('all');
    go(path);
  }
  /** The walk's files first, then the PR's other files: the order `T` goes through threads. */
  const threadFileOrder = [
    ...walkFiles.map((f) => f.filename),
    ...paths.filter((path) => !walkFiles.some((f) => f.filename === path)),
  ];
  /** Opens a thread's file in the walk and scrolls to the thread. */
  function showThread(thread: ReviewThread) {
    if (!ready || !paths.includes(thread.filePath)) return;
    // Commits order shows commits, not the file.
    if (order === 'commits') setOrder('folders');
    openFileFromContext(thread.filePath);
    setMode('walk');
    update((d) => ({ ...d, walked: true }));
    setThreadFocus((before) => ({ id: thread.id, at: (before?.at ?? 0) + 1 }));
  }
  /** `T` / `Shift+T`: the next or previous open thread, from the one last jumped to in this file. */
  function stepThreads(delta: 1 | -1) {
    const focused = reviewThreads.threads.find((t) => t.id === threadFocus?.id);
    const next = stepThread(
      openThreadOrder(reviewThreads.threads, threadFileOrder),
      {
        threadId: focused && focused.filePath === prFile?.filename ? focused.id : null,
        path: prFile?.filename ?? null,
        fileOrder: threadFileOrder,
      },
      delta,
    );
    if (next) showThread(next);
    else
      setNotice(
        threadCounts.open === 0
          ? 'No open threads on this PR.'
          : delta === 1
            ? 'No open threads after this one.'
            : 'No open threads before this one.',
      );
  }
  function openWalk() {
    if (!ready || files.length === 0) return;
    const current = walkFiles[fileIndex];
    const resume = current && !reviewed.has(current.filename) ? current.filename : undefined;
    const firstOpen = walkFiles.find((f) => !reviewed.has(f.filename))?.filename;
    const target = resume ?? firstOpen ?? current?.filename ?? walkFiles[0]?.filename ?? null;
    update((d) => ({ ...d, walked: true, step: target }));
    setMode('walk');
  }
  function openChecksInWalk() {
    openContext('checks');
    openWalk();
  }
  function openPlanInWalk() {
    openContext('plan');
    openWalk();
  }
  function togglePlan() {
    if (planOpen) toggleContext();
    else openContext('plan');
  }
  function popOutPlan(link: PlanLink) {
    openPlanWindow(link, `${detail.repoOwner}/${detail.repoName} #${detail.number}`).catch(
      (error) => toastError('Could not open the plan in a window', error),
    );
  }
  /** A file named on the card (its panel, a folder): the walk opens on it. */
  function openFileFromCard(path: string) {
    if (!ready || !paths.includes(path)) return;
    // Commits order shows commits, not the file.
    if (order === 'commits') setOrder('folders');
    openFileFromContext(path);
    setMode('walk');
    update((d) => ({ ...d, walked: true }));
  }
  /** The card's panel tab; the walk's panel follows, so the walk opens where you were. */
  function chooseCardTab(tab: ContextTab) {
    setCardTab(tab);
    if (tab !== 'files') setContextTab(tab);
  }
  function openGateRow(row: GateRow) {
    if (row.url) void openUrl(row.url);
    else if (row.tab) chooseCardTab(row.tab);
  }
  function toCard() {
    setMode('card');
  }
  function step(delta: number) {
    if (!ready || busy || fileIndex < 0) return;
    const target = walkFiles[fileIndex + delta];
    if (target) go(target.filename);
  }
  function scrollFile(delta: number) {
    // Expanded, the plan is what is on screen.
    if (planWide) {
      planRef.current?.scrollBy(delta * 72);
      return;
    }
    // A rendered page scrolls inside its own frame.
    if (htmlVisible) htmlRef.current?.scrollBy(0, delta * 72);
    else mainRef.current?.scrollBy?.(0, delta * 72);
  }
  function scrollFileHorizontally(delta: number) {
    if (htmlVisible) {
      htmlRef.current?.scrollBy(delta * 72, 0);
      return;
    }
    if (wrapLines) return;
    mainRef.current?.querySelector<HTMLElement>('[data-diff-scroll]')?.scrollBy?.(delta * 72, 0);
  }
  function chooseRendered(next: boolean) {
    if (!renderKind) return;
    setRendered(next);
    writeReviewPreference(RENDERED_KEY, next);
    setDiffOnce(null);
    // Asking again is how a file that failed to render gets another try.
    if (next) setUnrenderable(({ [renderKey]: _failed, ...rest }) => rest);
  }
  function chooseFileView(next: FileView) {
    // The full file covers this file's diff or page only: how the next one opens stays as it was.
    setFullFile(next === 'full' ? (file?.filename ?? null) : null);
    if (next !== 'full') chooseRendered(next === 'rendered');
  }
  function chooseHtmlFit(next: boolean) {
    setHtmlFit(next);
    writeReviewPreference(HTML_FIT_KEY, next);
  }
  /** Scrolls a rendered Markdown file to its next or previous marked change. */
  function stepChange(delta: number) {
    const marked = [...(mainRef.current?.querySelectorAll<HTMLElement>(RENDERED_STOP) ?? [])];
    if (!marked.length) return;
    const from = stops?.key === renderKey ? stops.at : -1;
    const at = (from + delta + marked.length) % marked.length;
    marked[at]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    setStops({ key: renderKey, count: marked.length, at });
  }
  /** Opens the first screenshot of the proof in the viewer, or its recording in the browser. */
  function openFirstProof() {
    if (!proofMedia) {
      setNotice('This PR has no proof image or recording.');
      return;
    }
    if (proofMedia.kind === 'image') setProofViewer(proofMedia.images);
    else
      void openUrl(proofMedia.recording.src).catch(() =>
        setNotice('Could not open the recording.'),
      );
  }
  function toggleWrapLines() {
    if (richDiffVisible) return;
    const next = !wrapLines;
    setWrapLines(next);
    writeReviewPreference(WRAP_LINES_KEY, next);
  }
  function chooseSplit(next: boolean) {
    setSplitDiff(next);
    writeReviewPreference(SPLIT_DIFF_KEY, next);
  }
  function toggleContext() {
    const next = !contextOpen;
    setContextOpen(next);
    writeReviewPreference(CONTEXT_OPEN_KEY, next);
  }
  function openContext(tab: ContextTab) {
    setContextTab(tab);
    if (!contextOpen) toggleContext();
  }
  function chooseOrder(next: ReadingOrder) {
    setOrder(next);
    try {
      localStorage.setItem(ORDER_KEY, next);
    } catch {
      // The order still changes for this session.
    }
    mainRef.current?.scrollTo?.(0, 0);
  }
  function cycleOrder() {
    chooseOrder(ORDERS[(ORDERS.indexOf(order) + 1) % ORDERS.length] ?? 'guide');
  }
  function writeGuide() {
    if (snapshot) void ensureReviewGuide(snapshot, { force: true });
  }
  /** Opens the walk at the line a break quotes. */
  function openBreak(at: GuideBreakLine) {
    if (!ready || !paths.includes(at.path)) return;
    // The quoted line is the whole PR's: an interdiff numbers it differently.
    if (sinceScoped) setScope('all');
    // Commits order shows commits, not the file.
    if (order === 'commits') setOrder('folders');
    go(at.path);
    setMode('walk');
    update((d) => ({ ...d, walked: true }));
    setBreakTarget((before) => ({ ...at, at: (before?.at ?? 0) + 1 }));
  }
  function focusSearch() {
    searchRef.current?.focus();
    searchRef.current?.select();
  }
  function endSearch() {
    search.setQuery('');
    focusCurrentFile(walkRef.current);
  }
  /** Opens the walk's file at a place the search found, in the view that shows its line. */
  function openHit(hit: SearchHit) {
    if (!ready) return;
    const { path, line } = hit;
    // Commits order shows commits, not the file.
    if (order === 'commits') setOrder('folders');
    if (path !== prFile?.filename || !line) go(path);
    setPlanExpanded(false);
    // A break or thread jumped to earlier would scroll the diff to itself.
    setBreakTarget(null);
    setThreadFocus(null);
    if (line?.revealed) {
      const text = search.textOf(path);
      if (text !== null)
        keepFileText(
          { owner: detail.repoOwner, repo: detail.repoName, path, ref: doc.headSha },
          text,
        );
      setFullFile(path);
    } else if (line) {
      setDiffOnce(path);
      const version = sinceVersionOf(path);
      const shown = version ?? files.find((f) => f.filename === path);
      const key = foldKey(version ? 'since' : 'pr', path, shown ? hunkOfHit(shown, hit) : -1);
      setOpenedFolds((before) => new Set(before).add(key));
    }
    search.aim(hit);
  }
  function stepSearch(delta: 1 | -1) {
    const hit = search.next(prFile?.filename ?? null, delta);
    if (hit) openHit(hit);
  }
  function toggleFold(key: string) {
    setOpenedFolds((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  function goCommit(sha: string) {
    setCommitSha(sha);
    mainRef.current?.scrollTo?.(0, 0);
  }
  function stepCommit(delta: number) {
    const target = commitList[commitIndex + delta];
    if (target) goCommit(target.sha);
  }
  function toggleCommitRead(sha: string) {
    update((d) => {
      const read = d.commitsRead ?? [];
      return {
        ...d,
        commitsRead: read.includes(sha) ? read.filter((s) => s !== sha) : [...read, sha],
      };
    });
  }
  /** Marks the current commit read and moves to the next one not read yet. */
  function markCommitAndNext() {
    if (!commit) return;
    const done = new Set([...commitsRead, commit.sha]);
    update((d) => ({ ...d, commitsRead: [...new Set([...(d.commitsRead ?? []), commit.sha])] }));
    const next =
      commitList.slice(commitIndex + 1).find((c) => !done.has(c.sha)) ??
      commitList.find((c) => !done.has(c.sha));
    if (next) goCommit(next.sha);
  }
  /** Every commit was read, so every file was seen: mark them all reviewed. */
  function markAllFilesReviewed() {
    if (!ready || busy) return;
    update((d) => ({ ...d, reviewed: [...new Set([...d.reviewed, ...paths])] }));
  }
  function chooseScope(next: Scope) {
    setScope(next);
    if (next === 'since' && changed && doc.step && !changed.has(doc.step)) {
      go(files.find((f) => changed.has(f.filename))?.filename ?? null);
    }
  }
  /** Marks the current file and moves to the next file not reviewed yet. */
  function markAndNext() {
    if (!ready || !prFile || busy) return;
    const done = new Set([...doc.reviewed, prFile.filename]);
    update((d) => ({ ...d, reviewed: [...new Set([...d.reviewed, prFile.filename])] }));
    const next =
      walkFiles.slice(fileIndex + 1).find((f) => !done.has(f.filename)) ??
      walkFiles.find((f) => !done.has(f.filename));
    if (next) go(next.filename);
    else if (reviewProgress(paths, [...done]).left === 0) focusDecision.current = true;
  }
  function toggleReviewed(path: string) {
    if (!ready || busy) return;
    update((d) => ({
      ...d,
      reviewed: d.reviewed.includes(path)
        ? d.reviewed.filter((p) => p !== path)
        : [...d.reviewed, path],
    }));
  }
  function skipGenerated() {
    if (!ready || busy) return;
    update((d) => markGeneratedReviewed(d, paths));
  }
  /** Approves with Undo: the deck moves on now, GitHub hears of it when the toast runs out. */
  /** Approves with Undo, and with `merging` goes on as `mergeOffer` says. */
  function approve(merging = !!mergeOffer) {
    if (busy || approveIssue) return;
    const offer = merging ? mergeOffer : null;
    const send = prepare('APPROVE', offer?.intent);
    if (send) holdApproval(pr, send, offer?.followUp ?? null);
  }
  function later() {
    if (busy) return;
    useQuickReviewStore.getState().advance('skipped');
  }
  /** Ends the walk-through of my own PR: nothing goes to GitHub. */
  function finishWalk() {
    if (busy) return;
    useQuickReviewStore.getState().advance('walked');
  }
  function submitComposed() {
    if (busy || submitIssue) return;
    if (own) {
      void submit('COMMENT');
      return;
    }
    if (doc.event === 'APPROVE') {
      const send = prepare();
      if (send) holdApproval(pr, send, null);
      return;
    }
    void submit();
  }
  /** Request changes or Comment from the decision bar: both need something to say. */
  function decide(event: Exclude<ReviewEvent, 'APPROVE'>) {
    if (busy) return;
    const issue = issueFor(event);
    if (issue) {
      setEndNotice(issue);
      endBodyRef.current?.focus();
      return;
    }
    setEndNotice('');
    void submit(event);
  }
  /**
   * `C` and `R` from the keyboard. While files are left, `C` alone posts
   * nothing: GitHub cannot take a review back, and a stray key in the middle
   * of the walk would send the drafts. The button still does.
   */
  function decideByKey(event: Exclude<ReviewEvent, 'APPROVE'>) {
    if (event === 'COMMENT' && !allReviewed && !doc.body.trim() && doc.comments.length > 0) {
      setEndNotice('Write an overall comment first, or click Comment to post only the drafts.');
      endBodyRef.current?.focus();
      return;
    }
    decide(event);
  }
  function jumpTo(comment: ReviewCommentDraft) {
    if (sinceScoped && !changed?.has(comment.path)) setScope('all');
    go(comment.path);
    // A rendered page or picture has no lines: the draft is on the diff.
    const kind = canRender({ filename: comment.path, status: 'modified' });
    if (kind === 'html' || kind === 'svg') setDiffOnce(comment.path);
  }

  /** `1`–`5` on the card: its panel's tabs. */
  const cardTabKeys = Object.fromEntries(
    CARD_TABS.map((tab, index) => [String(index + 1), () => chooseCardTab(tab)]),
  );
  const keymap: QuickReviewKeymap | undefined = closing
    ? undefined
    : mode === 'walk'
      ? {
          v: commitsView ? markCommitAndNext : markAndNext,
          n: () => (commitsView ? stepCommit(1) : step(1)),
          j: () => scrollFile(1),
          p: () => (commitsView ? stepCommit(-1) : step(-1)),
          o: cycleOrder,
          k: () => scrollFile(-1),
          h: () => scrollFileHorizontally(-1),
          l: () => scrollFileHorizontally(1),
          w: toggleWrapLines,
          ...(renderKind ? { e: () => chooseFileView(renderedVisible ? 'diff' : 'rendered') } : {}),
          ...(hasFullFile
            ? { f: () => (fileView === 'full' ? setFullFile(null) : chooseFileView('full')) }
            : {}),
          i: openFirstProof,
          d: () => setDescribing((v) => !v),
          ']': toggleContext,
          '1': () => openContext('proof'),
          '2': () => openContext('checks'),
          '3': () => openContext('work'),
          '4': () => openContext('comments'),
          ...(plans.length ? { '5': () => openContext('plan') } : {}),
          ...(commitsView ? {} : { t: () => stepThreads(1), T: () => stepThreads(-1) }),
          '/': focusSearch,
          'Mod+F': focusSearch,
          z: undoHeldApproval,
          ...(changed ? { s: () => chooseScope(scope === 'since' ? 'all' : 'since') } : {}),
          // Commenting and asking for changes need no file marked.
          c: () => decideByKey('COMMENT'),
          ...(own ? {} : { r: () => decideByKey('REQUEST_CHANGES') }),
          ...(allReviewed && own
            ? { Enter: finishWalk }
            : own || approveIssue
              ? {}
              : { a: () => approve(false), ...(allReviewed ? { Enter: () => approve() } : {}) }),
          Escape: planWide ? () => setPlanExpanded(false) : search.pattern ? endSearch : toCard,
        }
      : mode === 'compose'
        ? { Escape: toCard }
        : own
          ? {
              ArrowRight: finishWalk,
              ArrowLeft: later,
              // Enter opens the files until every one is read, then ends the walk-through.
              Enter: allReviewed ? finishWalk : openWalk,
              w: () => setMode('compose'),
              i: openFirstProof,
              ...cardTabKeys,
              Escape: onClose,
            }
          : {
              ArrowRight: () => approve(allReviewed),
              ArrowLeft: later,
              Enter: filesFirst ? openWalk : () => approve(),
              a: () => approve(allReviewed),
              w: () => setMode('compose'),
              i: openFirstProof,
              ...cardTabKeys,
              z: undoHeldApproval,
              Escape: onClose,
            };
  useQuickReviewKeyboard(keymap);

  function changeComment(id: string, change: Partial<ReviewCommentDraft>) {
    update((d) => ({
      ...d,
      comments: d.comments.map((c) => (c.id === id ? { ...c, ...change } : c)),
    }));
  }
  function addComment(line: DiffLine) {
    const anchor = reviewLineAnchor(line);
    if (!file || !anchor || !ready || busy) return;
    if (reattachId) {
      changeComment(reattachId, { ...anchor, path: file.filename, outdated: false, saved: false });
      setReattachId(null);
      return;
    }
    update((d) => ({
      ...d,
      comments: [
        ...d.comments,
        {
          id: crypto.randomUUID(),
          path: file.filename,
          ...anchor,
          body: '',
          saved: false,
          outdated: false,
        },
      ],
    }));
  }
  function commentView(comment: ReviewCommentDraft) {
    return (
      <QuickReviewComment
        key={comment.id}
        comment={comment}
        onChange={(change) => changeComment(comment.id, change)}
        onDelete={() =>
          update((d) => ({ ...d, comments: d.comments.filter((c) => c.id !== comment.id) }))
        }
        onReattach={() => {
          setReattachId(comment.id);
          setScope('all');
          go(paths.includes(comment.path) ? comment.path : (paths[0] ?? null));
          setMode('walk');
        }}
      />
    );
  }
  async function openGitHub() {
    try {
      await openUrl(detail.htmlUrl);
    } catch {
      setNotice('Could not open GitHub.');
    }
  }
  async function askForProof(commit: string) {
    if (!client || !detail.headSha) return;
    try {
      await postComment(
        client,
        detail.repoOwner,
        detail.repoName,
        detail.number,
        `@${detail.authorLogin} could you post fresh proof for ${detail.headSha.slice(0, 7)}? The latest proof is for ${commit.slice(0, 7)}.`,
      );
      setNotice('Asked the author for fresh proof.');
      conversation.reload();
    } catch (err) {
      toastError('Could not ask for fresh proof', err);
    }
  }

  const problem = loadError || error || (stale ? 'New changes are available.' : null);
  const alert = problem ? (
    <div className="qr-warning" role="alert" data-tone={stale && !loadError ? undefined : 'error'}>
      {problem}
      <Button variant="secondary" size="md" onClick={reload} disabled={loading}>
        Reload files
      </Button>
    </div>
  ) : null;

  const filesLabel = own
    ? !doc.walked
      ? 'Walk through files'
      : progress.left > 0
        ? `Continue · ${progress.left} unread`
        : 'Read files again'
    : !doc.walked
      ? 'Review files'
      : progress.left > 0
        ? `Continue reviewing · ${progress.left} left`
        : 'Review files again';
  const submitLabel = own
    ? 'Post comment'
    : doc.event === 'APPROVE'
      ? 'Submit approval'
      : doc.event === 'REQUEST_CHANGES'
        ? 'Request changes'
        : 'Submit review';

  const cardActions =
    mode === 'compose' ? (
      <>
        <Button variant="secondary" size="lg" onClick={toCard}>
          Back
        </Button>
        <span className="qr-spacer" />
        <Button
          variant="primary"
          size="lg"
          className="qr-submit"
          disabled={!!submitIssue}
          loading={busy}
          aria-describedby={submitIssue ? 'quick-review-submit-issue' : undefined}
          title={submitIssue ?? undefined}
          onClick={submitComposed}
        >
          {submitLabel}
        </Button>
      </>
    ) : (
      <>
        <Button
          variant={filesFirst ? 'primary' : 'secondary'}
          size="lg"
          className="qr-files-btn"
          aria-keyshortcuts={filesFirst ? 'Enter' : undefined}
          disabled={!ready || files.length === 0}
          onClick={openWalk}
        >
          {filesLabel}
        </Button>
        <Button
          variant="ghost"
          size="lg"
          className="qr-write"
          aria-keyshortcuts="W"
          onClick={() => setMode('compose')}
        >
          {own ? 'Write comment' : 'Write review'}
          {doc.comments.length ? ` · ${doc.comments.length}` : ''}
        </Button>
        <Button
          variant="ghost"
          size="lg"
          className="qr-later"
          aria-keyshortcuts="ArrowLeft"
          onClick={later}
        >
          {own ? 'Later' : 'Review later'}
        </Button>
        {own ? (
          <Button
            variant={allReviewed ? 'primary' : 'secondary'}
            size="lg"
            className="qr-done"
            aria-keyshortcuts={allReviewed ? 'Enter ArrowRight' : 'ArrowRight'}
            onClick={finishWalk}
          >
            Done
          </Button>
        ) : (
          <div className="qr-approval-actions" role="group" aria-label="Approval actions">
            <ApproveButton
              issue={approveIssue}
              busy={busy}
              onApprove={() => approve(false)}
              shortcut={!mergeOffer || !allReviewed}
              enterShortcut={!filesFirst}
              reasonId={approveReasonId}
            />
            {mergeOffer && (
              <ApproveButton
                issue={approveIssue}
                busy={busy}
                onApprove={() => approve(true)}
                label={mergeOffer.label}
                hint={mergeOffer.hint}
                reasonId={approveReasonId}
              />
            )}
          </div>
        )}
      </>
    );

  const walking = mode === 'walk';
  const generatedFile = prFile ? isGeneratedPath(prFile.filename) : false;
  const folder = file?.filename.includes('/')
    ? file.filename.slice(0, file.filename.lastIndexOf('/'))
    : '';
  const fileDrafts = doc.comments.filter((c) => c.path === file?.filename);
  /**
   * Drafts sit on their lines only in the unified PR diff: the split view
   * cannot take them, and the interdiff numbers lines of the reviewed commit,
   * which GitHub would not accept as anchors on the PR.
   */
  const inlineDrafts = !splitDiff && !sinceFile;
  const autoMergeLabel = mergeOffer ? mergeOffer.label.toLowerCase() : 'approve';
  const escapeLabel = search.pattern ? 'end search' : 'overview';
  const walkShortcuts: Array<readonly [string, string]> =
    allReviewed && own
      ? [
          ['Enter', 'done'],
          ['C', 'comment'],
          ['N/P', commitsView ? 'commit' : 'file'],
          ['Esc', escapeLabel],
        ]
      : allReviewed
        ? [
            ['Enter', autoMergeLabel],
            ...(mergeOffer ? [['A', 'approve'] as const] : []),
            ['R', 'request changes'],
            ['C', 'comment'],
            ['N/P', commitsView ? 'commit' : 'file'],
            ['Esc', escapeLabel],
          ]
        : [
            ...(wrapLines || richDiffVisible ? [] : [['H/L', 'scroll horizontally'] as const]),
            ['J/K', 'scroll'],
            ['N/P', commitsView ? 'commit' : 'file'],
            ['V', commitsView || own ? 'read & next' : 'mark & next'],
            ['O', 'reading order'],
            ['/', 'search'],
            ['D', 'description'],
            [']', 'context panel'],
            ['1–4', 'panel tab'],
            ...(plans.length ? [['5', 'plan'] as const] : []),
            ...(threadCounts.open > 0 && !commitsView ? [['T', 'next thread'] as const] : []),
            ...(proofMedia ? [['I', 'first proof'] as const] : []),
            ...(renderKind ? [['E', renderedVisible ? 'diff' : 'rendered'] as const] : []),
            ...(hasFullFile
              ? [
                  [
                    'F',
                    fileView !== 'full' ? 'full file' : opensRendered ? 'rendered' : 'diff',
                  ] as const,
                ]
              : []),
            ...(richDiffVisible ? [] : [['W', 'wrap lines'] as const]),
            ...(changed ? [['S', 'since my review / all'] as const] : []),
            ...(!own && !approveIssue ? [['A', 'approve'] as const] : []),
            ['Esc', escapeLabel],
          ];
  const shortcuts: Array<readonly [string, string]> = [
    ...(walking
      ? walkShortcuts
      : mode === 'compose'
        ? [['Esc', 'back to the card'] as const]
        : own
          ? [
              allReviewed
                ? (['Enter/→', 'done'] as const)
                : (['Enter', 'walk through files'] as const),
              ...(allReviewed ? [] : [['→', 'done'] as const]),
              ['W', 'write comment'] as const,
              ...(proofMedia ? [['I', 'first proof'] as const] : []),
              ['1–5', 'panel tab'] as const,
              ['←', 'later'] as const,
              ['Esc', 'close'] as const,
            ]
          : [
              ...(filesFirst ? [['Enter', 'review files'] as const] : []),
              ...(!approveIssue
                ? [
                    filesFirst
                      ? (['A/→', 'approve'] as const)
                      : (['Enter/A/→', autoMergeLabel] as const),
                  ]
                : []),
              ['W', 'write review'] as const,
              ...(proofMedia ? [['I', 'first proof'] as const] : []),
              ['1–5', 'panel tab'] as const,
              ['←', 'review later'] as const,
              ['Esc', 'close'] as const,
            ]),
    ...(heldApproval ? [['Z', 'undo approval'] as const] : []),
  ];

  const contextContent: Record<ContextTab, ReactNode> = {
    plan: plans.length ? (
      <PlanReader
        ref={planRef}
        plans={plans}
        onPopOut={popOutPlan}
        actions={
          <PlanAction
            icon={planExpanded ? Minimize2 : Maximize2}
            label={planExpanded ? 'Show the diff' : 'Expand'}
            hint={planExpanded ? 'Show the diff beside the plan' : "Give the plan the diff's space"}
            onClick={() => setPlanExpanded(!planExpanded)}
          />
        }
      />
    ) : null,
    proof: (
      <QuickReviewProof
        pr={detail}
        proofs={proofs}
        conversation={conversation}
        since={since}
        onAskForProof={client && !own ? (commit) => void askForProof(commit) : undefined}
      />
    ),
    checks: (
      <QuickReviewChecks
        pr={pr}
        readiness={readiness}
        files={paths}
        onOpenFile={walking ? openFileFromContext : openFileFromCard}
      />
    ),
    work: links.workItemIds.length ? (
      <div className="qr-linked-items">
        {links.workItemIds.map((id) => (
          <LinkedWorkItemBadge key={id} workItemId={id} workItem={workItems.get(id)} />
        ))}
      </div>
    ) : (
      <p className="qr-muted">No linked work items.</p>
    ),
    comments: (
      <QuickReviewDiscussion
        pr={detail}
        enabled
        conversation={conversation}
        openFile={prFile?.filename ?? null}
        fileOrder={walkFiles.map((f) => f.filename)}
        onOpenFile={walking ? openFileFromContext : openFileFromCard}
        threads={reviewThreads}
        onOpenThread={showThread}
        focusedThreadId={threadFocus?.id ?? null}
      />
    ),
    files: (
      <QuickReviewFiles
        detail={detail}
        files={snapshot ? paths : null}
        failed={!!loadError && !snapshot}
        onRetry={reload}
        reviewed={doc.reviewed}
        onFileSelect={openFileFromCard}
      />
    ),
  };
  const signalChips = <ReviewSignalChips signals={signals} />;
  const contextCounts = {
    proof: proofCount(proofs),
    work: links.workItemIds.length,
    comments: commentTabCount(conversation, loadedThreads),
    plan: plans.length > 1 ? plans.length : undefined,
  };
  const gate = gateRows({
    checks: {
      failed: pr.failedCheckNames,
      pending: pr.pendingCheckNames,
      passed: pr.passedCount,
      total: pr.totalCheckCount,
      unavailable: pr.checksUnavailable,
    },
    notItsDoing: fit.kind === 'ready' ? fit.bypass : null,
    required: readiness.result?.checks ?? null,
    headSha: detail.headSha ?? '',
    prUrl: detail.htmlUrl,
    conflicts: detail.mergeable === false,
    stackedOn: stackedOnOf(detail.body ?? ''),
    openThreads: reviewThreads.threads
      .filter((thread) => threadStatus(thread) === 'open')
      .map((thread) => ({
        author: thread.comments[0]?.author ?? 'someone',
        filePath: thread.filePath,
        line: thread.line,
        at: thread.comments[0]?.createdAt ?? '',
      }))
      .sort((a, b) => a.at.localeCompare(b.at)),
    proof: proofs.length
      ? {
          images: proofs.reduce((n, proof) => n + proof.images.length, 0),
          recordings: proofs.reduce((n, proof) => n + proof.recordings.length, 0),
          freshness: proofs.some((proof) => proof.freshness === 'current')
            ? 'current'
            : proofs.some((proof) => proof.freshness === 'outdated')
              ? 'outdated'
              : 'unknown',
        }
      : null,
    workItems: links.workItemIds.map((id) => {
      const fields = workItems.get(id)?.fields;
      const text = (name: string) => (fields?.[name] ? String(fields[name]) : undefined);
      return {
        id,
        title: text('System.Title'),
        type: text('System.WorkItemType'),
        state: text('System.State'),
      };
    }),
  });
  const shownCardTab = cardTab ?? gateTab(gate);
  const orderSwitch = (
    <ReadingOrderSwitch
      order={order}
      onChange={chooseOrder}
      guide={guideEntry}
      onWrite={writeGuide}
    />
  );

  return (
    <fieldset className="qr-workspace" disabled={busy} aria-busy={busy} data-mode={mode}>
      {commentsPopup && (
        <DetailDialog title="PR comments" onClose={() => setCommentsPopup(false)}>
          <QuickReviewDiscussion
            pr={detail}
            enabled
            conversation={conversation}
            threads={reviewThreads}
          />
        </DetailDialog>
      )}
      {proofViewer && <ImageViewer images={proofViewer} onClose={() => setProofViewer(null)} />}
      <div className="qr-body">
        <div
          ref={stageRef}
          className="qr-stage"
          data-walking={walking ? 'true' : undefined}
          inert={walking}
          aria-hidden={walking || undefined}
        >
          <div className="qr-deck" data-rise={rising ? 'true' : undefined}>
            {peeks
              .map((peek, i) => <GhostCard key={prKey(peek)} pr={peek} depth={i + 1} />)
              .reverse()}
            <QuickReviewCard
              pr={pr}
              detail={detail}
              readiness={readiness}
              sidebar={
                <>
                  <QuickReviewGate
                    rows={gate}
                    heading={own ? 'At a glance' : 'Before you approve'}
                    onRow={openGateRow}
                  />
                  <QuickReviewContext
                    open
                    tab={shownCardTab}
                    onTab={chooseCardTab}
                    tabs={CARD_TABS}
                    checks={checks}
                    counts={{ ...contextCounts, files: files.length || undefined }}
                  >
                    {walking ? null : contextContent[shownCardTab]}
                  </QuickReviewContext>
                </>
              }
              alert={alert}
              signals={signalChips}
              guide={
                <QuickReviewGuideSection
                  entry={guideEntry}
                  onOpenBreak={ready ? openBreak : undefined}
                  onOpenFile={
                    ready
                      ? (path) => {
                          if (sinceScoped && !changed?.has(path)) setScope('all');
                          go(path);
                          setMode('walk');
                          update((d) => ({ ...d, walked: true }));
                        }
                      : undefined
                  }
                  onWrite={writeGuide}
                />
              }
              body={
                mode === 'compose' ? (
                  <QuickReviewFinish
                    own={own}
                    document={doc}
                    progress={progress}
                    comments={doc.comments.map(commentView)}
                    submitIssue={submitIssue}
                    update={update}
                  />
                ) : undefined
              }
              actions={cardActions}
              actionsNote={
                mode === 'card' && approveIssue && !own ? (
                  <p id={approveReasonId} className="qr-act-note">
                    {approveIssue}
                  </p>
                ) : null
              }
              commentCount={conversation.items.length}
              reReview={!!since}
              onOpenComments={() => setCommentsPopup(true)}
              onOpenGitHub={() => void openGitHub()}
              onOpenChecks={ready && files.length > 0 ? openChecksInWalk : undefined}
              onOpenPlan={plans.length && ready && files.length > 0 ? openPlanInWalk : undefined}
            />
            {leaving && <GhostCard key={leaving.id} pr={leaving.pr} gone={leaving.dir} />}
          </div>
        </div>
        {walkPhase !== 'closed' && (
          <section
            ref={walkRef}
            className="qr-walk"
            data-state={walkPhase}
            data-context={planWide ? 'wide' : contextOpen ? 'open' : 'rail'}
            data-panel={contextOpen ? shownTab : undefined}
            data-resizing={treeWidth.resizing || sideWidth.resizing || undefined}
            style={
              {
                '--qr-tree-width': treeWidth.chosen ? `${treeWidth.width}px` : undefined,
                '--qr-side-width': sideWidth.chosen ? `${sideWidth.width}px` : undefined,
              } as CSSProperties
            }
            aria-label="File walk"
            inert={walkPhase === 'closing'}
            aria-hidden={walkPhase === 'closing' || undefined}
          >
            <QuickReviewPrHeader
              pr={pr}
              detail={detail}
              workItemIds={links.workItemIds}
              workItems={workItems}
              commentCount={conversation.items.length}
              reReview={!!since}
              signals={signalChips}
              expanded={describing}
              onToggleDescription={() => setDescribing((v) => !v)}
              onOpenComments={() => openContext('comments')}
              onOpenGitHub={() => void openGitHub()}
              onOpenChecks={() => openContext('checks')}
              onTogglePlan={plans.length ? togglePlan : undefined}
              planOpen={planOpen}
            >
              {since && (
                <div className="qr-rereview">
                  <History size={14} strokeWidth={2.25} aria-hidden="true" />
                  <span>
                    You {reviewVerb(since.review.state)} {formatAgo(since.review.submittedAt)} at{' '}
                    <code>{since.review.commitId.slice(0, 7)}</code>.{' '}
                    {since.files ? (
                      <>
                        <b>
                          {since.commits} {since.commits === 1 ? 'commit' : 'commits'}
                        </b>{' '}
                        since, touching{' '}
                        <b>
                          {since.files.length} of {files.length}
                        </b>{' '}
                        files.
                      </>
                    ) : (
                      'The branch was rewritten since, so every file is shown.'
                    )}
                  </span>
                  {changed && (
                    <Seg2
                      size="sm"
                      ariaLabel="Files to review"
                      value={scope}
                      onChange={chooseScope}
                      options={[
                        { value: 'since', label: `Since my review · ${changed.size}` },
                        { value: 'all', label: `All files · ${files.length}` },
                      ]}
                    />
                  )}
                </div>
              )}
            </QuickReviewPrHeader>
            <div className="qr-tree-divider" {...treeWidth.separatorProps} />
            <div className="qr-files-column">
              <QuickReviewSearchField
                search={search}
                inputRef={searchRef}
                onStep={stepSearch}
                onLeave={endSearch}
              />
              {commitsView && !search.pattern ? (
                <QuickReviewCommitList
                  header={orderSwitch}
                  commits={reviewCommits.commits}
                  currentSha={commitSha}
                  read={commitsRead}
                  onNavigate={goCommit}
                  onToggleRead={toggleCommitRead}
                  onRetry={reviewCommits.retry}
                  filesLeft={progress.left}
                  onMarkFiles={markAllFilesReviewed}
                />
              ) : (
                <QuickReviewNavigation
                  header={orderSwitch}
                  noise={noise}
                  document={doc}
                  groups={walkGroups}
                  currentPath={commitsView ? null : (prFile?.filename ?? null)}
                  onNavigate={go}
                  search={search}
                  onOpenHit={openHit}
                  onToggleReviewed={toggleReviewed}
                  doneWord={own ? 'read' : 'reviewed'}
                  progress={walkProgress}
                  breakCounts={breakCounts}
                  threads={countsByFile(reviewThreads.threads)}
                  changed={changed ?? undefined}
                  unchanged={
                    sinceScoped && since
                      ? {
                          count: files.length - walkFiles.length,
                          reviewedAgo: formatAgo(since.review.submittedAt),
                          onShowAll: () => chooseScope('all'),
                        }
                      : undefined
                  }
                />
              )}
            </div>
            <div className="qr-pane">
              {alert}
              {reattachId && (
                <div className="qr-warning">
                  Choose + beside a line to reattach your draft.
                  <Button variant="ghost" size="sm" onClick={() => setReattachId(null)}>
                    Cancel
                  </Button>
                </div>
              )}
              <div className="qr-pane__head">
                {commitsView ? (
                  <span className="qr-muted qr-pane__count">
                    {commit
                      ? `Commit ${commitIndex + 1} of ${commitList.length}`
                      : reviewCommits.commits?.status === 'error'
                        ? "Commits didn't load."
                        : 'Loading commits…'}
                  </span>
                ) : file && prFile ? (
                  <>
                    <button
                      type="button"
                      className="qr-pane__path"
                      title={`${file.filename} · click to copy`}
                      onClick={() =>
                        void writeText(file.filename)
                          .then(() => setNotice('Copied the file path.'))
                          .catch(() => setNotice('Could not copy file path.'))
                      }
                    >
                      {folder && <span className="qr-pane__dir">{folder}</span>}
                      <b>
                        {folder ? '/' : ''}
                        {file.filename.split('/').pop()}
                      </b>
                    </button>
                    <span className="qr-muted qr-pane__delta">
                      <span className="qr-positive">+{file.additions}</span>{' '}
                      <span className="qr-negative">−{file.deletions}</span>
                    </span>
                    <span className="qr-muted qr-pane__count">
                      {fileIndex + 1} of {walkFiles.length}
                    </span>
                    {fileThreadCounts.total > 0 &&
                      (fileThreadCounts.open > 0 ? (
                        <button
                          type="button"
                          className="qr-pane__threads"
                          data-open="true"
                          title={`${threadSummary}. Next open thread: T, previous: Shift+T`}
                          aria-label={`Threads on this file: ${threadSummary}. Next open thread`}
                          aria-keyshortcuts="T"
                          onClick={() => stepThreads(1)}
                        >
                          <MessageSquare size={12} strokeWidth={2.25} aria-hidden="true" />
                          {fileThreadCounts.open} open
                        </button>
                      ) : (
                        <span
                          className="qr-pane__threads"
                          title={threadSummary}
                          aria-label={`Threads on this file: ${threadSummary}`}
                        >
                          <MessageSquare size={12} strokeWidth={2.25} aria-hidden="true" />
                          {fileThreadCounts.total}
                        </span>
                      ))}
                  </>
                ) : (
                  <span className="qr-muted">
                    {loading ? 'Loading changed files…' : 'No file selected.'}
                  </span>
                )}
                <span className="qr-spacer" />
                {fileViews.length > 1 && (
                  <Seg2
                    size="sm"
                    ariaLabel="File view"
                    value={fileView}
                    onChange={chooseFileView}
                    options={fileViews}
                  />
                )}
                {!richDiffVisible && (
                  <Seg2
                    size="sm"
                    ariaLabel="Diff layout"
                    value={splitDiff ? 'split' : 'unified'}
                    onChange={(value) => chooseSplit(value === 'split')}
                    options={[
                      { value: 'unified', label: 'Unified' },
                      { value: 'split', label: 'Split' },
                    ]}
                  />
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Wrap lines"
                  aria-pressed={wrapLines}
                  aria-keyshortcuts="W"
                  className="qr-wrap-lines"
                  disabled={richDiffVisible}
                  onClick={toggleWrapLines}
                >
                  Wrap
                </Button>
                {prFile && !commitsView && (
                  <label
                    className="qr-pane__check"
                    data-done={reviewed.has(prFile.filename) || undefined}
                  >
                    <input
                      type="checkbox"
                      checked={reviewed.has(prFile.filename)}
                      onChange={() => toggleReviewed(prFile.filename)}
                      disabled={!ready}
                    />
                    {reviewed.has(prFile.filename)
                      ? own
                        ? 'Read'
                        : 'Reviewed'
                      : generatedFile
                        ? 'Generated, skippable'
                        : fileNoise?.mechanical
                          ? `${fileNoise.label}, mark ${own ? 'read' : 'reviewed'}`
                          : own
                            ? 'Mark read'
                            : 'Mark reviewed'}
                  </label>
                )}
              </div>
              {commitsView && commit && <CommitHead commit={commit} files={commitFiles} />}
              {!commitsView && chapter && (
                <ChapterStrip
                  number={chapter.number}
                  total={guide?.chapters.length ?? 0}
                  title={chapter.chapter.title}
                  intent={chapter.chapter.intent}
                  check={chapter.chapter.check}
                  why={chapter.why}
                />
              )}
              {!commitsView && <GuideBreakStrip breaks={fileBreaks} />}
              {!commitsView && sinceFile && since && (
                <div className="qr-interdiff">
                  <GitCommitHorizontal size={14} strokeWidth={2.25} aria-hidden="true" />
                  <span>
                    Showing <code>{since.review.commitId.slice(0, 7)}</code> →{' '}
                    <code>{detail.headSha?.slice(0, 7)}</code>
                    {since.latestMessage && <> · “{since.latestMessage}”</>}
                  </span>
                </div>
              )}
              {renderedVisible && renderKind === 'markdown' && file && (
                <RenderedMarkdownStrip
                  headSha={doc.headSha}
                  newFile={file.status === 'added'}
                  changes={stops?.key === renderKey ? stops.count : 0}
                  at={stops?.key === renderKey ? stops.at : 0}
                  onStep={stepChange}
                />
              )}
              {htmlVisible && prFile && (
                <RenderedHtmlStrip
                  headSha={doc.headSha}
                  earlier={hasEarlierVersion(prFile)}
                  view={htmlView}
                  onView={setHtmlView}
                  fit={htmlFit}
                  onFit={chooseHtmlFit}
                />
              )}
              {renderFailure && (
                <div className="qr-rendered-strip" role="status">
                  {renderFailure}
                </div>
              )}
              {!commitsView && (
                <div ref={threadsStripRef} className="qr-threads-strip">
                  <QuickReviewThreadsElsewhere
                    key={file?.filename}
                    threads={fileThreads.elsewhere}
                    context={threadContext}
                    focusedId={threadFocus?.id ?? null}
                    noLines={richDiffVisible}
                  />
                </div>
              )}
              <div
                className="qr-main"
                ref={mainRef}
                data-quick-review-content
                data-wrap-lines={wrapLines}
                data-rendered={renderedVisible ? (renderKind ?? undefined) : undefined}
              >
                <DiffSearchContext.Provider
                  value={search.inDiffOf(commitsView ? null : (file?.filename ?? null))}
                >
                  {commitsView ? (
                    <CommitDiff
                      repository={{ owner: detail.repoOwner, repo: detail.repoName }}
                      load={reviewCommits.files}
                      commitSha={commit?.sha ?? null}
                      splitDiff={splitDiff}
                      openedFolds={openedFolds}
                      onToggleFold={toggleFold}
                      onRetry={reviewCommits.retry}
                      onCopyPath={(path) =>
                        void writeText(path).catch(() => setNotice('Could not copy file path.'))
                      }
                    />
                  ) : htmlVisible && prFile ? (
                    <RenderedHtml
                      key={renderKey}
                      ref={htmlRef}
                      owner={detail.repoOwner}
                      repo={detail.repoName}
                      file={prFile}
                      baseSha={doc.baseSha}
                      headSha={doc.headSha}
                      view={htmlView}
                      fit={htmlFit}
                      onUnavailable={(reason) =>
                        setUnrenderable((before) => ({ ...before, [renderKey]: reason }))
                      }
                      onLeave={() => focusCurrentFile(walkRef.current)}
                    />
                  ) : (
                    file && (
                      <div key={file.filename} className="qr-diff">
                        <DiffFileSection
                          key={`${file.filename}:${doc.headSha}:${doc.baseSha}:${sinceFile ? 'since' : 'all'}`}
                          file={file}
                          header={false}
                          source={
                            doc.headSha
                              ? {
                                  owner: detail.repoOwner,
                                  repo: detail.repoName,
                                  path: file.filename,
                                  ref: doc.headSha,
                                }
                              : undefined
                          }
                          wholeFile={fileView === 'full'}
                          viewMode={splitDiff && !richDiffVisible ? 'split' : 'unified'}
                          richContent={
                            renderedVisible && renderKind === 'markdown' ? (
                              <RenderedMarkdown
                                key={renderKey}
                                file={{
                                  owner: detail.repoOwner,
                                  repo: detail.repoName,
                                  path: file.filename,
                                  ref: doc.headSha,
                                }}
                                diff={file}
                                newFile={file.status === 'added'}
                                drafts={fileDrafts}
                                renderDraft={commentView}
                                onAddComment={
                                  ready && !sinceFile
                                    ? (line) =>
                                        addComment({
                                          type: 'add',
                                          content: '',
                                          newLineNumber: line,
                                        })
                                    : undefined
                                }
                                onStops={(count) => setStops({ key: renderKey, count, at: 0 })}
                                onUnavailable={(reason) =>
                                  setUnrenderable((before) => ({ ...before, [renderKey]: reason }))
                                }
                              />
                            ) : richDiffVisible ? (
                              <ImageDiff
                                key={`${file.filename}:${doc.headSha}:${doc.baseSha}`}
                                file={file}
                                owner={detail.repoOwner}
                                repo={detail.repoName}
                                baseSha={doc.baseSha}
                                headSha={doc.headSha}
                              />
                            ) : undefined
                          }
                          onCopyPath={(path) =>
                            void writeText(path).catch(() => setNotice('Could not copy file path.'))
                          }
                          onOpenInGitHub={() => void openGitHub()}
                          onAddComment={inlineDrafts && ready ? addComment : undefined}
                          hunkFolds={noiseFolds(
                            file,
                            fileNoise,
                            sinceFile ? 'since' : 'pr',
                            openedFolds,
                            toggleFold,
                            (hunk) =>
                              hunk.lines.some((line) => {
                                const key = lineAnchor(line);
                                return (
                                  !!key &&
                                  (fileThreads.byLine.has(key) ||
                                    (inlineDrafts && commentsByLine.has(key)))
                                );
                              }),
                          )}
                          highlightLine={
                            breakTarget &&
                            !sinceFile &&
                            breakTarget.side === 'new' &&
                            breakTarget.path === file.filename
                              ? breakTarget.line
                              : null
                          }
                          renderLineAttachment={(line) => {
                            const anchor = inlineDrafts ? reviewLineAnchor(line) : null;
                            const drafts = anchor
                              ? commentsByLine.get(`${anchor.side}:${anchor.line}`)
                              : undefined;
                            const marks = breakMarksFor(line);
                            const key = lineAnchor(line);
                            const threads = key ? fileThreads.byLine.get(key) : undefined;
                            if (!marks && !drafts?.length && !threads?.length) return null;
                            return (
                              <>
                                {marks && <GuideBreakMark breaks={marks} />}
                                {threads?.map((thread) => (
                                  <QuickReviewThread
                                    key={thread.id}
                                    thread={thread}
                                    context={threadContext}
                                    variant="diff"
                                    focused={thread.id === threadFocus?.id}
                                  />
                                ))}
                                {drafts?.map(commentView)}
                              </>
                            );
                          }}
                        />
                        {!inlineDrafts && !richDiffVisible && fileDrafts.map(commentView)}
                        {allReviewed ? (
                          <p className="qr-notice qr-notice--done">
                            <CircleCheck size={16} strokeWidth={2.25} aria-hidden="true" />
                            {fileIndex === walkFiles.length - 1
                              ? 'That was the last file.'
                              : own
                                ? 'Every file is read.'
                                : 'Every file is reviewed.'}{' '}
                            <span className="qr-muted">
                              {own
                                ? 'Leave a comment if you like, then press Done.'
                                : 'Add an overall comment and decide below.'}
                            </span>
                          </p>
                        ) : (
                          <p className="qr-notice qr-muted">
                            {renderedVisible && renderKind === 'markdown'
                              ? sinceFile
                                ? 'End of file. Press S for the whole PR to comment on a block.'
                                : 'End of file. Use + beside a changed block to add a draft comment.'
                              : richDiffVisible
                                ? 'Check both image revisions, then mark the file reviewed.'
                                : sinceFile
                                  ? 'End of the changes since your review. Press S for the whole PR to comment on a line.'
                                  : `End of the ${fileView === 'full' ? 'file' : 'diff'}. ${
                                      splitDiff
                                        ? 'Switch to Unified to comment on a line.'
                                        : 'Use + beside a line of the diff to add a draft comment.'
                                    }`}
                          </p>
                        )}
                      </div>
                    )
                  )}
                </DiffSearchContext.Provider>
              </div>
            </div>
            {contextOpen && <div className="qr-side-divider" {...sideWidth.separatorProps} />}
            <QuickReviewContext
              open={contextOpen}
              tab={shownTab}
              tabs={walkTabs}
              onTab={openContext}
              onToggle={toggleContext}
              checks={checks}
              counts={contextCounts}
            >
              {contextContent[shownTab]}
            </QuickReviewContext>
            <QuickReviewDecisionBar
              progress={progress}
              drafts={doc.comments}
              body={doc.body}
              onBodyChange={(body) => update((d) => ({ ...d, body }))}
              bodyRef={endBodyRef}
              notice={endNotice}
              onJump={jumpTo}
              ready={ready}
              approveIssue={approveIssue}
              missingFileReview={ready && missingFileReview}
              merge={mergeOffer}
              unit={commitsView ? 'commit' : 'file'}
              canGoBack={commitsView ? commitIndex > 0 : fileIndex > 0}
              canGoOn={
                commitsView
                  ? commitIndex >= 0 && commitIndex < commitList.length - 1
                  : fileIndex >= 0 && fileIndex < walkFiles.length - 1
              }
              hasFile={commitsView ? !!commit : !!prFile}
              onSkipGenerated={skipGenerated}
              onPrevious={() => (commitsView ? stepCommit(-1) : step(-1))}
              onNext={() => (commitsView ? stepCommit(1) : step(1))}
              onMark={commitsView ? markCommitAndNext : markAndNext}
              onApprove={(merging) => approve(merging)}
              onRequestChanges={() => decide('REQUEST_CHANGES')}
              onComment={() => decide('COMMENT')}
              own={own}
              onDone={finishWalk}
            />
          </section>
        )}
      </div>
      <footer className="qr-footer" data-walking={walking}>
        <Shortcuts keys={shortcuts} />
        <span className="qr-spacer" />
        <span role="status">
          {busy ? 'Submitting review…' : storageWarning || notice || 'Drafts saved on this device.'}
        </span>
      </footer>
    </fieldset>
  );
}
