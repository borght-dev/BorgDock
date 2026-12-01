import { useMemo, useState } from 'react';
import { RailCard } from '@/components/layout/rail-blocks';
import { Button } from '@/components/shared/primitives';
import { SignalPill } from '@/components/shared/SignalPill';
import { openSheet, renewClaim, showGroupPrs } from '@/services/ci-failures/actions';
import { type MineReason, sharedFailuresOnMine } from '@/services/ci-failures/lens';
import { ownerStatusOf } from '@/services/ci-failures/ownership';
import type { CiGroupSummary } from '@/services/ci-failures/types';
import { useCiFailuresStore } from '@/stores/ci-failures-store';
import { useDispatchStore } from '@/stores/dispatch-store';
import { usePrStore } from '@/stores/pr-store';
import { useT3SessionStore } from '@/stores/t3-session-store';
import { parseError } from '@/utils/parse-error';

const WHY: Record<MineReason, string> = {
  unowned: 'Nobody owns it.',
  quiet: 'Its owner has gone quiet.',
  'fix-merged': 'A fix merged; your PR still runs the old code.',
};

function prList(numbers: readonly number[]): string {
  const named = numbers.map((n) => `#${n}`);
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0]!;
}

/**
 * CiFailuresSignal — Focus's pill for shared CI failures on your PRs: groups
 * that fail on the latest commit of one of your open PRs and need you (nobody
 * owns them, the owner went quiet, or a fix merged). Renders nothing when
 * there are none.
 */
export function CiFailuresSignal() {
  const groups = useCiFailuresStore((s) => s.groups);
  const prs = usePrStore((s) => s.pullRequests);
  const username = usePrStore((s) => s.username);
  const threads = useDispatchStore((s) => s.threads);
  const sessions = useT3SessionStore((s) => s.sessions);
  const [error, setError] = useState<string | null>(null);

  const { items, others } = useMemo(() => {
    const now = new Date();
    return sharedFailuresOnMine(
      groups,
      prs,
      username,
      (claim) => ownerStatusOf(claim, { threads, sessions, now }).stale,
    );
  }, [groups, prs, username, threads, sessions]);

  if (items.length === 0) return null;
  const run = (work: () => Promise<unknown>) => {
    setError(null);
    void work().catch((err) => setError(parseError(err).message));
  };
  const showPrs = (group: CiGroupSummary) =>
    run(() =>
      showGroupPrs({
        groupId: group.id,
        title: group.title,
        scope: group.scope,
        prNumbers: group.prNumbers,
      }),
    );
  const label = `${items.length} shared CI ${items.length === 1 ? 'failure' : 'failures'} on your PRs`;

  return (
    <SignalPill
      label={label}
      tone="amber"
      width={460}
      card={(close) => (
        <RailCard
          title={label}
          footer={
            others > 0 ? (
              <span>
                {others} other {others === 1 ? 'group fails' : 'groups fail'} only on other people's
                PRs.
              </span>
            ) : undefined
          }
        >
          {items.map(({ group, prs: mine, reason }) => (
            <section key={group.id} className="bd-ci-signal" aria-label={group.title}>
              <span className="bd-ci-signal__title" title={group.title}>
                {group.title}
              </span>
              <span className="bd-ci-signal__why">
                Fails on the latest commit of your {prList(mine.map((p) => p.pullRequest.number))}.{' '}
                {WHY[reason]}
              </span>
              <span className="bd-machines__actions">
                {reason === 'unowned' && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      close();
                      run(() => openSheet({ kind: 'investigate', groupId: group.id }));
                    }}
                  >
                    Investigate…
                  </Button>
                )}
                {reason === 'quiet' && group.claim && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      run(() => renewClaim(group.claim as NonNullable<CiGroupSummary['claim']>))
                    }
                  >
                    Still on it
                  </Button>
                )}
                {reason === 'fix-merged' && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      close();
                      run(() => openSheet({ kind: 'rerun', groupId: group.id }));
                    }}
                  >
                    Update affected…
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    close();
                    showPrs(group);
                  }}
                >
                  Show the PRs
                </Button>
              </span>
            </section>
          ))}
          {error && <span className="bd-ci-related__error">{error}</span>}
        </RailCard>
      )}
    >
      <b>{items.length}</b> shared CI {items.length === 1 ? 'failure' : 'failures'} on your PRs
    </SignalPill>
  );
}
