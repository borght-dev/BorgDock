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
import { useState } from 'react';
import { CommentItem } from '@/components/pr-detail/CommentItem';
import { ReviewItem } from '@/components/pr-detail/ReviewItem';
import { ContextMenu, Menu } from '@/components/shared/Menu';
import { Button, Chip, IconButton } from '@/components/shared/primitives';
import { type PrConversation, usePrConversation } from '@/hooks/usePrConversation';
import {
  AUTHOR_KIND_LABEL,
  AUTHOR_KINDS,
  type AuthorKind,
  authorKindOf,
  movableKinds,
  moveAccount,
} from '@/services/comment-authors';
import { useSettingsStore } from '@/stores/settings-store';
import type { PullRequest } from '@/types';
import {
  arrangeComments,
  COMMENT_SORTS,
  type CommentRow,
  type CommentSort,
} from './quick-review-comments';

const KINDS_KEY = 'borgdock-quick-review-comment-kinds';
const SORT_KEY = 'borgdock-quick-review-comment-sort';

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

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

interface Props {
  pr: PullRequest;
  enabled: boolean;
  conversation?: PrConversation;
  /** The file the walk shows: its comments lead when sorted by file. */
  openFile?: string | null;
  /** The walk's file order, for sorting by file. */
  fileOrder?: readonly string[];
  /** Opens a file of the PR in the walk; inline comments link to theirs. */
  onOpenFile?: (path: string) => void;
}

export function QuickReviewDiscussion({
  pr,
  enabled,
  conversation,
  openFile,
  fileOrder,
  onOpenFile,
}: Props) {
  const own = usePrConversation(pr, enabled && !conversation);
  const { items, errors, loading, reload } = conversation ?? own;
  const authors = useSettingsStore((s) => s.settings.commentAuthors);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const [kinds, setKinds] = useState(readKinds);
  const [sort, setSort] = useState(readSort);
  const [account, setAccount] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; login: string } | null>(null);
  const [openError, setOpenError] = useState('');
  const kindOf = (login: string) => authorKindOf(login, authors);
  const view = arrangeComments(items, { kinds, account, sort, kindOf, openFile, fileOrder });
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

  function openOnGitHub(url: string | undefined) {
    setOpenError('');
    if (url && /^https?:\/\//i.test(url))
      void openUrl(url).catch(() => setOpenError('Could not open the comment on GitHub.'));
  }

  const menuKind = menu ? kindOf(menu.login) : null;

  return (
    <section className="qr-discussion" aria-label="PR comments">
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
      </div>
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
          {items.length === 0 ? (
            <p>No comments yet.</p>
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
  onOpenFile?: (path: string) => void;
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
      <div className="qr-row qr-muted qr-comment-source">
        {kind !== 'human' && (
          <span className="qr-author-kind" data-kind={kind}>
            <Icon size={11} strokeWidth={2.25} aria-hidden />
            {AUTHOR_TAG[kind]}
          </span>
        )}
        {isPrAuthor && <span className="qr-author-own">PR author</span>}
        {where && item.filePath ? (
          <span>
            Inline on{' '}
            {onOpenFile ? (
              <button
                type="button"
                className="qr-comment-loc"
                title={item.filePath}
                onClick={() => onOpenFile(item.filePath!)}
              >
                {where}
              </button>
            ) : (
              <code title={item.filePath}>{where}</code>
            )}
          </span>
        ) : (
          item.kind === 'review' && <span>Review</span>
        )}
        <span className="qr-spacer" />
        <Button variant="ghost" size="sm" onClick={onOpenOnGitHub}>
          View on GitHub
        </Button>
      </div>
      {/* The kind tag above says Bot; the card's own bot pill would repeat it. */}
      {item.kind === 'review' ? (
        <ReviewItem {...item} authorIsBot={false} previewImages />
      ) : (
        <CommentItem {...item} authorIsBot={false} previewImages />
      )}
    </article>
  );
}
