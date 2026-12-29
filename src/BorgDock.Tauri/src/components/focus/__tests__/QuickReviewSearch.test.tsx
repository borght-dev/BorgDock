import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRenderedFiles } from '@/hooks/useRenderedFile';
import { getPRCommits, getPRFiles, getPRReviewDetails } from '@/services/github/pulls';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { useReviewGuideStore } from '@/stores/review-guide-store';
import { QuickReviewOverlay } from '../QuickReviewOverlay';
import { makePr, resetSeq } from './helpers';

vi.mock('@/services/github/pulls', () => ({
  getPRFiles: vi.fn(),
  getPRReviewDetails: vi.fn(),
  getPRCommits: vi.fn(),
  getCommitFiles: vi.fn(),
}));
vi.mock('@/services/github/mutations', () => ({ submitReview: vi.fn(), enableAutoMerge: vi.fn() }));
vi.mock('@/services/github/reviews', () => ({
  getAllComments: vi.fn().mockResolvedValue([]),
  getReviews: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/github/reviewThreads', () => ({
  getReviewThreads: vi.fn().mockResolvedValue([]),
}));
const mockClient = vi.hoisted(() => ({
  account: 'reviewer',
  get: vi.fn(),
  graphql: vi.fn(),
}));
vi.mock('@/services/github/singleton', () => ({ getClientForRepo: () => mockClient }));
vi.mock('@/services/cache', () => ({
  loadTabData: vi.fn().mockResolvedValue(null),
  saveTabData: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/stores/pr-store', () => ({
  usePrStore: Object.assign(
    (selector: (state: { needsMyReview: () => []; username: string }) => unknown) =>
      selector({ needsMyReview: () => [], username: '' }),
    { getState: () => ({ refreshPr: vi.fn().mockResolvedValue(null), recordApproval: vi.fn() }) },
  ),
}));
vi.mock('@/hooks/useSyntaxHighlight', () => ({ useSyntaxHighlight: () => null }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));

const files = [
  {
    filename: 'src/orders/Handler.cs',
    sha: 'h',
    status: 'modified',
    additions: 1,
    deletions: 1,
    patch: '@@ -3,3 +3,3 @@\n three\n-  Approve(old);\n+  Approve(order);\n five',
  },
  {
    filename: 'src/orders/Imports.cs',
    sha: 'i',
    status: 'modified',
    additions: 1,
    deletions: 0,
    patch: '@@ -1,1 +1,2 @@\n using A;\n+using Approvals;',
  },
  {
    filename: 'src/ui/ApproveButton.tsx',
    sha: 'b',
    status: 'added',
    additions: 600,
    deletions: 0,
    patch: `@@ -0,0 +1,600 @@\n${Array.from({ length: 600 }, (_, i) => `+${i === 579 ? 'onApprove();' : `line${i + 1}`}`).join('\n')}`,
  },
];
const TEXTS: Record<string, string> = {
  'src/orders/Handler.cs':
    'using Orders;\ntwo\nthree\n  Approve(order);\nfive\nsix\n// Approve is checked above\n',
  'src/orders/Imports.cs': 'using A;\nusing Approvals;\n',
};

let pr = makePr();
beforeEach(() => {
  vi.clearAllMocks();
  resetSeq();
  resetRenderedFiles();
  localStorage.clear();
  localStorage.setItem('borgdock-quick-review-order', 'folders');
  document.documentElement.classList.add('reduce-motion');
  useQuickReviewStore.getState().endSession();
  useQuickReviewStore.setState({ documents: {} });
  useReviewGuideStore.setState({ entries: {} });
  pr = makePr({ changedFiles: files.length, body: 'Body', headSha: 'head' });
  vi.mocked(getPRReviewDetails).mockResolvedValue({ pr: pr.pullRequest, baseSha: 'base' });
  vi.mocked(getPRFiles).mockResolvedValue(files);
  vi.mocked(getPRCommits).mockResolvedValue([]);
  mockClient.get.mockRejectedValue(new Error('Unavailable'));
  mockClient.graphql.mockImplementation(
    async (_query: string, variables: Record<string, string>) => ({
      repository: Object.fromEntries(
        Object.entries(variables)
          .filter(([name]) => /^f\d+$/.test(name))
          .map(([name, at]) => [name, { text: TEXTS[at.slice('head:'.length)] ?? null }]),
      ),
    }),
  );
});
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('reduce-motion');
});

async function openWalk() {
  useQuickReviewStore.getState().startSinglePr(pr);
  render(<QuickReviewOverlay />);
  const button = await screen.findByRole('button', { name: 'Review files' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
const field = () => screen.getByRole('textbox', { name: 'Search file names and content' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const enter = (shiftKey = false) => fireEvent.keyDown(field(), { key: 'Enter', shiftKey });
function listed() {
  return [...document.querySelectorAll('.qr-file')].map((row) => row.getAttribute('title'));
}
function lines() {
  return [...document.querySelectorAll('.qr-hit')].map((row) => row.getAttribute('aria-label'));
}
const currentFile = () => document.querySelector('.qr-file[aria-current]')?.getAttribute('title');
const diff = () => document.querySelector('[data-quick-review-content]') as HTMLElement;
const currentMatch = () => diff().querySelector('mark[data-current]')?.closest('tr');
const found = () => within(screen.getByRole('search')).getByRole('status').textContent;

describe('Quick Review search', () => {
  it('lists files by name, with the folder when the match is there', async () => {
    await openWalk();
    type('handl');
    expect(listed()).toEqual(['src/orders/Handler.cs']);
    expect(document.querySelector('.qr-path mark')).toHaveTextContent('Handl');
    type('src/or');
    expect(listed()).toEqual(['src/orders/Handler.cs', 'src/orders/Imports.cs']);
    expect(document.querySelector('.qr-path small')).toHaveTextContent('src/orders');
  });

  it('lists the lines that match, those outside the diff too', async () => {
    await openWalk();
    type('approve');
    await waitFor(() => expect(found()).toBe('5 results in 2 files'));
    expect(lines()).toEqual([
      'Old line 4, removed: Approve(old);',
      'Line 4, added: Approve(order);',
      'Line 7, outside the diff: // Approve is checked above',
      'Line 580, added: onApprove();',
    ]);
    expect(mockClient.graphql).toHaveBeenCalledTimes(1);
    expect(diff().querySelectorAll('mark')).toHaveLength(2);
  });

  it('goes through the results with Enter and opens the full file for a line outside the diff', async () => {
    await openWalk();
    type('approve');
    await waitFor(() => expect(found()).toBe('5 results in 2 files'));
    enter();
    expect(found()).toBe('1 of 5 results in 2 files');
    expect(currentMatch()).toHaveAttribute('data-line-kind', 'del');
    enter();
    expect(currentMatch()).toHaveAttribute('data-line-kind', 'add');
    enter();
    await waitFor(() => expect(currentMatch()).toHaveAttribute('data-line-no', '7'));
    expect(currentMatch()).toHaveAttribute('data-revealed', 'true');
    // The search read this file already: it is not asked for again.
    expect(mockClient.get.mock.calls.filter(([url]) => String(url).includes('/contents/'))).toEqual(
      [],
    );
    enter();
    expect(currentFile()).toBe('src/ui/ApproveButton.tsx');
    enter(true);
    expect(currentFile()).toBe('src/orders/Handler.cs');
  });

  it('shows a line further down than the diff was drawn', async () => {
    await openWalk();
    type('onApprove()');
    fireEvent.click(screen.getByRole('button', { name: 'Line 580, added: onApprove();' }));
    expect(currentFile()).toBe('src/ui/ApproveButton.tsx');
    expect(currentMatch()).toHaveAttribute('data-line-no', '580');
    // Ending the search leaves the reader where they are.
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(diff().querySelector('[data-line-no="580"]')).toBeInTheDocument();
  });

  it('opens the fold a line is in', async () => {
    await openWalk();
    type('Approvals');
    fireEvent.click(await screen.findByRole('button', { name: /Line 2, added/ }));
    expect(currentFile()).toBe('src/orders/Imports.cs');
    expect(currentMatch()).toHaveTextContent('using Approvals;');
  });

  it('is reached with / and Ctrl+F, and Escape brings the whole list back', async () => {
    await openWalk();
    fireEvent.keyDown(document, { key: '/' });
    expect(field()).toHaveFocus();
    type('handler');
    expect(listed()).toHaveLength(1);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(field()).toHaveValue('');
    expect(listed()).toHaveLength(3);
    expect(document.activeElement).toBe(document.querySelector('.qr-file[aria-current]'));

    const comment = screen.getByRole('textbox', { name: /overall comment/i });
    comment.focus();
    fireEvent.keyDown(comment, { key: 'f', ctrlKey: true });
    expect(field()).toHaveFocus();
    type('nowhere to be found');
    await screen.findByText(/No file name or line has/);
    // Outside the field Escape ends the search first, and then leaves the walk.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(listed()).toHaveLength(3);
  });

  it('searches the files from the Commits order too', async () => {
    localStorage.setItem('borgdock-quick-review-order', 'commits');
    await openWalk();
    expect(listed()).toEqual([]);
    type('handler');
    fireEvent.click(document.querySelector('.qr-file')!);
    expect(screen.getByRole('button', { name: 'Folders' })).toHaveAttribute('aria-pressed', 'true');
    expect(currentFile()).toBe('src/orders/Handler.cs');
  });

  it('says so when it could only search the diff', async () => {
    mockClient.graphql.mockRejectedValue(new Error('Offline'));
    await openWalk();
    type('approve');
    const note = await screen.findByText(/Only the diff was searched in 1 file /);
    expect(note).toHaveAttribute('title', 'src/orders/Handler.cs');
    expect(lines()).toHaveLength(3);
  });
});
