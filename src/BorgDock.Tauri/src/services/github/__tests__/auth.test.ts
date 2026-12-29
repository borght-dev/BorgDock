import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';
import { getGitHubToken, invalidateGitHubTokenCache, recheckGitHubToken } from '../auth';

const mockedInvoke = vi.mocked(invoke);

describe('getGitHubToken', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    invalidateGitHubTokenCache();
  });

  it('returns gh CLI token when available', async () => {
    mockedInvoke.mockResolvedValueOnce('ghp_clitoken123');

    const token = await getGitHubToken('ghp_pat456');

    expect(token).toBe('ghp_clitoken123');
    expect(mockedInvoke).toHaveBeenCalledWith('gh_cli_token');
  });

  it('trims whitespace from gh CLI token', async () => {
    mockedInvoke.mockResolvedValueOnce('  ghp_clitoken123  \n');

    const token = await getGitHubToken();

    expect(token).toBe('ghp_clitoken123');
  });

  it('falls back to PAT when gh CLI returns empty string', async () => {
    mockedInvoke.mockResolvedValueOnce('');

    const token = await getGitHubToken('ghp_pat456');

    expect(token).toBe('ghp_pat456');
  });

  it('falls back to PAT when gh CLI returns whitespace-only string', async () => {
    mockedInvoke.mockResolvedValueOnce('   ');

    const token = await getGitHubToken('ghp_pat456');

    expect(token).toBe('ghp_pat456');
  });

  it('falls back to PAT when gh CLI throws', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('gh not installed'));

    const token = await getGitHubToken('ghp_pat456');

    expect(token).toBe('ghp_pat456');
  });

  it('trims whitespace from PAT', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('gh not found'));

    const token = await getGitHubToken('  ghp_pat456  ');

    expect(token).toBe('ghp_pat456');
  });

  it('throws when no gh CLI token and no PAT provided', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('gh not found'));

    await expect(getGitHubToken()).rejects.toThrow(
      'No GitHub token available. Configure a Personal Access Token or install the GitHub CLI.',
    );
  });

  it('throws when no gh CLI token and PAT is empty string', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('gh not found'));

    await expect(getGitHubToken('')).rejects.toThrow('No GitHub token available');
  });

  it('throws when no gh CLI token and PAT is whitespace-only', async () => {
    mockedInvoke.mockRejectedValueOnce(new Error('gh not found'));

    await expect(getGitHubToken('   ')).rejects.toThrow('No GitHub token available');
  });
});

describe('while the keyring is unavailable', () => {
  const noToken = new Error('gh auth token failed (exit 1): no oauth token found for github.com');

  beforeEach(() => {
    vi.resetAllMocks();
    invalidateGitHubTokenCache();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function workingThenBroken(account?: string) {
    mockedInvoke.mockResolvedValueOnce('gho_working');
    await getGitHubToken(undefined, account);
    mockedInvoke.mockRejectedValue(noToken);
    vi.advanceTimersByTime(6 * 60_000);
  }

  it('keeps using the last working gh token, before the PAT', async () => {
    await workingThenBroken();
    await expect(getGitHubToken('ghp_pat456')).resolves.toBe('gho_working');
  });

  it('keeps it through an empty answer too', async () => {
    await workingThenBroken();
    mockedInvoke.mockResolvedValue('');
    await expect(getGitHubToken()).resolves.toBe('gho_working');
  });

  it('asks gh again a minute later, not on every request, and takes the new token', async () => {
    await workingThenBroken();
    await getGitHubToken();
    await getGitHubToken();
    expect(mockedInvoke).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(61_000);
    mockedInvoke.mockResolvedValue('gho_new');
    await expect(getGitHubToken()).resolves.toBe('gho_new');
    expect(mockedInvoke).toHaveBeenCalledTimes(3);
  });

  it('never hands one account the token of another', async () => {
    await workingThenBroken('mira');
    await expect(getGitHubToken(undefined, 'koen')).rejects.toThrow('No GitHub token available');
    await expect(getGitHubToken(undefined, 'Mira')).resolves.toBe('gho_working');
  });

  it('forgets a token GitHub refused', async () => {
    await workingThenBroken();
    invalidateGitHubTokenCache();
    await expect(getGitHubToken()).rejects.toThrow('No GitHub token available');
  });

  it('does not bring back a token GitHub refused while gh was running', async () => {
    await workingThenBroken();
    let failGh = (_: Error) => {};
    mockedInvoke.mockReturnValue(
      new Promise((_resolve, reject) => {
        failGh = reject;
      }),
    );
    const token = getGitHubToken();
    invalidateGitHubTokenCache();
    failGh(noToken);
    await expect(token).rejects.toThrow('No GitHub token available');
  });

  it('asks gh again after a 403, and keeps the token when gh has none', async () => {
    mockedInvoke.mockResolvedValueOnce('gho_working');
    await getGitHubToken();
    recheckGitHubToken();
    mockedInvoke.mockRejectedValueOnce(noToken);
    await expect(getGitHubToken()).resolves.toBe('gho_working');
    expect(mockedInvoke).toHaveBeenCalledTimes(2);
  });

  it('reads the PAT again instead of keeping an old one', async () => {
    mockedInvoke.mockRejectedValue(noToken);
    await getGitHubToken('ghp_old');
    vi.advanceTimersByTime(6 * 60_000);
    await expect(getGitHubToken('ghp_new')).resolves.toBe('ghp_new');
  });
});
