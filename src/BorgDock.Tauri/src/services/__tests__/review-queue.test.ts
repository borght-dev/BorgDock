import { describe, expect, it } from 'vitest';
import type { PullRequestWithChecks } from '@/types';
import {
  applyQueueCommand,
  EMPTY_QUEUE,
  keysBetween,
  MAX_LEFT,
  newCommitsSince,
  positionOf,
  queuedOpenPrs,
  queuedPrOf,
  type ReviewQueue,
  reconcileQueue,
  sanitizeQueue,
  verdictOfEvent,
} from '../review-queue';

function pr(
  number: number,
  overrides: Partial<PullRequestWithChecks['pullRequest']> = {},
): PullRequestWithChecks {
  return {
    pullRequest: {
      number,
      title: `PR ${number}`,
      headRef: `feature/${number}`,
      baseRef: 'main',
      authorLogin: 'robin',
      authorAvatarUrl: '',
      state: 'open',
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
      isDraft: false,
      htmlUrl: `https://github.com/acme/shop/pull/${number}`,
      body: '',
      repoOwner: 'acme',
      repoName: 'shop',
      reviewStatus: 'none',
      commentCount: 0,
      labels: [],
      additions: 10,
      deletions: 2,
      changedFiles: 1,
      commitCount: 3,
      requestedReviewers: [],
      ...overrides,
    },
    overallStatus: 'green',
    failedCheckNames: [],
    failedCheckSuiteIds: [],
    pendingCheckNames: [],
    passedCount: 1,
    skippedCount: 0,
    totalCheckCount: 1,
  };
}

const AT = '2026-12-02T09:00:00Z';
const queued = (...numbers: number[]) => numbers.map((n) => queuedPrOf(pr(n), AT));
const withItems = (...numbers: number[]): ReviewQueue =>
  applyQueueCommand(EMPTY_QUEUE, { kind: 'add', prs: queued(...numbers) });
const keys = (queue: ReviewQueue) => queue.items.map((item) => item.number);

describe('applyQueueCommand', () => {
  it('adds at the end and ignores a PR already queued', () => {
    const queue = withItems(1, 2);
    const next = applyQueueCommand(queue, { kind: 'add', prs: queued(2, 3) });
    expect(keys(next)).toEqual([1, 2, 3]);
    expect(applyQueueCommand(next, { kind: 'add', prs: queued(1) })).toBe(next);
  });

  it('takes a PR off Reviewed and Left when it is queued again', () => {
    let queue = withItems(1, 2);
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'approved',
      at: AT,
    });
    expect(queue.reviewed.map((entry) => entry.number)).toEqual([1]);
    queue = applyQueueCommand(queue, { kind: 'add', prs: queued(1) });
    expect(keys(queue)).toEqual([2, 1]);
    expect(queue.reviewed).toEqual([]);
  });

  it('removes one PR', () => {
    const queue = applyQueueCommand(withItems(1, 2, 3), { kind: 'remove', key: 'acme/shop#2' });
    expect(keys(queue)).toEqual([1, 3]);
  });

  it('moves a PR to a place, clamped to the list', () => {
    const queue = withItems(1, 2, 3, 4);
    expect(keys(applyQueueCommand(queue, { kind: 'move', key: 'acme/shop#4', to: 0 }))).toEqual([
      4, 1, 2, 3,
    ]);
    expect(keys(applyQueueCommand(queue, { kind: 'move', key: 'acme/shop#1', to: 2 }))).toEqual([
      2, 3, 1, 4,
    ]);
    expect(keys(applyQueueCommand(queue, { kind: 'move', key: 'acme/shop#1', to: 99 }))).toEqual([
      2, 3, 4, 1,
    ]);
    expect(applyQueueCommand(queue, { kind: 'move', key: 'acme/shop#2', to: 1 })).toBe(queue);
  });

  it('moves a reviewed PR to Reviewed with its verdict, newest first', () => {
    let queue = withItems(1, 2, 3);
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#2',
      verdict: 'changes',
      at: AT,
    });
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'approved',
      at: AT,
    });
    expect(keys(queue)).toEqual([3]);
    expect(queue.reviewed.map((entry) => [entry.number, entry.verdict])).toEqual([
      [1, 'approved'],
      [2, 'changes'],
    ]);
  });

  it('updates the verdict of a PR reviewed again, and ignores a PR never queued', () => {
    let queue = withItems(1);
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'commented',
      at: AT,
    });
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'approved',
      at: AT,
    });
    expect(queue.reviewed.map((entry) => entry.verdict)).toEqual(['approved']);
    expect(
      applyQueueCommand(queue, {
        kind: 'reviewed',
        key: 'acme/shop#9',
        verdict: 'approved',
        at: AT,
      }),
    ).toBe(queue);
  });

  it('Clear empties the queue and its left lines, Clear under Reviewed only Reviewed', () => {
    let queue = withItems(1, 2);
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'approved',
      at: AT,
    });
    const cleared = applyQueueCommand(queue, { kind: 'clear' });
    expect(cleared.items).toEqual([]);
    expect(cleared.reviewed).toHaveLength(1);
    expect(applyQueueCommand(cleared, { kind: 'clearReviewed' }).reviewed).toEqual([]);
  });
});

describe('reconcileQueue', () => {
  it('returns the same queue when nothing changed', () => {
    const queue = withItems(1, 2);
    expect(reconcileQueue(queue, [pr(1), pr(2)], [], AT)).toBe(queue);
  });

  it('keeps a PR that is missing from one poll', () => {
    const queue = withItems(1, 2);
    expect(reconcileQueue(queue, [pr(1)], [], AT)).toBe(queue);
  });

  it('takes out merged and closed PRs with a line each', () => {
    const queue = withItems(1, 2, 3);
    const next = reconcileQueue(
      queue,
      [pr(1)],
      [
        pr(2, { state: 'closed', mergedAt: '2026-12-02T08:00:00Z' }),
        pr(3, { state: 'closed', closedAt: '2026-12-02T08:30:00Z' }),
      ],
      AT,
    );
    expect(keys(next)).toEqual([1]);
    expect(next.left.map((entry) => [entry.number, entry.how])).toEqual([
      [2, 'merged'],
      [3, 'closed'],
    ]);
  });

  it('keeps no more than the last few left lines', () => {
    let queue = withItems(1, 2, 3, 4, 5, 6, 7);
    queue = reconcileQueue(
      queue,
      [],
      [1, 2, 3, 4, 5, 6, 7].map((n) => pr(n, { state: 'closed', mergedAt: AT })),
      AT,
    );
    expect(queue.items).toEqual([]);
    expect(queue.left).toHaveLength(MAX_LEFT);
  });

  it('refreshes the title and size of an open PR', () => {
    const queue = withItems(1);
    const next = reconcileQueue(queue, [pr(1, { title: 'Renamed', additions: 40 })], [], AT);
    expect(next.items[0]).toMatchObject({ title: 'Renamed', additions: 40 });
  });
});

describe('helpers', () => {
  it('positionOf is 1-based and 0 when absent', () => {
    const queue = withItems(5, 6);
    expect(positionOf(queue, 'acme/shop#6')).toBe(2);
    expect(positionOf(queue, 'acme/shop#7')).toBe(0);
  });

  it('counts commits pushed since queued', () => {
    const [item] = queued(1);
    expect(newCommitsSince(item!, pr(1, { commitCount: 5 }))).toBe(2);
    expect(newCommitsSince(item!, pr(1, { commitCount: 1 }))).toBe(0);
    expect(newCommitsSince(item!, undefined)).toBe(0);
  });

  it('keysBetween takes the range in either direction', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(keysBetween(order, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(keysBetween(order, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(keysBetween(order, 'x', 'c')).toEqual(['c']);
  });

  it('queuedOpenPrs keeps the queue order', () => {
    const queue = withItems(3, 1, 2);
    expect(queuedOpenPrs(queue, [pr(1), pr(2), pr(3)]).map((p) => p.pullRequest.number)).toEqual([
      3, 1, 2,
    ]);
  });

  it('names the verdict of a review event', () => {
    expect(verdictOfEvent('APPROVE')).toBe('approved');
    expect(verdictOfEvent('REQUEST_CHANGES')).toBe('changes');
    expect(verdictOfEvent('COMMENT')).toBe('commented');
  });
});

describe('sanitizeQueue', () => {
  it('round-trips a queue', () => {
    let queue = withItems(1, 2);
    queue = applyQueueCommand(queue, {
      kind: 'reviewed',
      key: 'acme/shop#1',
      verdict: 'approved',
      at: AT,
    });
    expect(sanitizeQueue(JSON.parse(JSON.stringify(queue)))).toEqual(queue);
  });

  it('drops malformed entries and duplicates', () => {
    const queue = sanitizeQueue({
      items: [
        { owner: 'acme', repo: 'shop', number: 1, title: 'One' },
        { owner: 'acme', repo: 'shop', number: 1, title: 'Again' },
        { owner: 'acme', number: 2 },
        'nonsense',
      ],
      reviewed: [{ owner: 'acme', repo: 'shop', number: 3, verdict: 'maybe' }],
      left: null,
    });
    expect(keys(queue)).toEqual([1]);
    expect(queue.items[0]?.title).toBe('One');
    expect(queue.reviewed).toEqual([]);
    expect(queue.left).toEqual([]);
  });

  it('reads anything else as an empty queue', () => {
    expect(sanitizeQueue(undefined)).toEqual(EMPTY_QUEUE);
    expect(sanitizeQueue('x')).toEqual(EMPTY_QUEUE);
  });
});
