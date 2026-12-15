import { ArrowUpRight, Check, CircleAlert, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { Markdown } from '@/components/shared/Markdown';
import { Avatar, Button, Card, Pill, type PillTone } from '@/components/shared/primitives';
import type { ConversationEntry } from '@/hooks/usePrConversation';
import type { ReviewVerdict } from '@/types';
import { formatAgo } from '@/utils/relative-time';

// A wide CI report scrolls independently of the surrounding comment.
export const commentMarkdown: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="qr-comment-table">
      <table {...props} />
    </div>
  ),
};

function VerdictPill({ v }: { v: ReviewVerdict }) {
  const map: Record<ReviewVerdict, { tone: PillTone; icon: ReactNode; label: string }> = {
    approved: {
      tone: 'success',
      icon: <Check size={10} strokeWidth={3} aria-hidden="true" />,
      label: 'approved',
    },
    'changes-requested': {
      tone: 'error',
      icon: <CircleAlert size={10} strokeWidth={3} aria-hidden="true" />,
      label: 'changes requested',
    },
    commented: {
      tone: 'neutral',
      icon: <MessageSquare size={10} strokeWidth={2.25} aria-hidden="true" />,
      label: 'commented',
    },
  };
  const m = map[v];
  return (
    <Pill tone={m.tone} icon={m.icon}>
      {m.label}
    </Pill>
  );
}

export function CommentItem({
  item,
  children,
  onOpenOnGitHub,
}: {
  item: ConversationEntry;
  children: ReactNode;
  onOpenOnGitHub: () => void;
}) {
  const initials =
    item.author
      .replace(/\[bot\]$/, '')
      .slice(0, 2)
      .toUpperCase() || '?';
  return (
    <Card padding="sm" data-discussion-item={item.kind}>
      <div className="qr-row qr-comment-source">
        <Avatar initials={initials} tone="them" size="sm" />
        <b>{item.author || 'Deleted user'}</b>
        {children}
        {item.kind === 'review' && <VerdictPill v={item.verdict} />}
        <time dateTime={item.createdAt}>{formatAgo(item.createdAt)}</time>
        <Button
          variant="ghost"
          size="sm"
          aria-label="View on GitHub"
          title="View on GitHub"
          onClick={onOpenOnGitHub}
        >
          <span>View on GitHub</span>
          <ArrowUpRight size={13} aria-hidden />
        </Button>
      </div>
      {item.body && (
        <div className="markdown-body">
          <Markdown previewImages components={commentMarkdown}>
            {item.body}
          </Markdown>
        </div>
      )}
    </Card>
  );
}
