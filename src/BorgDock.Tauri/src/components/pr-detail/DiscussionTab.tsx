import { CircleCheck, MessageSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { QuickReviewDiscussion } from '@/components/focus/QuickReviewDiscussion';
import { commentTabCount } from '@/components/focus/quick-review-comments';
import { Button } from '@/components/shared/primitives';
import { usePrConversation } from '@/hooks/usePrConversation';
import { usePrReviewThreads } from '@/hooks/usePrReviewThreads';
import { postComment } from '@/services/github/mutations';
import { getClientForRepo } from '@/services/github/singleton';
import { submitPrReview } from '@/services/pr-review';
import type { PrDetailJumpTarget } from '@/stores/pr-detail-jump-store';
import { usePrStore } from '@/stores/pr-store';
import { toastError } from '@/stores/toast-store';
import type { PullRequest } from '@/types';
import { ReviewComposer, type ReviewComposerSubmitPayload } from './ReviewComposer';

interface DiscussionTabProps {
  pr: PullRequest;
  enabled?: boolean;
  openFile?: string | null;
  fileOrder?: string[];
  onCountChange?: (count: number | string) => void;
  onJumpToFile: (target: Omit<PrDetailJumpTarget, 'ts'>) => void;
}

export function DiscussionTab({
  pr,
  enabled = true,
  openFile,
  fileOrder,
  onCountChange,
  onJumpToFile,
}: DiscussionTabProps) {
  const [composing, setComposing] = useState<null | 'comment' | 'review'>(null);
  const [focusedThreadId, setFocusedThreadId] = useState<string | null>(null);
  const conversation = usePrConversation(pr, enabled);
  const threads = usePrReviewThreads(pr, enabled);
  const count = commentTabCount(conversation, threads);
  useEffect(() => {
    if (!conversation.loading && !threads.loading) onCountChange?.(count);
  }, [count, conversation.loading, threads.loading, onCountChange]);

  async function submit(payload: ReviewComposerSubmitPayload) {
    const { repoOwner, repoName, number } = pr;
    try {
      const client = getClientForRepo(repoOwner, repoName);
      if (!client) throw new Error('No GitHub account is connected for this repository.');
      if (payload.kind === 'comment') {
        await postComment(client, repoOwner, repoName, number, payload.body);
        void usePrStore.getState().refreshPr(repoOwner, repoName, number);
      } else {
        const events = {
          approve: 'APPROVE',
          comment: 'COMMENT',
          request: 'REQUEST_CHANGES',
        } as const;
        await submitPrReview(
          client,
          repoOwner,
          repoName,
          number,
          events[payload.decision],
          payload.body || undefined,
        );
      }
      setComposing(null);
      conversation.reload();
    } catch (error) {
      toastError(
        payload.kind === 'comment' ? 'Could not post the comment' : 'Could not submit the review',
        error,
      );
    }
  }

  return (
    <QuickReviewDiscussion
      pr={pr}
      enabled={enabled}
      conversation={conversation}
      threads={threads}
      openFile={openFile}
      fileOrder={fileOrder}
      focusedThreadId={focusedThreadId}
      onOpenFile={(filePath, line = 1) => onJumpToFile({ filePath, line })}
      onOpenThread={(thread) => {
        setFocusedThreadId(thread.id);
        onJumpToFile({
          filePath: thread.filePath,
          line: thread.line || thread.originalLine || 1,
          threadId: thread.id,
        });
      }}
      actions={
        <div className="qr-discussion-actions">
          <Button
            variant="secondary"
            size="sm"
            leading={<MessageSquare size={12} aria-hidden />}
            onClick={() => setComposing('comment')}
          >
            Comment
          </Button>
          <Button
            variant="primary"
            size="sm"
            leading={<CircleCheck size={12} aria-hidden />}
            onClick={() => setComposing('review')}
          >
            Submit review
          </Button>
        </div>
      }
    >
      {composing && (
        <ReviewComposer kind={composing} onSubmit={submit} onCancel={() => setComposing(null)} />
      )}
    </QuickReviewDiscussion>
  );
}
