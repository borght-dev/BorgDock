import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubClient } from '../client';
import {
  bypassMergePullRequest,
  closePullRequest,
  enableAutoMerge,
  mergePullRequest,
  postComment,
  submitReview,
  toggleDraft,
} from '../mutations';
import { __resetRepoMergeConfigCacheForTests } from '../repo';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

function createMockClient() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    graphql: vi.fn(),
    getRateLimit: vi.fn(),
    isRateLimitLow: false,
  } as unknown as GitHubClient;
}

describe('enableAutoMerge', () => {
  beforeEach(() => {
    __resetRepoMergeConfigCacheForTests();
  });

  function target(client: GitHubClient, overrides: Record<string, unknown> = {}) {
    vi.mocked(client.graphql).mockResolvedValueOnce({
      repository: {
        pullRequest: {
          id: 'PR_42',
          headRefOid: 'reviewed-sha',
          mergeStateStatus: 'BLOCKED',
          state: 'OPEN',
          merged: false,
          autoMergeRequest: null,
          ...overrides,
        },
      },
    });
    vi.mocked(client.get).mockResolvedValue({ allow_squash_merge: true });
  }

  it('enables auto merge with the repository merge method and the reviewed head', async () => {
    const client = createMockClient();
    target(client);
    vi.mocked(client.graphql).mockResolvedValueOnce({
      enablePullRequestAutoMerge: {
        pullRequest: { merged: false, autoMergeRequest: { enabledAt: 'now' } },
      },
    });
    expect(await enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).toBe('enabled');
    expect(vi.mocked(client.graphql).mock.calls[1]).toEqual([
      expect.stringContaining('enablePullRequestAutoMerge'),
      { input: { pullRequestId: 'PR_42', expectedHeadOid: 'reviewed-sha', mergeMethod: 'SQUASH' } },
    ]);
  });

  it('merges immediately when GitHub reports all merge requirements met', async () => {
    const client = createMockClient();
    target(client, { mergeStateStatus: 'CLEAN' });
    vi.mocked(client.get).mockResolvedValue({
      allow_squash_merge: false,
      allow_merge_commit: false,
      allow_rebase_merge: true,
    });
    vi.mocked(client.graphql).mockResolvedValueOnce({
      mergePullRequest: { pullRequest: { merged: true, autoMergeRequest: null } },
    });
    expect(await enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).toBe('merged');
    expect(vi.mocked(client.graphql).mock.calls[1]).toEqual([
      expect.stringContaining('mergePullRequest'),
      { input: { pullRequestId: 'PR_42', expectedHeadOid: 'reviewed-sha', mergeMethod: 'REBASE' } },
    ]);
  });

  it.each([
    'UNSTABLE',
    'HAS_HOOKS',
  ])('merges at once when GitHub reports %s, which refuses auto merge', async (mergeStateStatus) => {
    const client = createMockClient();
    target(client, { mergeStateStatus });
    vi.mocked(client.graphql).mockResolvedValueOnce({
      mergePullRequest: { pullRequest: { merged: true, autoMergeRequest: null } },
    });
    expect(await enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).toBe('merged');
    expect(vi.mocked(client.graphql).mock.calls[1]?.[0]).toContain('mergePullRequest');
  });

  it('does not enable it twice when it was already enabled elsewhere', async () => {
    const client = createMockClient();
    target(client, { autoMergeRequest: { enabledAt: 'earlier' } });
    expect(await enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).toBe('enabled');
    expect(client.graphql).toHaveBeenCalledTimes(1);
    expect(client.get).not.toHaveBeenCalled();
  });

  it('refuses to enable auto merge on changes made after the review', async () => {
    const client = createMockClient();
    target(client, { headRefOid: 'new-sha' });
    await expect(enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).rejects.toThrow(
      'changed after your review',
    );
    expect(client.graphql).toHaveBeenCalledTimes(1);
  });

  it('surfaces repository or permission errors without attempting a bypass', async () => {
    const client = createMockClient();
    target(client);
    vi.mocked(client.graphql).mockRejectedValueOnce(new Error('Auto merge is not allowed'));
    await expect(enableAutoMerge(client, 'owner', 'repo', 42, 'reviewed-sha')).rejects.toThrow(
      'not allowed',
    );
    expect(client.put).not.toHaveBeenCalled();
  });
});

describe('mergePullRequest', () => {
  beforeEach(() => {
    __resetRepoMergeConfigCacheForTests();
  });

  it('auto-detects squash when the repo only allows squash merges', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockResolvedValueOnce({
      allow_merge_commit: false,
      allow_squash_merge: true,
      allow_rebase_merge: false,
    });
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, 'seen-head');

    expect(client.get).toHaveBeenCalledWith('repos/owner/repo');
    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'squash',
      sha: 'seen-head',
    });
  });

  it('auto-detects merge when the repo only allows merge commits', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockResolvedValueOnce({
      allow_merge_commit: true,
      allow_squash_merge: false,
      allow_rebase_merge: false,
    });
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, 'seen-head');

    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'merge',
      sha: 'seen-head',
    });
  });

  it('falls back to squash if the repo lookup fails', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockRejectedValueOnce(new Error('forbidden'));
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, 'seen-head');

    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'squash',
      sha: 'seen-head',
    });
  });

  it('respects an explicit squash method without fetching repo config', async () => {
    const client = createMockClient();
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, 'seen-head', 'squash');

    expect(client.get).not.toHaveBeenCalled();
    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'squash',
      sha: 'seen-head',
    });
  });

  it('respects an explicit rebase method without fetching repo config', async () => {
    const client = createMockClient();
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, 'seen-head', 'rebase');

    expect(client.get).not.toHaveBeenCalled();
    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'rebase',
      sha: 'seen-head',
    });
  });

  it('leaves the commit out when the PR was read without one', async () => {
    const client = createMockClient();
    vi.mocked(client.put).mockResolvedValueOnce(undefined);

    await mergePullRequest(client, 'owner', 'repo', 42, undefined, 'squash');

    expect(client.put).toHaveBeenCalledWith('repos/owner/repo/pulls/42/merge', {
      merge_method: 'squash',
    });
  });

  it('propagates errors from the client', async () => {
    const client = createMockClient();
    vi.mocked(client.put).mockRejectedValueOnce(new Error('Merge conflict'));

    await expect(
      mergePullRequest(client, 'owner', 'repo', 42, 'seen-head', 'squash'),
    ).rejects.toThrow('Merge conflict');
  });
});

describe('closePullRequest', () => {
  it('closes a PR by patching state to closed', async () => {
    const client = createMockClient();
    vi.mocked(client.patch).mockResolvedValueOnce(undefined);

    await closePullRequest(client, 'owner', 'repo', 42);

    expect(client.patch).toHaveBeenCalledWith('repos/owner/repo/pulls/42', {
      state: 'closed',
    });
  });

  it('propagates errors from the client', async () => {
    const client = createMockClient();
    vi.mocked(client.patch).mockRejectedValueOnce(new Error('Not authorized'));

    await expect(closePullRequest(client, 'owner', 'repo', 42)).rejects.toThrow('Not authorized');
  });
});

describe('toggleDraft', () => {
  it('converts PR to draft when isDraft is true', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockResolvedValueOnce({ node_id: 'PR_node123' });
    vi.mocked(client.graphql).mockResolvedValueOnce({
      convertPullRequestToDraft: { pullRequest: { id: 'PR_node123' } },
    });

    await toggleDraft(client, 'owner', 'repo', 42, true);

    expect(client.get).toHaveBeenCalledWith('repos/owner/repo/pulls/42');
    expect(client.graphql).toHaveBeenCalledWith(
      expect.stringContaining('convertPullRequestToDraft'),
      { pullRequestId: 'PR_node123' },
    );
  });

  it('marks PR as ready for review when isDraft is false', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockResolvedValueOnce({ node_id: 'PR_node456' });
    vi.mocked(client.graphql).mockResolvedValueOnce({
      markPullRequestReadyForReview: { pullRequest: { id: 'PR_node456' } },
    });

    await toggleDraft(client, 'owner', 'repo', 42, false);

    expect(client.get).toHaveBeenCalledWith('repos/owner/repo/pulls/42');
    expect(client.graphql).toHaveBeenCalledWith(
      expect.stringContaining('markPullRequestReadyForReview'),
      { pullRequestId: 'PR_node456' },
    );
  });

  it('propagates errors from get', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockRejectedValueOnce(new Error('Not found'));

    await expect(toggleDraft(client, 'owner', 'repo', 42, true)).rejects.toThrow('Not found');
  });

  it('propagates errors from graphql', async () => {
    const client = createMockClient();
    vi.mocked(client.get).mockResolvedValueOnce({ node_id: 'PR_node789' });
    vi.mocked(client.graphql).mockRejectedValueOnce(new Error('GraphQL error'));

    await expect(toggleDraft(client, 'owner', 'repo', 42, true)).rejects.toThrow('GraphQL error');
  });
});

describe('submitReview', () => {
  it('posts line comments together with the exact reviewed commit', async () => {
    const client = createMockClient();
    const review = {
      commit_id: 'reviewed-sha',
      comments: [
        { path: 'src/a.ts', line: 7, side: 'LEFT' as const, body: 'Please retain this behavior.' },
      ],
    };
    await submitReview(client, 'owner', 'repo', 42, 'COMMENT', 'Overall feedback', review);
    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/pulls/42/reviews', {
      event: 'COMMENT',
      body: 'Overall feedback',
      ...review,
    });
  });
  it('submits an APPROVE review', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockResolvedValueOnce(undefined);

    await submitReview(client, 'owner', 'repo', 42, 'APPROVE', 'Looks good!');

    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/pulls/42/reviews', {
      event: 'APPROVE',
      body: 'Looks good!',
    });
  });

  it('submits a REQUEST_CHANGES review', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockResolvedValueOnce(undefined);

    await submitReview(client, 'owner', 'repo', 42, 'REQUEST_CHANGES', 'Please fix the bug');

    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/pulls/42/reviews', {
      event: 'REQUEST_CHANGES',
      body: 'Please fix the bug',
    });
  });

  it('submits a COMMENT review', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockResolvedValueOnce(undefined);

    await submitReview(client, 'owner', 'repo', 42, 'COMMENT', 'Interesting approach');

    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/pulls/42/reviews', {
      event: 'COMMENT',
      body: 'Interesting approach',
    });
  });

  it('submits review without body', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockResolvedValueOnce(undefined);

    await submitReview(client, 'owner', 'repo', 42, 'APPROVE');

    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/pulls/42/reviews', {
      event: 'APPROVE',
      body: undefined,
    });
  });

  it('propagates errors from the client', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockRejectedValueOnce(new Error('Forbidden'));

    await expect(submitReview(client, 'owner', 'repo', 42, 'APPROVE')).rejects.toThrow('Forbidden');
  });
});

describe('bypassMergePullRequest', () => {
  it('invokes run_gh_command with correct args', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const mockedInvoke = vi.mocked(invoke);
    mockedInvoke.mockResolvedValueOnce(undefined);

    await bypassMergePullRequest('owner', 'repo', 42);

    expect(mockedInvoke).toHaveBeenCalledWith('run_gh_command', {
      args: ['pr', 'merge', '42', '--squash', '--admin', '--repo', 'owner/repo'],
    });
  });

  it('refuses to merge a head other than the reviewed one', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const mockedInvoke = vi.mocked(invoke);
    mockedInvoke.mockResolvedValueOnce(undefined);

    await bypassMergePullRequest('owner', 'repo', 42, 'abc123');

    expect(mockedInvoke).toHaveBeenCalledWith('run_gh_command', {
      args: [
        'pr',
        'merge',
        '42',
        '--squash',
        '--admin',
        '--repo',
        'owner/repo',
        '--match-head-commit',
        'abc123',
      ],
    });
  });

  it('propagates errors from invoke', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const mockedInvoke = vi.mocked(invoke);
    mockedInvoke.mockRejectedValueOnce(new Error('gh not found'));

    await expect(bypassMergePullRequest('owner', 'repo', 42)).rejects.toThrow('gh not found');
  });
});

describe('postComment', () => {
  it('posts a comment to a PR via issue comments API', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockResolvedValueOnce(undefined);

    await postComment(client, 'owner', 'repo', 42, 'Hello world');

    expect(client.post).toHaveBeenCalledWith('repos/owner/repo/issues/42/comments', {
      body: 'Hello world',
    });
  });

  it('propagates errors from the client', async () => {
    const client = createMockClient();
    vi.mocked(client.post).mockRejectedValueOnce(new Error('Server error'));

    await expect(postComment(client, 'owner', 'repo', 42, 'test')).rejects.toThrow('Server error');
  });
});
