import type { CiJob } from './check-run';

export type ReviewStatus = 'none' | 'pending' | 'commented' | 'approved' | 'changesRequested';

export type OverallStatus = 'red' | 'yellow' | 'green' | 'gray';

export interface PullRequest {
  number: number;
  title: string;
  headRef: string;
  headSha?: string;
  baseRef: string;
  authorLogin: string;
  authorAvatarUrl: string;
  state: string;
  createdAt: string;
  updatedAt: string;
  isDraft: boolean;
  mergeable?: boolean;
  autoMergeEnabled?: boolean;
  htmlUrl: string;
  body: string;
  repoOwner: string;
  repoName: string;
  reviewStatus: ReviewStatus;
  /** The REST list was available but the review history could not be verified. */
  reviewsUnavailable?: boolean;
  commentCount: number;
  labels: string[];
  /** GitHub's colour per label name, hex without `#`, when the fetch path provides it. */
  labelColors?: Record<string, string>;
  additions: number;
  deletions: number;
  changedFiles: number;
  commitCount: number;
  mergedAt?: string;
  closedAt?: string;
  /** The commit a merge made, when the read carried it. */
  mergeCommitSha?: string;
  /** Individual users still pending as requested reviewers (logins). */
  requestedReviewers: string[];
  /** Team slugs still pending as requested reviewers (e.g. `platform`). */
  requestedTeams?: string[];
  /** Latest review per reviewer, when the fetch path provides them. */
  latestReviews?: PrReview[];
  /**
   * Each reviewer's latest approval or request for changes (GitHub's
   * `latestOpinionatedReviews`): a later thread reply doesn't replace it.
   */
  opinionatedReviews?: PrReview[];
}

export type PrReviewState = 'approved' | 'changesRequested' | 'commented' | 'dismissed' | 'pending';

export interface PrReview {
  /** GitHub's `databaseId` for the review, when the read carried it (GraphQL). */
  id?: number;
  authorLogin: string;
  commitSha?: string;
  state: PrReviewState;
  submittedAt?: string;
}

/** Why a commit after my request for changes did not count as addressing it. */
export type IgnoredPush = 'merge' | 'bot' | 'reviewer' | 'earlier' | 'rebase';

/** Whether work landed on a PR after my request for changes (`services/changes-pushed.ts`). */
export interface ChangesPushedVerdict {
  /** Whose change request this is (lower case). */
  reviewer: string;
  /** GitHub's id of the change request, when the read carried it. */
  reviewId?: number;
  /** The commit the change request was given on. */
  reviewedSha: string;
  /** The head the verdict was reached for. */
  headSha: string;
  requestedAt: string | null;
  /** Work that counts landed after the request. */
  pushed: boolean;
  /** Commits that count; null when the branch was rewritten (force-pushed). */
  commits: number | null;
  /** When the newest commit that counts was committed. */
  pushedAt: string | null;
  /** First line of the newest commit that counts. */
  latestMessage: string;
  /** What did not count. */
  ignored: IgnoredPush[];
}

/** A deployment of a PR's head commit and its latest status. */
export interface HeadDeployment {
  id: number;
  environment: string;
  createdAt: string;
  status: {
    /** GitHub's node id: GraphQL gives deployment statuses no number. */
    id: string;
    /** success, failure, error, inactive, in_progress, queued, pending, waiting. */
    state: string;
    createdAt: string;
    logUrl: string | null;
    environmentUrl: string | null;
  } | null;
}

export interface PullRequestWithChecks {
  pullRequest: PullRequest;
  checksUnavailable?: boolean;
  overallStatus: OverallStatus;
  failedCheckNames: string[];
  /** Check-suite ids parallel to failedCheckNames (suite-less entries dropped) — used for rerun actions. */
  failedCheckSuiteIds: number[];
  /** Completed checks of the head commit; absent when the source didn't carry them. */
  ciJobs?: CiJob[];
  /** Deployments of the head commit (the GraphQL poll only). */
  headDeployments?: HeadDeployment[];
  /** Whether work landed after my request for changes (the poll only; read it through `changesPushedOf`). */
  changesPushed?: ChangesPushedVerdict;
  pendingCheckNames: string[];
  passedCount: number;
  skippedCount: number;
  totalCheckCount: number;
}

export interface PullRequestCommit {
  sha: string;
  message: string;
  authorLogin: string;
  authorAvatarUrl: string;
  date: string;
}

export interface PullRequestFileChange {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
  previousFilename?: string;
  sha?: string;
}
