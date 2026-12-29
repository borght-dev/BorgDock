import { commands } from '@/generated/commands';
import type { JobLogEvidence } from '@/services/ci-failures/types';
import { invalidateGitHubTokenCache, recheckGitHubToken } from '@/services/github/auth';
import { createLogger } from '@/services/logger';
import { commandData } from '@/services/native-command';
import { within } from '@/utils/within';
import { withAccountRequest } from './request-budget';

export interface RateLimit {
  remaining: number;
  total: number;
  reset: Date | null;
}

export interface JobLogOptions {
  /** The step GitHub reports as failed; extraction keeps to its section. */
  failedStep?: string;
  /** Tail bytes read; Rust defaults to 2 MiB. */
  maxBytes?: number;
  /** Deadline for the whole read; Rust defaults to 15 s. */
  timeoutMs?: number;
}

interface ETagEntry {
  etag: string;
  /** Null once the answer is on disk: a 304 then reads it from there. */
  answer: { data: unknown } | null;
}

interface SavedAnswer {
  url: string;
  etag: string;
}

const TRANSIENT_STATUS_CODES = new Set([429, 500, 502, 503]);
const MAX_ETAG_ENTRIES = 500;
/** GitHub's own time to answer: until the headers arrive. */
const GITHUB_REQUEST_TIMEOUT_MS = 10_000;
/** The body's time to arrive after its headers. */
const GITHUB_BODY_TIMEOUT_MS = 20_000;

/** An answer whose body has been read, so nothing is left that can stall. */
interface GitHubAnswer extends Pick<Response, 'ok' | 'status' | 'statusText' | 'headers'> {
  // biome-ignore lint/suspicious/noExplicitAny: the same as `Response.json`; callers name the type.
  json(): Promise<any>;
}

const log = createLogger('github');

export class GitHubClient {
  private readonly getToken: () => Promise<string>;
  readonly account: string;
  private readonly persistedEtagPrefix: string;
  private readonly etagCache = new Map<string, ETagEntry>();
  private readonly changedEtagUrls = new Set<string>();
  // REST and GraphQL draw from separate 5000/h pools — track them separately
  // so neither poisons the other's reading (the polling loop is GraphQL-only).
  private restRateLimit: RateLimit = { remaining: -1, total: -1, reset: null };
  private graphqlRateLimit: RateLimit = { remaining: -1, total: -1, reset: null };
  private _freshCount = 0;
  private _pollStartCount = 0;

  constructor(getToken: () => Promise<string>, account = '') {
    this.getToken = getToken;
    this.account = account;
    this.persistedEtagPrefix = account ? `github-account:${account.toLowerCase()}:` : '';
  }

  /** Call before starting a poll cycle to track whether any fresh data arrives. */
  markPollStart(): void {
    this._pollStartCount = this._freshCount;
  }

  /** Returns true if any GET request returned fresh (non-304) data since markPollStart(). */
  get hadFreshData(): boolean {
    return this._freshCount > this._pollStartCount;
  }

  /** REST (core) pool. */
  getRateLimit(): RateLimit {
    return { ...this.restRateLimit };
  }

  /** GraphQL pool — populated by graphql() from headers and the inline rateLimit field. */
  getGraphqlRateLimit(): RateLimit {
    return { ...this.graphqlRateLimit };
  }

  /** True when either pool is running low — adaptive polling doubles its interval. */
  get isRateLimitLow(): boolean {
    const rest = this.restRateLimit.remaining;
    const graphql = this.graphqlRateLimit.remaining;
    return (rest >= 0 && rest < 500) || (graphql >= 0 && graphql < 500);
  }

  /**
   * Populate the in-memory ETag cache from persisted entries (call on startup).
   * Entries come oldest first; only the newest `MAX_ETAG_ENTRIES` stay.
   */
  seedEtagCache(entries: SavedAnswer[]): void {
    for (const { url, etag } of entries) {
      if (this.persistedEtagPrefix) {
        if (!url.startsWith(this.persistedEtagPrefix)) continue;
        this.rememberEtag(url.slice(this.persistedEtagPrefix.length), { etag, answer: null });
      } else if (!url.startsWith('github-account:')) {
        this.rememberEtag(url, { etag, answer: null });
      }
    }
  }

  /**
   * The entries that changed since the last call, for persistence to SQLite.
   * Sending the whole cache every poll cycle shipped hundreds of MB of response
   * bodies over IPC and froze both the webview and the GUI thread.
   */
  takeChangedEtagEntries(): Array<{ url: string; etag: string; jsonData: unknown }> {
    const entries: Array<{ url: string; etag: string; jsonData: unknown }> = [];
    for (const url of this.changedEtagUrls) {
      const entry = this.etagCache.get(url);
      if (!entry?.answer) continue;
      entries.push({
        url: `${this.persistedEtagPrefix}${url}`,
        etag: entry.etag,
        jsonData: entry.answer.data,
      });
    }
    this.changedEtagUrls.clear();
    return entries;
  }

  /**
   * Lets go of answers that are now on disk. Kept parsed, a busy account's
   * 500 (43 MB as text) took about half of the main window's memory.
   */
  releaseSavedAnswers(saved: SavedAnswer[]): void {
    for (const { url, etag } of saved) {
      const entry = this.etagCache.get(url.slice(this.persistedEtagPrefix.length));
      if (entry?.etag === etag) entry.answer = null;
    }
  }

  /** The answer a 304 stands for, or null when neither memory nor disk has it. */
  private async savedAnswer(url: string): Promise<{ data: unknown } | null> {
    const entry = this.etagCache.get(url);
    if (!entry || entry.answer) return entry?.answer ?? null;
    try {
      const data = await commandData(
        commands.cacheLoadEtagBody(`${this.persistedEtagPrefix}${url}`, entry.etag),
      );
      return data === null ? null : { data };
    } catch (error) {
      log.warn('saved answer unreadable', { url, error: String(error) });
      return null;
    }
  }

  private storeEtag(url: string, entry: ETagEntry): void {
    this.rememberEtag(url, entry);
    this.changedEtagUrls.add(url);
  }

  /** Newest last, so trimming from the front drops the oldest. */
  private rememberEtag(url: string, entry: ETagEntry): void {
    this.etagCache.delete(url);
    this.etagCache.set(url, entry);
    for (const oldest of this.etagCache.keys()) {
      if (this.etagCache.size <= MAX_ETAG_ENTRIES) break;
      this.etagCache.delete(oldest);
      this.changedEtagUrls.delete(oldest);
    }
  }

  async get<T>(
    path: string,
    options?: { renderedBody?: 'issue' | 'review'; accept?: 'application/vnd.github.object+json' },
  ): Promise<T> {
    const url = `https://api.github.com/${path}`;
    const start = performance.now();
    log.info('GET start', { path });
    // Rendered comments can contain expiring attachment URLs. Fetch them fresh
    // and keep them out of the persisted ETag cache.
    const useCache = !options?.renderedBody;
    const requestOptions = options?.renderedBody
      ? {
          accept:
            options.renderedBody === 'review'
              ? 'application/vnd.github-commitcomment.full+json'
              : 'application/vnd.github.full+json',
        }
      : options?.accept
        ? { accept: options.accept }
        : undefined;
    const response = await this.fetchWithRetry(url, requestOptions, useCache);
    const durationMs = Math.round(performance.now() - start);

    if (response.status === 304 && useCache) {
      const cached = await this.savedAnswer(url);
      if (cached) {
        log.info('GET 304 cached', { path, durationMs });
        return cached.data as T;
      }
      log.warn('GET 304 with no cached entry', { path, durationMs });
      this.etagCache.delete(url);
      const retryResponse = await this.fetchWithRetry(url, requestOptions, false);
      this.parseRestRateLimitHeaders(retryResponse);
      if (!retryResponse.ok) {
        throw new GitHubApiError(
          `GitHub API error: ${retryResponse.status} ${retryResponse.statusText}`,
          retryResponse.status,
        );
      }
      const retryBody = await retryResponse.json();
      this._freshCount++;
      const retryEtag = retryResponse.headers.get('etag');
      if (retryEtag) {
        this.storeEtag(url, { etag: retryEtag, answer: { data: retryBody } });
      }
      return retryBody as T;
    }

    this.checkResponseForAuthErrors(response, 'GET', path);

    if (!response.ok) {
      log.error('GET failed', {
        path,
        status: response.status,
        statusText: response.statusText,
        durationMs,
      });
      throw new GitHubApiError(
        `GitHub API error: ${response.status} ${response.statusText}`,
        response.status,
      );
    }

    const body = await response.json();
    this._freshCount++;

    const etag = response.headers.get('etag');
    if (etag && useCache) {
      this.storeEtag(url, { etag, answer: { data: body } });
    }

    log.info('GET ok', {
      path,
      status: response.status,
      durationMs,
      rateLimitRemaining: this.restRateLimit.remaining,
      cached: !!etag && useCache,
    });

    return body as T;
  }

  /**
   * The failure signals in a GitHub Actions job's log. Rust reads the tail
   * with a byte cap and a deadline that covers the body, so this holds the
   * account's request slot until the whole read is done.
   */
  readJobLog(
    owner: string,
    repo: string,
    jobId: number,
    options: JobLogOptions = {},
  ): Promise<JobLogEvidence> {
    return withAccountRequest(this.account, async () =>
      commandData(
        commands.ciReadJobLog({
          token: await this.getToken(),
          owner,
          repo,
          jobId,
          failedStep: options.failedStep ?? null,
          maxBytes: options.maxBytes ?? null,
          timeoutMs: options.timeoutMs ?? null,
        }),
      ),
    );
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const url = `https://api.github.com/${path}`;
    const token = await this.getToken();

    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'BorgDock',
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    this.parseRestRateLimitHeaders(response);
    this.checkResponseForAuthErrors(response, 'POST', path);

    if (!response.ok) {
      throw new GitHubApiError(
        `GitHub API error: ${response.status} ${response.statusText}`,
        response.status,
      );
    }

    // Some POSTs answer with an empty body (201 from the rerun and
    // rerequest endpoints, 204 elsewhere); those resolve to undefined.
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      return undefined as T;
    }
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    const url = `https://api.github.com/${path}`;
    const token = await this.getToken();

    const response = await this.fetchWithTimeout(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'BorgDock',
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    this.parseRestRateLimitHeaders(response);
    this.checkResponseForAuthErrors(response, 'PUT', path);

    if (!response.ok) {
      let detail = response.statusText;
      try {
        const errorBody = await response.json();
        if (errorBody?.message) detail = errorBody.message;
      } catch {
        /* ignore */
      }
      throw new GitHubApiError(`GitHub API error: ${response.status} — ${detail}`, response.status);
    }

    return (await response.json()) as T;
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    const url = `https://api.github.com/${path}`;
    const token = await this.getToken();

    const response = await this.fetchWithTimeout(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'BorgDock',
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    this.parseRestRateLimitHeaders(response);
    this.checkResponseForAuthErrors(response, 'PATCH', path);

    if (!response.ok) {
      throw new GitHubApiError(
        `GitHub API error: ${response.status} ${response.statusText}`,
        response.status,
      );
    }

    return (await response.json()) as T;
  }

  /**
   * Run a GraphQL query. With `partial`, an answer that carries errors next to
   * its data still resolves (a missing pull request among many found ones).
   */
  async graphql<T>(
    query: string,
    variables?: Record<string, unknown>,
    options: { partial?: boolean } = {},
  ): Promise<T> {
    const start = performance.now();
    const queryName = query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? 'anonymous';
    log.info('graphql start', { query: queryName });
    const token = await this.getToken();

    const response = await this.fetchWithTimeout('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'BorgDock',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });

    this.parseGraphqlRateLimitFromHeaders(response);
    const durationMs = Math.round(performance.now() - start);

    if (!response.ok) {
      log.error('graphql failed', { query: queryName, status: response.status, durationMs });
      if (response.status === 403 && this.graphqlRateLimit.remaining === 0) {
        throw new GitHubRateLimitError(
          `GitHub API rate limit exceeded. Resets at ${this.graphqlRateLimit.reset?.toISOString() ?? 'unknown'}.`,
          this.graphqlRateLimit.reset,
        );
      }
      if (response.status === 401 || response.status === 403) {
        this.distrustToken(response.status);
        throw new GitHubAuthError(`GitHub API authentication failed (${response.status}).`);
      }
      throw new GitHubApiError(
        `GitHub GraphQL error: ${response.status} ${response.statusText}`,
        response.status,
      );
    }

    const result = await response.json();
    if (result.errors?.length > 0 && !(options.partial && result.data)) {
      log.error('graphql errors', { query: queryName, errors: result.errors, durationMs });
      throw new GitHubApiError(`GraphQL error: ${result.errors[0].message}`, 422);
    }
    // Body rateLimit (when the query requests it) is the authoritative point
    // count — parse it after headers so it wins.
    const cost = this.parseGraphqlRateLimitFromBody(result.data);
    log.info('graphql ok', {
      query: queryName,
      durationMs,
      cost,
      rateLimitRemaining: this.graphqlRateLimit.remaining,
    });

    return result.data as T;
  }

  /** A 401 means the token is dead; after a 403 it may still work elsewhere. */
  private distrustToken(status: number): void {
    if (status === 401) invalidateGitHubTokenCache();
    else recheckGitHubToken();
  }

  private checkResponseForAuthErrors(response: GitHubAnswer, _method: string, _path: string): void {
    if (response.status === 403 && this.restRateLimit.remaining === 0) {
      throw new GitHubRateLimitError(
        `GitHub API rate limit exceeded. Resets at ${this.restRateLimit.reset?.toISOString() ?? 'unknown'}.`,
        this.restRateLimit.reset,
      );
    }
    if (response.status === 401 || response.status === 403) {
      this.distrustToken(response.status);
      throw new GitHubAuthError(`GitHub API authentication failed (${response.status}).`);
    }
  }

  private async fetchWithRetry(
    url: string,
    extraHeaders?: Record<string, string>,
    useEtag = true,
  ): Promise<GitHubAnswer> {
    const maxRetries = 3;
    const baseDelay = 1000;
    let lastResponse: GitHubAnswer | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const token = await this.getToken();
        const { accept, ...otherHeaders } = extraHeaders ?? {};
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
          'User-Agent': 'BorgDock',
          Accept: accept ?? 'application/vnd.github.v3+json',
          ...otherHeaders,
        };

        const cached = useEtag ? this.etagCache.get(url) : undefined;
        if (cached) {
          headers['If-None-Match'] = cached.etag;
        }

        const response = await this.fetchWithTimeout(url, { headers });
        this.parseRestRateLimitHeaders(response);

        // Handle rate limit exhaustion
        if (response.status === 403 && this.restRateLimit.remaining === 0) {
          const resetTime = this.restRateLimit.reset;
          if (resetTime && attempt < maxRetries) {
            const waitMs = Math.max(0, resetTime.getTime() - Date.now());
            const cappedWait = Math.min(waitMs, 120_000);
            log.warn('rate limit exhausted — waiting for reset', {
              url,
              attempt,
              waitMs: cappedWait,
              resetAt: resetTime.toISOString(),
            });
            await sleep(cappedWait);
            continue;
          }
          log.error('rate limit exhausted — giving up', {
            url,
            attempt,
            resetAt: resetTime?.toISOString(),
          });
        }

        if (!isTransient(response.status) || attempt === maxRetries) {
          if (attempt > 0) {
            log.info('fetch succeeded after retries', {
              url,
              attempts: attempt + 1,
              status: response.status,
            });
          }
          return response;
        }

        lastResponse = response;

        const delay = getRetryDelay(attempt, response, baseDelay);
        log.warn('transient failure — retrying', {
          url,
          attempt,
          status: response.status,
          delayMs: delay,
        });
        await sleep(delay);
      } catch (error) {
        if (attempt === maxRetries) {
          log.error('fetch exhausted retries', error, { url, attempts: attempt + 1 });
          throw error;
        }
        const delay = baseDelay * 2 ** attempt;
        log.warn('network error — retrying', {
          url,
          attempt,
          error: error instanceof Error ? error.message : String(error),
          delayMs: delay,
        });
        await sleep(delay);
      }
    }

    return lastResponse!;
  }

  private fetchWithTimeout(url: string, init: RequestInit): Promise<GitHubAnswer> {
    return withAccountRequest(this.account, () => this.performFetch(url, init));
  }

  /**
   * Fetches `url` and reads its body, each within its own limit. A body can
   * stall after its headers arrived; without a limit there, one stalled answer
   * kept the poll that waited for it, and every poll after it, from finishing.
   */
  private async performFetch(url: string, init: RequestInit): Promise<GitHubAnswer> {
    const controller = new AbortController();
    const timedOut = (ms: number) => () => new GitHubTimeoutError(ms, url);
    try {
      const response = await within(
        GITHUB_REQUEST_TIMEOUT_MS,
        fetch(url, { ...init, signal: controller.signal }),
        timedOut(GITHUB_REQUEST_TIMEOUT_MS),
      );
      // An empty or malformed body is the caller's to judge, when it asks for it.
      const body = (async () => response.json())();
      const settled = body.then(
        () => {},
        () => {},
      );
      await within(GITHUB_BODY_TIMEOUT_MS, settled, timedOut(GITHUB_BODY_TIMEOUT_MS));
      return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        json: () => body,
      };
    } catch (error) {
      // Only now: aborting first would make "aborted" the error, not the timeout.
      controller.abort();
      throw error;
    }
  }

  private parseRestRateLimitHeaders(response: GitHubAnswer): void {
    const remaining = response.headers.get('X-RateLimit-Remaining');
    if (remaining) {
      const val = parseInt(remaining, 10);
      if (!Number.isNaN(val)) this.restRateLimit.remaining = val;
    }

    const limit = response.headers.get('X-RateLimit-Limit');
    if (limit) {
      const val = parseInt(limit, 10);
      if (!Number.isNaN(val)) this.restRateLimit.total = val;
    }

    const reset = response.headers.get('X-RateLimit-Reset');
    if (reset) {
      const val = parseInt(reset, 10);
      if (!Number.isNaN(val)) this.restRateLimit.reset = new Date(val * 1000);
    }
  }

  /** GraphQL responses carry the same X-RateLimit-* headers, but for the GraphQL pool. */
  private parseGraphqlRateLimitFromHeaders(response: GitHubAnswer): void {
    const remaining = response.headers.get('X-RateLimit-Remaining');
    if (remaining) {
      const val = parseInt(remaining, 10);
      if (!Number.isNaN(val)) this.graphqlRateLimit.remaining = val;
    }

    const limit = response.headers.get('X-RateLimit-Limit');
    if (limit) {
      const val = parseInt(limit, 10);
      if (!Number.isNaN(val)) this.graphqlRateLimit.total = val;
    }

    const reset = response.headers.get('X-RateLimit-Reset');
    if (reset) {
      const val = parseInt(reset, 10);
      if (!Number.isNaN(val)) this.graphqlRateLimit.reset = new Date(val * 1000);
    }
  }

  /**
   * Parse the inline `rateLimit { remaining limit resetAt cost }` field that
   * queries may request at the root. Returns the reported query cost (points)
   * for logging, if present.
   */
  private parseGraphqlRateLimitFromBody(data: unknown): number | undefined {
    if (!data || typeof data !== 'object') return undefined;
    const rl = (
      data as {
        rateLimit?: { remaining?: number; limit?: number; resetAt?: string; cost?: number };
      }
    ).rateLimit;
    if (!rl) return undefined;
    if (typeof rl.remaining === 'number') this.graphqlRateLimit.remaining = rl.remaining;
    if (typeof rl.limit === 'number') this.graphqlRateLimit.total = rl.limit;
    if (typeof rl.resetAt === 'string') {
      const d = new Date(rl.resetAt);
      if (!Number.isNaN(d.getTime())) this.graphqlRateLimit.reset = d;
    }
    return typeof rl.cost === 'number' ? rl.cost : undefined;
  }
}

export class GitHubAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitHubAuthError';
  }
}

export class GitHubTimeoutError extends Error {
  constructor(limitMs: number, url: string) {
    super(`GitHub request timed out after ${limitMs}ms: ${url}`);
    this.name = 'GitHubTimeoutError';
  }
}

export class GitHubRateLimitError extends Error {
  readonly resetAt: Date | null;
  constructor(message: string, resetAt: Date | null) {
    super(message);
    this.name = 'GitHubRateLimitError';
    this.resetAt = resetAt;
  }
}

export class GitHubApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

function isTransient(status: number): boolean {
  return TRANSIENT_STATUS_CODES.has(status);
}

function getRetryDelay(attempt: number, response: GitHubAnswer, baseDelay: number): number {
  const retryAfter = response.headers.get('Retry-After');
  if (retryAfter) {
    const seconds = parseInt(retryAfter, 10);
    if (!Number.isNaN(seconds)) {
      return Math.min(seconds * 1000, 120_000);
    }
    const date = new Date(retryAfter);
    if (!Number.isNaN(date.getTime())) {
      const wait = date.getTime() - Date.now();
      return Math.min(Math.max(wait, 0), 120_000);
    }
  }
  return baseDelay * 2 ** attempt;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
