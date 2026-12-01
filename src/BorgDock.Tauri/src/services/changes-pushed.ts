import type {
  ChangesPushedVerdict,
  IgnoredPush,
  PrReview,
  PullRequest,
  PullRequestWithChecks,
} from '@/types';
import { formatAgo } from '@/utils/relative-time';

/**
 * "Changes pushed": I requested changes on someone else's PR, and the author
 * pushed work after that request without asking me again. The next move is
 * my re-review, so the PR counts as my turn.
 *
 * The poll attaches a verdict per PR (`services/github/changes-pushed.ts`);
 * everything here is pure. A head that moved is not enough: merges (Update
 * branch), bot commits, my own commits, commits made before my request and a
 * rebase that left the PR's changes as they were all leave the request
 * standing.
 */

export type { ChangesPushedVerdict, IgnoredPush };

/** One commit of a PR, as the check reads it. */
export interface PrCommitNode {
  oid: string;
  /** Parent oids (the first two). */
  parents: string[];
  /** More than one makes it a merge. */
  parentCount: number;
  committedDate: string | null;
  messageHeadline: string;
  /** The GitHub user behind the commit's author, when GitHub knows one. */
  authorLogin: string | null;
  authorName: string;
  authorEmail: string;
}

/** One file of a PR's diff, from a compare. */
export interface ChangeSetFile {
  filename: string;
  status: string;
  /** Absent for binaries and diffs too large to send. */
  patch?: string;
  /** The file's blob at the compared head. */
  sha?: string;
}

/** A compare sends at most this many files; a diff that big can't be compared. */
export const COMPARE_FILE_LIMIT = 300;

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function timeOf(iso: string | null | undefined): number {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? t : Number.NaN;
}

/**
 * Each reviewer's standing verdict. GitHub's `latestReviews` lets a thread
 * reply (a COMMENTED review) hide an earlier request for changes;
 * `latestOpinionatedReviews` keeps it.
 */
export function standingReviews(pr: PullRequest): readonly PrReview[] {
  return pr.opinionatedReviews ?? pr.latestReviews ?? [];
}

/** `login`'s standing request for changes on `pr`, with the commit it was given on. */
export function changeRequestBy(pr: PullRequest, login: string): PrReview | null {
  if (!login) return null;
  const review = standingReviews(pr).find((r) => same(r.authorLogin, login));
  return review?.state === 'changesRequested' && review.commitSha ? review : null;
}

function isOpenForReview(pr: PullRequest): boolean {
  return pr.state === 'open' && !pr.mergedAt && !pr.closedAt && !pr.isDraft;
}

/**
 * The change request whose PR needs a check: someone else's open PR, not a
 * draft, whose head moved off the commit I asked for changes on.
 */
export function changeRequestToCheck(pr: PullRequestWithChecks, login: string): PrReview | null {
  const p = pr.pullRequest;
  if (!login || !p.headSha || !isOpenForReview(p) || same(p.authorLogin, login)) return null;
  const review = changeRequestBy(p, login);
  return review && review.commitSha !== p.headSha ? review : null;
}

/** Identity of one check: the PR, the request and the head it is checked at. */
export function verdictKey(pr: PullRequest, review: PrReview): string {
  return [
    `${pr.repoOwner}/${pr.repoName}#${pr.number}`.toLowerCase(),
    review.authorLogin.toLowerCase(),
    review.commitSha ?? '',
    review.submittedAt ?? '',
    pr.headSha ?? '',
  ].join('|');
}

/** Whether `verdict` was reached for this request and this head. */
export function verdictMatches(
  verdict: ChangesPushedVerdict,
  pr: PullRequest,
  review: PrReview,
): boolean {
  return (
    same(verdict.reviewer, review.authorLogin) &&
    verdict.reviewedSha === review.commitSha &&
    verdict.headSha === pr.headSha &&
    (verdict.requestedAt ?? '') === (review.submittedAt ?? '')
  );
}

/**
 * The pushed verdict on `pr`, while it still holds: the PR is open and not
 * a draft, the reviewer's request still stands on the commit the verdict
 * was reached for, and the head has not moved since. A review I just gave
 * (`recordApproval`) or a newer push makes it lapse without a poll.
 */
export function changesPushedOf(pr: PullRequestWithChecks): ChangesPushedVerdict | null {
  const verdict = pr.changesPushed;
  const p = pr.pullRequest;
  if (!verdict?.pushed || !isOpenForReview(p) || same(p.authorLogin, verdict.reviewer)) return null;
  const review = changeRequestBy(p, verdict.reviewer);
  return review && verdictMatches(verdict, p, review) ? verdict : null;
}

/**
 * The commits on the PR that are not the reviewed commit or one of its
 * ancestors, in list order; null when the reviewed commit is not among
 * `commits` (the branch was rewritten, or the PR has more commits than
 * were read).
 */
export function commitsAfter(
  commits: readonly PrCommitNode[],
  reviewedSha: string,
): PrCommitNode[] | null {
  const byOid = new Map(commits.map((commit) => [commit.oid, commit]));
  if (!byOid.has(reviewedSha)) return null;
  const reviewed = new Set<string>();
  const queue = [reviewedSha];
  while (queue.length > 0) {
    const oid = queue.pop()!;
    if (reviewed.has(oid)) continue;
    reviewed.add(oid);
    for (const parent of byOid.get(oid)?.parents ?? []) {
      if (byOid.has(parent)) queue.push(parent);
    }
  }
  return commits.filter((commit) => !reviewed.has(commit.oid));
}

/** GitHub Apps commit as `name[bot]`, with a `…[bot]@users.noreply.github.com` address. */
export function isBotCommit(commit: PrCommitNode): boolean {
  return [commit.authorLogin ?? '', commit.authorName, commit.authorEmail].some((value) =>
    /\[bot\]/i.test(value),
  );
}

function ignoredReason(
  commit: PrCommitNode,
  reviewer: string,
  requestedAtMs: number,
): IgnoredPush | null {
  if (commit.parentCount > 1) return 'merge';
  if (isBotCommit(commit)) return 'bot';
  if (commit.authorLogin && same(commit.authorLogin, reviewer)) return 'reviewer';
  const committed = timeOf(commit.committedDate);
  if (Number.isFinite(requestedAtMs) && Number.isFinite(committed) && committed <= requestedAtMs)
    return 'earlier';
  return null;
}

function newest(commits: readonly PrCommitNode[]): PrCommitNode | undefined {
  return [...commits].sort(
    (a, b) => (timeOf(b.committedDate) || 0) - (timeOf(a.committedDate) || 0),
  )[0];
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

export interface VerdictInput {
  pr: PullRequest;
  review: PrReview;
}

function base(
  input: VerdictInput,
): Omit<ChangesPushedVerdict, 'pushed' | 'commits' | 'pushedAt' | 'latestMessage' | 'ignored'> {
  return {
    reviewer: input.review.authorLogin.toLowerCase(),
    ...(input.review.id ? { reviewId: input.review.id } : {}),
    reviewedSha: input.review.commitSha ?? '',
    headSha: input.pr.headSha ?? '',
    requestedAt: input.review.submittedAt ?? null,
  };
}

/**
 * The verdict when the reviewed commit is still in the PR's history: the
 * commits after it count unless they are merges (Update branch, a merge of
 * the base), bot commits, the reviewer's own, or older than the request.
 */
export function verdictFromCommits(
  input: VerdictInput,
  after: readonly PrCommitNode[],
): ChangesPushedVerdict {
  const requestedAtMs = timeOf(input.review.submittedAt);
  const reviewer = input.review.authorLogin;
  const ignored: IgnoredPush[] = [];
  const counted: PrCommitNode[] = [];
  for (const commit of after) {
    const reason = ignoredReason(commit, reviewer, requestedAtMs);
    if (reason) ignored.push(reason);
    else counted.push(commit);
  }
  const latest = newest(counted);
  return {
    ...base(input),
    pushed: counted.length > 0,
    commits: counted.length,
    pushedAt: latest?.committedDate ?? null,
    latestMessage: latest?.messageHeadline ?? '',
    ignored: unique(ignored),
  };
}

/**
 * The verdict when the branch was rewritten: it counts when the PR's own
 * changes differ from the ones I reviewed (`sameChanges` false) and the new
 * head was committed after my request. A rebase onto a newer base leaves
 * the changes as they were.
 */
export function verdictFromRewrite(
  input: VerdictInput,
  sameChanges: boolean,
  head: PrCommitNode | undefined,
): ChangesPushedVerdict {
  const requestedAtMs = timeOf(input.review.submittedAt);
  const committed = timeOf(head?.committedDate);
  const earlier =
    Number.isFinite(requestedAtMs) && Number.isFinite(committed) && committed <= requestedAtMs;
  const ignored: IgnoredPush[] = sameChanges ? ['rebase'] : earlier ? ['earlier'] : [];
  const pushed = ignored.length === 0;
  return {
    ...base(input),
    pushed,
    commits: null,
    pushedAt: pushed ? (head?.committedDate ?? null) : null,
    latestMessage: pushed ? (head?.messageHeadline ?? '') : '',
    ignored,
  };
}

/** The lines a patch adds and removes; context and hunk headers move with the base. */
function changedLines(patch: string): string {
  return patch
    .split('\n')
    .filter((line) => (line.startsWith('+') || line.startsWith('-')) && !line.startsWith('\\'))
    .join('\n');
}

/**
 * Whether two diffs of a PR (the one I reviewed, the one now) change the
 * same files with the same added and removed lines. A file without a patch
 * on either side (a binary, a huge diff) matches only by its blob. A diff at
 * the compare's file limit can't be judged and never matches.
 */
export function sameChangeSet(
  reviewed: readonly ChangeSetFile[],
  current: readonly ChangeSetFile[],
): boolean {
  if (reviewed.length >= COMPARE_FILE_LIMIT || current.length >= COMPARE_FILE_LIMIT) return false;
  if (reviewed.length !== current.length) return false;
  const before = new Map(reviewed.map((file) => [file.filename, file]));
  return current.every((file) => {
    const old = before.get(file.filename);
    if (!old || old.status !== file.status) return false;
    if (old.patch === undefined || file.patch === undefined)
      return !!old.sha && old.sha === file.sha;
    return changedLines(old.patch) === changedLines(file.patch);
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "mira pushed 2 commits 3 h ago, after you requested changes." */
export function changesPushedReason(
  author: string,
  verdict: ChangesPushedVerdict,
  now: number,
): string {
  const ago = verdict.pushedAt ? formatAgo(verdict.pushedAt, now) : '';
  const what =
    verdict.commits === null
      ? 'force-pushed new changes'
      : `pushed ${plural(verdict.commits, 'commit')}`;
  return `${author} ${what}${ago ? ` ${ago}` : ''}, after you requested changes.`;
}
