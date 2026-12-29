import { describe, expect, it } from 'vitest';
import { formatSyncedAgo, type SyncProblem, syncLineOf } from '../sync-line';

const NOW = new Date('2026-09-24T12:00:00Z').getTime();
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000);

describe('formatSyncedAgo', () => {
  it.each([
    [null, 'Not synced yet'],
    [at(2), 'Synced just now'],
    [at(12), 'Synced 12 s ago'],
    [at(59), 'Synced 59 s ago'],
    [at(MINUTE), 'Synced 1 min ago'],
    [at(HOUR - 1), 'Synced 59 min ago'],
    [at(2 * HOUR), 'Synced 2 h ago'],
    [at(47 * HOUR), 'Synced 47 h ago'],
    [at(48 * HOUR), 'Synced 2 d ago'],
    // A poll newer than the clock's last tick.
    [at(-3), 'Synced just now'],
  ])('%s → %s', (time, expected) => {
    expect(formatSyncedAgo(time, NOW)).toBe(expected);
  });
});

describe('syncLineOf', () => {
  const problem = (over: Partial<SyncProblem> = {}): SyncProblem => ({
    repos: [],
    reason: 'No GitHub token',
    lastReadAt: at(13 * HOUR).getTime(),
    ...over,
  });
  const line = (over: Partial<Parameters<typeof syncLineOf>[0]> = {}) =>
    syncLineOf({ isPolling: false, lastPollTime: at(12), problem: null, now: NOW, ...over });

  it('is quiet while the syncs succeed', () => {
    expect(line()).toEqual({ text: 'Synced 12 s ago', reason: null, alert: false });
    expect(line({ isPolling: true })).toEqual({ text: 'Syncing…', reason: null, alert: false });
    expect(line({ lastPollTime: null, isPolling: true }).alert).toBe(false);
  });

  it('gives the age and the reason when nothing could be read', () => {
    expect(line({ problem: problem() })).toEqual({
      text: 'Not synced for 13 h',
      reason: 'No GitHub token',
      alert: true,
    });
    expect(line({ problem: problem({ lastReadAt: null }) }).text).toBe('Not synced yet');
  });

  it('keeps the problem on screen while the next sync runs', () => {
    expect(line({ problem: problem(), isPolling: true }).text).toBe('Not synced for 13 h');
  });

  it('names the repositories it could not read, though the sync itself ended just now', () => {
    const one = problem({ repos: ['storefront'], lastReadAt: at(20 * MINUTE).getTime() });
    expect(line({ problem: one }).text).toBe('storefront not synced for 20 min');
    const two = problem({ repos: ['storefront', 'billing'], lastReadAt: null });
    expect(line({ problem: two }).text).toBe('storefront, billing not synced yet');
  });

  it('warns about an old sync, also when no sync reported a problem', () => {
    expect(line({ lastPollTime: at(5 * MINUTE) }).alert).toBe(false);
    expect(line({ lastPollTime: at(13 * HOUR) })).toEqual({
      text: 'Synced 13 h ago',
      reason: null,
      alert: true,
    });
    expect(line({ lastPollTime: at(13 * HOUR), isPolling: true }).text).toBe(
      'Syncing… last 13 h ago',
    );
  });
});
