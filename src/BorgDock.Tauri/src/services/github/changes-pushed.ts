import {
  type ChangeSetFile,
  type ChangesPushedVerdict,
  changeRequestToCheck,
  commitsAfter,
  type PrCommitNode,
  sameChangeSet,
  verdictFromCommits,
  verdictFromRewrite,
  verdictKey,
  verdictMatches,
} from '@/services/changes-pushed';
import { createLogger } from '@/services/logger';
import type { PrReview, PullRequestWithChecks } from '@/types';
import { GitHubApiError, type GitHubClient } from './client';

const log = createLogger('github:changes-pushed');

/** At most this many PRs are checked per repository and poll; the rest wait a poll. */
export const CHECKS_PER_POLL = 4;
/** A check that failed is tried again after this long. */
export const RETRY_AFTER_MS = 10 * 60_000;
const VERDICTS_KEPT = 500;

const PR_COMMITS_QUERY = /* GraphQL */ `
  query ChangesPushedCommits($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        baseRefOid
        commits(last: 100) {
          nodes {
            commit {
              oid
              committedDate
              messageHeadline
              parents(first: 2) { totalCount nodes { oid } }
              author { name email user { login } }
            }
          }
        }
      }
    }
  }
`;

interface GqlCommit {
  oid: string;
  committedDate: string | null;
  messageHeadline: string | null;
  parents: { totalCount: number; nodes: Array<{ oid: string }> };
  author: { name: string | null; email: string | null; user: { login: string } | null } | null;
}

interface PrCommitsResponse {
  repository: {
    pullRequest: {
      baseRefOid: string;
      commits: { nodes: Array<{ commit: GqlCommit }> };
    } | null;
  } | null;
}

interface CompareDto {
  files?: ChangeSetFile[];
}

function toNode(commit: GqlCommit): PrCommitNode {
  return {
    oid: commit.oid,
    parents: commit.parents.nodes.map((parent) => parent.oid),
    parentCount: commit.parents.totalCount,
    committedDate: commit.committedDate,
    messageHeadline: commit.messageHeadline ?? '',
    authorLogin: commit.author?.user?.login ?? null,
    authorName: commit.author?.name ?? '',
    authorEmail: commit.author?.email ?? '',
  };
}

async function filesBetween(
  client: GitHubClient,
  owner: string,
  repo: string,
  base: string,
  head: string,
): Promise<ChangeSetFile[]> {
  const compare = await client.get<CompareDto>(`repos/${owner}/${repo}/compare/${base}...${head}`);
  return (compare.files ?? []).map((file) => ({
    filename: file.filename,
    status: file.status,
    ...(file.patch !== undefined ? { patch: file.patch } : {}),
    ...(file.sha ? { sha: file.sha } : {}),
  }));
}

/**
 * Reads whether work landed after `review`: the PR's commits after the
 * reviewed one, or, when the branch was rewritten, whether the PR's diff
 * against its base still matches the diff I reviewed.
 */
export async function checkChangesPushed(
  client: GitHubClient,
  pr: PullRequestWithChecks,
  review: PrReview,
): Promise<ChangesPushedVerdict> {
  const p = pr.pullRequest;
  const data = await client.graphql<PrCommitsResponse>(PR_COMMITS_QUERY, {
    owner: p.repoOwner,
    repo: p.repoName,
    number: p.number,
  });
  const read = data.repository?.pullRequest;
  if (!read) throw new Error(`pull request ${p.repoOwner}/${p.repoName}#${p.number} not found`);
  const commits = read.commits.nodes.map((node) => toNode(node.commit));
  const input = { pr: p, review };
  const reviewedSha = review.commitSha ?? '';
  const after = commitsAfter(commits, reviewedSha);
  if (after) return verdictFromCommits(input, after);
  const [reviewed, current] = await Promise.all([
    filesBetween(client, p.repoOwner, p.repoName, read.baseRefOid, reviewedSha).catch(
      (error: unknown) => {
        // GitHub no longer has the reviewed commit: nothing to compare with.
        if (error instanceof GitHubApiError && (error.status === 404 || error.status === 422))
          return null;
        throw error;
      },
    ),
    filesBetween(client, p.repoOwner, p.repoName, read.baseRefOid, p.headSha ?? ''),
  ]);
  return verdictFromRewrite(
    input,
    reviewed !== null && sameChangeSet(reviewed, current),
    commits.find((commit) => commit.oid === p.headSha),
  );
}

const verdicts = new Map<string, ChangesPushedVerdict>();
const retryAt = new Map<string, number>();

function remember(key: string, verdict: ChangesPushedVerdict): void {
  verdicts.delete(key);
  verdicts.set(key, verdict);
  while (verdicts.size > VERDICTS_KEPT) {
    const oldest = verdicts.keys().next().value;
    if (oldest === undefined) break;
    verdicts.delete(oldest);
  }
}

/** Forgets every verdict and back-off (tests). */
export function resetChangesPushed(): void {
  verdicts.clear();
  retryAt.clear();
}

export interface AnnotateOptions {
  /** The login reading this repository: whose change requests count. */
  login: string;
  /** The PR as the store last had it: its verdict is reused when it still fits. */
  previous: (pr: PullRequestWithChecks) => PullRequestWithChecks | undefined;
  now?: number;
}

/**
 * The polled PRs, each carrying its pushed verdict when I have a standing
 * request for changes on it and its head moved. A verdict is read once per
 * request and head; at most `CHECKS_PER_POLL` are read per call, and one
 * that failed waits `RETRY_AFTER_MS`. A PR without a verdict yet reads as
 * not pushed.
 */
export async function annotateChangesPushed(
  client: GitHubClient,
  prs: readonly PullRequestWithChecks[],
  options: AnnotateOptions,
): Promise<PullRequestWithChecks[]> {
  const now = options.now ?? Date.now();
  const wanted: Array<{ index: number; key: string; review: PrReview }> = [];
  const known = new Map<number, ChangesPushedVerdict>();
  prs.forEach((pr, index) => {
    const review = changeRequestToCheck(pr, options.login);
    if (!review) return;
    const key = verdictKey(pr.pullRequest, review);
    const cached = verdicts.get(key);
    if (cached) {
      known.set(index, cached);
      return;
    }
    const prior = options.previous(pr)?.changesPushed;
    if (prior && verdictMatches(prior, pr.pullRequest, review)) {
      remember(key, prior);
      known.set(index, prior);
      return;
    }
    if ((retryAt.get(key) ?? 0) > now) return;
    wanted.push({ index, key, review });
  });

  for (const { index, key, review } of wanted.slice(0, CHECKS_PER_POLL)) {
    const pr = prs[index]!;
    try {
      const verdict = await checkChangesPushed(client, pr, review);
      remember(key, verdict);
      retryAt.delete(key);
      known.set(index, verdict);
      log.info('change request checked', {
        pr: `${pr.pullRequest.repoOwner}/${pr.pullRequest.repoName}#${pr.pullRequest.number}`,
        pushed: verdict.pushed,
        commits: verdict.commits,
        ignored: verdict.ignored,
      });
    } catch (error) {
      retryAt.set(key, now + RETRY_AFTER_MS);
      log.warn('could not check for changes pushed after a review', {
        pr: `${pr.pullRequest.repoOwner}/${pr.pullRequest.repoName}#${pr.pullRequest.number}`,
        error: String(error),
      });
    }
  }

  return prs.map((pr, index) => {
    const verdict = known.get(index);
    if (verdict) return { ...pr, changesPushed: verdict };
    if (!pr.changesPushed) return pr;
    const { changesPushed: _dropped, ...rest } = pr;
    return rest;
  });
}
