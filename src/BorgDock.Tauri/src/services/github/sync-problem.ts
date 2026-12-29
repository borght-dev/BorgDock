import { PollTimeoutError } from '@/services/polling';
import { NoGitHubTokenError } from './auth';
import {
  GitHubApiError,
  GitHubAuthError,
  GitHubRateLimitError,
  GitHubTimeoutError,
} from './client';

/** No repository could be read; `cause` is why the first one could not. */
export class GitHubSyncError extends Error {
  constructor(cause: unknown) {
    super(`Unable to refresh any GitHub repository: ${syncFailureReason(cause)}`, { cause });
    this.name = 'GitHubSyncError';
  }
}

export function syncFailureReason(error: unknown): string {
  if (error instanceof GitHubSyncError) return syncFailureReason(error.cause);
  if (error instanceof NoGitHubTokenError) return 'No GitHub token';
  if (error instanceof GitHubAuthError) return 'GitHub refused the token';
  if (error instanceof GitHubRateLimitError) return 'GitHub rate limit reached';
  if (error instanceof GitHubTimeoutError || error instanceof PollTimeoutError)
    return 'GitHub did not answer';
  if (error instanceof GitHubApiError) return `GitHub answered ${error.status}`;
  // What `fetch` throws without a connection, worded differently by every engine.
  if (error instanceof TypeError) return 'No connection to GitHub';
  return error instanceof Error ? error.message : String(error);
}
