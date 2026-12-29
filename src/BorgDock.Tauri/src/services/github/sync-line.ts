/** Why the last sync could not read every repository. */
export interface SyncProblem {
  /** The repositories it could not read; empty when it could read none. */
  repos: string[];
  /** In a few words, for the rail and the refresh button. */
  reason: string;
  /** When the one that waits longest was last read (epoch ms, so other windows get it too);
   *  null when never since BorgDock started. */
  lastReadAt: number | null;
}

/** Text for the sync line. `alert` when what is on screen may be out of date. */
export interface SyncLine {
  text: string;
  reason: string | null;
  alert: boolean;
}

/** Older than any healthy sync gets: a hidden window syncs every 4 minutes. */
const OLD_SYNC_MS = 6 * 60_000;

/** "12 s", "4 min", "13 h", "2 d". */
function span(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/** "Synced 12 s ago", "Synced 4 min ago", "Synced 2 h ago". */
export function formatSyncedAgo(lastPollTime: Date | null, now: number): string {
  if (!lastPollTime) return 'Not synced yet';
  const ms = now - lastPollTime.getTime();
  return ms < 5000 ? 'Synced just now' : `Synced ${span(ms)} ago`;
}

/**
 * What the rail says about the sync. A problem stays on screen while the next
 * sync runs: it is over only when a sync has read every repository.
 */
export function syncLineOf(sync: {
  isPolling: boolean;
  lastPollTime: Date | null;
  problem: SyncProblem | null;
  now: number;
}): SyncLine {
  const { isPolling, lastPollTime, problem, now } = sync;
  if (problem) {
    const since = problem.lastReadAt
      ? `synced for ${span(now - problem.lastReadAt)}`
      : 'synced yet';
    const text =
      problem.repos.length > 0 ? `${problem.repos.join(', ')} not ${since}` : `Not ${since}`;
    return { text, reason: problem.reason, alert: true };
  }
  const age = lastPollTime ? now - lastPollTime.getTime() : 0;
  const alert = age >= OLD_SYNC_MS;
  if (!isPolling) return { text: formatSyncedAgo(lastPollTime, now), reason: null, alert };
  return { text: alert ? `Syncing… last ${span(age)} ago` : 'Syncing…', reason: null, alert };
}
