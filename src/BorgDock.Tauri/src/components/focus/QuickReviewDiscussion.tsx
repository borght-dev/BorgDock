import { openUrl } from '@tauri-apps/plugin-opener';
import {
  ArrowUpDown,
  Bot,
  CirclePlay,
  type LucideIcon,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CommentItem } from '@/components/pr-detail/CommentItem';
import { ContextMenu, Menu } from '@/components/shared/Menu';
import { Button, Chip, IconButton, Seg2, Toggle } from '@/components/shared/primitives';
import { type PrConversation, usePrConversation } from '@/hooks/usePrConversation';
import { type PrReviewThreads, usePrReviewThreads } from '@/hooks/usePrReviewThreads';
import {
  AUTHOR_KIND_LABEL,
  AUTHOR_KINDS,
  type AuthorKind,
  authorKindOf,
  movableKinds,
  moveAccount,
} from '@/services/comment-authors';
import { useSettingsStore } from '@/stores/settings-store';
import type { PullRequest, ReviewThread } from '@/types';
import { fileName, QuickReviewThread, type ThreadContext } from './QuickReviewThread';
import {
  arrangeComments,
  COMMENT_SCOPES,
  COMMENT_SORTS,
  type CommentRow,
  type CommentScope,
  type CommentSort,
} from './quick-review-comments';

import './quick-review.css';

const KINDS_KEY = 'borgdock-quick-review-comment-kinds';
const SORT_KEY = 'borgdock-quick-review-comment-sort';
const SCOPE_KEY = 'borgdock-quick-review-comment-scope';
const RESOLVED_KEY = 'borgdock-quick-review-comment-resolved';

const KIND_ICON: Record<AuthorKind, LucideIcon> = {
  human: User,
  agent: Sparkles,
  bot: Bot,
  actions: CirclePlay,
};
/** On the chip; the tooltip has the full name. */
const CHIP_LABEL: Record<AuthorKind, string> = {
  human: 'Humans',
  agent: 'Agents',
  bot: 'Bots',
  actions: 'Actions',
};
/** Next to a comment's author; a person needs none. */
const AUTHOR_TAG: Record<AuthorKind, string> = {
  human: '',
  agent: 'Agent',
  bot: 'Bot',
  actions: 'Actions',
};

function readKinds(): ReadonlySet<AuthorKind> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KINDS_KEY) ?? '[]');
    if (Array.isArray(saved)) return new Set(AUTHOR_KINDS.filter((kind) => saved.includes(kind)));
  } catch {}
  return new Set();
}

function readSort(): CommentSort {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return COMMENT_SORTS.find((sort) => sort.id === saved)?.id ?? 'newest';
  } catch {
    return 'newest';
  }
}

function readScope(): CommentScope {
  try {
    const saved = localStorage.getItem(SCOPE_KEY);
    return COMMENT_SCOPES.find((scope) => scope.id === saved)?.id ?? 'all';
  } catch {
    return 'all';
  }
}

function readShowResolved(): boolean {
  try {
    return localStorage.getItem(RESOLVED_KEY) === 'true';
  } catch {
    return false;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

interface Props {
  pr: PullRequest;
  enabled: boolean;
  /** PR details keeps its compose buttons and editor above the same feed. */
  actions?: ReactNode;
  children?: ReactNode;
  conversation?: PrConversation;
  /** The PR's review threads; read here when not given. */
  threads?: PrReviewThreads;
  /** Opens a thread's file in the walk, on its line. */
  onOpenThread?: (thread: ReviewThread) => void;
  /** The thread last jumped to, marked in the list. */
  focusedThreadId?: string | null;
  /** The file the walk shows: its comments lead when sorted by file. */
  openFile?: string | null;
  /** The walk's file order, for sorting by file. */
  fileOrder?: readonly string[];
  /** Opens a file of the PR in the walk; inline comments link to theirs. */
  onOpenFile?: (path: string, line?: number) => void;
}

export function QuickReviewDiscussion({
  pr,
  enabled,
  actions,
  children,
  conversation,
  openFile,
  fileOrder,
  onOpenFile,
  threads,
  onOpenThread,
  focusedThreadId = null,
}: Props) {
  const own = usePrConversation(pr, enabled && !conversation);
  const ownThreads = usePrReviewThreads(pr, enabled && !threads);
  const review = threads ?? ownThreads;
  const { items, errors: conversationErrors, loading: conversationLoading } = conversation ?? own;
  // Until the threads are read (or when they fail), inline comments are listed one by one.
  const threadList =
    review.error || (review.loading && review.threads.length === 0) ? null : review.threads;
  const errors = review.error
    ? [...conversationErrors, `Review threads: ${review.error}`]
    : conversationErrors;
  const loading = conversationLoading || (review.loading && review.threads.length === 0);
  const reload = () => {
    (conversation ?? own).reload();
    review.reload();
  };
  const authors = useSettingsStore((s) => s.settings.commentAuthors);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const [kinds, setKinds] = useState(readKinds);
  const [sort, setSort] = useState(readSort);
  const [account, setAccount] = useState<string | null>(null);
  const [scope, setScope] = useState(readScope);
  const [showResolved, setShowResolved] = useState(readShowResolved);
  // The detail pane stays mounted while Quick Review can change its saved filters.
  const wasEnabled = useRef(enabled);
  useEffect(() => {
    if (enabled && !wasEnabled.current) {
      setKinds(readKinds());
      setSort(readSort());
      setScope(readScope());
      setShowResolved(readShowResolved());
      setAccount(null);
    }
    wasEnabled.current = enabled;
  }, [enabled]);

  const [menu, setMenu] = useState<{ at: { x: number; y: number }; login: string } | null>(null);
  const [openError, setOpenError] = useState('');
  const kindOf = (login: string) => authorKindOf(login, authors);
  const view = arrangeComments(
    items,
    { kinds, account, sort, kindOf, openFile, fileOrder, scope, showResolved },
    threadList,
  );
  const sortChoice = COMMENT_SORTS.find((choice) => choice.id === sort)!;
  const prAuthor = pr.authorLogin.toLowerCase();

  function toggleKind(kind: AuthorKind) {
    const next = new Set(kinds);
    if (!next.delete(kind)) next.add(kind);
    setKinds(next);
    setAccount(null);
    remember(KINDS_KEY, JSON.stringify([...next]));
  }

  function chooseSort(next: CommentSort) {
    setSort(next);
    remember(SORT_KEY, next);
  }

  function chooseScope(next: CommentScope) {
    setScope(next);
    remember(SCOPE_KEY, next);
  }

  function chooseShowResolved(next: boolean) {
    setShowResolved(next);
    remember(RESOLVED_KEY, String(next));
  }

  const threadContext: ThreadContext = {
    prAuthor,
    kindOf,
    actions: review,
    onAuthorMenu: (at, login) => {
      if (movableKinds(login).length > 0) setMenu({ at, login });
    },
  };

  function openOnGitHub(url: string | undefined) {
    setOpenError('');
    if (url && /^https?:\/\//i.test(url))
      void openUrl(url).catch(() => setOpenError('Could not open the comment on GitHub.'));
  }

  const menuKind = menu ? kindOf(menu.login) : null;
  const resolvedCount = (threadList ?? []).filter((t) => t.isResolved).length;

  return (
    <section
      className="qr-discussion"
      data-detail={actions ? true : undefined}
      aria-label="PR comments"
    >
      <div className="qr-discussion-toolbar">
        <div className="qr-comment-bar">
          <div className="qr-comment-kinds" role="group" aria-label="Show comments by">
            {AUTHOR_KINDS.map((kind) => {
              const Icon = KIND_ICON[kind];
              return (
                <Chip
                  key={kind}
                  active={kinds.has(kind)}
                  count={view.counts[kind]}
                  title={AUTHOR_KIND_LABEL[kind]}
                  data-kind={kind}
                  onClick={() => toggleKind(kind)}
                >
                  <Icon size={13} strokeWidth={2} aria-hidden />
                  {CHIP_LABEL[kind]}
                </Chip>
              );
            })}
          </div>
          <Menu
            label="Sort comments"
            groups={[
              {
                items: COMMENT_SORTS.map((choice) => ({
                  id: choice.id,
                  label: choice.label,
                  checked: choice.id === sort,
                  onSelect: () => chooseSort(choice.id),
                })),
              },
            ]}
            trigger={(props) => (
              <Button
                {...props}
                variant="secondary"
                size="sm"
                leading={<ArrowUpDown size={13} strokeWidth={2} aria-hidden />}
                aria-label={`Sort: ${sortChoice.label}`}
                title={`Sort: ${sortChoice.label}`}
              >
                {sortChoice.short}
              </Button>
            )}
          />
          <IconButton
            icon={<RefreshCw size={14} strokeWidth={2} aria-hidden />}
            tooltip="Refresh comments"
            aria-label="Refresh comments"
            onClick={reload}
            disabled={loading}
          />
        </div>
        {view.accounts.length > 0 && (
          <div className="qr-comment-accounts" role="group" aria-label="Narrow to one account">
            {view.accounts.map(({ login, count }) => (
              <button
                key={login}
                type="button"
                aria-pressed={account === login}
                onClick={() => setAccount(account === login ? null : login)}
              >
                {login} <span>{count}</span>
              </button>
            ))}
          </div>
        )}
        <div className="qr-comment-scope">
          <Seg2
            size="sm"
            ariaLabel="Show comments on"
            value={scope}
            onChange={chooseScope}
            options={COMMENT_SCOPES.map((choice) => ({
              value: choice.id,
              label: `${choice.label} ${view.scopes[choice.id]}`,
            }))}
          />
          {threadList && (
            <span className="qr-comment-resolved">
              <Toggle
                on={showResolved}
                onChange={chooseShowResolved}
                ariaLabel="Show resolved threads"
              />
              Resolved ({resolvedCount})
            </span>
          )}
          {actions}
        </div>
      </div>
      {children}
      {loading && <p role="status">Loading comments…</p>}
      {errors.length > 0 && (
        <div className="qr-warning" role="alert">
          <p>Some comments could not be loaded. Refresh to try again.</p>
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      {openError && <p role="alert">{openError}</p>}
      {!loading && !errors.length && view.shown === 0 && (
        <div className="qr-muted qr-comment-empty">
          {items.length === 0 && !threadList?.length ? (
            <p>No comments yet.</p>
          ) : kinds.size === 0 ? (
            <p>
              {view.hiddenResolved > 0
                ? 'Only resolved threads here.'
                : scope === 'code'
                  ? 'No comments on code.'
                  : 'No general comments.'}
            </p>
          ) : (
            <>
              <p>
                No comments from{' '}
                {[...kinds].map((kind) => AUTHOR_KIND_LABEL[kind].toLowerCase()).join(' or ')}.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setKinds(new Set());
                  remember(KINDS_KEY, '[]');
                }}
              >
                Show everyone
              </Button>
            </>
          )}
        </div>
      )}
      <div className="qr-discussion-items">
        {view.rows.map((row) =>
          row.type === 'group' ? (
            <h4 key={row.id} className="qr-comment-group">
              {row.title}
              {row.file && <code title={row.file}>{fileName(row.file)}</code>}
              <span>{row.count}</span>
            </h4>
          ) : row.type === 'thread' ? (
            <QuickReviewThread
              key={row.id}
              thread={row.thread}
              context={threadContext}
              variant="card"
              focused={row.thread.id === focusedThreadId}
              onShowInFile={onOpenThread ? () => onOpenThread(row.thread) : undefined}
            />
          ) : (
            <CommentArticle
              key={row.id}
              row={row}
              isPrAuthor={row.item.author.toLowerCase() === prAuthor}
              onOpenFile={onOpenFile}
              onOpenOnGitHub={() => openOnGitHub(row.item.htmlUrl)}
              onMenu={(at) => setMenu({ at, login: row.item.author })}
            />
          ),
        )}
        {view.hiddenResolved > 0 && (
          <div className="qr-comment-hidden">
            <span>
              {view.hiddenResolved} resolved {view.hiddenResolved === 1 ? 'thread' : 'threads'}{' '}
              hidden
            </span>
            <Button variant="ghost" size="sm" onClick={() => chooseShowResolved(true)}>
              Show
            </Button>
          </div>
        )}
      </div>
      {menu && menuKind && (
        <ContextMenu
          at={menu.at}
          label={`Kind of account for ${menu.login}`}
          groups={[
            {
              label: 'Count as',
              items: movableKinds(menu.login).map((kind) => ({
                id: kind,
                label: AUTHOR_KIND_LABEL[kind],
                checked: kind === menuKind,
                onSelect: () =>
                  updateSettings({ commentAuthors: moveAccount(authors, menu.login, kind) }),
              })),
            },
          ]}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  );
}

function CommentArticle({
  row,
  isPrAuthor,
  onOpenFile,
  onOpenOnGitHub,
  onMenu,
}: {
  row: Extract<CommentRow, { type: 'comment' }>;
  isPrAuthor: boolean;
  onOpenFile?: (path: string, line?: number) => void;
  onOpenOnGitHub: () => void;
  onMenu: (at: { x: number; y: number }) => void;
}) {
  const { item, kind } = row;
  const Icon = KIND_ICON[kind];
  const where = item.filePath
    ? `${fileName(item.filePath)}${item.lineNumber ? `:${item.lineNumber}` : ''}`
    : null;
  return (
    <article
      aria-label={`Comment by ${item.author || 'Deleted user'}`}
      data-kind={kind}
      onContextMenu={(e) => {
        if (movableKinds(item.author).length === 0) return;
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <CommentItem item={item} onOpenOnGitHub={onOpenOnGitHub}>
        {kind !== 'human' && (
          <span className="qr-author-kind" data-kind={kind}>
            <Icon size={11} strokeWidth={2.25} aria-hidden />
            {AUTHOR_TAG[kind]}
          </span>
        )}
        {isPrAuthor && <span className="qr-author-own">PR author</span>}
        {where &&
          item.filePath &&
          (onOpenFile ? (
            <button
              type="button"
              className="qr-comment-loc"
              title={item.filePath}
              onClick={() => onOpenFile(item.filePath!, item.lineNumber)}
            >
              {where}
            </button>
          ) : (
            <code title={item.filePath}>{where}</code>
          ))}
      </CommentItem>
    </article>
  );
}
