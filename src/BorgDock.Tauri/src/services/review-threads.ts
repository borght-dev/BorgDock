import type { DiffLine, ReviewThread } from '@/types';
import { reviewLineAnchor } from './quick-review';

/**
 * The review threads already on a pull request, as Quick Review shows them:
 * in the walk's diff under their lines and as threads on the Comments tab.
 * Pure.
 */

/** Open: unresolved on code still in the diff. Outdated: unresolved, its code changed since. */
export type ThreadStatus = 'open' | 'resolved' | 'outdated';

export function threadStatus(thread: ReviewThread): ThreadStatus {
  if (thread.isResolved) return 'resolved';
  return thread.isOutdated ? 'outdated' : 'open';
}

/** The key a thread and a diff line share: `RIGHT:42` (head) or `LEFT:39` (base, a removed line). */
export function threadAnchor(thread: ReviewThread): string | null {
  if (thread.isOutdated || !thread.line) return null;
  return `${thread.side ?? 'RIGHT'}:${thread.line}`;
}

/** The same key for a line of the diff; the one Quick Review's drafts use. */
export function lineAnchor(line: DiffLine): string | null {
  const anchor = reviewLineAnchor(line);
  return anchor ? `${anchor.side}:${anchor.line}` : null;
}

/** Every line key a diff shows. */
export function shownAnchors(lines: readonly DiffLine[]): Set<string> {
  const keys = new Set<string>();
  for (const line of lines) {
    const key = lineAnchor(line);
    if (key) keys.add(key);
    // A context line is on both sides: a thread on its old number (LEFT) sits there too.
    if (line.type === 'context' && line.oldLineNumber != null)
      keys.add(`LEFT:${line.oldLineNumber}`);
  }
  return keys;
}

export interface FileThreads {
  /** Threads drawn under their lines, by line key. */
  byLine: Map<string, ReviewThread[]>;
  /** Threads the diff on screen has no line for: outdated, or on a line this view leaves out. */
  elsewhere: ReviewThread[];
}

/**
 * Where a file's threads go. `shown` holds the line keys on screen, or null
 * when no lines are (a rendered page, a picture). `rightOnly` is for the
 * interdiff, whose new side numbers the head like the PR does but whose old
 * side numbers the reviewed commit.
 */
export function placeThreads(
  threads: readonly ReviewThread[],
  shown: ReadonlySet<string> | null,
  rightOnly = false,
): FileThreads {
  const byLine = new Map<string, ReviewThread[]>();
  const elsewhere: ReviewThread[] = [];
  for (const thread of byPosition(threads)) {
    const key = threadAnchor(thread);
    const placeable = key && shown?.has(key) && !(rightOnly && key.startsWith('LEFT:'));
    if (!placeable || !key) {
      elsewhere.push(thread);
      continue;
    }
    byLine.set(key, [...(byLine.get(key) ?? []), thread]);
  }
  return { byLine, elsewhere };
}

export interface ThreadCounts {
  open: number;
  resolved: number;
  outdated: number;
  total: number;
}

export function countThreads(threads: readonly ReviewThread[]): ThreadCounts {
  const counts: ThreadCounts = { open: 0, resolved: 0, outdated: 0, total: threads.length };
  for (const thread of threads) counts[threadStatus(thread)]++;
  return counts;
}

/** Each file's thread counts, for the walk's tree. */
export function countsByFile(threads: readonly ReviewThread[]): Map<string, ThreadCounts> {
  const byFile = new Map<string, ReviewThread[]>();
  for (const thread of threads)
    byFile.set(thread.filePath, [...(byFile.get(thread.filePath) ?? []), thread]);
  return new Map([...byFile].map(([path, list]) => [path, countThreads(list)]));
}

function lineOf(thread: ReviewThread): number {
  return thread.line || thread.originalLine || 0;
}

function startedAt(thread: ReviewThread): number {
  return Date.parse(thread.comments[0]?.createdAt ?? '') || 0;
}

/** A file's threads top to bottom; on one line, the oldest first. */
export function byPosition(threads: readonly ReviewThread[]): ReviewThread[] {
  return [...threads].sort((a, b) => lineOf(a) - lineOf(b) || startedAt(a) - startedAt(b));
}

/** The time a thread last moved: its newest comment. */
export function lastActivity(thread: ReviewThread): number {
  return Math.max(0, ...thread.comments.map((c) => Date.parse(c.createdAt) || 0));
}

export function firstActivity(thread: ReviewThread): number {
  return startedAt(thread);
}

/**
 * The open threads in the order `T` walks them: files in `fileOrder` (the
 * walk's), then any other file, each top to bottom.
 */
export function openThreadOrder(
  threads: readonly ReviewThread[],
  fileOrder: readonly string[],
): ReviewThread[] {
  const rank = new Map(fileOrder.map((path, i) => [path, i]));
  const open = threads.filter((t) => threadStatus(t) === 'open');
  const files = [...new Set(open.map((t) => t.filePath))].sort(
    (a, b) =>
      (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER) ||
      a.localeCompare(b),
  );
  return files.flatMap((path) => byPosition(open.filter((t) => t.filePath === path)));
}

/**
 * The open thread `delta` steps from where the reader is: from the thread
 * last jumped to, or else from the top of the file on screen. Null at
 * either end.
 */
export function stepThread(
  order: readonly ReviewThread[],
  from: { threadId: string | null; path: string | null; fileOrder: readonly string[] },
  delta: 1 | -1,
): ReviewThread | null {
  if (order.length === 0) return null;
  const at = from.threadId ? order.findIndex((t) => t.id === from.threadId) : -1;
  if (at !== -1) return order[at + delta] ?? null;
  // No thread yet: the first one in or after this file going on, the last one before it going back.
  const rank = (path: string) => {
    const i = from.fileOrder.indexOf(path);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const here = from.path ? rank(from.path) : -1;
  if (delta === 1) return order.find((t) => rank(t.filePath) >= here) ?? null;
  return [...order].reverse().find((t) => rank(t.filePath) < here) ?? null;
}
