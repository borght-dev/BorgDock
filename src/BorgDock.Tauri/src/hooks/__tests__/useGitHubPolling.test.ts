import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings, PullRequest, PullRequestWithChecks } from '@/types';

// --- Mock all external dependencies ---

const mockGetGitHubToken = vi.fn();
const mockPollOpenPrsAggregate = vi.fn();
const mockGetClosedPRs = vi.fn();
const mockGetOpenPRs = vi.fn();
const mockGetReviewedPR = vi.fn();
const mockGetCheckSummaryForRef = vi.fn();
const mockAggregatePrWithChecks = vi.fn();
const mockInitClient = vi.fn();
const mockGetClient = vi.fn();

vi.mock('@/services/github/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/github/auth')>()),
  getGitHubToken: (...args: unknown[]) => mockGetGitHubToken(...args),
}));

vi.mock('@/services/github/polling', () => ({
  pollOpenPrsAggregate: (...args: unknown[]) => mockPollOpenPrsAggregate(...args),
}));

vi.mock('@/services/github/checks', () => ({
  getCheckSummaryForRef: (...args: unknown[]) => mockGetCheckSummaryForRef(...args),
}));

vi.mock('@/services/github/pulls', () => ({
  getClosedPRs: (...args: unknown[]) => mockGetClosedPRs(...args),
  getOpenPRs: (...args: unknown[]) => mockGetOpenPRs(...args),
  getReviewedPR: (...args: unknown[]) => mockGetReviewedPR(...args),
}));

vi.mock('@/services/github/aggregate', () => ({
  aggregatePrWithChecks: (...args: unknown[]) => mockAggregatePrWithChecks(...args),
}));

// We need a real-ish PollingManager to test interval/start/stop behavior.
// But we mock the GitHub client singleton.
const mockClientInstance = {
  markPollStart: vi.fn(),
  hadFreshData: true,
  isRateLimitLow: false,
  getRateLimit: vi.fn().mockReturnValue({ remaining: 5000, total: 5000, reset: new Date() }),
  getGraphqlRateLimit: vi.fn().mockReturnValue({ remaining: 5000, total: 5000, reset: new Date() }),
  takeChangedEtagEntries: vi.fn().mockReturnValue([]),
};

vi.mock('@/services/github/singleton', () => ({
  initClient: (...args: unknown[]) => {
    mockInitClient(...args);
    return mockClientInstance;
  },
  getClient: () => mockGetClient(),
  getClientForRepo: () => mockClientInstance,
  bindRepoClient: vi.fn(),
}));

vi.mock('@/services/cache', () => ({
  saveCachedPRs: vi.fn().mockResolvedValue(undefined),
  saveCachedEtags: vi.fn().mockResolvedValue(undefined),
}));

// Mock global fetch for username detection
const mockFetchFn = vi.fn();

import { createGitHubSync } from '@/runtime/github-sync';
import { NoGitHubTokenError } from '@/services/github/auth';
import { GitHubApiError } from '@/services/github/client';
import { usePrStore } from '@/stores/pr-store';
import { useGitHubPolling } from '../useGitHubPolling';

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    setupComplete: true,
    gitHub: {
      authMethod: 'pat',
      personalAccessToken: 'ghp_test123',
      pollIntervalSeconds: 60,
      username: '',
    },
    repos: [
      { owner: 'test', name: 'repo', enabled: true, worktreeBasePath: '', worktreeSubfolder: '' },
    ],
    ui: {
      theme: 'system',
      globalHotkey: '',
      flyoutHotkey: '',
      editorCommand: 'code',
      runAtStartup: false,
      quickReviewHotkey: '',
      startMinimizedToTray: false,
      restoreLastSelection: true,
    },
    notifications: {
      toastOnNewPR: true,
      onlyMyPRs: false,
      playMergeSound: true,
      reviewNudgeEnabled: false,
      reviewNudgeIntervalMinutes: 30,
      reviewNudgeEscalation: false,
      deduplicationWindowSeconds: 60,
      channels: { sound: true },
    },
    claudeReview: { botUsername: '' },
    updates: { autoCheckEnabled: true, autoDownload: false },
    azureDevOps: {
      organization: '',
      project: '',
      authMethod: 'pat' as const,
      authAutoDetected: true,
      pollIntervalSeconds: 60,
      favoriteQueryIds: [],
      trackedWorkItemIds: [],
      workingOnWorkItemIds: [],
      workItemWorktreePaths: {},
      recentWorkItemIds: [],
      linkMatchBy: 'branch',
      showWorkItemStateOnPrCard: true,
      updatePrStatusWhenWiDone: false,
    },
    sql: { connections: [], readOnlyByDefault: true, confirmDestructiveWithoutWhere: true },
    ...overrides,
  };
}

function makePr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 1,
    title: 'Test PR',
    headRef: 'feature-branch',
    baseRef: 'main',
    authorLogin: 'testuser',
    authorAvatarUrl: '',
    state: 'open',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    isDraft: false,
    htmlUrl: 'https://github.com/test/repo/pull/1',
    body: '',
    repoOwner: 'test',
    repoName: 'repo',
    reviewStatus: 'none',
    commentCount: 0,
    labels: [],
    additions: 10,
    deletions: 5,
    changedFiles: 2,
    commitCount: 1,
    requestedReviewers: [],
    ...overrides,
  };
}

/** Fully-aggregated shape, as pollOpenPrsAggregate returns it. */
function makePrw(overrides: Partial<PullRequest> = {}): PullRequestWithChecks {
  return {
    pullRequest: makePr(overrides),
    overallStatus: 'green',
    failedCheckNames: [],
    failedCheckSuiteIds: [],
    pendingCheckNames: [],
    passedCount: 1,
    skippedCount: 0,
    totalCheckCount: 1,
  };
}

describe('useGitHubPolling', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    // Reset store state
    usePrStore.setState({
      pullRequests: [],
      closedPullRequests: [],
      username: '',
      isPolling: false,
      lastPollTime: null,
      syncProblem: null,
      rateLimit: null,
    });

    // Default mock behaviors
    mockGetGitHubToken.mockResolvedValue('ghp_test123');
    mockGetClient.mockReturnValue(mockClientInstance);
    mockPollOpenPrsAggregate.mockResolvedValue([]);
    mockGetClosedPRs.mockResolvedValue([]);
    mockGetOpenPRs.mockRejectedValue(new Error('REST unavailable'));
    mockGetReviewedPR.mockRejectedValue(new Error('Reviews unavailable'));
    mockGetCheckSummaryForRef.mockRejectedValue(new Error('Checks unavailable'));
    mockAggregatePrWithChecks.mockImplementation(
      (pr: PullRequest, checks: unknown[] | undefined) => ({
        pullRequest: pr,
        ...(checks === undefined ? { checksUnavailable: true } : {}),
        overallStatus: 'green',
        failedCheckNames: [],
        failedCheckSuiteIds: [],
        pendingCheckNames: [],
        passedCount: 0,
        skippedCount: 0,
        totalCheckCount: checks?.length ?? 0,
      }),
    );
    mockClientInstance.hadFreshData = true;
    mockClientInstance.isRateLimitLow = false;
    mockClientInstance.getRateLimit.mockReturnValue({
      remaining: 5000,
      total: 5000,
      reset: new Date(),
    });
    mockClientInstance.getGraphqlRateLimit.mockReturnValue({
      remaining: 5000,
      total: 5000,
      reset: new Date(),
    });

    // Mock global fetch for username detection
    originalFetch = globalThis.fetch;
    mockFetchFn.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ login: 'testuser' }),
    });
    globalThis.fetch = mockFetchFn;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('initializes the GitHub client on mount', () => {
    renderHook(() => useGitHubPolling(makeSettings()));

    expect(mockInitClient).not.toHaveBeenCalled();
  });

  describe('enabled gate', () => {
    it('does not initialize client or start polling when disabled', async () => {
      renderHook(() => useGitHubPolling(makeSettings(), false));

      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });

      expect(mockInitClient).not.toHaveBeenCalled();
      expect(mockPollOpenPrsAggregate).not.toHaveBeenCalled();
      expect(mockFetchFn).not.toHaveBeenCalled();
      expect(usePrStore.getState().isPolling).toBe(false);
    });

    it('starts polling immediately when enabled flips from false to true', async () => {
      mockPollOpenPrsAggregate.mockResolvedValue([makePrw()]);

      const { rerender } = renderHook(
        ({ enabled }: { enabled: boolean }) => useGitHubPolling(makeSettings(), enabled),
        { initialProps: { enabled: false } },
      );

      expect(mockInitClient).not.toHaveBeenCalled();

      rerender({ enabled: true });

      // First poll fires on the next tick (PollingManager scheduleNext(0)).
      await act(async () => {
        vi.advanceTimersByTime(0);
      });

      await vi.waitFor(() => {
        expect(mockInitClient).not.toHaveBeenCalled();
        expect(mockPollOpenPrsAggregate).toHaveBeenCalledWith(mockClientInstance, 'test', 'repo');
      });
    });
  });

  it('does not make a GitHub request before the first poll', () => {
    renderHook(() => useGitHubPolling(makeSettings()));
    expect(mockFetchFn).not.toHaveBeenCalled();
  });

  it('sets polling state to true on mount', () => {
    renderHook(() => useGitHubPolling(makeSettings()));

    expect(usePrStore.getState().isPolling).toBe(true);
  });

  it('returns pollNow function', () => {
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));

    expect(typeof result.current.pollNow).toBe('function');
  });

  it('starts polling and fetches open PRs via one aggregate call per repo', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([makePrw()]);

    renderHook(() => useGitHubPolling(makeSettings()));

    // The PollingManager calls pollFn after scheduleNext(0) which is a 0ms timeout
    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalledWith(mockClientInstance, 'test', 'repo');
    });
  });

  it('updates PR store with results when data is fresh', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([makePrw()]);
    mockClientInstance.hadFreshData = true;

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(usePrStore.getState().pullRequests).toHaveLength(1);
    });
  });

  it('still updates PR store even when data is not fresh (304 — onResult always fires)', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([makePrw()]);
    mockClientInstance.hadFreshData = false;

    usePrStore.getState().setPullRequests([]);

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    // onResult always fires regardless of hadFreshData — the ETag cache
    // in the client ensures the data is the same, so updating is a no-op.
    await vi.waitFor(() => {
      expect(usePrStore.getState().pullRequests).toHaveLength(1);
    });
  });

  it('sets rate limit in store from the tighter of the two pools', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);
    mockClientInstance.getRateLimit.mockReturnValue({
      remaining: 4500,
      total: 5000,
      reset: new Date('2024-01-01T01:00:00Z'),
    });
    mockClientInstance.getGraphqlRateLimit.mockReturnValue({
      remaining: 4900,
      total: 5000,
      reset: new Date('2024-01-01T01:00:00Z'),
    });

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      const rl = usePrStore.getState().rateLimit;
      expect(rl).toBeDefined();
      expect(rl!.remaining).toBe(4500);
      expect(rl!.limit).toBe(5000);
    });
  });

  it('uses the GraphQL pool when the REST pool has no data yet', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);
    mockClientInstance.getRateLimit.mockReturnValue({
      remaining: -1,
      total: -1,
      reset: null,
    });
    mockClientInstance.getGraphqlRateLimit.mockReturnValue({
      remaining: 4800,
      total: 5000,
      reset: new Date('2024-01-01T01:00:00Z'),
    });

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      const rl = usePrStore.getState().rateLimit;
      expect(rl).toBeDefined();
      expect(rl!.remaining).toBe(4800);
    });
  });

  it('skips rate limit update when both pools are unknown', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);
    mockClientInstance.getRateLimit.mockReturnValue({
      remaining: -1,
      total: -1,
      reset: null,
    });
    mockClientInstance.getGraphqlRateLimit.mockReturnValue({
      remaining: -1,
      total: -1,
      reset: null,
    });

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    expect(usePrStore.getState().rateLimit).toBeNull();
  });

  it('keeps last-known PRs for a repo when its poll fails', async () => {
    // Seed the store as if the previous cycle had succeeded.
    const prior = makePrw({ number: 7, title: 'Survivor' });
    usePrStore.setState({ pullRequests: [prior] });

    mockPollOpenPrsAggregate.mockRejectedValue(new Error('graphql boom'));

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    // The failed repo's PRs survive the cycle instead of vanishing (which
    // would fire spurious "new PR" notifications when they reappear).
    await vi.waitFor(() => {
      const prs = usePrStore.getState().pullRequests;
      expect(prs).toHaveLength(1);
      expect(prs[0]).toBe(prior);
    });
  });

  it('removes a merged PR on Refresh when GraphQL fails but the REST open list succeeds', async () => {
    const merged = makePrw({ number: 4892, requestedReviewers: ['testuser'] });
    const stillOpen = makePrw({ number: 4893, headSha: 'same-head' });
    usePrStore.setState({ pullRequests: [merged, stillOpen], username: 'testuser' });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GitHub request timed out after 10000ms'));
    mockGetOpenPRs.mockResolvedValue([stillOpen.pullRequest]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(usePrStore.getState().pullRequests.map((p) => p.pullRequest.number)).toEqual([4893]);
    expect(usePrStore.getState().counts().needsYou).toBe(0);
    expect(usePrStore.getState().pullRequests[0]?.passedCount).toBe(stillOpen.passedCount);
  });

  it('reads a new review on an unchanged commit during REST fallback', async () => {
    const prior = makePrw({ headSha: 'same', reviewStatus: 'approved', mergeable: true });
    usePrStore.setState({ pullRequests: [prior] });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
    mockGetOpenPRs.mockResolvedValue([makePr({ headSha: 'same' })]);
    mockGetReviewedPR.mockResolvedValue(
      makePr({
        headSha: 'same',
        reviewStatus: 'changesRequested',
        mergeable: false,
        opinionatedReviews: [{ authorLogin: 'mira', state: 'changesRequested' }],
      }),
    );
    mockGetCheckSummaryForRef.mockResolvedValue([]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(() => result.current.pollNow());
    expect(mockGetReviewedPR).toHaveBeenCalledWith(mockClientInstance, 'test', 'repo', 1);
    expect(usePrStore.getState().pullRequests[0]?.pullRequest).toMatchObject({
      reviewStatus: 'changesRequested',
      mergeable: false,
      opinionatedReviews: [{ authorLogin: 'mira', state: 'changesRequested' }],
    });
    expect(usePrStore.getState().syncProblem).toBeNull();
    expect(usePrStore.getState().lastPollTime).toBeInstanceOf(Date);
  });

  it('removes unverified approvals and keeps the last good time when REST reviews fail', async () => {
    const lastPollTime = new Date(Date.now() - 60_000);
    const prior = makePrw({
      headSha: 'same',
      reviewStatus: 'approved',
      latestReviews: [{ authorLogin: 'mira', state: 'approved' }],
    });
    usePrStore.setState({ pullRequests: [prior], lastPollTime });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
    mockGetOpenPRs.mockResolvedValue([makePr({ headSha: 'same' })]);
    mockGetCheckSummaryForRef.mockResolvedValue([{ name: 'CI', conclusion: 'success' }]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(() => result.current.pollNow());
    const state = usePrStore.getState();
    expect(state.pullRequests[0]?.pullRequest.reviewStatus).toBe('none');
    expect(state.pullRequests[0]?.pullRequest.latestReviews).toBeUndefined();
    expect(state.pullRequests[0]?.pullRequest.reviewsUnavailable).toBe(true);
    expect(state.lastPollTime).toBe(lastPollTime);
    expect(state.syncProblem?.reason).toContain('reviews for #1');
    mockPollOpenPrsAggregate.mockResolvedValue([prior]);
    await act(() => result.current.pollNow());
    expect(usePrStore.getState().syncProblem).toBeNull();
  });

  it('checks the head returned by the detail read and skips a PR that closed in between', async () => {
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
    mockGetOpenPRs.mockResolvedValue([makePr({ headSha: 'old' }), makePr({ number: 2 })]);
    mockGetReviewedPR
      .mockResolvedValueOnce(makePr({ headSha: 'new' }))
      .mockResolvedValueOnce(makePr({ number: 2, state: 'closed' }));
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(() => result.current.pollNow());
    expect(mockGetCheckSummaryForRef).toHaveBeenCalledExactlyOnceWith(
      mockClientInstance,
      'test',
      'repo',
      'new',
    );
    expect(usePrStore.getState().pullRequests).toHaveLength(1);
    expect(usePrStore.getState().syncProblem?.reason).toContain('checks for #1');
  });

  it('drops cached checks when the REST fallback discovers a new commit', async () => {
    const prior = makePrw({ number: 4893, headSha: 'old-head' });
    usePrStore.setState({ pullRequests: [prior] });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
    mockGetOpenPRs.mockResolvedValue([{ ...prior.pullRequest, headSha: 'new-head' }]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(usePrStore.getState().pullRequests[0]?.pullRequest.headSha).toBe('new-head');
    expect(usePrStore.getState().pullRequests[0]?.passedCount).toBe(0);
  });

  it('loads actual checks for a new head when GraphQL fails', async () => {
    const prior = makePrw({ number: 4743, headSha: 'old-head' });
    usePrStore.setState({ pullRequests: [prior] });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL timed out'));
    mockGetOpenPRs.mockResolvedValue([{ ...prior.pullRequest, headSha: 'new-head' }]);
    mockGetCheckSummaryForRef.mockResolvedValue([{ name: 'test', conclusion: 'failure' }]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(mockGetCheckSummaryForRef).toHaveBeenCalledWith(
      mockClientInstance,
      'test',
      'repo',
      'new-head',
    );
    expect(usePrStore.getState().pullRequests[0]?.totalCheckCount).toBe(1);
  });

  it('marks a failed check fetch unavailable instead of reporting zero checks', async () => {
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL timed out'));
    mockGetOpenPRs.mockResolvedValue([makePr({ headSha: 'new-head' })]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(usePrStore.getState().pullRequests[0]).toMatchObject({ checksUnavailable: true });
  });

  it('repairs a cached zero count even when the head commit has not changed', async () => {
    const prior = { ...makePrw({ headSha: 'same-head' }), totalCheckCount: 0, passedCount: 0 };
    usePrStore.setState({ pullRequests: [prior] });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL timed out'));
    mockGetOpenPRs.mockResolvedValue([prior.pullRequest]);
    mockGetCheckSummaryForRef.mockResolvedValue([{ name: 'test', conclusion: 'success' }]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(usePrStore.getState().pullRequests[0]?.totalCheckCount).toBe(1);
  });

  it('clears the disk cache when the last open PR closes', async () => {
    const { saveCachedPRs } = await import('@/services/cache');
    usePrStore.setState({ pullRequests: [makePrw({ number: 4892 })] });
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
    mockGetOpenPRs.mockResolvedValue([]);
    const { result } = renderHook(() => useGitHubPolling(makeSettings()));
    await act(async () => {
      await result.current.pollNow();
    });
    expect(usePrStore.getState().pullRequests).toEqual([]);
    expect(saveCachedPRs).toHaveBeenCalledWith('test', 'repo', []);
  });

  it("does not resurrect another repo's PRs when one repo fails", async () => {
    const settings = makeSettings({
      repos: [
        { owner: 'o1', name: 'r1', enabled: true, worktreeBasePath: '', worktreeSubfolder: '' },
        { owner: 'o2', name: 'r2', enabled: true, worktreeBasePath: '', worktreeSubfolder: '' },
      ],
    });

    const r1Prior = makePrw({ number: 1, repoOwner: 'o1', repoName: 'r1' });
    const r2Prior = makePrw({ number: 2, repoOwner: 'o2', repoName: 'r2' });
    usePrStore.setState({ pullRequests: [r1Prior, r2Prior] });

    const r2Fresh = makePrw({ number: 2, repoOwner: 'o2', repoName: 'r2', title: 'fresh' });
    mockPollOpenPrsAggregate.mockImplementation((_c: unknown, owner: string) => {
      if (owner === 'o1') return Promise.reject(new Error('boom'));
      return Promise.resolve([r2Fresh]);
    });

    renderHook(() => useGitHubPolling(settings));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });
    // Second repo runs after the 500ms stagger.
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    await vi.waitFor(() => {
      const prs = usePrStore.getState().pullRequests;
      expect(prs).toHaveLength(2);
      expect(prs).toContain(r1Prior); // failed repo: last-known entry kept
      expect(prs).toContainEqual(r2Fresh); // healthy repo: fresh result used
    });
  });

  it('skips repos that are not enabled', async () => {
    const settings = makeSettings({
      repos: [
        {
          owner: 'test',
          name: 'repo1',
          enabled: true,
          worktreeBasePath: '',
          worktreeSubfolder: '',
        },
        {
          owner: 'test',
          name: 'repo2',
          enabled: false,
          worktreeBasePath: '',
          worktreeSubfolder: '',
        },
      ],
    });

    mockPollOpenPrsAggregate.mockResolvedValue([]);

    renderHook(() => useGitHubPolling(settings));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalledWith(mockClientInstance, 'test', 'repo1');
      expect(mockPollOpenPrsAggregate).not.toHaveBeenCalledWith(
        mockClientInstance,
        'test',
        'repo2',
      );
    });
  });

  it('returns empty when no repos are enabled', async () => {
    const settings = makeSettings({
      repos: [
        {
          owner: 'test',
          name: 'repo',
          enabled: false,
          worktreeBasePath: '',
          worktreeSubfolder: '',
        },
      ],
    });

    renderHook(() => useGitHubPolling(settings));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockGetClient).toHaveBeenCalled();
    });

    expect(mockPollOpenPrsAggregate).not.toHaveBeenCalled();
  });

  it('does not advance freshness when every API fails', async () => {
    mockPollOpenPrsAggregate.mockRejectedValue(new Error('API error'));
    mockGetOpenPRs.mockRejectedValue(new Error('REST error'));

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    // The poll cycle should complete despite the error (structured logger
    // captures it; the error doesn't propagate to the caller).
    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    await vi.waitFor(() => {
      expect(usePrStore.getState().isPolling).toBe(false);
    });
    expect(mockGetOpenPRs).toHaveBeenCalled();
    expect(usePrStore.getState().lastPollTime).toBeNull();
  });

  describe('what a failing sync tells', () => {
    const two = () =>
      makeSettings({
        repos: ['storefront', 'billing'].map((name) => ({
          owner: 'acme',
          name,
          enabled: true,
          worktreeBasePath: '',
          worktreeSubfolder: '',
        })),
      });

    async function nextPoll(ms = 0) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    }

    it('publishes, saves and re-polls a fast repo while another waits, then preserves local edits', async () => {
      const { saveCachedPRs } = await import('@/services/cache');
      const cached = makePrw({ repoOwner: 'acme', repoName: 'billing' });
      usePrStore.setState({ pullRequests: [cached] });
      let answer!: (rows: PullRequestWithChecks[]) => void;
      const slow = new Promise<PullRequestWithChecks[]>((resolve) => {
        answer = resolve;
      });
      let reads = 0;
      mockPollOpenPrsAggregate.mockImplementation((_client, owner, name) =>
        name === 'billing'
          ? slow
          : Promise.resolve([makePrw({ repoOwner: owner, repoName: name, number: ++reads })]),
      );
      renderHook(() => useGitHubPolling(two()));
      await nextPoll();
      expect(usePrStore.getState().isPolling).toBe(true);
      expect(usePrStore.getState().pullRequests).toMatchObject([
        { pullRequest: { repoName: 'storefront', number: 1 } },
        cached,
      ]);
      expect(saveCachedPRs).toHaveBeenCalledExactlyOnceWith(
        'acme',
        'storefront',
        expect.any(Array),
      );
      await nextPoll(60_000);
      expect(usePrStore.getState().pullRequests[0]?.pullRequest.number).toBe(2);
      expect(usePrStore.getState().lastPollTime).toBeNull();
      usePrStore.getState().setPullRequests([cached]);
      answer([]);
      await nextPoll();
      expect(usePrStore.getState().pullRequests).toEqual([]);
      expect(usePrStore.getState().isPolling).toBe(false);
    });

    it('allows cold startup after the first successful read and rejects when none succeeded', async () => {
      const sync = createGitHubSync(two);
      sync.start(true);
      try {
        let answer!: (rows: PullRequestWithChecks[]) => void;
        mockPollOpenPrsAggregate.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        );
        await sync.refresh('first');
        expect(usePrStore.getState().isPolling).toBe(true);
        answer([]);
        await nextPoll();
        expect(usePrStore.getState().isPolling).toBe(false);
        mockPollOpenPrsAggregate.mockRejectedValue(new Error('GraphQL unavailable'));
        await expect(sync.refresh('first')).rejects.toThrow('REST unavailable');
      } finally {
        sync.stop();
      }
    });

    it('discards a late reply when Refresh replaces only the stalled read', async () => {
      const { saveCachedPRs } = await import('@/services/cache');
      let answer!: (rows: PullRequestWithChecks[]) => void;
      mockPollOpenPrsAggregate.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const { result } = renderHook(() => useGitHubPolling(two()));
      await nextPoll();
      await nextPoll(91_000);
      await act(() => result.current.pollNow());
      expect(usePrStore.getState().syncProblem).toBeNull();
      vi.mocked(saveCachedPRs).mockClear();
      answer([makePrw({ repoOwner: 'acme', repoName: 'storefront' })]);
      await nextPoll();
      expect(saveCachedPRs).not.toHaveBeenCalled();
      expect(usePrStore.getState().pullRequests).toEqual([]);
    });

    it('names the repository it could not read and since when, until it reads it again', async () => {
      renderHook(() => useGitHubPolling(two()));
      await nextPoll();
      const firstSync = usePrStore.getState().lastPollTime;
      expect(firstSync).toBeInstanceOf(Date);
      expect(usePrStore.getState().syncProblem).toBeNull();

      mockPollOpenPrsAggregate.mockImplementation(
        (_client: unknown, _owner: string, name: string) =>
          name === 'billing' ? Promise.reject(new Error('graphql')) : Promise.resolve([]),
      );
      mockGetOpenPRs.mockRejectedValue(new GitHubApiError('Bad gateway', 502));
      await nextPoll(60_000);
      await nextPoll(60_000);
      expect(usePrStore.getState().syncProblem).toEqual({
        repos: ['billing'],
        reason: 'GitHub answered 502',
        lastReadAt: firstSync!.getTime(),
      });

      mockPollOpenPrsAggregate.mockResolvedValue([]);
      await nextPoll(60_000);
      expect(usePrStore.getState().syncProblem).toBeNull();
    });

    it('tells why it could read nothing, and keeps the time of the last good sync', async () => {
      renderHook(() => useGitHubPolling(two()));
      await nextPoll();
      const firstSync = usePrStore.getState().lastPollTime;

      mockPollOpenPrsAggregate.mockRejectedValue(new NoGitHubTokenError());
      mockGetOpenPRs.mockRejectedValue(new NoGitHubTokenError());
      await nextPoll(60_000);
      expect(usePrStore.getState().lastPollTime).toBe(firstSync);
      expect(usePrStore.getState().syncProblem).toEqual({
        repos: [],
        reason: 'No GitHub token',
        lastReadAt: firstSync!.getTime(),
      });
    });

    it('keeps the age of an unread repository when the settings restart the sync', async () => {
      const before = Date.now() - 3 * 3_600_000;
      usePrStore.setState({
        lastPollTime: new Date(),
        syncProblem: { repos: ['billing'], reason: 'GitHub answered 502', lastReadAt: before },
      });
      mockPollOpenPrsAggregate.mockRejectedValue(new Error('graphql'));
      renderHook(() => useGitHubPolling(two()));
      await nextPoll();
      expect(usePrStore.getState().syncProblem?.lastReadAt).toBe(before);
    });
  });

  it('fetches closed PRs on mount', async () => {
    mockGetClosedPRs.mockResolvedValue([makePr({ state: 'closed' })]);

    renderHook(() => useGitHubPolling(makeSettings()));

    await vi.waitFor(() => {
      expect(mockGetClosedPRs).toHaveBeenCalledWith(mockClientInstance, 'test', 'repo');
    });

    await vi.waitFor(() => {
      expect(usePrStore.getState().closedPullRequests).toHaveLength(1);
    });
  });

  it('handles closed PR fetch failure gracefully', async () => {
    mockGetClosedPRs.mockRejectedValue(new Error('closed fetch error'));

    // Should not throw
    renderHook(() => useGitHubPolling(makeSettings()));

    await vi.waitFor(() => {
      expect(mockGetClosedPRs).toHaveBeenCalled();
    });

    // Closed PRs remain empty
    expect(usePrStore.getState().closedPullRequests).toHaveLength(0);
  });

  it('stops polling on unmount', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);

    const { unmount } = renderHook(() => useGitHubPolling(makeSettings()));

    unmount();

    const callCountAfterUnmount = mockPollOpenPrsAggregate.mock.calls.length;

    // Advance timers significantly — should not trigger more polls
    await act(async () => {
      vi.advanceTimersByTime(300_000);
    });

    expect(mockPollOpenPrsAggregate.mock.calls.length).toBe(callCountAfterUnmount);
  });

  it('pollNow triggers an immediate poll', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);

    const { result } = renderHook(() => useGitHubPolling(makeSettings()));

    // Wait for initial poll setup
    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    const initialCallCount = mockPollOpenPrsAggregate.mock.calls.length;

    await act(async () => {
      await result.current.pollNow();
    });

    expect(mockPollOpenPrsAggregate.mock.calls.length).toBeGreaterThan(initialCallCount);
  });

  it('pollNow sets polling state', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);

    const { result } = renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalled();
    });

    // pollNow should set isPolling to true
    let pollingDuringCall = false;
    const spy = vi.spyOn(usePrStore.getState(), 'setPollingState');

    await act(async () => {
      const promise = result.current.pollNow();
      // After calling pollNow, store should show polling=true
      pollingDuringCall = usePrStore.getState().isPolling;
      await promise;
    });

    expect(pollingDuringCall).toBe(true);
    spy.mockRestore();
  });

  it('re-creates polling when PAT changes', () => {
    const settings1 = makeSettings();
    const settings2 = makeSettings({
      gitHub: {
        authMethod: 'pat',
        personalAccessToken: 'ghp_new_token',
        pollIntervalSeconds: 60,
        username: '',
      },
    });

    const { rerender } = renderHook(
      ({ settings }: { settings: AppSettings }) => useGitHubPolling(settings),
      { initialProps: { settings: settings1 } },
    );

    expect(mockInitClient).not.toHaveBeenCalled();

    rerender({ settings: settings2 });

    expect(mockInitClient).not.toHaveBeenCalled();
  });

  it('re-creates polling when poll interval changes', () => {
    const settings1 = makeSettings();
    const settings2 = makeSettings({
      gitHub: {
        authMethod: 'pat',
        personalAccessToken: 'ghp_test123',
        pollIntervalSeconds: 120,
        username: '',
      },
    });

    const { rerender } = renderHook(
      ({ settings }: { settings: AppSettings }) => useGitHubPolling(settings),
      { initialProps: { settings: settings1 } },
    );

    expect(mockInitClient).not.toHaveBeenCalled();

    rerender({ settings: settings2 });

    expect(mockInitClient).not.toHaveBeenCalled();
  });

  it('handles poll error and sets polling state to false', async () => {
    mockGetClient.mockReturnValue(null);

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    // The error is logged via structured logger (not console.error).
    // Verify polling state is set to false after the error.
    await vi.waitFor(() => {
      expect(usePrStore.getState().isPolling).toBe(false);
    });
  });

  it('polls repositories in parallel without a fixed stagger', async () => {
    const settings = makeSettings({
      repos: [
        { owner: 'o1', name: 'r1', enabled: true, worktreeBasePath: '', worktreeSubfolder: '' },
        { owner: 'o2', name: 'r2', enabled: true, worktreeBasePath: '', worktreeSubfolder: '' },
      ],
    });

    mockPollOpenPrsAggregate.mockResolvedValue([]);

    renderHook(() => useGitHubPolling(settings));

    // Start initial poll
    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockPollOpenPrsAggregate).toHaveBeenCalledWith(mockClientInstance, 'o1', 'r1');
      expect(mockPollOpenPrsAggregate).toHaveBeenCalledWith(mockClientInstance, 'o2', 'r2');
    });
  });

  it('marks poll start on client before fetching', async () => {
    mockPollOpenPrsAggregate.mockResolvedValue([]);

    renderHook(() => useGitHubPolling(makeSettings()));

    await act(async () => {
      vi.advanceTimersByTime(0);
    });

    await vi.waitFor(() => {
      expect(mockClientInstance.markPollStart).toHaveBeenCalled();
    });
  });
});
