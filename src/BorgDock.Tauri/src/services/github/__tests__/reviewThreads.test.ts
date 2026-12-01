import { describe, expect, it, vi } from 'vitest';
import {
  buildSnippetFromPatch,
  getReviewThreads,
  REVIEW_THREADS_QUERY,
  replyToReviewThread,
  resolveReviewThread,
  snippetFromDiffHunk,
  unresolveReviewThread,
} from '../reviewThreads';

describe('buildSnippetFromPatch', () => {
  it('extracts ±2 lines centered on the anchor', () => {
    const patch = [
      '@@ -10,4 +10,5 @@',
      ' line 10 context',
      '-line 11 deleted',
      '+line 11 added',
      '+line 12 added',
      ' line 13 context',
    ].join('\n');
    const snippet = buildSnippetFromPatch(patch, 12);
    const anchor = snippet.find((s) => s.isAnchor);
    expect(anchor).toBeDefined();
    expect(anchor!.lineNumber).toBe(12);
    expect(anchor!.marker).toBe('+');
    expect(snippet.length).toBeGreaterThanOrEqual(2);
    expect(snippet.length).toBeLessThanOrEqual(6);
  });

  it('finds a thread on a removed line by its old number', () => {
    const patch = '@@ -10,2 +10,2 @@\n-old();\n+new();\n same();';
    const anchor = buildSnippetFromPatch(patch, 10, 'LEFT').find((s) => s.isAnchor);
    expect(anchor).toMatchObject({ lineNumber: 10, marker: '-', text: 'old();' });
  });

  it('returns just the anchor line when the patch is unavailable', () => {
    const snippet = buildSnippetFromPatch(undefined, 42);
    expect(snippet).toEqual([{ lineNumber: 42, marker: ' ', text: '', isAnchor: true }]);
  });
});

describe('snippetFromDiffHunk', () => {
  it('ends at the commented line, numbered from the hunk header', () => {
    const hunk = '@@ -1,3 +1,4 @@\n a\n b\n+c\n+d';
    expect(snippetFromDiffHunk(hunk)).toEqual([
      { lineNumber: 2, marker: ' ', text: 'b', isAnchor: false },
      { lineNumber: 3, marker: '+', text: 'c', isAnchor: false },
      { lineNumber: 4, marker: '+', text: 'd', isAnchor: true },
    ]);
    expect(snippetFromDiffHunk(undefined)).toBeNull();
  });
});

describe('REVIEW_THREADS_QUERY', () => {
  it('queries pullRequest.reviewThreads.nodes with the fields we need', () => {
    expect(REVIEW_THREADS_QUERY).toContain('reviewThreads');
    expect(REVIEW_THREADS_QUERY).toContain('isResolved');
    expect(REVIEW_THREADS_QUERY).toContain('comments');
    expect(REVIEW_THREADS_QUERY).toContain('databaseId');
  });
});

describe('getReviewThreads', () => {
  it('maps GraphQL response into ReviewThread[]', async () => {
    const fakeClient = {
      graphql: vi.fn(async () => ({
        repository: {
          pullRequest: {
            reviewThreads: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  id: 'PRT_a',
                  isResolved: true,
                  resolvedBy: { login: 'kvb' },
                  path: 'src/foo.ts',
                  line: 12,
                  comments: {
                    nodes: [
                      {
                        id: 'PRC_a1',
                        databaseId: 111,
                        author: { login: 'someone', __typename: 'User' },
                        body: '**suggestion**: rename',
                        createdAt: '2026-05-01T00:00:00Z',
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      })),
    };
    const filePatches = new Map<string, string | undefined>([
      ['src/foo.ts', '@@ -10,3 +10,3 @@\n line 10\n-line 11\n+line 12'],
    ]);
    const threads = await getReviewThreads(fakeClient as never, 'o', 'r', 1, filePatches);
    expect(threads).toHaveLength(1);
    expect(threads[0]!.id).toBe('PRT_a');
    expect(threads[0]!.isResolved).toBe(true);
    expect(threads[0]!.resolvedBy).toBe('kvb');
    expect(threads[0]!.comments[0]!.severity).toBe('suggestion');
    expect(threads[0]!.comments[0]!.authorIsBot).toBe(false);
    expect(threads[0]!.snippet.length).toBeGreaterThanOrEqual(1);
  });
});

describe('getReviewThreads, outdated and removed lines', () => {
  it('keeps the side, the original line and the code an outdated thread was on', async () => {
    const fakeClient = {
      graphql: vi.fn(async () => ({
        repository: {
          pullRequest: {
            reviewThreads: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                {
                  id: 'PRT_old',
                  isResolved: false,
                  isOutdated: true,
                  resolvedBy: null,
                  path: 'src/foo.ts',
                  line: null,
                  originalLine: 7,
                  diffSide: 'RIGHT',
                  comments: {
                    nodes: [
                      {
                        id: 'PRC_1',
                        databaseId: 5,
                        author: { login: 'acme-bot', __typename: 'Bot' },
                        body: 'Rename it',
                        bodyHTML: '<p>Rename it</p>',
                        url: 'https://github.com/o/r/pull/1#discussion_r5',
                        diffHunk: '@@ -6,1 +6,2 @@\n keep();\n+gone();',
                        createdAt: '2026-11-01T00:00:00Z',
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      })),
    };
    const [thread] = await getReviewThreads(fakeClient as never, 'o', 'r', 1, new Map());
    expect(thread).toMatchObject({
      line: 0,
      side: 'RIGHT',
      originalLine: 7,
      isOutdated: true,
      comments: [
        {
          authorIsBot: true,
          bodyHtml: '<p>Rename it</p>',
          url: 'https://github.com/o/r/pull/1#discussion_r5',
        },
      ],
    });
    expect(thread!.snippet.at(-1)).toMatchObject({
      text: 'gone();',
      isAnchor: true,
      lineNumber: 7,
    });
  });
});

describe('replyToReviewThread', () => {
  it('posts the reply to the thread', async () => {
    const fakeClient = { graphql: vi.fn(async () => ({})) };
    await replyToReviewThread(fakeClient as never, 'PRT_a', 'Done');
    const [query, variables] = fakeClient.graphql.mock.calls[0] as unknown as [string, unknown];
    expect(query).toContain('addPullRequestReviewThreadReply');
    expect(variables).toEqual({ threadId: 'PRT_a', body: 'Done' });
  });
});

describe('resolveReviewThread / unresolveReviewThread', () => {
  it('issues the resolve mutation', async () => {
    const fakeClient = { graphql: vi.fn(async () => ({})) };
    await resolveReviewThread(fakeClient as never, 'PRT_a');
    expect(fakeClient.graphql).toHaveBeenCalled();
    const firstCall = fakeClient.graphql.mock.calls[0] as unknown as [string, unknown];
    expect(firstCall[0]).toContain('resolveReviewThread');
    expect(firstCall[1]).toEqual({ threadId: 'PRT_a' });
  });

  it('issues the unresolve mutation', async () => {
    const fakeClient = { graphql: vi.fn(async () => ({})) };
    await unresolveReviewThread(fakeClient as never, 'PRT_a');
    const firstCall = fakeClient.graphql.mock.calls[0] as unknown as [string, unknown];
    expect(firstCall[0]).toContain('unresolveReviewThread');
  });
});
