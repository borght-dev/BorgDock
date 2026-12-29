import { useNow } from '@/hooks/useNow';
import { type SyncLine, syncLineOf } from '@/services/github/sync-line';
import { usePrStore } from '@/stores/pr-store';

/** How often "Synced … ago" is worked out again. */
const SYNC_TICK_MS = 10_000;

/** How old the pull requests on screen are, and what keeps them from being newer. */
export function useSyncLine(): SyncLine {
  const lastPollTime = usePrStore((s) => s.lastPollTime);
  const isPolling = usePrStore((s) => s.isPolling);
  const problem = usePrStore((s) => s.syncProblem);
  const now = useNow(SYNC_TICK_MS);
  return syncLineOf({ isPolling, lastPollTime, problem, now });
}
