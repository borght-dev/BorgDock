import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { createLogger } from '@/services/logger';
import {
  applyQueueCommand,
  type QueueCommand,
  type ReviewQueue,
  reconcileQueue,
  sanitizeQueue,
  sanitizeQueueCommand,
} from '@/services/review-queue';
import { usePrStore } from '@/stores/pr-store';
import { setQueueForward, useReviewQueueStore } from '@/stores/review-queue-store';
import { persistToTauriStore, readFromTauriStore } from '@/utils/tauri-persist';

const log = createLogger('review-queue');

/** `ui-state.json` key holding the queue. */
export const REVIEW_QUEUE_STORE_KEY = 'prReviewQueue';
/** A pop-out's change, sent to the main window. */
export const QUEUE_COMMAND_EVENT = 'review-queue:command';
/** The main window's queue after a change, to every window. */
export const QUEUE_CHANGED_EVENT = 'review-queue:changed';
/** A window that just opened asks for the queue. */
export const QUEUE_HELLO_EVENT = 'review-queue:hello';
const SAVE_DEBOUNCE_MS = 300;

function listenWhileRunning<T>(
  event: string,
  handler: (payload: T | undefined) => void,
  isStopped: () => boolean,
  unlisteners: (() => void)[],
): Promise<void> {
  return listen<T>(event, (e) => {
    if (!isStopped()) handler(e.payload);
  })
    .then((stop) => {
      if (isStopped()) stop();
      else unlisteners.push(stop);
    })
    .catch(() => {});
}

/**
 * The main window owns the queue: it reads it from `ui-state.json`, saves
 * every change, takes PRs out once the poll finds them merged or closed, and
 * sends the queue to the other windows after each change. Changes made before
 * the read finished are replayed on top of what was saved.
 */
export function startReviewQueueOwner(): () => void {
  let stopped = false;
  let restored = false;
  const pending: QueueCommand[] = [];
  const unlisteners: (() => void)[] = [];
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const isStopped = () => stopped;

  setQueueForward((command) => {
    if (!restored) pending.push(command);
  });

  const broadcast = (queue: ReviewQueue) => {
    void emit(QUEUE_CHANGED_EVENT, { queue }).catch(() => {});
  };
  const save = (queue: ReviewQueue) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistToTauriStore('ui-state.json', REVIEW_QUEUE_STORE_KEY, queue).catch((error) =>
        log.warn('saving the review queue failed', { error: String(error) }),
      );
    }, SAVE_DEBOUNCE_MS);
  };

  const unsubscribe = useReviewQueueStore.subscribe((state, previous) => {
    if (!restored || state.queue === previous.queue) return;
    save(state.queue);
    broadcast(state.queue);
  });

  const reconcile = () => {
    if (!restored) return;
    const { pullRequests, closedPullRequests } = usePrStore.getState();
    const store = useReviewQueueStore.getState();
    const next = reconcileQueue(
      store.queue,
      pullRequests,
      closedPullRequests,
      new Date().toISOString(),
    );
    if (next !== store.queue) store.receive(next);
  };
  const unsubscribePrs = usePrStore.subscribe((state, previous) => {
    if (
      state.pullRequests !== previous.pullRequests ||
      state.closedPullRequests !== previous.closedPullRequests
    )
      reconcile();
  });

  void listenWhileRunning<{ command?: unknown }>(
    QUEUE_COMMAND_EVENT,
    (payload) => {
      const command = sanitizeQueueCommand(payload?.command);
      if (command) useReviewQueueStore.getState().run(command);
    },
    isStopped,
    unlisteners,
  );
  void listenWhileRunning(
    QUEUE_HELLO_EVENT,
    () => {
      if (restored) broadcast(useReviewQueueStore.getState().queue);
    },
    isStopped,
    unlisteners,
  );

  const finishRestore = (saved: unknown) => {
    if (stopped) return;
    let queue = sanitizeQueue(saved);
    for (const command of pending) queue = applyQueueCommand(queue, command);
    const changedHere = pending.length > 0;
    pending.length = 0;
    useReviewQueueStore.getState().receive(queue);
    restored = true;
    if (changedHere) save(queue);
    broadcast(queue);
    reconcile();
  };
  readFromTauriStore<unknown>('ui-state.json', REVIEW_QUEUE_STORE_KEY).then(
    finishRestore,
    (error) => {
      log.warn('reading the review queue failed', { error: String(error) });
      finishRestore(undefined);
    },
  );

  return () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(saveTimer);
    if (restored) {
      void persistToTauriStore(
        'ui-state.json',
        REVIEW_QUEUE_STORE_KEY,
        useReviewQueueStore.getState().queue,
      ).catch(() => {});
    }
    unsubscribe();
    unsubscribePrs();
    for (const stop of unlisteners) stop();
    setQueueForward(null);
  };
}

/**
 * Any other window: shows the main window's queue and sends its own changes
 * there. Opening a window asks the main window for the queue.
 */
export function followReviewQueue(): () => void {
  let stopped = false;
  const unlisteners: (() => void)[] = [];
  setQueueForward((command) => {
    void emitTo('main', QUEUE_COMMAND_EVENT, { command }).catch((error) =>
      log.warn('sending a queue change to the main window failed', { error: String(error) }),
    );
  });
  void listenWhileRunning<{ queue?: unknown }>(
    QUEUE_CHANGED_EVENT,
    (payload) => useReviewQueueStore.getState().receive(sanitizeQueue(payload?.queue)),
    () => stopped,
    unlisteners,
  ).then(() => {
    if (!stopped) void emit(QUEUE_HELLO_EVENT).catch(() => {});
  });
  return () => {
    stopped = true;
    for (const stop of unlisteners) stop();
    setQueueForward(null);
  };
}
