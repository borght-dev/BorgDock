import { describe, expect, it } from 'vitest';
import { listPr } from '@/components/pr/__fixtures__/pr-list-data';
import { computePriorityScores } from '@/services/priority-scoring';
import type { PrReview, PrReviewState, PullRequest } from '@/types';
import { bucketFor, whyFor } from '../focus-bucket';
import { isNeedsYou, isReady } from '../pr-grouping';
import { authorsMove, changesRequestedByOther, heldByChangeRequest } from '../standing-reviews';

const review = (authorLogin: string, state: PrReviewState): PrReview => ({ authorLogin, state });

function pullRequest(overrides: Partial<PullRequest>): PullRequest {
  const base = listPr({ number: 1, title: 'x', repo: 'acme/shop' }).pullRequest;
  return { ...base, ...overrides };
}

/** Mira requested changes and was asked to look again, so GitHub's latest reviews leave her out. */
const askedAgain: Partial<PullRequest> = {
  reviewStatus: 'changesRequested',
  latestReviews: [],
  opinionatedReviews: [review('mira', 'changesRequested')],
  requestedReviewers: ['Mira'],
};

describe('authorsMove', () => {
  it.each<[string, Partial<PullRequest>, ReturnType<typeof authorsMove>]>([
    ['no reviews', {}, null],
    ['an approval', { reviewStatus: 'approved' }, null],
    ['comments', { reviewStatus: 'commented' }, 'commented'],
    [
      'a status that does not say who asked',
      { reviewStatus: 'changesRequested', requestedReviewers: ['mira'] },
      'changesRequested',
    ],
    [
      'requested changes, before the reviewer is asked again',
      { ...askedAgain, requestedReviewers: ['jules'] },
      'changesRequested',
    ],
    ['requested changes, after the reviewer is asked again', askedAgain, null],
    [
      'a second request that nobody was asked about again',
      {
        ...askedAgain,
        opinionatedReviews: [
          review('mira', 'changesRequested'),
          review('jules', 'changesRequested'),
        ],
      },
      'changesRequested',
    ],
    [
      "someone else's comments, once the reviewer is asked again",
      { ...askedAgain, latestReviews: [review('jules', 'commented')] },
      'commented',
    ],
    [
      "someone else's approval next to comments, once the reviewer is asked again",
      {
        ...askedAgain,
        latestReviews: [review('jules', 'approved'), review('sam', 'commented')],
      },
      null,
    ],
    [
      "the reviewer's own comment, which REST still lists after asking again",
      { ...askedAgain, latestReviews: [review('mira', 'commented')] },
      null,
    ],
  ])('%s', (_name, overrides, move) => {
    expect(authorsMove(pullRequest(overrides))).toBe(move);
  });
});

describe('changesRequestedByOther and heldByChangeRequest', () => {
  it("holds for the author's move, and for a request my approval does not settle", () => {
    const notAsked = pullRequest({ ...askedAgain, requestedReviewers: [] });
    expect(heldByChangeRequest(notAsked, 'mira')).toBe(true);
    const asked = pullRequest(askedAgain);
    expect(heldByChangeRequest(asked, 'MIRA')).toBe(false);
    expect(heldByChangeRequest(asked, 'koen')).toBe(true);
    expect(heldByChangeRequest(pullRequest({ reviewStatus: 'approved' }), 'koen')).toBe(false);
  });

  it('names no one but counts when only the status is known', () => {
    expect(changesRequestedByOther(pullRequest({ reviewStatus: 'changesRequested' }), 'mira')).toBe(
      true,
    );
    expect(changesRequestedByOther(pullRequest(askedAgain), 'mira')).toBe(false);
  });
});

describe('my PR after I asked for another look', () => {
  const base = listPr({ number: 1, title: 'x', repo: 'acme/shop', author: 'koen' });
  const mine = {
    ...base,
    pullRequest: {
      ...base.pullRequest,
      ...askedAgain,
      latestReviews: [review('jules', 'approved')],
    },
  };
  const ctx = { username: 'koen', now: Date.now(), staleAfterDays: 7 };

  it('is not ready: the request still blocks the merge', () => {
    expect(isReady(mine)).toBe(false);
  });

  it('waits on the reviewer instead of on me', () => {
    expect(isNeedsYou(mine, 'koen')).toBe(false);
    expect(bucketFor(mine, ctx)).toBe('wait');
    expect(whyFor(mine, ctx)).toBe('Your PR, waiting on Mira.');
    const score = computePriorityScores([mine], 'koen', {}).get('acme/shop#1');
    expect(score?.factors.map((f) => f.type) ?? []).not.toContain('myPrChangesRequested');
  });
});
