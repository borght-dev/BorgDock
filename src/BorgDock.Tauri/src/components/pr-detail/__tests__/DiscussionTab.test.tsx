import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePr } from '@/components/focus/__tests__/helpers';
import { postComment } from '@/services/github/mutations';
import { getAllComments, getReviews } from '@/services/github/reviews';
import {
  getReviewThreads,
  resolveReviewThread,
  unresolveReviewThread,
} from '@/services/github/reviewThreads';
import { submitPrReview } from '@/services/pr-review';
import type { ReviewThread } from '@/types';
import { DiscussionTab } from '../DiscussionTab';

const client = vi.hoisted(() => ({}));
vi.mock('@/services/github/singleton', () => ({ getClientForRepo: () => client }));
vi.mock('@/services/github/reviews', () => ({ getAllComments: vi.fn(), getReviews: vi.fn() }));
vi.mock('@/services/github/reviewThreads', () => ({
  getReviewThreads: vi.fn(),
  resolveReviewThread: vi.fn(),
  unresolveReviewThread: vi.fn(),
  replyToReviewThread: vi.fn(),
}));
vi.mock('@/services/github/mutations', () => ({ postComment: vi.fn() }));
vi.mock('@/services/pr-review', () => ({ submitPrReview: vi.fn() }));
vi.mock('@/stores/pr-store', () => ({ usePrStore: { getState: () => ({ refreshPr: vi.fn() }) } }));

const pr = makePr({ authorLogin: 'sg' }).pullRequest;
const baseProps = { pr, onJumpToFile: vi.fn(), onCountChange: vi.fn() };
const comment = {
  id: '1',
  author: 'sg',
  body: 'opening for review',
  severity: 'unknown' as const,
  createdAt: '2026-05-01T00:00:00Z',
  htmlUrl: pr.htmlUrl,
};
function thread(id: number, isResolved = false): ReviewThread {
  return {
    id: `t${id}`,
    filePath: 'src/foo.ts',
    line: 12,
    isResolved,
    snippet: [{ lineNumber: 12, marker: '+', text: 'save();', isAnchor: true }],
    comments: [
      {
        id: `c${id}`,
        databaseId: id,
        author: 'reviewer',
        authorIsBot: false,
        body: isResolved ? 'old comment' : 'rename this',
        createdAt: '2026-05-01T02:00:00Z',
      },
    ],
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(getReviews).mockResolvedValue([
    {
      id: 1,
      state: 'APPROVED',
      body: null,
      submitted_at: '2026-05-01T01:00:00Z',
      user: { login: 'kvb' },
    },
  ]);
  vi.mocked(getAllComments).mockResolvedValue([
    comment,
    { ...comment, filePath: 'src/foo.ts', body: 'rename this' },
  ]);
  vi.mocked(getReviewThreads).mockResolvedValue([thread(1), thread(2, true)]);
});
afterEach(cleanup);

describe('DiscussionTab', () => {
  it('loads rendered pages, counts each thread once and opens the correct file and line', async () => {
    render(<DiscussionTab {...baseProps} />);
    await waitFor(() => expect(baseProps.onCountChange).toHaveBeenCalledWith('1 open'));
    expect(screen.getByText('1 resolved thread hidden')).toBeVisible();
    expect(getAllComments).toHaveBeenCalledWith(
      client,
      pr.repoOwner,
      pr.repoName,
      pr.number,
      expect.objectContaining({ paginate: true, renderedBody: true }),
    );
    expect(screen.getByText('opening for review')).toBeVisible();
    expect(screen.getByText('approved')).toBeVisible();
    expect(screen.getByText('PR author')).toBeVisible();
    expect(screen.getByText('rename this')).toBeVisible();
    expect(screen.getByText('All 3')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'On code 1' }));
    expect(screen.queryByText('opening for review')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show in file' }));
    expect(baseProps.onJumpToFile).toHaveBeenCalledWith({
      filePath: 'src/foo.ts',
      line: 12,
      threadId: 't1',
    });
  });

  it('keeps resolved threads hidden until requested and supports both resolution actions', async () => {
    render(<DiscussionTab {...baseProps} />);
    await screen.findByText('1 resolved thread hidden');
    expect(screen.queryByText('old comment')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Show resolved threads' }));
    expect(screen.getByText('old comment')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Unresolve' }));
    await waitFor(() => expect(unresolveReviewThread).toHaveBeenCalledWith(client, 't2'));
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(resolveReviewThread).toHaveBeenCalledWith(client, 't1'));
  });

  it('refreshes the conversation after posting a comment', async () => {
    render(<DiscussionTab {...baseProps} />);
    await screen.findByText('opening for review');
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Ready now' } });
    vi.mocked(getAllComments).mockResolvedValue([{ ...comment, body: 'Ready now' }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Comment' }).at(-1)!);
    await screen.findByText('Ready now');
    expect(postComment).toHaveBeenCalledWith(
      client,
      pr.repoOwner,
      pr.repoName,
      pr.number,
      'Ready now',
    );
    await waitFor(() => expect(getAllComments).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps review decisions and refreshes the feed after submission', async () => {
    render(<DiscussionTab {...baseProps} />);
    await screen.findByText('opening for review');
    fireEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Add coverage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    await waitFor(() => expect(getReviews).toHaveBeenCalledTimes(2));
    expect(submitPrReview).toHaveBeenCalledWith(
      client,
      pr.repoOwner,
      pr.repoName,
      pr.number,
      'REQUEST_CHANGES',
      'Add coverage',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
