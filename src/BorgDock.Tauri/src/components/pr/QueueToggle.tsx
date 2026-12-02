import clsx from 'clsx';
import { Check, Plus, X } from 'lucide-react';
import type { MouseEvent } from 'react';
import { isQueueable, queueKey } from '@/services/review-queue';
import { usePrStore } from '@/stores/pr-store';
import { placeInQueue, useReviewQueueStore } from '@/stores/review-queue-store';
import type { PullRequestWithChecks } from '@/types';

/** Every PR row and card on screen, in the order drawn. */
const ROWS_ON_SCREEN = '.bd-wb-row[data-pr-key], .bd-prl-card[data-pr-key]';

/** The open PRs drawn from the top of the list down, for Shift-click. */
function rowsOnScreen(): PullRequestWithChecks[] {
  const byKey = new Map(
    usePrStore.getState().pullRequests.map((pr) => [queueKey(pr.pullRequest), pr]),
  );
  const seen = new Set<string>();
  const rows: PullRequestWithChecks[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(ROWS_ON_SCREEN)) {
    const key = el.dataset.prKey;
    const pr = key ? byKey.get(key) : undefined;
    if (!key || !pr || seen.has(key) || el.closest('[inert]')) continue;
    seen.add(key);
    rows.push(pr);
  }
  return rows;
}

/**
 * QueueToggle — the circle at the start of a PR row (design/review-queue):
 * a dashed "+" that shows on hover puts the PR in the review queue; a queued
 * PR shows a quiet grey check there (its row fades, see review-queue.css),
 * and a click takes it out. Shift-click adds every row from the last circle
 * clicked down (or up) to this one. A merged or closed PR has no circle.
 */
export function QueueToggle({ pr, className }: { pr: PullRequestWithChecks; className?: string }) {
  const p = pr.pullRequest;
  const place = useReviewQueueStore(placeInQueue(queueKey(p)));
  if (place === 0 && !isQueueable(pr)) return null;

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const store = useReviewQueueStore.getState();
    if (event.shiftKey) store.addRange(pr, rowsOnScreen());
    else store.toggle(pr);
  };

  return (
    <button
      type="button"
      className={clsx('bd-queue-toggle', className)}
      data-queued={place > 0 ? 'true' : undefined}
      data-place={place > 0 ? String(place) : undefined}
      data-pr-card-action=""
      aria-pressed={place > 0}
      aria-label={
        place > 0
          ? `In your review queue at ${place}. Take #${p.number} out`
          : `Add #${p.number} to the review queue`
      }
      title={
        place > 0
          ? `In your queue at ${place}. Click or press Q to take it out.`
          : 'Add to review queue (Q). Shift-click adds the rows between.'
      }
      onMouseDown={(event) => event.stopPropagation()}
      onClick={onClick}
    >
      {place > 0 ? (
        <>
          <Check className="bd-queue-toggle__in" size={11} strokeWidth={3} aria-hidden="true" />
          <X className="bd-queue-toggle__out" size={11} strokeWidth={2.75} aria-hidden="true" />
        </>
      ) : (
        <Plus size={12} strokeWidth={2.25} aria-hidden="true" />
      )}
    </button>
  );
}
