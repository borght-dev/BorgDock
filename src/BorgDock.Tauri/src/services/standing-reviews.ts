import type { PrReview, PullRequest } from '@/types';

/**
 * The reviews that still stand. GitHub's `latestReviews` lets a thread reply
 * (a COMMENTED review) hide an earlier request for changes, and leaves out a
 * reviewer who was asked to look again; `latestOpinionatedReviews` keeps the
 * request in both cases, as GitHub's own merge box does.
 */

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Each reviewer's standing verdict. */
export function standingReviews(pr: PullRequest): readonly PrReview[] {
  return pr.opinionatedReviews ?? pr.latestReviews ?? [];
}

function changeRequests(pr: PullRequest): readonly PrReview[] {
  return standingReviews(pr).filter((r) => r.state === 'changesRequested');
}

function wasAskedAgain(pr: PullRequest, reviewer: string): boolean {
  return pr.requestedReviewers.some((login) => same(login, reviewer));
}

/** A request for changes waits for its author until the reviewer is asked to look again. */
function changesAwaitAuthor(pr: PullRequest): boolean {
  if (pr.reviewStatus !== 'changesRequested') return false;
  const requests = changeRequests(pr);
  return requests.length === 0 || requests.some((r) => !wasAskedAgain(pr, r.authorLogin));
}

/**
 * What the reviews ask of the author now: the requested changes, an answer
 * to comments, or nothing. Once every reviewer who requested changes was
 * asked to look again, their request still blocks the merge but the move is
 * theirs, and the other reviews decide.
 */
export function authorsMove(pr: PullRequest): 'changesRequested' | 'commented' | null {
  if (pr.reviewStatus === 'commented') return 'commented';
  if (pr.reviewStatus !== 'changesRequested') return null;
  if (changesAwaitAuthor(pr)) return 'changesRequested';
  const others = (pr.latestReviews ?? []).filter((r) => !wasAskedAgain(pr, r.authorLogin));
  if (others.some((r) => r.state === 'approved')) return null;
  return others.some((r) => r.state === 'commented') ? 'commented' : null;
}

/** Someone other than `me` requested changes and that still stands. */
export function changesRequestedByOther(pr: PullRequest, me: string): boolean {
  const requests = changeRequests(pr);
  // A status without the reviews behind it doesn't say who asked.
  if (requests.length === 0) return pr.reviewStatus === 'changesRequested';
  return requests.some((r) => !same(r.authorLogin, me));
}

/**
 * A request for changes that `me` approving would not settle: the author has
 * not asked for another look yet, or someone else's request stands.
 */
export function heldByChangeRequest(pr: PullRequest, me: string): boolean {
  return changesAwaitAuthor(pr) || changesRequestedByOther(pr, me);
}
