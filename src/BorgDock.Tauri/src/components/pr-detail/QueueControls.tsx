import { getCurrentWindow } from '@tauri-apps/api/window';
import { ChevronDown, ChevronUp, ListOrdered, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, type ButtonSize } from '@/components/shared/primitives';
import { useDetailViewKeys } from '@/hooks/useDetailViewKeys';
import { createLogger } from '@/services/logger';
import { showPr } from '@/services/navigation';
import { isQueueable, type QueuedPr, queueKey } from '@/services/review-queue';
import { openPrDetail } from '@/services/windows';
import { placeInQueue, useReviewQueueStore } from '@/stores/review-queue-store';
import type { PullRequestWithChecks } from '@/types';

const log = createLogger('review-queue');
const ICON = { size: 13, strokeWidth: 2.25, 'aria-hidden': true } as const;

/**
 * QueueButton — the PR page's way into the review queue, after Walk through:
 * "Add to queue", or "In your queue 4" for a queued PR, which reads "Take out
 * of queue" under the pointer. `Q` does the same from anywhere on the page.
 */
export function QueueButton({ pr, size = 'md' }: { pr: PullRequestWithChecks; size?: ButtonSize }) {
  const place = useReviewQueueStore(placeInQueue(queueKey(pr.pullRequest)));
  const [hover, setHover] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const toggle = () => useReviewQueueStore.getState().toggle(pr);
  const shown = place > 0 || isQueueable(pr);
  useDetailViewKeys(root, { q: shown ? toggle : () => false });
  if (!shown) return null;
  return (
    <span ref={root} className="contents">
      {place > 0 ? (
        <Button
          variant="secondary"
          size={size}
          className="bd-queue-btn"
          aria-pressed="true"
          aria-keyshortcuts="Q"
          leading={hover ? <X {...ICON} /> : <ListOrdered {...ICON} />}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocus={() => setHover(true)}
          onBlur={() => setHover(false)}
          onClick={toggle}
          data-action-bar-action="queue"
          aria-label={hover ? 'Take out of queue' : `In your review queue, number ${place}`}
        >
          {hover ? (
            'Take out of queue'
          ) : (
            <>
              In your queue <span className="bd-queue-btn__n">· {place}</span>
            </>
          )}
        </Button>
      ) : (
        <Button
          variant="secondary"
          size={size}
          className="bd-queue-btn"
          aria-pressed="false"
          aria-keyshortcuts="Q"
          leading={<Plus {...ICON} />}
          onClick={toggle}
          data-action-bar-action="queue"
        >
          Add to queue
        </Button>
      )}
    </span>
  );
}

async function openQueued(target: QueuedPr, popOut: boolean): Promise<void> {
  const where = { owner: target.owner, repo: target.repo, number: target.number };
  if (!popOut) {
    await showPr(where);
    return;
  }
  // A pop-out's label names its PR: open the next one's window, then close this one.
  try {
    await openPrDetail(where);
    await getCurrentWindow().close();
  } catch (error) {
    log.warn('opening the next queued PR failed', { error: String(error) });
  }
}

/**
 * QueueNavigator — "2 of 4 in your queue" with previous and next, at the top
 * of a queued PR's page (and in the pop-out's title bar). Shift+K and Shift+J
 * step through the queue. Shows only while this PR is in the queue.
 */
export function QueueNavigator({
  pr,
  popOut = false,
}: {
  pr: PullRequestWithChecks;
  popOut?: boolean;
}) {
  const key = queueKey(pr.pullRequest);
  const items = useReviewQueueStore((s) => s.queue.items);
  const index = items.findIndex((item) => item.key === key);
  const root = useRef<HTMLDivElement>(null);
  const step = (delta: number) => {
    const target = index >= 0 ? items[index + delta] : undefined;
    if (!target) return false;
    void openQueued(target, popOut);
  };
  useDetailViewKeys(root, { J: () => step(1), K: () => step(-1) });
  if (index < 0) return null;
  const previous = items[index - 1];
  const next = items[index + 1];
  return (
    <div ref={root} className="bd-queue-nav" role="group" aria-label="Your review queue">
      <b>{index + 1}</b>
      <span className="bd-queue-nav__label">of {items.length} in your queue</span>
      <button
        type="button"
        className="bd-queue-nav__step"
        aria-label="Previous in queue"
        title={previous ? `Previous: #${previous.number} ${previous.title} (Shift+K)` : undefined}
        aria-keyshortcuts="Shift+K"
        disabled={!previous}
        onClick={() => step(-1)}
      >
        <ChevronUp size={14} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="bd-queue-nav__step"
        aria-label="Next in queue"
        title={next ? `Next: #${next.number} ${next.title} (Shift+J)` : undefined}
        aria-keyshortcuts="Shift+J"
        disabled={!next}
        onClick={() => step(1)}
      >
        <ChevronDown size={14} strokeWidth={2.25} aria-hidden="true" />
      </button>
    </div>
  );
}
