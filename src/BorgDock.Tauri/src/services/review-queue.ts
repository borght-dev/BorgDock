import type { PullRequestWithChecks } from '@/types';

/**
 * The review queue: pull requests I picked to review, in my order
 * (design/review-queue). Pure: the store (`stores/review-queue-store.ts`)
 * keeps one `ReviewQueue`, and every change, from any window, is a
 * `QueueCommand` run through `applyQueueCommand`.
 *
 * Each entry keeps enough of its PR to draw a row without the PR list: the
 * pop-out windows have no poll, and a PR can drop out of the open list for a
 * poll or two before it is known to be merged.
 */

/** A pull request waiting in the queue, as it was when queued (refreshed while it stays open). */
export interface QueuedPr {
  /** `owner/repo#number`, the key every PR row uses (`prRowKey`). */
  key: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  author: string;
  additions: number;
  deletions: number;
  /** The PR's commits when it was queued: more later means it moved since. */
  commitsWhenQueued: number;
  queuedAt: string;
}

/** What my review on a queued PR said. */
export type QueueVerdict = 'approved' | 'changes' | 'commented';

/** A queued PR I reviewed: it waits under Reviewed until I clear it. */
export interface ReviewedPr {
  key: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  author: string;
  verdict: QueueVerdict;
  reviewedAt: string;
}

/** A queued PR that was merged or closed before I reviewed it. */
export interface LeftPr {
  key: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  how: 'merged' | 'closed';
  at: string;
}

export interface ReviewQueue {
  /** In my order: Quick Review goes top to bottom. */
  items: QueuedPr[];
  /** Newest first. */
  reviewed: ReviewedPr[];
  /** Newest first. */
  left: LeftPr[];
}

export const EMPTY_QUEUE: ReviewQueue = { items: [], reviewed: [], left: [] };

/** Reviewed entries kept before the oldest go. */
export const MAX_REVIEWED = 50;
/** "Left the queue" lines kept. */
export const MAX_LEFT = 5;

/** Every change to the queue. A pop-out window sends these to the main window, which owns it. */
export type QueueCommand =
  | { kind: 'add'; prs: QueuedPr[] }
  | { kind: 'remove'; key: string }
  | { kind: 'move'; key: string; to: number }
  | { kind: 'reviewed'; key: string; verdict: QueueVerdict; at: string }
  | { kind: 'clear' }
  | { kind: 'clearReviewed' }
  | { kind: 'dismissLeft'; key: string };

type PrRef = { repoOwner: string; repoName: string; number: number };

export function queueKey(pr: PrRef): string {
  return `${pr.repoOwner}/${pr.repoName}#${pr.number}`;
}

/** A PR as the queue keeps it. */
export function queuedPrOf(pr: PullRequestWithChecks, queuedAt: string): QueuedPr {
  const p = pr.pullRequest;
  return {
    key: queueKey(p),
    owner: p.repoOwner,
    repo: p.repoName,
    number: p.number,
    title: p.title,
    author: p.authorLogin,
    additions: p.additions ?? 0,
    deletions: p.deletions ?? 0,
    commitsWhenQueued: p.commitCount ?? 0,
    queuedAt,
  };
}

/** Only an open PR can be queued. */
export function isQueueable(pr: PullRequestWithChecks): boolean {
  const p = pr.pullRequest;
  return p.state === 'open' && !p.mergedAt && !p.closedAt;
}

/** 1-based place in the queue; 0 when the PR is not in it. */
export function positionOf(queue: ReviewQueue, key: string): number {
  return queue.items.findIndex((item) => item.key === key) + 1;
}

export function applyQueueCommand(queue: ReviewQueue, command: QueueCommand): ReviewQueue {
  switch (command.kind) {
    case 'add': {
      const have = new Set(queue.items.map((item) => item.key));
      const added: QueuedPr[] = [];
      for (const pr of command.prs) {
        if (have.has(pr.key)) continue;
        have.add(pr.key);
        added.push(pr);
      }
      if (added.length === 0) return queue;
      const keys = new Set(added.map((pr) => pr.key));
      return {
        items: [...queue.items, ...added],
        reviewed: queue.reviewed.filter((entry) => !keys.has(entry.key)),
        left: queue.left.filter((entry) => !keys.has(entry.key)),
      };
    }
    case 'remove': {
      if (positionOf(queue, command.key) === 0) return queue;
      return { ...queue, items: queue.items.filter((item) => item.key !== command.key) };
    }
    case 'move': {
      const from = queue.items.findIndex((item) => item.key === command.key);
      if (from < 0) return queue;
      const rest = queue.items.filter((item) => item.key !== command.key);
      const to = Math.max(0, Math.min(rest.length, Math.round(command.to)));
      if (to === from) return queue;
      return { ...queue, items: [...rest.slice(0, to), queue.items[from]!, ...rest.slice(to)] };
    }
    case 'reviewed': {
      const item = queue.items.find((entry) => entry.key === command.key);
      const earlier = queue.reviewed.find((entry) => entry.key === command.key);
      const source = item ?? earlier;
      if (!source) return queue;
      const entry: ReviewedPr = {
        key: source.key,
        owner: source.owner,
        repo: source.repo,
        number: source.number,
        title: source.title,
        author: source.author,
        verdict: command.verdict,
        reviewedAt: command.at,
      };
      return {
        ...queue,
        items: queue.items.filter((other) => other.key !== command.key),
        reviewed: [entry, ...queue.reviewed.filter((other) => other.key !== command.key)].slice(
          0,
          MAX_REVIEWED,
        ),
      };
    }
    case 'clear':
      if (queue.items.length === 0 && queue.left.length === 0) return queue;
      return { ...queue, items: [], left: [] };
    case 'clearReviewed':
      if (queue.reviewed.length === 0) return queue;
      return { ...queue, reviewed: [] };
    case 'dismissLeft':
      if (!queue.left.some((entry) => entry.key === command.key)) return queue;
      return { ...queue, left: queue.left.filter((entry) => entry.key !== command.key) };
  }
}

/** The review GitHub got, as the queue names it. */
export function verdictOfEvent(event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT'): QueueVerdict {
  return event === 'APPROVE' ? 'approved' : event === 'REQUEST_CHANGES' ? 'changes' : 'commented';
}

/**
 * The queue after a poll: a queued PR found merged or closed leaves it with
 * a line saying so, and an open one gets its current title and size. Only a
 * positive observation removes anything: a PR missing from one poll stays.
 * Returns `queue` itself when nothing changed.
 */
export function reconcileQueue(
  queue: ReviewQueue,
  open: readonly PullRequestWithChecks[],
  closed: readonly PullRequestWithChecks[],
  now: string,
): ReviewQueue {
  if (queue.items.length === 0) return queue;
  const openByKey = new Map(open.map((pr) => [queueKey(pr.pullRequest), pr]));
  const closedByKey = new Map(closed.map((pr) => [queueKey(pr.pullRequest), pr]));
  let changed = false;
  const items: QueuedPr[] = [];
  const left: LeftPr[] = [];
  for (const item of queue.items) {
    const gone = closedByKey.get(item.key)?.pullRequest;
    if (gone && (gone.mergedAt || gone.closedAt) && !openByKey.has(item.key)) {
      changed = true;
      left.push({
        key: item.key,
        owner: item.owner,
        repo: item.repo,
        number: item.number,
        title: gone.title || item.title,
        how: gone.mergedAt ? 'merged' : 'closed',
        at: gone.mergedAt ?? gone.closedAt ?? now,
      });
      continue;
    }
    const p = openByKey.get(item.key)?.pullRequest;
    if (
      p &&
      (p.title !== item.title ||
        p.authorLogin !== item.author ||
        (p.additions ?? 0) !== item.additions ||
        (p.deletions ?? 0) !== item.deletions)
    ) {
      changed = true;
      items.push({
        ...item,
        title: p.title,
        author: p.authorLogin,
        additions: p.additions ?? 0,
        deletions: p.deletions ?? 0,
      });
      continue;
    }
    items.push(item);
  }
  if (!changed) return queue;
  const leftKeys = new Set(left.map((entry) => entry.key));
  return {
    items,
    reviewed: queue.reviewed,
    left: [...left, ...queue.left.filter((entry) => !leftKeys.has(entry.key))].slice(0, MAX_LEFT),
  };
}

/** Commits pushed since the PR was queued. */
export function newCommitsSince(item: QueuedPr, pr: PullRequestWithChecks | undefined): number {
  if (!pr) return 0;
  return Math.max(0, (pr.pullRequest.commitCount ?? 0) - item.commitsWhenQueued);
}

/** The keys from `from` to `to` in `order`, both included: Shift-click on a circle. */
export function keysBetween(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The queued PRs that are open now, in queue order: what Quick Review goes through. */
export function queuedOpenPrs(
  queue: ReviewQueue,
  prs: readonly PullRequestWithChecks[],
): PullRequestWithChecks[] {
  const byKey = new Map(prs.map((pr) => [queueKey(pr.pullRequest), pr]));
  return queue.items
    .map((item) => byKey.get(item.key))
    .filter((pr): pr is PullRequestWithChecks => pr !== undefined);
}

/** Lines added and removed over the queue. */
export function queueSize(items: readonly QueuedPr[]): { additions: number; deletions: number } {
  return items.reduce(
    (sum, item) => ({
      additions: sum.additions + item.additions,
      deletions: sum.deletions + item.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
}

const str = (value: unknown): value is string => typeof value === 'string';
const num = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function sanitizeQueued(raw: unknown): QueuedPr | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.owner) || !str(r.repo) || !num(r.number)) return null;
  return {
    key: `${r.owner}/${r.repo}#${r.number}`,
    owner: r.owner,
    repo: r.repo,
    number: r.number,
    title: str(r.title) ? r.title : `#${r.number}`,
    author: str(r.author) ? r.author : '',
    additions: num(r.additions) ? r.additions : 0,
    deletions: num(r.deletions) ? r.deletions : 0,
    commitsWhenQueued: num(r.commitsWhenQueued) ? r.commitsWhenQueued : 0,
    queuedAt: str(r.queuedAt) ? r.queuedAt : '',
  };
}

const VERDICTS = new Set<string>(['approved', 'changes', 'commented']);

function sanitizeReviewed(raw: unknown): ReviewedPr | null {
  const base = sanitizeQueued(raw);
  if (!base) return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.verdict) || !VERDICTS.has(r.verdict)) return null;
  return {
    key: base.key,
    owner: base.owner,
    repo: base.repo,
    number: base.number,
    title: base.title,
    author: base.author,
    verdict: r.verdict as QueueVerdict,
    reviewedAt: str(r.reviewedAt) ? r.reviewedAt : '',
  };
}

function sanitizeLeft(raw: unknown): LeftPr | null {
  const base = sanitizeQueued(raw);
  if (!base) return null;
  const r = raw as Record<string, unknown>;
  if (r.how !== 'merged' && r.how !== 'closed') return null;
  return {
    key: base.key,
    owner: base.owner,
    repo: base.repo,
    number: base.number,
    title: base.title,
    how: r.how,
    at: str(r.at) ? r.at : '',
  };
}

function uniqueByKey<T extends { key: string }>(entries: (T | null)[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const entry of entries) {
    if (!entry || seen.has(entry.key)) continue;
    seen.add(entry.key);
    out.push(entry);
  }
  return out;
}

/** A command sent by another window, or null when it is not one. */
export function sanitizeQueueCommand(raw: unknown): QueueCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'add': {
      const prs = sanitizeQueue({ items: r.prs }).items;
      return prs.length > 0 ? { kind: 'add', prs } : null;
    }
    case 'remove':
    case 'dismissLeft':
      return str(r.key) ? { kind: r.kind, key: r.key } : null;
    case 'move':
      return str(r.key) && num(r.to) ? { kind: 'move', key: r.key, to: r.to } : null;
    case 'reviewed':
      return str(r.key) && str(r.verdict) && VERDICTS.has(r.verdict)
        ? {
            kind: 'reviewed',
            key: r.key,
            verdict: r.verdict as QueueVerdict,
            at: str(r.at) ? r.at : '',
          }
        : null;
    case 'clear':
    case 'clearReviewed':
      return { kind: r.kind };
    default:
      return null;
  }
}

/** A queue read from disk or sent by another window; anything malformed is dropped. */
export function sanitizeQueue(raw: unknown): ReviewQueue {
  if (!raw || typeof raw !== 'object') return EMPTY_QUEUE;
  const r = raw as Record<string, unknown>;
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const items = uniqueByKey(list(r.items).map(sanitizeQueued));
  const queued = new Set(items.map((item) => item.key));
  return {
    items,
    reviewed: uniqueByKey(list(r.reviewed).map(sanitizeReviewed))
      .filter((entry) => !queued.has(entry.key))
      .slice(0, MAX_REVIEWED),
    left: uniqueByKey(list(r.left).map(sanitizeLeft))
      .filter((entry) => !queued.has(entry.key))
      .slice(0, MAX_LEFT),
  };
}
