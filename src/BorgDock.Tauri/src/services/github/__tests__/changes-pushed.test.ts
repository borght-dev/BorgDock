import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_ME, listPr } from '@/components/pr/__fixtures__/pr-list-data';
import type { PrReview, PullRequestWithChecks } from '@/types';
import {
  annotateChangesPushed,
  CHECKS_PER_POLL,
  RETRY_AFTER_MS,
  resetChangesPushed,
} from '../changes-pushed';
import { GitHubApiError, type GitHubClient } from '../client';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();

function requested(number: number, over: Partial<PrReview> = {}): PullRequestWithChecks {
  const pr = listPr({ number, title: `PR ${number}`, repo: 'acme/app', author: 'mira' }, NOW);
  const review: PrReview = {
    id: 900 + number,
    authorLogin: FIXTURE_ME,
    state: 'changesRequested',
    commitSha: 'reviewed',
    submittedAt: at(10),
    ...over,
  };
  return { ...pr, pullRequest: { ...pr.pullRequest, opinionatedReviews: [review] } };
}

interface CommitSpec {
  oid: string;
  parents: string[];
  login?: string | null;
  name?: string;
  hoursAgo?: number;
  message?: string;
}

function commitsAnswer(commits: CommitSpec[]) {
  return {
    repository: {
      pullRequest: {
        baseRefOid: 'base-tip',
        commits: {
          nodes: commits.map((c) => ({
            commit: {
              oid: c.oid,
              committedDate: at(c.hoursAgo ?? 1),
              messageHeadline: c.message ?? `commit ${c.oid}`,
              parents: { totalCount: c.parents.length, nodes: c.parents.map((oid) => ({ oid })) },
              author: {
                name: c.name ?? 'Mira',
                email: 'mira@example.com',
                user: c.login === null ? null : { login: c.login ?? 'mira' },
              },
            },
          })),
        },
      },
    },
  };
}

function clientWith(
  graphql: (variables: { number: number }) => unknown,
  get: (path: string) => unknown = () => ({ files: [] }),
) {
  const client = {
    graphql: vi.fn(async (_query: string, variables: { number: number }) => graphql(variables)),
    get: vi.fn(async (path: string) => get(path)),
  };
  return client as unknown as GitHubClient & typeof client;
}

const options = { login: FIXTURE_ME, previous: () => undefined, now: NOW };

beforeEach(() => {
  resetChangesPushed();
});

describe('annotateChangesPushed', () => {
  it('marks a PR whose author committed after my request', async () => {
    const client = clientWith(() =>
      commitsAnswer([
        { oid: 'reviewed', parents: ['base'], hoursAgo: 12 },
        { oid: 'sha1', parents: ['reviewed'], message: 'Handle the empty cart' },
      ]),
    );
    const [pr] = await annotateChangesPushed(client, [requested(1)], options);
    expect(pr?.changesPushed).toMatchObject({
      reviewer: FIXTURE_ME,
      reviewId: 901,
      headSha: 'sha1',
      pushed: true,
      commits: 1,
      latestMessage: 'Handle the empty cart',
    });
    expect(client.get).not.toHaveBeenCalled();
  });

  it('keeps an Update branch merge from counting', async () => {
    const client = clientWith(() =>
      commitsAnswer([
        { oid: 'reviewed', parents: ['base'], hoursAgo: 12 },
        { oid: 'sha1', parents: ['reviewed', 'main-tip'], message: "Merge branch 'main'" },
      ]),
    );
    const [pr] = await annotateChangesPushed(client, [requested(1)], options);
    expect(pr?.changesPushed).toMatchObject({ pushed: false, commits: 0, ignored: ['merge'] });
  });

  it('compares the diffs when the branch was rewritten, and ignores a plain rebase', async () => {
    const patch = '@@ -1 +1 @@\n-a\n+b';
    const client = clientWith(
      () => commitsAnswer([{ oid: 'sha1', parents: ['base2'], message: 'Faster login' }]),
      (path) => ({
        files: [
          {
            filename: 'a.ts',
            status: 'modified',
            patch: path.endsWith('...reviewed') ? patch : `@@ -5 +5 @@\n-a\n+b`,
          },
        ],
      }),
    );
    const [pr] = await annotateChangesPushed(client, [requested(1)], options);
    expect(client.get.mock.calls.map(([path]) => path)).toEqual([
      'repos/acme/app/compare/base-tip...reviewed',
      'repos/acme/app/compare/base-tip...sha1',
    ]);
    expect(pr?.changesPushed).toMatchObject({ pushed: false, ignored: ['rebase'] });
  });

  it('counts a force-push that changed the diff', async () => {
    const client = clientWith(
      () => commitsAnswer([{ oid: 'sha1', parents: ['base2'], message: 'Faster login' }]),
      (path) => ({
        files: [
          {
            filename: 'a.ts',
            status: 'modified',
            patch: path.endsWith('...reviewed') ? '-a\n+b' : '-a\n+c',
          },
        ],
      }),
    );
    const [pr] = await annotateChangesPushed(client, [requested(1)], options);
    expect(pr?.changesPushed).toMatchObject({ pushed: true, commits: null });
  });

  it('counts a force-push when GitHub no longer has the reviewed commit', async () => {
    const client = clientWith(
      () => commitsAnswer([{ oid: 'sha1', parents: ['base2'] }]),
      (path) => {
        if (path.endsWith('...reviewed')) throw new GitHubApiError('No commit found', 404);
        return { files: [] };
      },
    );
    const [pr] = await annotateChangesPushed(client, [requested(1)], options);
    expect(pr?.changesPushed).toMatchObject({ pushed: true, commits: null });
  });

  it('reads each request and head once', async () => {
    const client = clientWith(() =>
      commitsAnswer([
        { oid: 'reviewed', parents: ['base'], hoursAgo: 12 },
        { oid: 'sha1', parents: ['reviewed'] },
      ]),
    );
    await annotateChangesPushed(client, [requested(1)], options);
    const [again] = await annotateChangesPushed(client, [requested(1)], options);
    expect(client.graphql).toHaveBeenCalledTimes(1);
    expect(again?.changesPushed?.pushed).toBe(true);
  });

  it('reuses the verdict the store already had for the same request and head', async () => {
    const client = clientWith(() => {
      throw new Error('should not read');
    });
    const known = {
      ...requested(1),
      changesPushed: {
        reviewer: FIXTURE_ME,
        reviewId: 901,
        reviewedSha: 'reviewed',
        headSha: 'sha1',
        requestedAt: at(10),
        pushed: true,
        commits: 3,
        pushedAt: at(1),
        latestMessage: 'x',
        ignored: [],
      },
    };
    const [pr] = await annotateChangesPushed(client, [requested(1)], {
      ...options,
      previous: () => known,
    });
    expect(pr?.changesPushed?.commits).toBe(3);
    expect(client.graphql).not.toHaveBeenCalled();
  });

  it('drops a verdict for an older head while the new one waits', async () => {
    const client = clientWith(() => {
      throw new Error('GitHub is down');
    });
    const stale = { ...requested(1), changesPushed: { headSha: 'older' } } as PullRequestWithChecks;
    const [pr] = await annotateChangesPushed(client, [stale], options);
    expect(pr?.changesPushed).toBeUndefined();
  });

  it('backs off after a failed read', async () => {
    const client = clientWith(() => {
      throw new Error('GitHub is down');
    });
    await annotateChangesPushed(client, [requested(1)], options);
    await annotateChangesPushed(client, [requested(1)], { ...options, now: NOW + HOUR / 12 });
    expect(client.graphql).toHaveBeenCalledTimes(1);
    await annotateChangesPushed(client, [requested(1)], {
      ...options,
      now: NOW + RETRY_AFTER_MS + 1,
    });
    expect(client.graphql).toHaveBeenCalledTimes(2);
  });

  it(`reads at most ${CHECKS_PER_POLL} PRs per call`, async () => {
    const client = clientWith(({ number }) =>
      commitsAnswer([
        { oid: 'reviewed', parents: ['base'], hoursAgo: 12 },
        { oid: `sha${number}`, parents: ['reviewed'] },
      ]),
    );
    const prs = Array.from({ length: CHECKS_PER_POLL + 2 }, (_, i) => requested(i + 1));
    const annotated = await annotateChangesPushed(client, prs, options);
    expect(client.graphql).toHaveBeenCalledTimes(CHECKS_PER_POLL);
    expect(annotated.filter((pr) => pr.changesPushed).length).toBe(CHECKS_PER_POLL);
  });

  it('leaves PRs without a standing request of mine alone', async () => {
    const client = clientWith(() => {
      throw new Error('should not read');
    });
    const plain = listPr({ number: 3, title: 'x', repo: 'acme/app', author: 'mira' }, NOW);
    const theirs = requested(4, { authorLogin: 'sasha' });
    const [a, b] = await annotateChangesPushed(client, [plain, theirs], options);
    expect(a).toBe(plain);
    expect(b).toBe(theirs);
  });
});
