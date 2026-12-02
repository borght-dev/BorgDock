import { describe, expect, it, vi } from 'vitest';
import { GitHubClient } from '../client';
import { planPrSearch, searchPullRequests, searchQueries } from '../search';

function makeNode(overrides: Record<string, unknown> = {}) {
  return {
    number: 1,
    title: 'Narrow rule globs',
    body: '',
    url: 'https://github.com/acme/shop/pull/1',
    state: 'MERGED',
    isDraft: false,
    mergeable: 'UNKNOWN',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-02T00:00:00Z',
    closedAt: '2026-11-02T00:00:00Z',
    mergedAt: '2026-11-02T00:00:00Z',
    additions: 10,
    deletions: 5,
    changedFiles: 2,
    author: { login: 'octocat', avatarUrl: '' },
    baseRefName: 'main',
    headRefName: 'feature',
    headRefOid: 'sha1',
    labels: { nodes: [] },
    reviewRequests: { nodes: [] },
    commits: { totalCount: 1, nodes: [{ commit: { statusCheckRollup: null } }] },
    latestReviews: { nodes: [] },
    comments: { totalCount: 0 },
    reviewThreads: { totalCount: 0 },
    repository: { owner: { login: 'acme' }, name: 'shop' },
    ...overrides,
  };
}

function makeClient(answer: (query: string, variables?: Record<string, unknown>) => unknown) {
  const client = new GitHubClient(vi.fn().mockResolvedValue('t'));
  const graphql = vi
    .spyOn(client, 'graphql')
    .mockImplementation(async (query, variables) => answer(query, variables) as never);
  return { client, graphql };
}

const REPOS = [
  { owner: 'acme', name: 'shop' },
  { owner: 'acme', name: 'api' },
];

describe('planPrSearch', () => {
  it('reads a pull request URL as that pull request', () => {
    expect(planPrSearch('https://github.com/acme/shop/pull/7566')).toEqual({
      kind: 'url',
      owner: 'acme',
      repo: 'shop',
      number: 7566,
    });
  });

  it('reads a number, with or without #, as a number', () => {
    expect(planPrSearch('#42')).toEqual({ kind: 'number', number: 42 });
    expect(planPrSearch('42')).toEqual({ kind: 'number', number: 42 });
  });

  it('asks nothing for one letter, else searches the text', () => {
    expect(planPrSearch(' a ')).toBeNull();
    expect(planPrSearch('rule globs')).toEqual({ kind: 'text', text: 'rule globs' });
  });
});

describe('searchQueries', () => {
  it('names every repository after the text', () => {
    expect(searchQueries('globs', REPOS)).toEqual(['is:pr globs repo:acme/shop repo:acme/api']);
  });

  it('splits repositories so no query passes 256 characters', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ owner: 'acme', name: `service-${i}` }));
    const queries = searchQueries('globs', many);
    expect(queries.length).toBeGreaterThan(1);
    for (const query of queries) expect(query.length).toBeLessThanOrEqual(256);
    expect(queries.every((q) => q.startsWith('is:pr globs repo:'))).toBe(true);
  });

  it('drops quotes so the text stays one search', () => {
    expect(searchQueries('"globs"', REPOS.slice(0, 1))).toEqual(['is:pr globs repo:acme/shop']);
  });
});

describe('searchPullRequests', () => {
  it('maps search hits to pull requests of their own repository, newest first', async () => {
    const { client, graphql } = makeClient(() => ({
      search: {
        nodes: [
          makeNode({ number: 1, updatedAt: '2026-11-01T00:00:00Z' }),
          {},
          makeNode({
            number: 2,
            updatedAt: '2026-11-03T00:00:00Z',
            repository: { owner: { login: 'acme' }, name: 'api' },
          }),
        ],
      },
    }));
    const prs = await searchPullRequests({ kind: 'text', text: 'globs' }, REPOS, () => client);
    expect(graphql).toHaveBeenCalledOnce();
    expect(graphql.mock.calls[0]![1]).toEqual({
      query: 'is:pr globs repo:acme/shop repo:acme/api',
      first: 20,
    });
    expect(prs.map((p) => `${p.pullRequest.repoName}#${p.pullRequest.number}`)).toEqual([
      'api#2',
      'shop#1',
    ]);
    expect(prs[1]!.pullRequest.state).toBe('merged');
    expect(prs[1]!.pullRequest.mergedAt).toBe('2026-11-02T00:00:00Z');
  });

  it('reads a number in every repository and keeps the ones that have it', async () => {
    const { client, graphql } = makeClient(() => ({
      r0: { pullRequest: makeNode({ number: 9 }) },
      r1: { pullRequest: null },
    }));
    const prs = await searchPullRequests({ kind: 'number', number: 9 }, REPOS, () => client);
    expect(graphql.mock.calls[0]![2]).toEqual({ partial: true });
    expect(graphql.mock.calls[0]![0]).toContain('pullRequest(number: 9)');
    expect(prs).toHaveLength(1);
    expect(prs[0]!.pullRequest.number).toBe(9);
  });

  it('searches once per account', async () => {
    const first = makeClient(() => ({ search: { nodes: [makeNode({ number: 1 })] } }));
    const second = makeClient(() => ({
      search: {
        nodes: [makeNode({ number: 2, repository: { owner: { login: 'acme' }, name: 'api' } })],
      },
    }));
    const prs = await searchPullRequests({ kind: 'text', text: 'globs' }, REPOS, (_o, repo) =>
      repo === 'shop' ? first.client : second.client,
    );
    expect(first.graphql.mock.calls[0]![1]).toMatchObject({ query: 'is:pr globs repo:acme/shop' });
    expect(second.graphql.mock.calls[0]![1]).toMatchObject({ query: 'is:pr globs repo:acme/api' });
    expect(prs).toHaveLength(2);
  });

  it('rejects when every search failed, and keeps what one account found', async () => {
    const broken = makeClient(() => {
      throw new Error('rate limited');
    });
    await expect(
      searchPullRequests({ kind: 'text', text: 'globs' }, REPOS, () => broken.client),
    ).rejects.toThrow('rate limited');

    const working = makeClient(() => ({ search: { nodes: [makeNode()] } }));
    const prs = await searchPullRequests({ kind: 'text', text: 'globs' }, REPOS, (_o, repo) =>
      repo === 'shop' ? working.client : broken.client,
    );
    expect(prs).toHaveLength(1);
  });

  it('says so when no account can read the repositories', async () => {
    await expect(
      searchPullRequests({ kind: 'text', text: 'globs' }, REPOS, () => null),
    ).rejects.toThrow('GitHub is not set up.');
  });

  it('reads a pull request URL from its own repository, configured or not', async () => {
    const { client } = makeClient(() => ({
      r0: { pullRequest: makeNode({ repository: { owner: { login: 'other' }, name: 'tool' } }) },
    }));
    const clientFor = vi.fn(() => client);
    const prs = await searchPullRequests(
      { kind: 'url', owner: 'other', repo: 'tool', number: 1 },
      REPOS,
      clientFor,
    );
    expect(clientFor).toHaveBeenCalledWith('other', 'tool');
    expect(prs[0]!.pullRequest.repoOwner).toBe('other');
  });
});
