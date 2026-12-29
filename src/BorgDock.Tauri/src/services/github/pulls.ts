import { createLogger } from '@/services/logger';
import type {
  CheckRun,
  PrReview,
  PrReviewState,
  PullRequest,
  PullRequestCommit,
  PullRequestFileChange,
  PullRequestWithChecks,
  ReviewStatus,
} from '@/types';
import { aggregatePrWithChecks } from './aggregate';
import { getCheckRunsForRef } from './checks';
import type { GitHubClient } from './client';

const log = createLogger('github:pulls');

// --- GitHub API DTOs (snake_case) ---

interface GitHubUserDto {
  login: string;
  avatar_url: string;
}

interface GitHubRefDto {
  ref: string;
  sha: string;
}

interface GitHubLabelDto {
  name: string;
  color?: string;
}

interface GitHubPullRequestDto {
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  merged_at: string | null;
  merge_commit_sha?: string | null;
  draft: boolean;
  mergeable: boolean | null;
  auto_merge?: object | null;
  mergeable_state?: string; // "clean" | "dirty" | "unstable" | "blocked" | "unknown"
  comments: number;
  review_comments: number;
  additions: number;
  deletions: number;
  changed_files: number;
  commits: number;
  user: GitHubUserDto | null;
  head: GitHubRefDto | null;
  base: GitHubRefDto | null;
  labels: GitHubLabelDto[] | null;
  requested_reviewers: GitHubUserDto[] | null;
  requested_teams?: GitHubTeamDto[] | null;
}

interface GitHubReviewDto {
  state: string;
  commit_id?: string;
  user: GitHubUserDto | null;
  submitted_at?: string;
}

interface GitHubTeamDto {
  slug: string;
  name?: string;
}

interface GitHubCommitDto {
  sha: string;
  commit: {
    message: string;
    author: {
      name: string;
      date: string;
    } | null;
  } | null;
  author: GitHubUserDto | null;
}

interface GitHubFileChangeDto {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
  previous_filename?: string;
  sha?: string;
}

// --- Public API ---

export async function getPRReviewDetails(
  client: GitHubClient,
  owner: string,
  repo: string,
  number: number,
) {
  const detail = await client.get<GitHubPullRequestDto>(`repos/${owner}/${repo}/pulls/${number}`);
  return { pr: mapToPullRequest(detail, owner, repo), baseSha: detail.base?.sha ?? '' };
}

export async function getOpenPRs(
  client: GitHubClient,
  owner: string,
  repo: string,
  options: { hydrateDetails?: boolean } = {},
): Promise<PullRequest[]> {
  const { hydrateDetails = true } = options;
  const dtos: GitHubPullRequestDto[] = [];
  for (let page = 1; ; page++) {
    const batch = await client.get<GitHubPullRequestDto[]>(
      `repos/${owner}/${repo}/pulls?state=open&per_page=100&page=${page}`,
    );
    dtos.push(...batch);
    if (batch.length < 100) break;
  }

  const pullRequests = dtos.map((dto) => mapToPullRequest(dto, owner, repo));

  // Skip the per-PR detail+reviews hydration when the caller only needs the list.
  // This avoids 2*N extra API requests on startup, which can trip GitHub's secondary
  // rate limit and make the splash screen feel hung. The normal polling loop fills
  // these fields in on the next tick.
  if (!hydrateDetails) {
    return pullRequests;
  }

  // Fetch individual PR details + reviews in parallel
  // The list endpoint returns mergeable: null — only individual PR fetches compute it
  const results = await Promise.allSettled(
    pullRequests.map(async (pr, i) => {
      const num = dtos[i]!.number;
      const [detail, reviews] = await Promise.all([
        client.get<GitHubPullRequestDto>(`repos/${owner}/${repo}/pulls/${num}`),
        client.get<GitHubReviewDto[]>(`repos/${owner}/${repo}/pulls/${num}/reviews`),
      ]);
      // mergeable can be null if GitHub hasn't computed it yet;
      // fall back to mergeable_state which is more reliably populated
      pr.mergeable = detail.mergeable ?? mergeableFromState(detail.mergeable_state) ?? undefined;
      pr.additions = detail.additions ?? 0;
      pr.deletions = detail.deletions ?? 0;
      pr.changedFiles = detail.changed_files ?? 0;
      pr.commitCount = detail.commits ?? 0;
      pr.latestReviews = latestReviewsFromRest(reviews);
      pr.opinionatedReviews = opinionatedReviewsFromRest(reviews);
      pr.reviewStatus = reviewStatusOf(reviews, pr.opinionatedReviews);
      pr.autoMergeEnabled = !!detail.auto_merge;
      pr.requestedReviewers =
        detail.requested_reviewers?.map((u) => u.login) ?? pr.requestedReviewers;
    }),
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      log.warn('PR hydration failed for one PR', { error: String(result.reason) });
    }
  }

  return pullRequests;
}

/**
 * Targeted single-PR refetch — fetches detail + reviews + checks for one PR
 * and returns the same {@link PullRequestWithChecks} shape the polling loop
 * produces, plus the raw check runs (the PR shape only carries derived
 * counts; the detail window's Checks tab needs the full runs). Used by
 * mutation handlers (merge / bypass / close / toggle draft / submit review)
 * to reflect server-truth immediately instead of waiting for the next poll
 * cycle.
 */
export async function getPRWithChecks(
  client: GitHubClient,
  owner: string,
  repo: string,
  number: number,
): Promise<{ pr: PullRequestWithChecks; checks: CheckRun[] }> {
  const [detail, reviews] = await Promise.all([
    client.get<GitHubPullRequestDto>(`repos/${owner}/${repo}/pulls/${number}`),
    client.get<GitHubReviewDto[]>(`repos/${owner}/${repo}/pulls/${number}/reviews`),
  ]);
  if (detail.number !== number) throw new Error('GitHub returned an unexpected pull request');

  const pr = mapToPullRequest(detail, owner, repo);
  pr.mergeable = detail.mergeable ?? mergeableFromState(detail.mergeable_state) ?? undefined;
  pr.requestedReviewers = detail.requested_reviewers?.map((u) => u.login) ?? pr.requestedReviewers;
  pr.requestedTeams = detail.requested_teams?.map((t) => t.slug) ?? pr.requestedTeams;
  pr.latestReviews = latestReviewsFromRest(reviews);
  pr.opinionatedReviews = opinionatedReviewsFromRest(reviews);
  pr.reviewStatus = reviewStatusOf(reviews, pr.opinionatedReviews);

  let checks: CheckRun[] | undefined;
  try {
    checks = await getCheckRunsForRef(client, owner, repo, pr.headSha ?? pr.headRef);
  } catch (err) {
    log.warn('check runs fetch failed during single-PR refresh', {
      error: String(err),
      number,
    });
  }

  return { pr: aggregatePrWithChecks(pr, checks), checks: checks ?? [] };
}

export async function getClosedPRs(
  client: GitHubClient,
  owner: string,
  repo: string,
): Promise<PullRequest[]> {
  const url = `repos/${owner}/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=30`;
  const dtos = await client.get<GitHubPullRequestDto[]>(url);
  return dtos.map((dto) => mapToPullRequest(dto, owner, repo));
}

export async function getPRCommits(
  client: GitHubClient,
  owner: string,
  repo: string,
  prNumber: number,
): Promise<PullRequestCommit[]> {
  const dtos = await client.get<GitHubCommitDto[]>(
    `repos/${owner}/${repo}/pulls/${prNumber}/commits?per_page=100`,
  );

  return dtos.map((d) => ({
    sha: d.sha ?? '',
    message: d.commit?.message ?? '',
    authorLogin: d.author?.login ?? d.commit?.author?.name ?? '',
    authorAvatarUrl: d.author?.avatar_url ?? '',
    date: d.commit?.author?.date ?? '',
  }));
}

export async function getPRFiles(
  client: GitHubClient,
  owner: string,
  repo: string,
  prNumber: number,
): Promise<PullRequestFileChange[]> {
  log.info('getPRFiles start', { owner, repo, prNumber });
  const allFiles: PullRequestFileChange[] = [];
  let page = 1;

  while (true) {
    log.info('getPRFiles fetching page', { owner, repo, prNumber, page });
    const dtos = await client.get<GitHubFileChangeDto[]>(
      `repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`,
    );
    log.info('getPRFiles page fetched', {
      owner,
      repo,
      prNumber,
      page,
      count: dtos.length,
    });

    for (const d of dtos) {
      allFiles.push({
        filename: d.filename ?? '',
        status: d.status ?? '',
        additions: d.additions,
        deletions: d.deletions,
        patch: d.patch,
        previousFilename: d.previous_filename,
        sha: d.sha,
      });
    }

    if (dtos.length < 100) break;
    page++;
  }

  return allFiles;
}

export async function getCommitFiles(
  client: GitHubClient,
  owner: string,
  repo: string,
  commitSha: string,
): Promise<PullRequestFileChange[]> {
  const dto = await client.get<{ files?: GitHubFileChangeDto[] }>(
    `repos/${owner}/${repo}/commits/${commitSha}`,
  );

  return (dto.files ?? []).map((d) => ({
    filename: d.filename ?? '',
    status: d.status ?? '',
    additions: d.additions,
    deletions: d.deletions,
    patch: d.patch,
    previousFilename: d.previous_filename,
    sha: d.sha,
  }));
}

// --- Helpers ---

function mergeableFromState(state?: string): boolean | null {
  switch (state) {
    case 'clean':
    case 'unstable':
    case 'has_hooks':
      return true;
    case 'dirty':
      return false;
    default:
      return null; // "unknown", "blocked", or missing
  }
}

/** GitHub's colour per label name, for the label chips. Labels without a colour are left out. */
export function labelColorsOf(labels: readonly GitHubLabelDto[]): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const { name, color } of labels) if (name && color) colors[name] = color;
  return colors;
}

export function aggregateReviewStatus(reviews: GitHubReviewDto[]): ReviewStatus {
  if (reviews.length === 0) return 'none';

  // Latest review per user
  const latestByUser = new Map<string, string>();
  for (const review of reviews) {
    const login = review.user?.login ?? '';
    const state = review.state ?? '';
    if (login && state) {
      latestByUser.set(login.toLowerCase(), state.toUpperCase());
    }
  }

  if (latestByUser.size === 0) return 'none';

  const states = [...latestByUser.values()];

  if (states.some((s) => s === 'CHANGES_REQUESTED')) return 'changesRequested';
  if (states.some((s) => s === 'APPROVED')) return 'approved';
  if (states.some((s) => s === 'COMMENTED')) return 'commented';
  if (states.some((s) => s === 'PENDING')) return 'pending';

  return 'none';
}

/**
 * A PR's review status: a standing request for changes, else the strongest of
 * each reviewer's latest review. GitHub's own `reviewDecision` can't stand in:
 * it is empty where the base branch requires no review.
 */
export function reviewStatusOf(
  reviews: GitHubReviewDto[],
  opinionated: readonly PrReview[] = [],
): ReviewStatus {
  return opinionated.some((r) => r.state === 'changesRequested')
    ? 'changesRequested'
    : aggregateReviewStatus(reviews);
}

/** GitHub review states → {@link PrReviewState}; unknown states are dropped. */
export function mapReviewState(state: string): PrReviewState | null {
  switch (state.toUpperCase()) {
    case 'APPROVED':
      return 'approved';
    case 'CHANGES_REQUESTED':
      return 'changesRequested';
    case 'COMMENTED':
      return 'commented';
    case 'DISMISSED':
      return 'dismissed';
    case 'PENDING':
      return 'pending';
    default:
      return null;
  }
}

/** Collapse the REST review timeline to the latest review per reviewer,
 *  matching the GraphQL `latestReviews` shape the poll path produces. */
export function latestReviewsFromRest(reviews: GitHubReviewDto[]): PrReview[] {
  const byLogin = new Map<string, PrReview>();
  for (const r of reviews) {
    const login = r.user?.login;
    const state = mapReviewState(r.state);
    if (!login || !state) continue;
    // Reviews arrive oldest-first; a later entry overwrites the earlier one.
    byLogin.set(login.toLowerCase(), {
      authorLogin: login,
      state,
      submittedAt: r.submitted_at,
      ...(r.commit_id ? { commitSha: r.commit_id } : {}),
    });
  }
  return [...byLogin.values()];
}

const OPINIONATED = new Set<PrReviewState>(['approved', 'changesRequested', 'dismissed']);

/**
 * Each reviewer's latest approval, request for changes or dismissed review,
 * matching GraphQL's `latestOpinionatedReviews`: a comment after a request
 * for changes leaves the request standing.
 */
export function opinionatedReviewsFromRest(reviews: GitHubReviewDto[]): PrReview[] {
  return latestReviewsFromRest(
    reviews.filter((r) => {
      const state = mapReviewState(r.state);
      return state !== null && OPINIONATED.has(state);
    }),
  );
}

function mapToPullRequest(dto: GitHubPullRequestDto, owner: string, repo: string): PullRequest {
  return {
    number: dto.number,
    title: dto.title ?? '',
    headRef: dto.head?.ref ?? '',
    headSha: dto.head?.sha ?? '',
    baseRef: dto.base?.ref ?? '',
    authorLogin: dto.user?.login ?? '',
    authorAvatarUrl: dto.user?.avatar_url ?? '',
    state: dto.state ?? 'open',
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    isDraft: dto.draft,
    mergeable: dto.mergeable ?? undefined,
    autoMergeEnabled: !!dto.auto_merge,
    htmlUrl: dto.html_url ?? '',
    body: dto.body ?? '',
    repoOwner: owner,
    repoName: repo,
    reviewStatus: 'none',
    commentCount: (dto.comments ?? 0) + (dto.review_comments ?? 0),
    labels: dto.labels?.map((l) => l.name).filter((n) => n.length > 0) ?? [],
    labelColors: labelColorsOf(dto.labels ?? []),
    additions: dto.additions,
    deletions: dto.deletions,
    changedFiles: dto.changed_files,
    commitCount: dto.commits,
    mergedAt: dto.merged_at ?? undefined,
    closedAt: dto.closed_at ?? undefined,
    ...(dto.merged_at && dto.merge_commit_sha ? { mergeCommitSha: dto.merge_commit_sha } : {}),
    requestedReviewers: dto.requested_reviewers?.map((u) => u.login) ?? [],
    requestedTeams: dto.requested_teams?.map((t) => t.slug) ?? [],
  };
}
