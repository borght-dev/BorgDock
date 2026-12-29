import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mocks (must be hoisted by vi.mock) ---

const mockMergePullRequest = vi.fn();
const mockBypassMergePullRequest = vi.fn();
const mockClosePullRequest = vi.fn();
const mockToggleDraft = vi.fn();
const mockRerunFailedChecks = vi.fn();
const mockGetCheckRunsForRef = vi.fn();
const mockOpenUrl = vi.fn();
const mockInvoke = vi.fn();
const mockCelebrate = vi.fn();
const { mockShow } = vi.hoisted(() => ({
  mockShow: vi.fn().mockResolvedValue(undefined),
}));
const mockRefreshPr = vi.fn();
const mockOptimisticallyMarkMerged = vi.fn();

vi.mock('@/services/github/mutations', () => ({
  mergePullRequest: (...args: unknown[]) => mockMergePullRequest(...args),
  bypassMergePullRequest: (...args: unknown[]) => mockBypassMergePullRequest(...args),
  closePullRequest: (...args: unknown[]) => mockClosePullRequest(...args),
  toggleDraft: (...args: unknown[]) => mockToggleDraft(...args),
}));

vi.mock('@/services/github/checks', () => ({
  rerunFailedChecks: (...args: unknown[]) => mockRerunFailedChecks(...args),
  getCheckRunsForRef: (...args: unknown[]) => mockGetCheckRunsForRef(...args),
}));

vi.mock('@/services/github/singleton', () => ({
  getClient: () => ({ id: 'mock-client' }),
  getClientForRepo: () => ({ id: 'mock-client' }),
}));

vi.mock('@/services/merge-celebration', () => ({
  celebrateMerge: (...args: unknown[]) => mockCelebrate(...args),
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: (...args: unknown[]) => mockOpenUrl(...args),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@/services/notification', () => ({
  sendOsNotification: mockShow,
}));

vi.mock('@/stores/pr-store', () => ({
  usePrStore: {
    getState: () => ({
      refreshPr: mockRefreshPr,
      optimisticallyMarkMerged: mockOptimisticallyMarkMerged,
    }),
  },
}));

let mockRepos: Array<{ owner: string; name: string; worktreeBasePath: string }> = [];
vi.mock('@/stores/settings-store', () => ({
  useSettingsStore: { getState: () => ({ settings: { repos: mockRepos } }) },
}));

// --- Imports under test ---

import {
  bypassMergePr,
  checkoutPrBranch,
  closePr,
  mergePr,
  openPrInBrowser,
  rerunChecks,
  toggleDraftPr,
} from '../pr-actions';

const samplePr = {
  repoOwner: 'owner',
  repoName: 'repo',
  number: 42,
  title: 'Add feature X',
  htmlUrl: 'https://github.com/owner/repo/pull/42',
  headSha: 'seen-head',
};

beforeEach(() => {
  vi.useFakeTimers();
  mockMergePullRequest.mockReset().mockResolvedValue(undefined);
  mockBypassMergePullRequest.mockReset().mockResolvedValue(undefined);
  mockClosePullRequest.mockReset().mockResolvedValue(undefined);
  mockToggleDraft.mockReset().mockResolvedValue(undefined);
  mockOpenUrl.mockReset().mockResolvedValue(undefined);
  mockInvoke.mockReset().mockResolvedValue(undefined);
  mockCelebrate.mockReset();
  mockShow.mockReset().mockResolvedValue(undefined);
  mockRefreshPr.mockReset();
  mockOptimisticallyMarkMerged.mockReset();
  mockRepos = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('mergePr', () => {
  it('merges, optimistic-marks, celebrates, and schedules a deferred refresh', async () => {
    expect(await mergePr(samplePr)).toBe(true);
    expect(mockMergePullRequest).toHaveBeenCalledWith(
      expect.anything(),
      'owner',
      'repo',
      42,
      'seen-head',
      undefined,
    );
    expect(mockOptimisticallyMarkMerged).toHaveBeenCalledWith('owner', 'repo', 42);
    expect(mockCelebrate).toHaveBeenCalledWith(samplePr);

    // Ordering: optimistic call happens before celebrate
    const optimisticOrder = mockOptimisticallyMarkMerged.mock.invocationCallOrder[0]!;
    const celebrateOrder = mockCelebrate.mock.invocationCallOrder[0]!;
    expect(optimisticOrder).toBeLessThan(celebrateOrder);

    expect(mockRefreshPr).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(mockRefreshPr).toHaveBeenCalledWith('owner', 'repo', 42);
  });

  it('does NOT call optimisticallyMarkMerged when the merge call fails', async () => {
    mockMergePullRequest.mockRejectedValueOnce(new Error('405'));
    expect(await mergePr(samplePr)).toBe(false);
    expect(mockOptimisticallyMarkMerged).not.toHaveBeenCalled();
  });

  it('passes through an explicit method without auto-detection', async () => {
    await mergePr(samplePr, { method: 'squash' });
    expect(mockMergePullRequest).toHaveBeenCalledWith(
      expect.anything(),
      'owner',
      'repo',
      42,
      'seen-head',
      'squash',
    );
  });

  it('says there are new commits and reads the PR again when GitHub refuses the seen head', async () => {
    mockMergePullRequest.mockRejectedValueOnce(
      new Error('Head branch was modified. Review and try the merge again.'),
    );
    const onError = vi.fn();
    expect(await mergePr(samplePr, { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'Merge failed',
      new Error('It has new commits that were not on your screen yet. Check them, then merge.'),
    );
    expect(mockRefreshPr).toHaveBeenCalledWith('owner', 'repo', 42);
    expect(mockCelebrate).not.toHaveBeenCalled();
  });

  it('reports failure and returns false on a rejected mutation', async () => {
    mockMergePullRequest.mockRejectedValueOnce(new Error('405'));
    expect(await mergePr(samplePr)).toBe(false);
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Merge failed', severity: 'error' }),
    );
    expect(mockCelebrate).not.toHaveBeenCalled();
  });

  it('routes errors through onError when provided', async () => {
    mockMergePullRequest.mockRejectedValueOnce(new Error('boom'));
    const onError = vi.fn();
    await mergePr(samplePr, { onError });
    expect(onError).toHaveBeenCalledWith('Merge failed', expect.any(Error));
    expect(mockShow).not.toHaveBeenCalled();
  });
});

describe('bypassMergePr', () => {
  it('optimistic-marks, celebrates, and schedules a refresh on success', async () => {
    expect(await bypassMergePr(samplePr)).toBe(true);
    expect(mockBypassMergePullRequest).toHaveBeenCalledWith('owner', 'repo', 42, 'seen-head');
    expect(mockOptimisticallyMarkMerged).toHaveBeenCalledWith('owner', 'repo', 42);
    expect(mockCelebrate).toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(mockRefreshPr).toHaveBeenCalled();
  });

  it('does NOT call optimisticallyMarkMerged when bypass fails', async () => {
    mockBypassMergePullRequest.mockRejectedValueOnce(new Error('forbidden'));
    expect(await bypassMergePr(samplePr)).toBe(false);
    expect(mockOptimisticallyMarkMerged).not.toHaveBeenCalled();
  });

  it('says there are new commits when `gh` refuses the seen head', async () => {
    mockBypassMergePullRequest.mockRejectedValueOnce(
      'GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)',
    );
    const onError = vi.fn();
    expect(await bypassMergePr(samplePr, { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith(
      'Bypass merge failed',
      expect.objectContaining({ message: expect.stringContaining('new commits') }),
    );
    expect(mockRefreshPr).toHaveBeenCalledWith('owner', 'repo', 42);
  });
});

describe('closePr', () => {
  it('closes and schedules a refresh, no celebration', async () => {
    expect(await closePr({ repoOwner: 'owner', repoName: 'repo', number: 42 })).toBe(true);
    expect(mockCelebrate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(mockRefreshPr).toHaveBeenCalled();
  });
});

describe('toggleDraftPr', () => {
  it('flips the draft flag and refreshes immediately (no delay)', async () => {
    await toggleDraftPr({ repoOwner: 'owner', repoName: 'repo', number: 42, isDraft: false });
    expect(mockToggleDraft).toHaveBeenCalledWith(expect.anything(), 'owner', 'repo', 42, true);
    expect(mockRefreshPr).toHaveBeenCalled(); // synchronous, not setTimeout
  });

  it('uses a "ready" error title when toggling out of draft state fails', async () => {
    mockToggleDraft.mockRejectedValueOnce(new Error('x'));
    await toggleDraftPr({ repoOwner: 'owner', repoName: 'repo', number: 42, isDraft: true });
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mark ready failed' }));
  });
});

describe('rerunChecks', () => {
  const run = (id: number, conclusion: string, htmlUrl = `https://x/actions/runs/7/job/${id}`) => ({
    id,
    name: `job ${id}`,
    status: 'completed',
    conclusion,
    htmlUrl,
    checkSuiteId: 3,
  });

  beforeEach(() => {
    mockRerunFailedChecks.mockReset().mockResolvedValue({ workflowRunIds: [7], checkSuiteIds: [] });
    mockGetCheckRunsForRef.mockReset();
  });

  it('reruns the failed runs the caller passes', async () => {
    const failed = run(1, 'failure');
    expect(
      await rerunChecks({
        repoOwner: 'owner',
        repoName: 'repo',
        checks: [failed, run(2, 'success')],
      }),
    ).toBe(true);
    expect(mockGetCheckRunsForRef).not.toHaveBeenCalled();
    expect(mockRerunFailedChecks).toHaveBeenCalledWith(expect.anything(), 'owner', 'repo', [
      failed,
    ]);
  });

  it('fetches the head commit’s runs when the caller has none', async () => {
    const failed = run(4, 'timed_out');
    mockGetCheckRunsForRef.mockResolvedValue([run(3, 'success'), failed]);
    expect(await rerunChecks({ repoOwner: 'owner', repoName: 'repo', ref: 'sha1' })).toBe(true);
    expect(mockGetCheckRunsForRef).toHaveBeenCalledWith(expect.anything(), 'owner', 'repo', 'sha1');
    expect(mockRerunFailedChecks).toHaveBeenCalledWith(expect.anything(), 'owner', 'repo', [
      failed,
    ]);
  });

  it('reports "nothing to rerun" when no run failed', async () => {
    mockGetCheckRunsForRef.mockResolvedValue([run(3, 'success')]);
    expect(await rerunChecks({ repoOwner: 'owner', repoName: 'repo', ref: 'sha1' })).toBe(false);
    expect(mockRerunFailedChecks).not.toHaveBeenCalled();
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Failed to re-run checks',
        body: 'No failed checks to re-run',
      }),
    );
  });

  it('reports a failed rerun request', async () => {
    mockRerunFailedChecks.mockRejectedValue(new Error('403'));
    expect(
      await rerunChecks({ repoOwner: 'owner', repoName: 'repo', checks: [run(1, 'failure')] }),
    ).toBe(false);
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Failed to re-run checks' }),
    );
  });
});

describe('checkoutPrBranch', () => {
  it('looks up the repo (case-insensitive) and runs fetch + checkout', async () => {
    mockRepos = [{ owner: 'OWNER', name: 'Repo', worktreeBasePath: '/code/repo' }];
    expect(
      await checkoutPrBranch({ repoOwner: 'owner', repoName: 'repo', headRef: 'feature/x' }),
    ).toBe(true);
    expect(mockInvoke).toHaveBeenNthCalledWith(1, 'git_fetch', {
      repoPath: '/code/repo',
      remote: 'origin',
    });
    expect(mockInvoke).toHaveBeenNthCalledWith(2, 'git_checkout', {
      repoPath: '/code/repo',
      branch: 'feature/x',
    });
  });

  it('reports an error and returns false when the repo has no worktree base path', async () => {
    mockRepos = [{ owner: 'owner', name: 'repo', worktreeBasePath: '' }];
    expect(await checkoutPrBranch({ repoOwner: 'owner', repoName: 'repo', headRef: 'x' })).toBe(
      false,
    );
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({ title: 'Checkout failed' }));
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('fires a success toast when notifyOnSuccess is set', async () => {
    mockRepos = [{ owner: 'owner', name: 'repo', worktreeBasePath: '/path' }];
    await checkoutPrBranch(
      { repoOwner: 'owner', repoName: 'repo', headRef: 'feature/x' },
      { notifyOnSuccess: true },
    );
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Checked out', severity: 'success' }),
    );
  });
});

describe('openPrInBrowser', () => {
  it('forwards to openUrl and reports failure', async () => {
    await openPrInBrowser('https://example/pr/1');
    expect(mockOpenUrl).toHaveBeenCalledWith('https://example/pr/1');

    mockOpenUrl.mockRejectedValueOnce(new Error('no'));
    expect(await openPrInBrowser('https://example/pr/2')).toBe(false);
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({ title: 'Failed to open URL' }));
  });
});
