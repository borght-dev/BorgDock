import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GitHubApiError,
  GitHubAuthError,
  GitHubClient,
  GitHubRateLimitError,
  GitHubTimeoutError,
} from '../client';

// Spy on the structured logger so graphql start/ok/failed lines can be asserted.
const logSpies = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
const { ciReadJobLog, cacheLoadEtagBody } = vi.hoisted(() => ({
  ciReadJobLog: vi.fn(),
  cacheLoadEtagBody: vi.fn(),
}));
const tokenCache = vi.hoisted(() => ({
  invalidateGitHubTokenCache: vi.fn(),
  recheckGitHubToken: vi.fn(),
}));
vi.mock('@/services/github/auth', () => tokenCache);
vi.mock('@/generated/commands', () => ({ commands: { ciReadJobLog, cacheLoadEtagBody } }));

vi.mock('@/services/logger', () => ({
  createLogger: () => ({
    ...logSpies,
    time: async (_label: string, fn: () => Promise<unknown>) => fn(),
    child: () => ({ ...logSpies }),
  }),
}));

function createClient(token = 'test-token') {
  return new GitHubClient(vi.fn().mockResolvedValue(token));
}

function mockResponse(
  status: number,
  body: unknown = {},
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `Status ${status}`,
    headers: new Headers(headers),
    json: vi.fn().mockResolvedValue(body),
    text: vi.fn().mockResolvedValue(typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function mockHangingFetchWithAbort() {
  return vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal | undefined;
    return new Promise((_resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      signal?.addEventListener(
        'abort',
        () => {
          reject(createAbortError());
        },
        { once: true },
      );
    });
  });
}

describe('GitHubClient', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('getRateLimit', () => {
    it('returns default rate limit when no requests have been made', () => {
      const client = createClient();
      const rl = client.getRateLimit();
      expect(rl.remaining).toBe(-1);
      expect(rl.total).toBe(-1);
      expect(rl.reset).toBeNull();
    });

    it('returns a copy of the rate limit (not a reference)', () => {
      const client = createClient();
      const rl1 = client.getRateLimit();
      const rl2 = client.getRateLimit();
      expect(rl1).not.toBe(rl2);
      expect(rl1).toEqual(rl2);
    });
  });

  describe('isRateLimitLow', () => {
    it('returns false when remaining is -1 (unknown)', () => {
      const client = createClient();
      expect(client.isRateLimitLow).toBe(false);
    });

    it('returns true when remaining is below 500', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, { ok: true }, { 'X-RateLimit-Remaining': '100' }),
      );
      await client.get('repos/test');
      expect(client.isRateLimitLow).toBe(true);
    });

    it('returns false when remaining is 500 or more', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, { ok: true }, { 'X-RateLimit-Remaining': '500' }),
      );
      await client.get('repos/test');
      expect(client.isRateLimitLow).toBe(false);
    });
  });

  describe('get', () => {
    it('retains the repository object media type when retrying an uncached 304', async () => {
      const client = createClient();
      const content = { type: 'file', sha: 'blob', encoding: 'none', size: 2 * 1024 * 1024 };
      fetchSpy
        .mockResolvedValueOnce(mockResponse(304, null))
        .mockResolvedValueOnce(mockResponse(200, content));
      expect(
        await client.get('repos/owner/repo/contents/image.png', {
          accept: 'application/vnd.github.object+json',
        }),
      ).toEqual(content);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      for (const call of fetchSpy.mock.calls) {
        expect(call[1].headers.Accept).toBe('application/vnd.github.object+json');
      }
    });

    it('fetches fresh rendered comment bodies without reusing or persisting signed attachment URLs', async () => {
      const client = createClient();
      const path = 'repos/owner/repo/issues/42/comments';
      const url = `https://api.github.com/${path}`;
      client.seedEtagCache([{ url, etag: 'raw-etag' }]);
      const rendered = [
        {
          body: 'raw',
          body_html:
            '<img src="https://private-user-images.githubusercontent.com/proof?jwt=sample" />',
        },
      ];
      fetchSpy.mockResolvedValueOnce(mockResponse(200, rendered, { etag: 'rendered-etag' }));
      expect(await client.get(path, { renderedBody: 'issue' })).toEqual(rendered);
      const headers = fetchSpy.mock.calls[0]![1].headers;
      expect(headers.Accept).toBe('application/vnd.github.full+json');
      expect(headers['If-None-Match']).toBeUndefined();
      expect(client.takeChangedEtagEntries()).toEqual([]);
    });

    it('persists only the entries that changed since the last save', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 1 }, { etag: '"a1"' }));
      await client.get('repos/owner/a');
      expect(client.takeChangedEtagEntries()).toEqual([
        { url: 'https://api.github.com/repos/owner/a', etag: '"a1"', jsonData: { id: 1 } },
      ]);
      expect(client.takeChangedEtagEntries()).toEqual([]);

      fetchSpy.mockResolvedValueOnce(mockResponse(304));
      await client.get('repos/owner/a');
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 2 }, { etag: '"b1"' }));
      await client.get('repos/owner/b');
      expect(client.takeChangedEtagEntries().map((entry) => entry.url)).toEqual([
        'https://api.github.com/repos/owner/b',
      ]);
    });

    it('seeds only the newest 500 persisted entries and does not save them back', async () => {
      const client = createClient();
      client.seedEtagCache(
        Array.from({ length: 505 }, (_, i) => ({
          url: `https://api.github.com/p${i}`,
          etag: `e${i}`,
        })),
      );
      expect(client.takeChangedEtagEntries()).toEqual([]);

      fetchSpy.mockResolvedValue(mockResponse(304));
      cacheLoadEtagBody.mockResolvedValue({ status: 'ok', data: 504 });
      expect(await client.get('p504')).toBe(504);
      expect(fetchSpy.mock.calls[0]![1].headers['If-None-Match']).toBe('e504');
      fetchSpy.mockResolvedValueOnce(mockResponse(200, 0));
      await client.get('p4');
      expect(fetchSpy.mock.calls[1]![1].headers['If-None-Match']).toBeUndefined();
    });

    describe('an answer that is on disk', () => {
      const url = 'https://api.github.com/repos/owner/a';

      async function clientWithSavedAnswer(account = '') {
        const client = new GitHubClient(vi.fn().mockResolvedValue('token'), account);
        fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 1 }, { etag: '"a1"' }));
        await client.get('repos/owner/a');
        client.releaseSavedAnswers(client.takeChangedEtagEntries());
        cacheLoadEtagBody.mockReset();
        return client;
      }

      it('is read back for a 304', async () => {
        const client = await clientWithSavedAnswer();
        cacheLoadEtagBody.mockResolvedValue({ status: 'ok', data: { id: 1 } });
        fetchSpy.mockResolvedValueOnce(mockResponse(304));
        expect(await client.get('repos/owner/a')).toEqual({ id: 1 });
        expect(fetchSpy.mock.calls[1]![1].headers['If-None-Match']).toBe('"a1"');
        expect(cacheLoadEtagBody).toHaveBeenCalledWith(url, '"a1"');
      });

      it("is read under the account's own name", async () => {
        const client = await clientWithSavedAnswer('Octo');
        cacheLoadEtagBody.mockResolvedValue({ status: 'ok', data: { id: 1 } });
        fetchSpy.mockResolvedValueOnce(mockResponse(304));
        expect(await client.get('repos/owner/a')).toEqual({ id: 1 });
        expect(cacheLoadEtagBody).toHaveBeenCalledWith(`github-account:octo:${url}`, '"a1"');
      });

      it.each([
        ['is gone from disk', { status: 'ok', data: null }],
        ['cannot be read', { status: 'error', error: 'locked' }],
      ])('is requested again without its ETag when it %s', async (_name, answer) => {
        const client = await clientWithSavedAnswer();
        cacheLoadEtagBody.mockResolvedValue(answer);
        fetchSpy
          .mockResolvedValueOnce(mockResponse(304))
          .mockResolvedValueOnce(mockResponse(200, { id: 2 }, { etag: '"a2"' }));
        expect(await client.get('repos/owner/a')).toEqual({ id: 2 });
        expect(fetchSpy.mock.calls[2]![1].headers['If-None-Match']).toBeUndefined();
      });

      it('is requested again without the ETag another request stored meanwhile', async () => {
        const client = await clientWithSavedAnswer();
        cacheLoadEtagBody.mockResolvedValue({ status: 'ok', data: null });
        fetchSpy
          .mockResolvedValueOnce(mockResponse(304))
          .mockImplementationOnce(async () => {
            client.seedEtagCache([{ url, etag: '"a2"' }]);
            return mockResponse(502);
          })
          .mockResolvedValueOnce(mockResponse(200, { id: 2 }, { etag: '"a2"' }));
        const answer = client.get('repos/owner/a');
        await vi.advanceTimersByTimeAsync(5000);
        expect(await answer).toEqual({ id: 2 });
        expect(fetchSpy.mock.calls[3]![1].headers['If-None-Match']).toBeUndefined();
      });

      it('stays in memory when a newer one came in while the old one was saved', async () => {
        const client = createClient();
        fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 1 }, { etag: '"a1"' }));
        await client.get('repos/owner/a');
        const saved = client.takeChangedEtagEntries();
        fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 2 }, { etag: '"a2"' }));
        await client.get('repos/owner/a');
        client.releaseSavedAnswers(saved);
        cacheLoadEtagBody.mockReset();
        fetchSpy.mockResolvedValueOnce(mockResponse(304));
        expect(await client.get('repos/owner/a')).toEqual({ id: 2 });
        expect(cacheLoadEtagBody).not.toHaveBeenCalled();
      });
    });

    it('makes a GET request to the correct URL', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 1 }));

      const result = await client.get<{ id: number }>('repos/owner/repo');

      expect(result).toEqual({ id: 1 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]![0]).toBe('https://api.github.com/repos/owner/repo');
      expect(fetchSpy.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'User-Agent': 'BorgDock',
          }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('caches responses with etag and sends If-None-Match on subsequent requests', async () => {
      const client = createClient();

      // First request returns with etag
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { id: 1 }, { etag: '"abc123"' }));
      const result1 = await client.get<{ id: number }>('repos/owner/repo');
      expect(result1).toEqual({ id: 1 });

      // Second request returns 304
      fetchSpy.mockResolvedValueOnce(mockResponse(304));
      const result2 = await client.get<{ id: number }>('repos/owner/repo');
      expect(result2).toEqual({ id: 1 }); // Returns cached data

      // Verify If-None-Match header was sent
      const secondCallHeaders = fetchSpy.mock.calls[1]![1].headers;
      expect(secondCallHeaders['If-None-Match']).toBe('"abc123"');
    });

    it('throws GitHubAuthError on 401', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(401));

      await expect(client.get('repos/test')).rejects.toThrow(GitHubAuthError);
    });

    it('throws GitHubAuthError on 403 when rate limit is not exhausted', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(403, {}, { 'X-RateLimit-Remaining': '100' }));

      await expect(client.get('repos/test')).rejects.toThrow(GitHubAuthError);
    });

    it.each(['REST', 'GraphQL'])('forgets the token on a %s 401, not on a 403', async (api) => {
      const client = createClient();
      const request = () =>
        api === 'REST' ? client.get('repos/test') : client.graphql('query { a }');
      tokenCache.invalidateGitHubTokenCache.mockClear();
      tokenCache.recheckGitHubToken.mockClear();

      fetchSpy.mockResolvedValueOnce(mockResponse(403, {}, { 'X-RateLimit-Remaining': '100' }));
      await expect(request()).rejects.toThrow(GitHubAuthError);
      expect(tokenCache.invalidateGitHubTokenCache).not.toHaveBeenCalled();
      expect(tokenCache.recheckGitHubToken).toHaveBeenCalledTimes(1);

      fetchSpy.mockResolvedValueOnce(mockResponse(401));
      await expect(request()).rejects.toThrow(GitHubAuthError);
      expect(tokenCache.invalidateGitHubTokenCache).toHaveBeenCalledTimes(1);
    });

    it('throws GitHubApiError on other non-OK statuses', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(404));

      await expect(client.get('repos/test')).rejects.toThrow(GitHubApiError);
    });

    it('parses rate limit headers from response', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(
          200,
          {},
          {
            'X-RateLimit-Remaining': '4500',
            'X-RateLimit-Limit': '5000',
            'X-RateLimit-Reset': '1700000000',
          },
        ),
      );

      await client.get('repos/test');

      const rl = client.getRateLimit();
      expect(rl.remaining).toBe(4500);
      expect(rl.total).toBe(5000);
      expect(rl.reset).toEqual(new Date(1700000000 * 1000));
    });
  });

  describe('readJobLog', () => {
    it('hands the token and limits to the Rust log reader, never to fetch', async () => {
      const client = createClient('job-token');
      const evidence = { state: 'ready', signals: [] };
      ciReadJobLog.mockResolvedValueOnce({ status: 'ok', data: evidence });

      const result = await client.readJobLog('owner', 'repo', 42, { failedStep: 'Run e2e' });

      expect(result).toBe(evidence);
      expect(ciReadJobLog).toHaveBeenCalledWith({
        token: 'job-token',
        owner: 'owner',
        repo: 'repo',
        jobId: 42,
        failedStep: 'Run e2e',
        maxBytes: null,
        timeoutMs: null,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects with the command error', async () => {
      ciReadJobLog.mockResolvedValueOnce({ status: 'error', error: 'Invalid repository name' });
      await expect(createClient().readJobLog('../x', 'repo', 1)).rejects.toBe(
        'Invalid repository name',
      );
    });
  });

  describe('post', () => {
    it('makes a POST request with correct body and headers', async () => {
      const client = createClient();
      const responseBody = { id: 1 };
      fetchSpy.mockResolvedValueOnce(mockResponse(201, responseBody));

      const result = await client.post<{ id: number }>('repos/owner/repo', { name: 'test' });

      expect(result).toEqual(responseBody);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]![0]).toBe('https://api.github.com/repos/owner/repo');
      expect(fetchSpy.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ name: 'test' }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('throws GitHubApiError on non-OK status', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(422));

      await expect(client.post('repos/test', {})).rejects.toThrow(GitHubApiError);
    });

    it('parses rate limit headers', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, {}, { 'X-RateLimit-Remaining': '4999' }));

      await client.post('repos/test', {});

      expect(client.getRateLimit().remaining).toBe(4999);
    });
  });

  describe('put', () => {
    it('makes a PUT request with correct body and headers', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { merged: true }));

      const result = await client.put<{ merged: boolean }>('repos/owner/repo/merge', {
        merge_method: 'squash',
      });

      expect(result).toEqual({ merged: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]![0]).toBe('https://api.github.com/repos/owner/repo/merge');
      expect(fetchSpy.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          method: 'PUT',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ merge_method: 'squash' }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('throws GitHubApiError on non-OK status', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(409));

      await expect(client.put('repos/test', {})).rejects.toThrow(GitHubApiError);
    });
  });

  describe('patch', () => {
    it('makes a PATCH request with correct body and headers', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { state: 'closed' }));

      const result = await client.patch<{ state: string }>('repos/owner/repo/pulls/1', {
        state: 'closed',
      });

      expect(result).toEqual({ state: 'closed' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]![0]).toBe('https://api.github.com/repos/owner/repo/pulls/1');
      expect(fetchSpy.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          method: 'PATCH',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ state: 'closed' }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('throws GitHubApiError on non-OK status', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(400));

      await expect(client.patch('repos/test', {})).rejects.toThrow(GitHubApiError);
    });
  });

  describe('graphql', () => {
    it('makes a GraphQL POST request', async () => {
      const client = createClient();
      const data = { repository: { id: '123' } };
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { data }));

      const result = await client.graphql<{ repository: { id: string } }>(
        'query { repository { id } }',
        { owner: 'test' },
      );

      expect(result).toEqual(data);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0]![0]).toBe('https://api.github.com/graphql');
      expect(fetchSpy.mock.calls[0]![1]).toEqual(
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            query: 'query { repository { id } }',
            variables: { owner: 'test' },
          }),
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it('throws GitHubApiError on non-OK status', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(500));

      await expect(client.graphql('query { viewer { login } }')).rejects.toThrow(GitHubApiError);
    });

    it('throws GitHubApiError when response contains GraphQL errors', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, {
          errors: [{ message: 'Field not found' }],
          data: null,
        }),
      );

      await expect(client.graphql('query { bad }')).rejects.toThrow(
        'GraphQL error: Field not found',
      );
    });

    it('sends request without variables when not provided', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { data: { viewer: { login: 'me' } } }));

      await client.graphql('query { viewer { login } }');

      const body = JSON.parse(fetchSpy.mock.calls[0]![1].body);
      expect(body.query).toBe('query { viewer { login } }');
      expect(body.variables).toBeUndefined();
    });

    it('throws GitHubAuthError on 401', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(401));

      await expect(client.graphql('query { viewer { login } }')).rejects.toThrow(GitHubAuthError);
    });

    it('throws GitHubRateLimitError on 403 when the GraphQL pool is exhausted', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(403, {}, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1750000000' }),
      );

      await expect(client.graphql('query { viewer { login } }')).rejects.toThrow(
        GitHubRateLimitError,
      );
    });

    it('logs a named graphql ok line per successful call', async () => {
      logSpies.info.mockClear();
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, { data: { ok: true } }));

      await client.graphql('query PollOpenPrs($owner: String!) { __typename }');

      const lines = logSpies.info.mock.calls.map((c) => JSON.stringify(c));
      expect(lines.some((l) => l.includes('graphql start') && l.includes('PollOpenPrs'))).toBe(
        true,
      );
      expect(lines.some((l) => l.includes('graphql ok') && l.includes('PollOpenPrs'))).toBe(true);
    });
  });

  describe('rate-limit pools', () => {
    it('REST get does not affect the GraphQL pool', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, [], { 'X-RateLimit-Remaining': '4000', 'X-RateLimit-Limit': '5000' }),
      );

      await client.get('repos/x/y/pulls?state=open');

      expect(client.getRateLimit().remaining).toBe(4000);
      expect(client.getGraphqlRateLimit().remaining).toBe(-1);
    });

    it('graphql call updates the GraphQL pool from response headers, not the REST pool', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(
          200,
          { data: { ok: true } },
          { 'X-RateLimit-Remaining': '4900', 'X-RateLimit-Limit': '5000' },
        ),
      );

      await client.graphql('query { __typename }');

      expect(client.getRateLimit().remaining).toBe(-1);
      expect(client.getGraphqlRateLimit().remaining).toBe(4900);
      expect(client.getGraphqlRateLimit().total).toBe(5000);
    });

    it('inline body rateLimit wins over headers for the GraphQL pool', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(
          200,
          {
            data: {
              repository: { id: '1' },
              rateLimit: { remaining: 4500, limit: 5000, resetAt: '2026-05-07T12:00:00Z', cost: 3 },
            },
          },
          { 'X-RateLimit-Remaining': '4998' },
        ),
      );

      await client.graphql('query PollOpenPrs { __typename }');

      const rl = client.getGraphqlRateLimit();
      expect(rl.remaining).toBe(4500);
      expect(rl.total).toBe(5000);
      expect(rl.reset?.toISOString()).toBe('2026-05-07T12:00:00.000Z');
      expect(client.getRateLimit().remaining).toBe(-1);
    });

    it('isRateLimitLow is true when only the GraphQL pool is low', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, {
          data: { rateLimit: { remaining: 100, limit: 5000, resetAt: '2026-05-07T12:00:00Z' } },
        }),
      );

      await client.graphql('query { __typename }');

      expect(client.getRateLimit().remaining).toBe(-1);
      expect(client.isRateLimitLow).toBe(true);
    });

    it('isRateLimitLow is false when both pools are healthy', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, [], { 'X-RateLimit-Remaining': '4000' }));
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, {
          data: { rateLimit: { remaining: 4999, limit: 5000, resetAt: '2026-05-07T12:00:00Z' } },
        }),
      );

      await client.get('repos/x/y');
      await client.graphql('query { __typename }');

      expect(client.isRateLimitLow).toBe(false);
    });
  });

  describe('fetchWithRetry', () => {
    it('retries on transient 500 error then succeeds', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(500))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;

      expect(result).toEqual({ ok: true });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('retries on transient 502 error', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(502))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('retries on transient 503 error', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(503))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('retries on 429 rate limit error', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(429))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('returns last transient response after max retries exhausted', async () => {
      const client = createClient();

      fetchSpy.mockResolvedValue(mockResponse(500));

      const promise = client.get('repos/test').catch((e: unknown) => e);
      // Advance enough for all retry delays: 1000 + 2000 + 4000 = 7000ms
      await vi.advanceTimersByTimeAsync(15000);
      const error = await promise;
      expect(error).toBeInstanceOf(GitHubApiError);
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('retries on network errors then succeeds', async () => {
      const client = createClient();

      fetchSpy
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('throws network error after max retries', async () => {
      const client = createClient();

      fetchSpy.mockRejectedValue(new Error('Network error'));

      const promise = client.get('repos/test').catch((e: unknown) => e);
      // Advance enough for all retry delays: 1000 + 2000 + 4000 = 7000ms
      await vi.advanceTimersByTimeAsync(15000);
      const error = await promise;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('Network error');
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('times out hung GET requests instead of hanging forever', async () => {
      const client = createClient();
      fetchSpy = mockHangingFetchWithAbort();
      vi.stubGlobal('fetch', fetchSpy);

      const promise = client.get('repos/test').catch((e: unknown) => e);

      await vi.advanceTimersByTimeAsync(60_000);

      const error = await promise;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain('GitHub request timed out after 10000ms');
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('uses Retry-After header (seconds) for delay', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(503, {}, { 'Retry-After': '2' }))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('uses Retry-After header (date) for delay', async () => {
      const client = createClient();
      const futureDate = new Date(Date.now() + 1000).toUTCString();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(503, {}, { 'Retry-After': futureDate }))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('caps Retry-After delay at 120 seconds', async () => {
      const client = createClient();

      fetchSpy
        .mockResolvedValueOnce(mockResponse(503, {}, { 'Retry-After': '999' }))
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      // Capped at 120s = 120000ms
      await vi.advanceTimersByTimeAsync(130000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
    });

    it('handles rate limit exhaustion with 403 and remaining=0', async () => {
      const client = createClient();
      const resetTime = Math.floor(Date.now() / 1000) + 1; // 1 second from now

      fetchSpy
        .mockResolvedValueOnce(
          mockResponse(
            403,
            {},
            {
              'X-RateLimit-Remaining': '0',
              'X-RateLimit-Reset': String(resetTime),
            },
          ),
        )
        .mockResolvedValueOnce(mockResponse(200, { ok: true }));

      const promise = client.get<{ ok: boolean }>('repos/test');
      await vi.advanceTimersByTimeAsync(5000);
      const result = await promise;
      expect(result).toEqual({ ok: true });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not treat 404 as transient', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(404));

      await expect(client.get('repos/test')).rejects.toThrow(GitHubApiError);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('parseRateLimitHeaders', () => {
    it('ignores non-numeric rate limit header values', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(
        mockResponse(200, {}, { 'X-RateLimit-Remaining': 'not-a-number' }),
      );

      await client.get('repos/test');

      expect(client.getRateLimit().remaining).toBe(-1);
    });

    it('handles missing rate limit headers', async () => {
      const client = createClient();
      fetchSpy.mockResolvedValueOnce(mockResponse(200, {}));

      await client.get('repos/test');

      const rl = client.getRateLimit();
      expect(rl.remaining).toBe(-1);
      expect(rl.total).toBe(-1);
      expect(rl.reset).toBeNull();
    });
  });

  describe('non-GET timeouts', () => {
    it('times out hung POST requests', async () => {
      const client = createClient();
      fetchSpy = mockHangingFetchWithAbort();
      vi.stubGlobal('fetch', fetchSpy);

      const promise = client.post('repos/test', {}).catch((e: unknown) => e);

      await vi.advanceTimersByTimeAsync(15_000);

      const error = await promise;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain('GitHub request timed out after 10000ms');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('a body that stalls after its headers', () => {
    /** Headers at once, a body that never ends: WebKit does not end it on abort either. */
    function stalledResponse(): Response {
      return { ...mockResponse(200), json: () => new Promise(() => {}) } as unknown as Response;
    }

    it('is given up and read again for a GET', async () => {
      const client = createClient();
      fetchSpy
        .mockResolvedValueOnce(stalledResponse())
        .mockResolvedValueOnce(mockResponse(200, { id: 1 }));

      const answer = client.get('repos/test');
      await vi.advanceTimersByTimeAsync(20_000);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);

      await expect(answer).resolves.toEqual({ id: 1 });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['a GraphQL query', (client: GitHubClient) => client.graphql('query Q { viewer { login } }')],
      ['a POST', (client: GitHubClient) => client.post('repos/test', {})],
    ])('ends %s with a timeout and aborts the request', async (_name, send) => {
      const client = createClient();
      fetchSpy.mockResolvedValue(stalledResponse());

      const answer = send(client).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(20_000);

      const error = await answer;
      expect(error).toBeInstanceOf(GitHubTimeoutError);
      expect((error as Error).message).toContain('GitHub request timed out after 20000ms');
      const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
      expect(init.signal?.aborted).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("gives the account's request slots back", async () => {
      const client = createClient();
      fetchSpy.mockResolvedValue(stalledResponse());
      const stalled = Array.from({ length: 4 }, () =>
        client.post('repos/test', {}).catch(() => {}),
      );
      await vi.advanceTimersByTimeAsync(20_000);
      await Promise.all(stalled);

      fetchSpy.mockResolvedValue(mockResponse(200, { id: 2 }));
      await expect(client.post('repos/test', {})).resolves.toEqual({ id: 2 });
    });
  });

  describe('GitHubAuthError', () => {
    it('has correct name and message', () => {
      const error = new GitHubAuthError('Auth failed');
      expect(error.name).toBe('GitHubAuthError');
      expect(error.message).toBe('Auth failed');
      expect(error).toBeInstanceOf(Error);
    });
  });

  describe('GitHubApiError', () => {
    it('has correct name, message, and status', () => {
      const error = new GitHubApiError('Not found', 404);
      expect(error.name).toBe('GitHubApiError');
      expect(error.message).toBe('Not found');
      expect(error.status).toBe(404);
      expect(error).toBeInstanceOf(Error);
    });
  });
});
