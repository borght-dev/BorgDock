import type { ConversationEntry, PrConversation } from '@/hooks/usePrConversation';
import type { PrReviewThreads } from '@/hooks/usePrReviewThreads';
import { AUTHOR_KINDS, type AuthorKind } from '@/services/comment-authors';
import { countThreads, firstActivity, lastActivity, threadStatus } from '@/services/review-threads';
import type { ReviewThread } from '@/types';

export function commentTabCount(conversation: PrConversation, review: PrReviewThreads) {
  const counts = countThreads(review.threads);
  if (counts.open > 0) return `${counts.open} open`;
  if (review.error || review.loading) return conversation.items.length;
  return conversation.items.filter((item) => !item.filePath).length + counts.total;
}

/**
 * What Quick Review's Comments tab lists: the PR's reviews, comments and
 * review threads, filtered by who wrote them, where they are and whether a
 * thread is resolved, in the chosen order. Pure.
 */
export type CommentSort = 'newest' | 'oldest' | 'file';
/** On code: review threads (inline comments). General: reviews and PR comments. */
export type CommentScope = 'all' | 'code' | 'general';

export const COMMENT_SORTS: readonly { id: CommentSort; label: string; short: string }[] = [
  { id: 'newest', label: 'Newest first', short: 'Newest' },
  { id: 'oldest', label: 'Oldest first', short: 'Oldest' },
  { id: 'file', label: 'By file, open file first', short: 'By file' },
];

export const COMMENT_SCOPES: readonly { id: CommentScope; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'code', label: 'On code' },
  { id: 'general', label: 'General' },
];

export type CommentRow =
  | { type: 'group'; id: string; title: string; file: string | null; count: number }
  | { type: 'comment'; id: string; item: ConversationEntry; kind: AuthorKind }
  | { type: 'thread'; id: string; thread: ReviewThread; kind: AuthorKind };

export interface CommentView {
  /** Entries per kind, within the chosen scope. */
  counts: Record<AuthorKind, number>;
  /** Entries per scope, for the chosen kinds. */
  scopes: Record<CommentScope, number>;
  /** With one kind selected: its accounts, most entries first. */
  accounts: { login: string; count: number }[];
  rows: CommentRow[];
  shown: number;
  /** Resolved threads the Resolved switch keeps out of `rows`. */
  hiddenResolved: number;
}

export interface CommentQuery {
  /** Empty: every kind. */
  kinds: ReadonlySet<AuthorKind>;
  /** One account of the single selected kind, or null. */
  account: string | null;
  sort: CommentSort;
  kindOf: (login: string) => AuthorKind;
  /** Default `all`. */
  scope?: CommentScope;
  /** Resolved threads are listed only with this on. */
  showResolved?: boolean;
  /** The file the walk shows, whose comments lead in file order. */
  openFile?: string | null;
  /** The walk's file order. */
  fileOrder?: readonly string[];
}

/** One thing the tab lists: a review or PR comment, or a thread (counted once, by who started it). */
interface Entry {
  id: string;
  author: string;
  kind: AuthorKind;
  scope: Exclude<CommentScope, 'all'>;
  file: string | null;
  line: number;
  first: number;
  last: number;
  resolved: boolean;
  row: CommentRow;
}

function time(iso: string): number {
  return Date.parse(iso) || 0;
}

function entriesOf(
  items: readonly ConversationEntry[],
  threads: readonly ReviewThread[] | null,
  kindOf: (login: string) => AuthorKind,
): Entry[] {
  const entries: Entry[] = [];
  // An inline comment is listed in its thread; one no thread holds (a page not read) stays on its own.
  const threaded = new Set(
    (threads ?? []).flatMap((t) => t.comments.map((c) => `comment-inline-${c.databaseId}`)),
  );
  for (const item of items) {
    if (threaded.has(item.id)) continue;
    const kind = kindOf(item.author);
    entries.push({
      id: item.id,
      author: item.author,
      kind,
      scope: item.filePath ? 'code' : 'general',
      file: item.filePath ?? null,
      line: item.lineNumber ?? 0,
      first: time(item.createdAt),
      last: time(item.createdAt),
      resolved: false,
      row: { type: 'comment', id: item.id, item, kind },
    });
  }
  for (const thread of threads ?? []) {
    const author = thread.comments[0]?.author ?? '';
    const kind = kindOf(author);
    const id = `thread-${thread.id}`;
    entries.push({
      id,
      author,
      kind,
      scope: 'code',
      file: thread.filePath,
      line: thread.line || thread.originalLine || 0,
      first: firstActivity(thread),
      last: lastActivity(thread),
      resolved: threadStatus(thread) === 'resolved',
      row: { type: 'thread', id, thread, kind },
    });
  }
  return entries;
}

function fileRank(file: string, query: CommentQuery): number {
  if (file === query.openFile) return -1;
  const index = query.fileOrder?.indexOf(file) ?? -1;
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

const newestFirst = (a: Entry, b: Entry) => b.last - a.last;
const oldestFirst = (a: Entry, b: Entry) => a.first - b.first;
const byLine = (a: Entry, b: Entry) => a.line - b.line || oldestFirst(a, b);

function byFile(entries: Entry[], query: CommentQuery): CommentRow[] {
  const files = new Map<string, Entry[]>();
  const general: Entry[] = [];
  for (const entry of entries) {
    if (!entry.file) general.push(entry);
    else files.set(entry.file, [...(files.get(entry.file) ?? []), entry]);
  }
  const order = [...files.keys()].sort(
    (a, b) => fileRank(a, query) - fileRank(b, query) || a.localeCompare(b),
  );
  const rows: CommentRow[] = [];
  const add = (title: string, file: string | null, group: Entry[]) => {
    rows.push({
      type: 'group',
      id: `group:${file ?? 'general'}`,
      title,
      file,
      count: group.length,
    });
    for (const entry of group) rows.push(entry.row);
  };
  for (const file of order) {
    add(file === query.openFile ? 'This file' : '', file, files.get(file)!.sort(byLine));
  }
  if (general.length) add('General', null, general.sort(newestFirst));
  return rows;
}

export function arrangeComments(
  items: readonly ConversationEntry[],
  query: CommentQuery,
  /** The PR's review threads; null while they are not loaded, when inline comments are listed one by one. */
  threads: readonly ReviewThread[] | null = null,
): CommentView {
  const scope = query.scope ?? 'all';
  const entries = entriesOf(items, threads, query.kindOf);
  const [single] = query.kinds.size === 1 ? [...query.kinds] : [];

  const inScope = (e: Entry) => scope === 'all' || e.scope === scope;
  const visible = (e: Entry) => !e.resolved || !!query.showResolved;
  const ofKind = (e: Entry) => query.kinds.size === 0 || query.kinds.has(e.kind);

  const counts = Object.fromEntries(AUTHOR_KINDS.map((kind) => [kind, 0])) as Record<
    AuthorKind,
    number
  >;
  for (const entry of entries) if (inScope(entry) && visible(entry)) counts[entry.kind]++;

  const perAccount = new Map<string, number>();
  if (single) {
    for (const entry of entries) {
      if (entry.kind === single && inScope(entry) && visible(entry))
        perAccount.set(entry.author, (perAccount.get(entry.author) ?? 0) + 1);
    }
  }
  const accounts = [...perAccount]
    .map(([login, count]) => ({ login, count }))
    .sort((a, b) => b.count - a.count || a.login.localeCompare(b.login));
  const account = single && perAccount.has(query.account ?? '') ? query.account : null;
  const ofAccount = (e: Entry) => !account || e.author === account;

  const scopes: Record<CommentScope, number> = { all: 0, code: 0, general: 0 };
  for (const entry of entries) {
    if (!visible(entry) || !ofKind(entry) || !ofAccount(entry)) continue;
    scopes.all++;
    scopes[entry.scope]++;
  }

  const chosen = entries.filter((e) => inScope(e) && ofKind(e) && ofAccount(e));
  const shown = chosen.filter(visible);
  const rows =
    query.sort === 'file'
      ? byFile(shown, query)
      : [...shown].sort(query.sort === 'oldest' ? oldestFirst : newestFirst).map((e) => e.row);
  return {
    counts,
    scopes,
    accounts,
    rows,
    shown: shown.length,
    hiddenResolved: chosen.length - shown.length,
  };
}
