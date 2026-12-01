import type { ConversationEntry } from '@/hooks/usePrConversation';
import { AUTHOR_KINDS, type AuthorKind } from '@/services/comment-authors';

/**
 * What Quick Review's Comments tab lists: the PR's comments filtered by who
 * wrote them and put in the chosen order. Pure.
 */
export type CommentSort = 'newest' | 'oldest' | 'file';

export const COMMENT_SORTS: readonly { id: CommentSort; label: string; short: string }[] = [
  { id: 'newest', label: 'Newest first', short: 'Newest' },
  { id: 'oldest', label: 'Oldest first', short: 'Oldest' },
  { id: 'file', label: 'By file, open file first', short: 'By file' },
];

export type CommentRow =
  | { type: 'group'; id: string; title: string; file: string | null; count: number }
  | { type: 'comment'; id: string; item: ConversationEntry; kind: AuthorKind };

export interface CommentView {
  /** Comments per kind, whatever is selected. */
  counts: Record<AuthorKind, number>;
  /** With one kind selected: its accounts, most comments first. */
  accounts: { login: string; count: number }[];
  rows: CommentRow[];
  shown: number;
}

export interface CommentQuery {
  /** Empty: every kind. */
  kinds: ReadonlySet<AuthorKind>;
  /** One account of the single selected kind, or null. */
  account: string | null;
  sort: CommentSort;
  kindOf: (login: string) => AuthorKind;
  /** The file the walk shows, whose comments lead in file order. */
  openFile?: string | null;
  /** The walk's file order. */
  fileOrder?: readonly string[];
}

function time(item: ConversationEntry): number {
  return Date.parse(item.createdAt) || 0;
}

const newestFirst = (a: ConversationEntry, b: ConversationEntry) => time(b) - time(a);
const oldestFirst = (a: ConversationEntry, b: ConversationEntry) => time(a) - time(b);
const byLine = (a: ConversationEntry, b: ConversationEntry) =>
  (a.lineNumber ?? 0) - (b.lineNumber ?? 0) || oldestFirst(a, b);

function fileRank(file: string, query: CommentQuery): number {
  if (file === query.openFile) return -1;
  const index = query.fileOrder?.indexOf(file) ?? -1;
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function byFile(items: ConversationEntry[], query: CommentQuery, kindOf: Map<string, AuthorKind>) {
  const files = new Map<string, ConversationEntry[]>();
  const general: ConversationEntry[] = [];
  for (const item of items) {
    if (!item.filePath) general.push(item);
    else files.set(item.filePath, [...(files.get(item.filePath) ?? []), item]);
  }
  const order = [...files.keys()].sort(
    (a, b) => fileRank(a, query) - fileRank(b, query) || a.localeCompare(b),
  );
  const rows: CommentRow[] = [];
  const add = (title: string, file: string | null, group: ConversationEntry[]) => {
    rows.push({
      type: 'group',
      id: `group:${file ?? 'general'}`,
      title,
      file,
      count: group.length,
    });
    for (const item of group) rows.push(commentRow(item, kindOf));
  };
  for (const file of order) {
    add(file === query.openFile ? 'This file' : '', file, files.get(file)!.sort(byLine));
  }
  if (general.length) add('General', null, general.sort(newestFirst));
  return rows;
}

function commentRow(item: ConversationEntry, kindOf: Map<string, AuthorKind>): CommentRow {
  return { type: 'comment', id: item.id, item, kind: kindOf.get(item.id)! };
}

export function arrangeComments(
  items: readonly ConversationEntry[],
  query: CommentQuery,
): CommentView {
  const kindOf = new Map(items.map((item) => [item.id, query.kindOf(item.author)]));
  const counts = Object.fromEntries(AUTHOR_KINDS.map((kind) => [kind, 0])) as Record<
    AuthorKind,
    number
  >;
  for (const kind of kindOf.values()) counts[kind]++;

  const [single] = query.kinds.size === 1 ? [...query.kinds] : [];
  const perAccount = new Map<string, number>();
  if (single) {
    for (const item of items) {
      if (kindOf.get(item.id) === single)
        perAccount.set(item.author, (perAccount.get(item.author) ?? 0) + 1);
    }
  }
  const accounts = [...perAccount]
    .map(([login, count]) => ({ login, count }))
    .sort((a, b) => b.count - a.count || a.login.localeCompare(b.login));
  const account = single && perAccount.has(query.account ?? '') ? query.account : null;

  const shown = items.filter(
    (item) =>
      (query.kinds.size === 0 || query.kinds.has(kindOf.get(item.id)!)) &&
      (!account || item.author === account),
  );
  const rows =
    query.sort === 'file'
      ? byFile(shown, query, kindOf)
      : [...shown]
          .sort(query.sort === 'oldest' ? oldestFirst : newestFirst)
          .map((item) => commentRow(item, kindOf));
  return { counts, accounts, rows, shown: shown.length };
}
