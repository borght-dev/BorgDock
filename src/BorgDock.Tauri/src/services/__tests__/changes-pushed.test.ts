import { describe, expect, it } from 'vitest';
import { changesPushedOn, FIXTURE_ME, listPr } from '@/components/pr/__fixtures__/pr-list-data';
import {
  type ChangeSetFile,
  COMPARE_FILE_LIMIT,
  changeRequestBy,
  changeRequestToCheck,
  changesPushedOf,
  changesPushedReason,
  commitsAfter,
  type PrCommitNode,
  sameChangeSet,
  verdictFromCommits,
  verdictFromRewrite,
  verdictKey,
} from '@/services/changes-pushed';
import type { PrReview, PullRequestWithChecks } from '@/types';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();

function pr(spec: { author?: string; isDraft?: boolean } = {}): PullRequestWithChecks {
  return listPr(
    { number: 12, title: 'Faster login', repo: 'acme/app', author: 'mira', ...spec },
    NOW,
  );
}

function request(over: Partial<PrReview> = {}): PrReview {
  return {
    id: 501,
    authorLogin: FIXTURE_ME,
    state: 'changesRequested',
    commitSha: 'c1',
    submittedAt: at(10),
    ...over,
  };
}

function withReviews(
  base: PullRequestWithChecks,
  reviews: { latest?: PrReview[]; opinionated?: PrReview[] },
): PullRequestWithChecks {
  return {
    ...base,
    pullRequest: {
      ...base.pullRequest,
      latestReviews: reviews.latest,
      opinionatedReviews: reviews.opinionated,
    },
  };
}

function commit(oid: string, parents: string[], over: Partial<PrCommitNode> = {}): PrCommitNode {
  return {
    oid,
    parents,
    parentCount: parents.length,
    committedDate: at(1),
    messageHeadline: `commit ${oid}`,
    authorLogin: 'mira',
    authorName: 'Mira',
    authorEmail: 'mira@example.com',
    ...over,
  };
}

describe('changeRequestBy', () => {
  it('keeps a request for changes that a later thread reply hid from latestReviews', () => {
    const replied = withReviews(pr(), {
      latest: [request({ state: 'commented', commitSha: 'c1' })],
      opinionated: [request()],
    });
    expect(changeRequestBy(replied.pullRequest, FIXTURE_ME)?.id).toBe(501);
  });

  it('falls back to latestReviews when the read had no opinionated reviews', () => {
    const rest = withReviews(pr(), { latest: [request()] });
    expect(changeRequestBy(rest.pullRequest, FIXTURE_ME)?.id).toBe(501);
  });

  it('is null after an approval, for someone else, or without the reviewed commit', () => {
    const approved = withReviews(pr(), { opinionated: [request({ state: 'approved' })] });
    expect(changeRequestBy(approved.pullRequest, FIXTURE_ME)).toBeNull();
    const theirs = withReviews(pr(), { opinionated: [request({ authorLogin: 'sasha' })] });
    expect(changeRequestBy(theirs.pullRequest, FIXTURE_ME)).toBeNull();
    const noCommit = withReviews(pr(), { opinionated: [request({ commitSha: undefined })] });
    expect(changeRequestBy(noCommit.pullRequest, FIXTURE_ME)).toBeNull();
  });
});

describe('changeRequestToCheck', () => {
  it('asks for a check once the head moved off the reviewed commit', () => {
    const moved = withReviews(pr(), { opinionated: [request()] });
    expect(changeRequestToCheck(moved, FIXTURE_ME)?.id).toBe(501);
  });

  it('skips a head that did not move, my own PR, a draft and a closed PR', () => {
    const still = withReviews(pr(), { opinionated: [request({ commitSha: 'sha12' })] });
    expect(changeRequestToCheck(still, FIXTURE_ME)).toBeNull();
    const mine = withReviews(pr({ author: FIXTURE_ME }), { opinionated: [request()] });
    expect(changeRequestToCheck(mine, FIXTURE_ME)).toBeNull();
    const draft = withReviews(pr({ isDraft: true }), { opinionated: [request()] });
    expect(changeRequestToCheck(draft, FIXTURE_ME)).toBeNull();
    const closed = withReviews(
      listPr({ number: 12, title: 'x', repo: 'acme/app', author: 'mira', closedHoursAgo: 1 }, NOW),
      { opinionated: [request()] },
    );
    expect(changeRequestToCheck(closed, FIXTURE_ME)).toBeNull();
  });
});

describe('commitsAfter', () => {
  it('returns the commits that are not the reviewed one or its ancestors', () => {
    const commits = [commit('a', ['base']), commit('b', ['a']), commit('c', ['b'])];
    expect(commitsAfter(commits, 'a')?.map((c) => c.oid)).toEqual(['b', 'c']);
    expect(commitsAfter(commits, 'c')).toEqual([]);
  });

  it('keeps a merge of the base after the review, whatever came in with it', () => {
    // Update branch: the merge's second parent is on the base, outside the PR's commits.
    const commits = [commit('a', ['base']), commit('m', ['a', 'main9'])];
    expect(commitsAfter(commits, 'a')?.map((c) => c.oid)).toEqual(['m']);
  });

  it('is null when the reviewed commit is gone (a force-push)', () => {
    expect(commitsAfter([commit('a2', ['base2'])], 'a')).toBeNull();
  });
});

describe('verdictFromCommits', () => {
  const input = { pr: pr().pullRequest, review: request() };

  it('counts commits by the author after the request', () => {
    const verdict = verdictFromCommits(input, [
      commit('b', ['a'], { committedDate: at(3), messageHeadline: 'Rename the handler' }),
      commit('c', ['b'], { committedDate: at(2), messageHeadline: 'Cover the empty case' }),
    ]);
    expect(verdict).toMatchObject({
      reviewer: FIXTURE_ME,
      reviewId: 501,
      reviewedSha: 'c1',
      headSha: 'sha12',
      pushed: true,
      commits: 2,
      pushedAt: at(2),
      latestMessage: 'Cover the empty case',
      ignored: [],
    });
  });

  it('ignores merges, bots, my own commits and commits older than the request', () => {
    const verdict = verdictFromCommits(input, [
      commit('m', ['a', 'main9'], { messageHeadline: "Merge branch 'main' into feature" }),
      commit('f', ['m'], { authorLogin: null, authorName: 'github-actions[bot]' }),
      commit('g', ['f'], {
        authorLogin: null,
        authorName: 'Formatter',
        authorEmail: '41898282+fmt[bot]@users.noreply.github.com',
      }),
      commit('s', ['g'], { authorLogin: FIXTURE_ME }),
      commit('o', ['s'], { committedDate: at(11) }),
    ]);
    expect(verdict.pushed).toBe(false);
    expect(verdict.commits).toBe(0);
    expect(verdict.ignored).toEqual(['merge', 'bot', 'reviewer', 'earlier']);
  });

  it('counts a commit applied from a suggestion: the author made it', () => {
    const verdict = verdictFromCommits(input, [
      commit('s', ['a'], { messageHeadline: 'Apply suggestions from code review' }),
    ]);
    expect(verdict).toMatchObject({ pushed: true, commits: 1 });
  });
});

describe('verdictFromRewrite', () => {
  const input = { pr: pr().pullRequest, review: request() };
  const head = commit('sha12', ['base2'], {
    committedDate: at(1),
    messageHeadline: 'Faster login',
  });

  it('counts a force-push that changed the PR', () => {
    expect(verdictFromRewrite(input, false, head)).toMatchObject({
      pushed: true,
      commits: null,
      pushedAt: at(1),
      latestMessage: 'Faster login',
    });
  });

  it('ignores a rebase that left the changes as they were', () => {
    expect(verdictFromRewrite(input, true, head)).toMatchObject({
      pushed: false,
      ignored: ['rebase'],
    });
  });

  it('ignores a rewrite committed before the request', () => {
    const old = { ...head, committedDate: at(12) };
    expect(verdictFromRewrite(input, false, old)).toMatchObject({
      pushed: false,
      ignored: ['earlier'],
    });
  });
});

describe('sameChangeSet', () => {
  const file = (filename: string, patch?: string, over: Partial<ChangeSetFile> = {}) => ({
    filename,
    status: 'modified',
    ...(patch === undefined ? {} : { patch }),
    ...over,
  });

  it('matches when only context and hunk positions moved (a rebase)', () => {
    const before = [file('a.ts', '@@ -1,3 +1,3 @@\n ctx\n-old\n+new\n more')];
    const after = [file('a.ts', '@@ -9,3 +9,3 @@\n other ctx\n-old\n+new\n changed ctx')];
    expect(sameChangeSet(before, after)).toBe(true);
  });

  it('differs when an added or removed line changed, or a file came or went', () => {
    const before = [file('a.ts', '@@ -1 +1 @@\n-old\n+new')];
    expect(sameChangeSet(before, [file('a.ts', '@@ -1 +1 @@\n-old\n+newer')])).toBe(false);
    expect(sameChangeSet(before, [...before, file('b.ts', '@@ -0,0 +1 @@\n+b')])).toBe(false);
    expect(
      sameChangeSet(before, [file('a.ts', '@@ -1 +1 @@\n-old\n+new', { status: 'added' })]),
    ).toBe(false);
  });

  it('matches a file without a patch only by its blob', () => {
    expect(
      sameChangeSet(
        [file('logo.png', undefined, { sha: 'x' })],
        [file('logo.png', undefined, { sha: 'x' })],
      ),
    ).toBe(true);
    expect(
      sameChangeSet(
        [file('logo.png', undefined, { sha: 'x' })],
        [file('logo.png', undefined, { sha: 'y' })],
      ),
    ).toBe(false);
    expect(sameChangeSet([file('logo.png')], [file('logo.png')])).toBe(false);
  });

  it('never matches a diff at the compare limit', () => {
    const many = Array.from({ length: COMPARE_FILE_LIMIT }, (_, i) => file(`f${i}.ts`, '+x'));
    expect(sameChangeSet(many, many)).toBe(false);
  });
});

describe('changesPushedOf', () => {
  const pushed = changesPushedOn(pr(), {}, NOW);

  it('returns the verdict while the request and the head are the ones it was reached for', () => {
    expect(changesPushedOf(pushed)).toMatchObject({ pushed: true, commits: 2 });
  });

  it('lapses when the head moves again, the review changes, or the PR becomes a draft', () => {
    const moved = { ...pushed, pullRequest: { ...pushed.pullRequest, headSha: 'newer' } };
    expect(changesPushedOf(moved)).toBeNull();
    const approved = {
      ...pushed,
      pullRequest: {
        ...pushed.pullRequest,
        opinionatedReviews: [request({ state: 'approved', commitSha: 'sha12' })],
      },
    };
    expect(changesPushedOf(approved)).toBeNull();
    const draft = { ...pushed, pullRequest: { ...pushed.pullRequest, isDraft: true } };
    expect(changesPushedOf(draft)).toBeNull();
  });

  it('is null for a verdict that found nothing to count', () => {
    const quiet = { ...pushed, changesPushed: { ...pushed.changesPushed!, pushed: false } };
    expect(changesPushedOf(quiet)).toBeNull();
  });
});

describe('verdictKey', () => {
  it('changes with the head and with the request', () => {
    const p = pr().pullRequest;
    const key = verdictKey(p, request());
    expect(verdictKey({ ...p, headSha: 'other' }, request())).not.toBe(key);
    expect(verdictKey(p, request({ submittedAt: at(1) }))).not.toBe(key);
  });
});

describe('changesPushedReason', () => {
  const verdict = changesPushedOn(pr(), { pushedHoursAgo: 3 }, NOW).changesPushed!;

  it('names the author, the commits and when', () => {
    expect(changesPushedReason('mira', verdict, NOW)).toBe(
      'mira pushed 2 commits 3 h ago, after you requested changes.',
    );
    expect(changesPushedReason('mira', { ...verdict, commits: 1 }, NOW)).toBe(
      'mira pushed 1 commit 3 h ago, after you requested changes.',
    );
  });

  it('says force-pushed when the branch was rewritten', () => {
    expect(changesPushedReason('mira', { ...verdict, commits: null }, NOW)).toBe(
      'mira force-pushed new changes 3 h ago, after you requested changes.',
    );
  });
});
