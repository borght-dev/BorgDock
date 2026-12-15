import { openUrl } from '@tauri-apps/plugin-opener';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAllComments, getReviews } from '@/services/github/reviews';
import {
  getReviewThreads,
  replyToReviewThread,
  resolveReviewThread,
} from '@/services/github/reviewThreads';
import { useSettingsStore } from '@/stores/settings-store';
import type { ReviewThread } from '@/types';
import { QuickReviewDiscussion } from '../QuickReviewDiscussion';
import { makePr } from './helpers';

vi.mock('@/services/github/reviews', () => ({ getAllComments: vi.fn(), getReviews: vi.fn() }));
vi.mock('@/services/github/reviewThreads', () => ({
  getReviewThreads: vi.fn(),
  replyToReviewThread: vi.fn(),
  resolveReviewThread: vi.fn(),
  unresolveReviewThread: vi.fn(),
}));
const client = vi.hoisted(() => ({ account: 'reviewer' }));
vi.mock('@/services/github/singleton', () => ({ getClientForRepo: () => client }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));
const pr = makePr({
  authorLogin: 'Author',
  htmlUrl: 'https://github.com/owner/repo/pull/42',
}).pullRequest;
const proof = 'https://github.com/user-attachments/assets/proof';
const comments = [
  {
    id: '1',
    author: 'author',
    body: `## Browser proof\n\n![Passing screenshot](${proof})`,
    createdAt: '2026-09-09T10:00:00Z',
    htmlUrl: `${pr.htmlUrl}#issuecomment-1`,
    severity: 'unknown' as const,
  },
  {
    id: '1',
    author: 'coderabbitai[bot]',
    body: 'Please handle errors.',
    filePath: 'src/order.ts',
    lineNumber: 10,
    createdAt: '2026-09-09T11:00:00Z',
    htmlUrl: `${pr.htmlUrl}#discussion_r1`,
    severity: 'unknown' as const,
  },
  {
    id: '2',
    author: 'github-actions[bot]',
    body: 'E2E Test Results: all passed.',
    createdAt: '2026-09-09T09:00:00Z',
    htmlUrl: `${pr.htmlUrl}#issuecomment-2`,
    severity: 'unknown' as const,
  },
];
const updateSettings = vi.fn();
const initialSettings = useSettingsStore.getState().settings;

function names() {
  return screen.getAllByRole('article').map((item) => item.getAttribute('aria-label'));
}

function chip(name: string) {
  return screen.getByRole('button', { name: new RegExp(`^${name}\\s*\\d`) });
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  useSettingsStore.setState({
    settings: { ...initialSettings, commentAuthors: { agents: ['Author'], bots: [] } },
    updateSettings,
  });
  vi.mocked(getAllComments).mockResolvedValue(comments);
  vi.mocked(getReviews).mockResolvedValue([
    {
      id: 1,
      state: 'APPROVED',
      body: 'Review proof',
      submitted_at: '2026-09-09T12:00:00Z',
      user: { login: 'reviewer' },
    },
  ]);
  vi.mocked(openUrl).mockResolvedValue(undefined);
  vi.mocked(getReviewThreads).mockResolvedValue([]);
  vi.mocked(replyToReviewThread).mockResolvedValue(undefined);
  vi.mocked(resolveReviewThread).mockResolvedValue(undefined);
});
afterEach(cleanup);

/** The thread GitHub keeps for the inline comment (REST id 1), with the author's reply. */
function orderThread(change: Partial<ReviewThread> = {}): ReviewThread {
  return {
    id: 'PRRT_order',
    filePath: 'src/order.ts',
    line: 10,
    side: 'RIGHT',
    isResolved: false,
    snippet: [{ lineNumber: 10, marker: '+', text: 'save(order);', isAnchor: true }],
    comments: [
      {
        id: 'PRRC_1',
        databaseId: 1,
        author: 'coderabbitai[bot]',
        authorIsBot: true,
        body: 'Please handle errors.',
        createdAt: '2026-09-09T11:00:00Z',
      },
      {
        id: 'PRRC_9',
        databaseId: 9,
        author: 'author',
        authorIsBot: false,
        body: 'Handled in the next commit.',
        createdAt: '2026-09-09T13:00:00Z',
      },
    ],
    ...change,
  };
}

describe('Quick Review comments', () => {
  it('loads on demand, newest first, and files each comment under who wrote it', async () => {
    const view = render(<QuickReviewDiscussion pr={pr} enabled={false} />);
    expect(getAllComments).not.toHaveBeenCalled();
    view.rerender(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Browser proof');
    expect(names()).toEqual([
      'Comment by reviewer',
      'Comment by coderabbitai[bot]',
      'Comment by author',
      'Comment by github-actions[bot]',
    ]);
    expect(chip('Humans')).toHaveTextContent('1');
    expect(chip('Agents')).toHaveTextContent('1');
    expect(chip('Bots')).toHaveTextContent('1');
    expect(chip('Actions')).toHaveTextContent('1');
    const author = screen.getByRole('article', { name: 'Comment by author' });
    expect(within(author).getByText('Agent')).toBeVisible();
    expect(within(author).getByText('PR author')).toBeVisible();
    expect(screen.getByText('order.ts:10')).toHaveAttribute('title', 'src/order.ts');

    fireEvent.click(chip('Humans'));
    expect(names()).toEqual(['Comment by reviewer']);
    fireEvent.click(chip('Agents'));
    expect(names()).toEqual(['Comment by reviewer', 'Comment by author']);
    expect(chip('Humans')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('Humans'));
    fireEvent.click(chip('Agents'));
    expect(names()).toHaveLength(4);

    fireEvent.click(
      within(screen.getByRole('article', { name: 'Comment by author' })).getByRole('button', {
        name: 'View on GitHub',
      }),
    );
    expect(openUrl).toHaveBeenCalledWith(`${pr.htmlUrl}#issuecomment-1`);
  });

  it('remembers the chosen kinds', async () => {
    const first = render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Browser proof');
    fireEvent.click(chip('Bots'));
    first.unmount();
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Please handle errors.');
    expect(names()).toEqual(['Comment by coderabbitai[bot]']);
  });

  it('narrows one kind to an account', async () => {
    vi.mocked(getAllComments).mockResolvedValue([
      ...comments,
      { ...comments[1]!, id: '3', author: 'claude[bot]', body: 'Looks fine.' },
    ]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Looks fine.');
    fireEvent.click(chip('Bots'));
    const accounts = screen.getByRole('group', { name: 'Narrow to one account' });
    fireEvent.click(within(accounts).getByRole('button', { name: /claude\[bot\]/ }));
    expect(names()).toEqual(['Comment by claude[bot]']);
  });

  it('sorts oldest first, or by file with the open file first', async () => {
    const onOpenFile = vi.fn();
    render(
      <QuickReviewDiscussion pr={pr} enabled openFile="src/order.ts" onOpenFile={onOpenFile} />,
    );
    await screen.findByText('Browser proof');
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Newest first' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Oldest first' }));
    expect(names()).toEqual([
      'Comment by github-actions[bot]',
      'Comment by author',
      'Comment by coderabbitai[bot]',
      'Comment by reviewer',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Oldest first' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'By file, open file first' }));
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'This fileorder.ts1',
      'General3',
    ]);
    expect(names()[0]).toBe('Comment by coderabbitai[bot]');
    fireEvent.click(screen.getByRole('button', { name: 'order.ts:10' }));
    expect(onOpenFile).toHaveBeenCalledWith('src/order.ts', 10);
  });

  it('moves an author to another kind from the right-click menu', async () => {
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Browser proof');
    fireEvent.contextMenu(screen.getByRole('article', { name: 'Comment by reviewer' }));
    const menu = screen.getByRole('menu', { name: 'Kind of account for reviewer' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Humans' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Agents' }));
    expect(updateSettings).toHaveBeenCalledWith({
      commentAuthors: { agents: ['Author', 'reviewer'], bots: [] },
    });
  });

  it('offers no move for GitHub Actions', async () => {
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Browser proof');
    fireEvent.contextMenu(screen.getByRole('article', { name: 'Comment by github-actions[bot]' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renders Markdown and HTML screenshots, and offers a browser fallback for private images', async () => {
    vi.mocked(getAllComments).mockResolvedValue([
      {
        ...comments[0]!,
        body: `[![Passing screenshot](${proof})](${proof})\n\n<img src="${proof}?second" alt="HTML proof" />`,
      },
    ]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    const image = await screen.findByAltText('Passing screenshot');
    expect(image).toHaveAttribute('src', proof);
    expect(screen.getByAltText('HTML proof')).toBeVisible();
    expect(image.closest('a')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open image in browser: Passing screenshot' }),
    );
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(openUrl).toHaveBeenCalledWith(proof);
    fireEvent.error(image);
    expect(screen.getByText('Image could not load. Open image in browser.')).toBeVisible();
  });

  it('shows partial failures and retries without presenting them as an empty conversation', async () => {
    vi.mocked(getAllComments).mockImplementationOnce(
      async (_client, _owner, _repo, _number, options) => {
        options?.onError?.('PR comments', new Error('Offline'));
        return [comments[1]!];
      },
    );
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('PR comments: Offline');
    expect(screen.getByText('Please handle errors.')).toBeVisible();
    expect(screen.queryByText('No comments yet.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh comments' }));
    await screen.findByText('Browser proof');
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('distinguishes an empty kind from a load failure', async () => {
    vi.mocked(getAllComments).mockResolvedValue([comments[1]!]);
    vi.mocked(getReviews).mockResolvedValue([]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Please handle errors.');
    fireEvent.click(chip('Humans'));
    expect(screen.getByText('No comments from humans.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByText('Please handle errors.')).toBeVisible();
  });

  it('lists an inline comment in its thread, with its code, status and replies', async () => {
    vi.mocked(getReviewThreads).mockResolvedValue([orderThread()]);
    const onOpenThread = vi.fn();
    render(<QuickReviewDiscussion pr={pr} enabled onOpenThread={onOpenThread} />);
    const thread = await screen.findByRole('region', { name: 'Open thread on order.ts:10' });
    expect(within(thread).getByText('save(order);')).toBeInTheDocument();
    expect(within(thread).getByText('Handled in the next commit.')).toBeVisible();
    expect(within(thread).getByText('PR author')).toBeVisible();
    // The comment is in the thread, not listed again on its own.
    expect(screen.getAllByText('Please handle errors.')).toHaveLength(1);
    // Newest first goes by a thread's latest reply.
    expect(names()[0]).toBe('Comment by coderabbitai[bot]');
    fireEvent.click(within(thread).getByRole('button', { name: 'Show in file' }));
    expect(onOpenThread).toHaveBeenCalledWith(expect.objectContaining({ id: 'PRRT_order' }));
  });

  it('shows only code or only general comments', async () => {
    vi.mocked(getReviewThreads).mockResolvedValue([orderThread()]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByRole('region', { name: 'Open thread on order.ts:10' });
    const scope = screen.getByRole('group', { name: 'Show comments on' });
    expect(within(scope).getByRole('button', { name: 'All 4' })).toBeVisible();
    fireEvent.click(within(scope).getByRole('button', { name: 'On code 1' }));
    expect(screen.queryByText('Browser proof')).not.toBeInTheDocument();
    expect(screen.getByText('Please handle errors.')).toBeVisible();
    fireEvent.click(within(scope).getByRole('button', { name: 'General 3' }));
    expect(screen.queryByText('Please handle errors.')).not.toBeInTheDocument();
    expect(screen.getByText('Browser proof')).toBeVisible();
  });

  it('hides resolved threads behind a count until asked', async () => {
    vi.mocked(getReviewThreads).mockResolvedValue([orderThread({ isResolved: true })]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('1 resolved thread hidden');
    expect(screen.queryByText('Please handle errors.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(
      await screen.findByRole('region', { name: 'Resolved thread on order.ts:10' }),
    ).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Show resolved threads' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('replies and resolves on GitHub right away, then reads the threads again', async () => {
    vi.mocked(getReviewThreads).mockResolvedValue([orderThread()]);
    render(<QuickReviewDiscussion pr={pr} enabled />);
    const thread = await screen.findByRole('region', { name: 'Open thread on order.ts:10' });
    fireEvent.click(within(thread).getByRole('button', { name: 'Reply' }));
    fireEvent.change(within(thread).getByRole('textbox', { name: 'Reply' }), {
      target: { value: 'Thanks!' },
    });
    fireEvent.click(within(thread).getAllByRole('button', { name: 'Reply' }).at(-1)!);
    await waitFor(() =>
      expect(replyToReviewThread).toHaveBeenCalledWith(client, 'PRRT_order', 'Thanks!'),
    );
    await waitFor(() => expect(getReviewThreads).toHaveBeenCalledTimes(2));

    fireEvent.click(within(thread).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(resolveReviewThread).toHaveBeenCalledWith(client, 'PRRT_order'));
  });

  it('lists inline comments one by one when the threads fail to load', async () => {
    vi.mocked(getReviewThreads).mockRejectedValue(new Error('GraphQL down'));
    render(<QuickReviewDiscussion pr={pr} enabled />);
    await screen.findByText('Review threads: GraphQL down');
    expect(screen.getByText('order.ts:10')).toHaveAttribute('title', 'src/order.ts');
    expect(screen.getByText('Please handle errors.')).toBeVisible();
  });
});
