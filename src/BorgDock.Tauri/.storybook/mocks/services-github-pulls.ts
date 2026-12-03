// .storybook/mocks/services-github-pulls.ts
//
// GitHub pull request responses supplied by each story.

import { GitHubApiError } from '../../src/services/github/client';
import type { PullRequest, PullRequestCommit, PullRequestFileChange } from '../../src/types';
import { getControl } from './control';

export async function getPRReviewDetails(
  _client: unknown,
  _owner: string,
  _repo: string,
  prNumber: number,
) {
  const response = getControl().githubResponses.getPRReviewDetails;
  if (typeof response === 'function') return response({ prNumber });
  if (!response) throw new Error('No PR review fixture supplied');
  return response;
}

export async function getOpenPRs(
  _client: unknown,
  owner: string,
  repo: string,
  _options: { hydrateDetails?: boolean } = {},
): Promise<PullRequest[]> {
  const r = getControl().githubResponses.getOpenPRs;
  if (typeof r === 'function') return r({ owner, repo });
  return r ?? [];
}

export async function getPRFiles(
  _client: unknown,
  _owner: string,
  _repo: string,
  prNumber: number,
): Promise<PullRequestFileChange[]> {
  const r = getControl().githubResponses.getPRFiles;
  if (typeof r === 'function') return r({ prNumber });
  return r ?? [];
}

export async function getCommitFiles(
  _client: unknown,
  _owner: string,
  _repo: string,
  commitSha: string,
): Promise<PullRequestFileChange[]> {
  const r = getControl().githubResponses.getCommitFiles;
  if (typeof r === 'function') return r({ commitSha });
  return r ?? [];
}

export async function getPRCommits(
  _client: unknown,
  _owner: string,
  _repo: string,
  _prNumber: number,
): Promise<PullRequestCommit[]> {
  const r = getControl().githubResponses.getPRCommits;
  if (typeof r === 'function') return r();
  return r ?? [];
}

export async function getPRWithChecks() {
  const result = getControl().githubResponses.getPRWithChecks;
  if (typeof result === 'function') return result();
  if (!result) throw new GitHubApiError('No matching PR fixture', 404);
  return result;
}

export async function getClosedPRs(): Promise<PullRequest[]> {
  return [];
}
