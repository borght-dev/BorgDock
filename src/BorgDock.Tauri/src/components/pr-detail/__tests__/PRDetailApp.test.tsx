import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGitHubToken } from '@/services/github/auth';
import { GitHubApiError } from '@/services/github/client';
import { getPRWithChecks } from '@/services/github/pulls';
import { bindRepoClient } from '@/services/github/singleton';
import type { PullRequest } from '@/types';

const mockInvoke = vi.fn().mockResolvedValue(undefined);
const mockSetTitle = vi.fn().mockResolvedValue(undefined);
const mockGetCurrentWindow = vi.fn(() => ({
  setTitle: mockSetTitle,
  listen: vi.fn(),
  show: vi.fn(),
  minimize: vi.fn(),
  maximize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
  isMaximized: vi.fn().mockResolvedValue(false),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => mockGetCurrentWindow(),
}));

vi.mock('../PRDetailPanel', () => ({
  PrDetailPanel: ({ pr }: { pr: { pullRequest: { title: string; number: number } } }) => (
    <div data-testid="pr-detail-panel">
      Panel: {pr.pullRequest.title} #{pr.pullRequest.number}
    </div>
  ),
}));

vi.mock('@/components/shared/WindowTitleBar', () => ({
  WindowTitleBar: ({ title }: { title: string }) => (
    <div data-testid="window-title-bar">{title}</div>
  ),
}));

vi.mock('@/services/github/auth', () => ({
  getGitHubToken: vi.fn().mockResolvedValue('mock-token'),
}));

vi.mock('@/services/github/checks', () => ({
  getCheckRunsForRef: vi.fn().mockResolvedValue([]),
}));

const mockInitClient = vi.fn((..._args: unknown[]) => ({ markPollStart: vi.fn() }));

vi.mock('@/services/github/singleton', () => ({
  bindRepoClient: vi.fn(),
  initClient: (...args: unknown[]) => mockInitClient(...args),
}));

vi.mock('@/services/github/pulls', () => ({
  getPRWithChecks: vi.fn(),
}));

import { PrDetailApp } from '../PRDetailApp';

const mockPr: PullRequest = {
  number: 42,
  title: 'Test PR',
  headRef: 'feature',
  baseRef: 'main',
  authorLogin: 'dev',
  authorAvatarUrl: '',
  state: 'open',
  createdAt: '2026-01-15T10:00:00Z',
  updatedAt: '2026-01-15T10:00:00Z',
  isDraft: false,
  mergeable: true,
  htmlUrl: 'https://github.com/owner/repo/pull/42',
  body: '',
  repoOwner: 'owner',
  repoName: 'repo',
  reviewStatus: 'none',
  commentCount: 0,
  labels: [],
  additions: 0,
  deletions: 0,
  changedFiles: 0,
  commitCount: 0,
  requestedReviewers: [],
};

describe('PrDetailApp', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPRWithChecks).mockReset();
    // Reset URL to have no params by default
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '' },
    });
  });

  it('reveals the detail window even when a hidden webview cannot run animation frames', () => {
    const frames = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    try {
      render(<PrDetailApp />);
      expect(mockInvoke).toHaveBeenCalledWith('window_ready');
    } finally {
      frames.mockRestore();
    }
  });

  it('shows error when missing PR parameters', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '' },
    });

    render(<PrDetailApp />);
    await waitFor(() => {
      expect(screen.getByText('Missing PR parameters (owner, repo, number)')).toBeTruthy();
    });
  });

  it('shows loading spinner initially when params are provided', () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=42' },
    });

    mockInvoke.mockImplementation(() => new Promise(() => {})); // never resolves

    render(<PrDetailApp />);
    const spinner = document.querySelector('.animate-spin');
    expect(spinner).toBeTruthy();
  });

  it('shows title bar with generic PR number when loading', () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=42' },
    });

    mockInvoke.mockImplementation(() => new Promise(() => {}));

    render(<PrDetailApp />);
    expect(screen.getByText('PR #42')).toBeTruthy();
  });

  it('shows error when PR is not found', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=99' },
    });

    mockInvoke.mockResolvedValue({
      gitHub: { personalAccessToken: 'pat' },
      ui: { theme: 'light' },
    });

    vi.mocked(getPRWithChecks).mockRejectedValue(new GitHubApiError('Not found', 404));

    render(<PrDetailApp />);
    await waitFor(() => {
      expect(screen.getByText('PR #99 not found in test/app')).toBeTruthy();
    });
  });

  it('opens the PR using the account configured for its repository', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=owner&repo=repo&number=42' },
    });

    mockInvoke.mockResolvedValue({
      gitHub: { personalAccessToken: 'pat' },
      repos: [{ owner: 'Owner', name: 'Repo', githubAccount: 'work-account' }],
      ui: { theme: 'light' },
    });

    vi.mocked(getPRWithChecks).mockResolvedValue({
      pr: {
        pullRequest: mockPr,
        overallStatus: 'green',
        failedCheckNames: [],
        failedCheckSuiteIds: [],
        pendingCheckNames: [],
        passedCount: 0,
        skippedCount: 0,
        totalCheckCount: 0,
      },
      checks: [],
    });

    render(<PrDetailApp />);
    await waitFor(() => {
      expect(screen.getByTestId('pr-detail-panel')).toBeTruthy();
    });
    expect(bindRepoClient).toHaveBeenCalledWith('owner', 'repo', 'work-account');
    expect(mockInitClient).toHaveBeenCalledWith(expect.any(Function), 'work-account');
    const tokenGetter = mockInitClient.mock.calls[0]?.[0] as () => Promise<string>;
    await tokenGetter();
    expect(getGitHubToken).toHaveBeenCalledWith('pat', 'work-account');
  });

  it('shows generic "Pull Request" title when no number', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=&repo=&number=' },
    });

    render(<PrDetailApp />);
    await waitFor(() => {
      expect(screen.getByText('Pull Request')).toBeTruthy();
    });
  });

  it('shows error when loading fails', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=1' },
    });

    mockInvoke.mockRejectedValue(new Error('Network error'));

    render(<PrDetailApp />);
    await waitFor(() => {
      expect(screen.getByText('Failed to load pull request')).toBeTruthy();
    });
  });

  it('does not call setState after unmount when invoke resolves late', async () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=42' },
    });

    let resolveSettings: (s: unknown) => void = () => {};
    const settingsPromise = new Promise((r) => {
      resolveSettings = r;
    });
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'load_settings') return settingsPromise;
      return Promise.resolve(null);
    });

    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<PrDetailApp />);
    unmount();
    resolveSettings({ azureDevOps: {}, gitHub: {}, repos: [], ui: {} });

    // wait a tick for any pending setState
    await new Promise((r) => setTimeout(r, 50));
    expect(consoleErrSpy).not.toHaveBeenCalledWith(expect.stringContaining('not wrapped in act'));
    consoleErrSpy.mockRestore();
  });

  it('renders the close button as an IconButton', () => {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { ...window.location, search: '?owner=test&repo=app&number=42' },
    });
    mockInvoke.mockImplementation(() => new Promise(() => {}));
    const { container } = render(<PrDetailApp />);
    expect(container.querySelector('.bd-icon-btn')).toBeInTheDocument();
    expect(container.querySelector('[data-pr-detail-close]')).toBeInTheDocument();
  });
});
