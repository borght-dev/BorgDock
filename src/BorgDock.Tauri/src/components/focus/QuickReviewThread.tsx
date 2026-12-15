import { openUrl } from '@tauri-apps/plugin-opener';
import {
  Bot,
  Check,
  CirclePlay,
  Clock,
  type LucideIcon,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { commentMarkdown } from '@/components/pr-detail/CommentItem';
import { Markdown } from '@/components/shared/Markdown';
import { Button } from '@/components/shared/primitives';
import type { AuthorKind } from '@/services/comment-authors';
import { type ThreadStatus, threadStatus } from '@/services/review-threads';
import { toastError } from '@/stores/toast-store';
import type { ReviewThread, ReviewThreadComment, ReviewThreadSnippetLine } from '@/types';
import { formatAgo } from '@/utils/relative-time';

/** What the reader can do to a thread; each acts on GitHub right away. */
export interface ThreadActions {
  reply: (threadId: string, body: string) => Promise<void>;
  resolve: (threadId: string) => Promise<void>;
  unresolve: (threadId: string) => Promise<void>;
}

export interface ThreadContext {
  /** The PR's author, tagged on their comments. */
  prAuthor: string;
  kindOf: (login: string) => AuthorKind;
  actions?: ThreadActions;
  /** Right-click on an author: count the account as another kind. */
  onAuthorMenu?: (at: { x: number; y: number }, login: string) => void;
}

const KIND_ICON: Partial<Record<AuthorKind, LucideIcon>> = {
  agent: Sparkles,
  bot: Bot,
  actions: CirclePlay,
};
const KIND_TAG: Partial<Record<AuthorKind, string>> = {
  agent: 'Agent',
  bot: 'Bot',
  actions: 'Actions',
};
const STATUS_LABEL: Record<ThreadStatus, string> = {
  open: 'Open',
  resolved: 'Resolved',
  outdated: 'Outdated',
};
/** A long thread shows its first comment and its last ones, with the rest behind "N more". */
const SHOWN_AT_THE_END = 2;

export function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

/** Where a thread is, as `name.ts:42`. */
export function threadPlace(thread: ReviewThread): string {
  const line = thread.line || thread.originalLine;
  return `${fileName(thread.filePath)}${line ? `:${line}` : ''}`;
}

function initials(login: string): string {
  return (login.replace(/\[bot\]$/, '').slice(0, 2) || '?').toUpperCase();
}

/** A comment's first line as plain text, for a folded thread. */
function gist(body: string): string {
  const text = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`>#[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function openOnGitHub(url: string | undefined) {
  if (url && /^https?:\/\//i.test(url))
    void openUrl(url).catch((err) => toastError('Could not open the comment on GitHub', err));
}

function ThreadComment({
  comment,
  context,
  reply,
}: {
  comment: ReviewThreadComment;
  context: ThreadContext;
  reply: boolean;
}) {
  const kind = context.kindOf(comment.author);
  const Icon = KIND_ICON[kind];
  const own = !!comment.author && comment.author.toLowerCase() === context.prAuthor.toLowerCase();
  return (
    <article
      className="qr-thread-comment"
      data-reply={reply || undefined}
      data-kind={kind}
      aria-label={`Comment by ${comment.author || 'Deleted user'}`}
    >
      <span className="qr-thread-comment__avatar" aria-hidden="true">
        {initials(comment.author)}
      </span>
      <div className="qr-thread-comment__main">
        <div
          className="qr-thread-comment__who"
          onContextMenu={(e) => {
            if (!context.onAuthorMenu || !comment.author) return;
            e.preventDefault();
            context.onAuthorMenu({ x: e.clientX, y: e.clientY }, comment.author);
          }}
        >
          <b>{comment.author || 'Deleted user'}</b>
          {Icon && (
            <span className="qr-author-kind" data-kind={kind}>
              <Icon size={11} strokeWidth={2.25} aria-hidden />
              {KIND_TAG[kind]}
            </span>
          )}
          {own && <span className="qr-author-own">PR author</span>}
          <time dateTime={comment.createdAt}>{formatAgo(comment.createdAt)}</time>
        </div>
        <div className="markdown-body">
          <Markdown previewImages components={commentMarkdown}>
            {comment.bodyHtml ?? comment.body}
          </Markdown>
        </div>
      </div>
    </article>
  );
}

function Snippet({ lines }: { lines: ReviewThreadSnippetLine[] }) {
  if (!lines.some((line) => line.text)) return null;
  // The code it is on: the anchor and the lines above it, never what follows.
  const anchor = lines.findIndex((line) => line.isAnchor);
  const shown = anchor === -1 ? lines : lines.slice(Math.max(0, anchor - 2), anchor + 1);
  return (
    <div className="qr-thread-snippet" aria-hidden="true">
      {shown.map((line, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed slice of the diff that never reorders.
          key={i}
          data-marker={line.marker === '+' ? 'add' : line.marker === '-' ? 'del' : undefined}
          data-anchor={line.isAnchor || undefined}
        >
          <span>{line.lineNumber ?? ''}</span>
          <span>{line.marker === ' ' ? '' : line.marker}</span>
          <code>{line.text}</code>
        </div>
      ))}
    </div>
  );
}

function ReplyBox({
  onSend,
  onCancel,
}: {
  onSend: (body: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      await onSend(body.trim());
      setBody('');
      onCancel();
    } catch (err) {
      toastError('Could not post the reply', err);
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="qr-thread-reply">
      <textarea
        autoFocus
        aria-label="Reply"
        placeholder="Reply… (posts right away)"
        value={body}
        disabled={sending}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="qr-thread-reply__actions">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={sending}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => void send()}
          disabled={!body.trim() || sending}
        >
          {sending ? 'Posting…' : 'Reply'}
        </Button>
      </div>
    </div>
  );
}

function ThreadButtons({
  thread,
  actions,
  onReply,
}: {
  thread: ReviewThread;
  actions?: ThreadActions;
  onReply: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (!actions || busy) return;
    setBusy(true);
    try {
      await (thread.isResolved ? actions.unresolve(thread.id) : actions.resolve(thread.id));
    } catch (err) {
      toastError(
        thread.isResolved ? 'Could not unresolve the thread' : 'Could not resolve the thread',
        err,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {actions && (
        <>
          <Button
            variant="ghost"
            size="sm"
            leading={<MessageSquare size={12} strokeWidth={2.25} aria-hidden />}
            onClick={onReply}
          >
            Reply
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leading={
              thread.isResolved ? undefined : <Check size={12} strokeWidth={2.5} aria-hidden />
            }
            onClick={() => void toggle()}
            disabled={busy}
          >
            {thread.isResolved ? 'Unresolve' : 'Resolve'}
          </Button>
        </>
      )}
      {thread.comments[0]?.url && (
        <Button variant="ghost" size="sm" onClick={() => openOnGitHub(thread.comments[0]?.url)}>
          GitHub
        </Button>
      )}
    </>
  );
}

function Comments({ thread, context }: { thread: ReviewThread; context: ThreadContext }) {
  const [all, setAll] = useState(false);
  const [first, ...rest] = thread.comments;
  if (!first) return null;
  const hidden = all ? 0 : Math.max(0, rest.length - SHOWN_AT_THE_END);
  return (
    <div className="qr-thread__comments">
      <ThreadComment comment={first} context={context} reply={false} />
      {hidden > 0 && (
        <button type="button" className="qr-thread__more" onClick={() => setAll(true)}>
          {hidden} more {hidden === 1 ? 'reply' : 'replies'}
        </button>
      )}
      {rest.slice(hidden).map((comment) => (
        <ThreadComment key={comment.id} comment={comment} context={context} reply />
      ))}
    </div>
  );
}

interface Props {
  thread: ReviewThread;
  context: ThreadContext;
  /** `diff`: under its line in the walk. `card`: on the Comments tab, with its place and code. */
  variant: 'diff' | 'card';
  /** The thread `T` or a click on its place last went to. */
  focused?: boolean;
  /** On the Comments tab: open its file in the walk, on its line. */
  onShowInFile?: () => void;
}

/**
 * A review thread already on the PR. In the diff an open or outdated thread
 * is shown whole and a resolved one folds to a line; on the Comments tab
 * every thread is a card with where it is and the code it is on.
 */
export function QuickReviewThread({ thread, context, variant, focused, onShowInFile }: Props) {
  const status = threadStatus(thread);
  /** Null until the reader folds or unfolds it: then a resolved thread opens only when jumped to. */
  const [unfolded, setUnfolded] = useState<boolean | null>(null);
  const [replying, setReplying] = useState(false);
  const count = thread.comments.length;
  const folded = variant === 'diff' && status === 'resolved' && !(unfolded ?? focused);

  if (folded)
    return (
      <div className="qr-thread-fold" data-thread-id={thread.id}>
        <Check size={13} strokeWidth={2.5} aria-hidden className="qr-thread-fold__check" />
        <span>
          Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy}` : ''} · {count}{' '}
          {count === 1 ? 'comment' : 'comments'}
        </span>
        {thread.comments[0] && (
          <span className="qr-thread-fold__gist" title={gist(thread.comments[0].body)}>
            {thread.comments[0].author}: {gist(thread.comments[0].body)}
          </span>
        )}
        <Button variant="ghost" size="sm" onClick={() => setUnfolded(true)}>
          Show
        </Button>
      </div>
    );

  return (
    <section
      className="qr-thread"
      data-variant={variant}
      data-status={status}
      data-thread-id={thread.id}
      data-focused={focused || undefined}
      aria-label={`${STATUS_LABEL[status]} thread on ${threadPlace(thread)}`}
    >
      {variant === 'diff' ? (
        <header className="qr-thread__head">
          {status === 'outdated' && <Clock size={12} strokeWidth={2.25} aria-hidden />}
          <span className="qr-thread__title">
            {STATUS_LABEL[status]} thread · {count} {count === 1 ? 'comment' : 'comments'}
          </span>
          <span className="qr-spacer" />
          <ThreadButtons
            thread={thread}
            actions={context.actions}
            onReply={() => setReplying(true)}
          />
          {status === 'resolved' && (
            <Button variant="ghost" size="sm" onClick={() => setUnfolded(false)}>
              Hide
            </Button>
          )}
        </header>
      ) : (
        <header className="qr-thread__head">
          <button
            type="button"
            className="qr-comment-loc"
            title={thread.filePath}
            onClick={onShowInFile}
            disabled={!onShowInFile}
          >
            {threadPlace(thread)}
          </button>
          <span className="qr-thread-status" data-status={status}>
            {STATUS_LABEL[status]}
          </span>
          <span className="qr-spacer" />
          {onShowInFile && (
            <Button variant="ghost" size="sm" onClick={onShowInFile}>
              Show in file
            </Button>
          )}
        </header>
      )}
      {(variant === 'card' || status === 'outdated') && <Snippet lines={thread.snippet} />}
      <Comments thread={thread} context={context} />
      {replying && context.actions && (
        <ReplyBox
          onSend={(body) => context.actions!.reply(thread.id, body)}
          onCancel={() => setReplying(false)}
        />
      )}
      {variant === 'card' && !replying && (
        <footer className="qr-thread__foot">
          <ThreadButtons
            thread={thread}
            actions={context.actions}
            onReply={() => setReplying(true)}
          />
        </footer>
      )}
    </section>
  );
}

/**
 * A file's threads the diff on screen has no line for, folded above it:
 * outdated ones, ones on lines this view leaves out, or all of them while
 * the file shows as a page or a picture.
 */
export function QuickReviewThreadsElsewhere({
  threads,
  context,
  focusedId,
  noLines,
}: {
  threads: ReviewThread[];
  context: ThreadContext;
  focusedId: string | null;
  /** The file shows as a page or a picture: none of its threads has a line here. */
  noLines: boolean;
}) {
  /** Null until the reader opens or closes it: then it opens when a thread in it is jumped to. */
  const [open, setOpen] = useState<boolean | null>(null);
  if (threads.length === 0) return null;
  const expanded = open ?? threads.some((t) => t.id === focusedId);
  const outdated = threads.filter((t) => threadStatus(t) === 'outdated').length;
  const others = threads.length - outdated;
  const plural = (n: number) => (n === 1 ? 'thread' : 'threads');
  const label = noLines
    ? `${threads.length} ${plural(threads.length)} on this file; press E for the diff to see them on their lines`
    : [
        outdated && `${outdated} outdated ${plural(outdated)} on code this PR has since changed`,
        others && `${others} ${plural(others)} on lines this view leaves out`,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <div className="qr-threads-elsewhere" data-open={expanded || undefined}>
      <div className="qr-threads-elsewhere__bar">
        <Clock size={13} strokeWidth={2.25} aria-hidden />
        <span>{label}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setOpen(!expanded)}
        >
          {expanded ? 'Hide' : 'Show'}
        </Button>
      </div>
      {expanded && (
        <div className="qr-threads-elsewhere__list">
          {threads.map((thread) => (
            <QuickReviewThread
              key={thread.id}
              thread={thread}
              context={context}
              variant="card"
              focused={thread.id === focusedId}
            />
          ))}
        </div>
      )}
    </div>
  );
}
