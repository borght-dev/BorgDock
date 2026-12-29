import { describe, expect, it } from 'vitest';
import { PollTimeoutError } from '@/services/polling';
import { NoGitHubTokenError } from '../auth';
import {
  GitHubApiError,
  GitHubAuthError,
  GitHubRateLimitError,
  GitHubTimeoutError,
} from '../client';
import { GitHubSyncError, syncFailureReason } from '../sync-problem';

describe('syncFailureReason', () => {
  it.each([
    [new NoGitHubTokenError(), 'No GitHub token'],
    [new GitHubAuthError('401'), 'GitHub refused the token'],
    [new GitHubRateLimitError('403', null), 'GitHub rate limit reached'],
    [new GitHubTimeoutError(10_000, 'https://api.github.com/graphql'), 'GitHub did not answer'],
    [new PollTimeoutError(), 'GitHub did not answer'],
    [new GitHubApiError('Bad gateway', 502), 'GitHub answered 502'],
    [new TypeError('Load failed'), 'No connection to GitHub'],
    [new Error('Something else'), 'Something else'],
    ['plain text', 'plain text'],
  ])('%s → %s', (error, reason) => {
    expect(syncFailureReason(error)).toBe(reason);
  });

  it('looks through the error of a sync that read nothing', () => {
    const error = new GitHubSyncError(new NoGitHubTokenError());
    expect(syncFailureReason(error)).toBe('No GitHub token');
    expect(error.message).toBe('Unable to refresh any GitHub repository: No GitHub token');
  });
});
