import { create } from 'zustand';
import {
  applyQueueCommand,
  EMPTY_QUEUE,
  isQueueable,
  keysBetween,
  type QueueCommand,
  type QueueVerdict,
  queuedOpenPrs,
  queuedPrOf,
  queueKey,
  type ReviewQueue,
} from '@/services/review-queue';
import { usePrStore } from '@/stores/pr-store';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import type { PullRequestWithChecks } from '@/types';

/**
 * The review queue on screen in this window. Every change is a
 * `QueueCommand`: applied here at once, then handed to `forward`, which the
 * window's runtime sets (`runtime/review-queue-sync.ts`). The main window owns
 * the queue (saves it, takes merged PRs out, tells the others); a pop-out
 * sends its commands there and shows what comes back.
 */
interface ReviewQueueState {
  queue: ReviewQueue;
  /** The queue came from its owner (read from disk, or heard from the main window). */
  loaded: boolean;
  /** Where Shift-click on a circle starts its range: the last circle clicked. */
  anchorKey: string | null;
  run: (command: QueueCommand) => void;
  /** Adds the PR, or takes it out when it is queued. */
  toggle: (pr: PullRequestWithChecks) => void;
  /** Shift-click: adds every open row from the anchor to `pr`, in the order on screen. */
  addRange: (pr: PullRequestWithChecks, rows: readonly PullRequestWithChecks[]) => void;
  add: (prs: readonly PullRequestWithChecks[]) => void;
  remove: (key: string) => void;
  move: (key: string, to: number) => void;
  markReviewed: (owner: string, repo: string, number: number, verdict: QueueVerdict) => void;
  clear: () => void;
  clearReviewed: () => void;
  dismissLeft: (key: string) => void;
  /** The owner's queue, replacing this window's. */
  receive: (queue: ReviewQueue) => void;
}

type Forward = (command: QueueCommand) => void;
let forward: Forward | null = null;

/** Set by the window's runtime; `null` keeps commands in this window. */
export function setQueueForward(next: Forward | null): void {
  forward = next;
}

export const useReviewQueueStore = create<ReviewQueueState>()((set, get) => ({
  queue: EMPTY_QUEUE,
  loaded: false,
  anchorKey: null,

  run: (command) => {
    const queue = get().queue;
    const next = applyQueueCommand(queue, command);
    if (next !== queue) set({ queue: next });
    forward?.(command);
  },

  toggle: (pr) => {
    const key = queueKey(pr.pullRequest);
    set({ anchorKey: key });
    if (get().queue.items.some((item) => item.key === key)) get().run({ kind: 'remove', key });
    else if (isQueueable(pr)) get().add([pr]);
  },

  addRange: (pr, rows) => {
    const to = queueKey(pr.pullRequest);
    const from = get().anchorKey;
    set({ anchorKey: to });
    const byKey = new Map(rows.map((row) => [queueKey(row.pullRequest), row]));
    const range = from ? keysBetween([...byKey.keys()], from, to) : [to];
    get().add(
      range
        .map((key) => byKey.get(key) ?? (key === to ? pr : undefined))
        .filter((row): row is PullRequestWithChecks => row !== undefined),
    );
  },

  add: (prs) => {
    const now = new Date().toISOString();
    const open = prs.filter(isQueueable).map((pr) => queuedPrOf(pr, now));
    if (open.length > 0) get().run({ kind: 'add', prs: open });
  },

  remove: (key) => get().run({ kind: 'remove', key }),
  move: (key, to) => get().run({ kind: 'move', key, to }),
  markReviewed: (owner, repo, number, verdict) =>
    get().run({
      kind: 'reviewed',
      key: `${owner}/${repo}#${number}`,
      verdict,
      at: new Date().toISOString(),
    }),
  clear: () => get().run({ kind: 'clear' }),
  clearReviewed: () => get().run({ kind: 'clearReviewed' }),
  dismissLeft: (key) => get().run({ kind: 'dismissLeft', key }),

  receive: (queue) => set({ queue, loaded: true }),
}));

/** Whether the PR is in the queue (a selector: `useReviewQueueStore(isQueued(key))`). */
export const isQueued =
  (key: string) =>
  (state: ReviewQueueState): boolean =>
    state.queue.items.some((item) => item.key === key);

/** The PR's 1-based place in the queue, 0 when not queued. */
export const placeInQueue =
  (key: string) =>
  (state: ReviewQueueState): number =>
    state.queue.items.findIndex((item) => item.key === key) + 1;

/** Quick Review over the queue's open PRs, top to bottom. Returns how many it opened. */
export function startQueueReview(): number {
  const prs = queuedOpenPrs(
    useReviewQueueStore.getState().queue,
    usePrStore.getState().pullRequests,
  );
  useQuickReviewStore.getState().startQueue(prs);
  return prs.length;
}
