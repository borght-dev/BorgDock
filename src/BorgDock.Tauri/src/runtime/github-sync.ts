import {
  type FreshRepository,
  gitHubRepositoryFailed,
  ingestGitHubPoll,
} from '@/services/activity/adapters/github';
import { backgroundDownloadsAllowed } from '@/services/background-downloads';
import { saveCachedEtags, saveCachedPRs } from '@/services/cache';
import { aggregatePrWithChecks } from '@/services/github/aggregate';
import { getGitHubToken } from '@/services/github/auth';
import { annotateChangesPushed } from '@/services/github/changes-pushed';
import { getCheckSummaryForRef } from '@/services/github/checks';
import type { GitHubClient } from '@/services/github/client';
import { resolvedLogin } from '@/services/github/login';
import { pollOpenPrsAggregate } from '@/services/github/polling';
import { getClosedPRs, getOpenPRs, getReviewedPR } from '@/services/github/pulls';
import {
  bindRepoClient,
  getClient,
  getClientForRepo,
  initClient,
} from '@/services/github/singleton';
import { GitHubSyncError, syncFailureReason } from '@/services/github/sync-problem';
import { createLogger } from '@/services/logger';
import { PollingManager } from '@/services/polling';
import { usePrStore } from '@/stores/pr-store';
import { useSettingsStore } from '@/stores/settings-store';
import type { AppSettings, PullRequestWithChecks } from '@/types';

import { trackPolling } from './visibility';

const log = createLogger('polling');

type Repo = AppSettings['repos'][number];

interface PollOutcome {
  prs: PullRequestWithChecks[];
  path: FreshRepository['path'];
  startedAt: number;
  incomplete?: string;
}

function belongsTo(row: PullRequestWithChecks, repo: Repo) {
  return row.pullRequest.repoOwner === repo.owner && row.pullRequest.repoName === repo.name;
}

async function readRest(
  client: GitHubClient,
  { owner, name }: Repo,
  previous: Map<number, PullRequestWithChecks>,
  signal: AbortSignal,
) {
  const open = await getOpenPRs(client, owner, name, { hydrateDetails: false });
  const prs: PullRequestWithChecks[] = [];
  let incomplete: string | undefined;
  for (let offset = 0; offset < open.length; offset += 4) {
    signal.throwIfAborted();
    const batch = await Promise.all(
      open.slice(offset, offset + 4).map(async (listed) => {
        let pr = listed;
        try {
          pr = await getReviewedPR(client, owner, name, listed.number);
          if (pr.state !== 'open') return null;
        } catch (error) {
          // The open list has no approvals. Never borrow one from an earlier read.
          pr = { ...listed, reviewsUnavailable: true };
          incomplete ??= `Could not verify reviews for #${listed.number}. ${syncFailureReason(error)}`;
        }
        signal.throwIfAborted();
        try {
          const checks = await getCheckSummaryForRef(client, owner, name, pr.headSha ?? pr.headRef);
          return aggregatePrWithChecks(pr, checks);
        } catch (error) {
          incomplete ??= `Could not verify checks for #${pr.number}. ${syncFailureReason(error)}`;
          const prior = previous.get(pr.number);
          return pr.headSha && prior?.pullRequest.headSha === pr.headSha
            ? { ...prior, pullRequest: pr, overallStatus: 'gray' as const, checksUnavailable: true }
            : aggregatePrWithChecks(pr, undefined);
        }
      }),
    );
    for (const row of batch) if (row) prs.push(row);
  }
  return { prs, incomplete };
}

async function readRepository(
  client: GitHubClient,
  repo: Repo,
  signal: AbortSignal,
): Promise<PollOutcome> {
  const startedAt = Date.now();
  client.markPollStart();
  const previous = new Map(
    usePrStore
      .getState()
      .pullRequests.filter((row) => belongsTo(row, repo))
      .map((row) => [row.pullRequest.number, row]),
  );
  let outcome: PollOutcome;
  try {
    const prs = await pollOpenPrsAggregate(client, repo.owner, repo.name);
    outcome = { prs, path: 'graphql', startedAt };
  } catch (error) {
    signal.throwIfAborted();
    log.warn('GraphQL poll failed; trying REST', { repo: repo.name, error: String(error) });
    outcome = { ...(await readRest(client, repo, previous, signal)), path: 'rest', startedAt };
  }
  signal.throwIfAborted();
  try {
    const login = await resolvedLogin(client);
    if (login && !signal.aborted) {
      outcome.prs = await annotateChangesPushed(client, outcome.prs, {
        login,
        previous: (row) => previous.get(row.pullRequest.number),
      });
    }
  } catch (error) {
    log.warn('changes-pushed check failed', { error: String(error) });
  }
  return outcome;
}

function updateRateLimit(repos: Repo[]) {
  // REST and GraphQL are separate pools — surface whichever is tighter
  // (polling spends GraphQL points; cold paths still spend REST).
  const limits = repos
    .flatMap((repo) => {
      const repoClient = getClientForRepo(repo.owner, repo.name);
      if (!repoClient) return [];
      return [
        { ...repoClient.getRateLimit(), pool: 'rest' as const, login: repoClient.account },
        {
          ...repoClient.getGraphqlRateLimit(),
          pool: 'graphql' as const,
          login: repoClient.account,
        },
      ];
    })
    .filter((limit) => limit.remaining >= 0)
    .sort((a, b) => a.remaining - b.remaining);
  const rl = limits[0];
  if (rl) {
    usePrStore.getState().setRateLimit({
      remaining: rl.remaining,
      limit: rl.total,
      resetAt: rl.reset ?? new Date(),
      pool: rl.pool,
      login: rl.login || 'active',
    });
  }
}

export function createGitHubSync(getSettings: () => AppSettings) {
  const managers = new Map<PollingManager<PollOutcome>, () => void>();
  let stopped = true;
  return {
    start(deferred = false) {
      if (!stopped) return;
      stopped = false;
      const settings = getSettings();
      const accountSignature = settings.repos
        .map((r) => `${r.owner}/${r.name}:${r.githubAccount ?? ''}`)
        .sort()
        .join('|');
      log.debug('configuring repository account bindings', { accountSignature });
      const pat = settings.gitHub.personalAccessToken;
      const tokenGetter = () => getGitHubToken(pat);
      const defaultClient = getClient() ?? initClient(tokenGetter);
      const clientsByAccount = new Map<string, ReturnType<typeof initClient>>([
        ['', defaultClient],
      ]);
      const ensureRepoClient = (repo: Repo) => {
        const account = repo.githubAccount?.trim() || undefined;
        const accountKey = account?.toLowerCase() ?? '';
        let repoClient = clientsByAccount.get(accountKey);
        if (!repoClient) {
          repoClient =
            getClient(account) ?? initClient(() => getGitHubToken(pat, account), account);
          clientsByAccount.set(accountKey, repoClient);
        }
        bindRepoClient(repo.owner, repo.name, account);
        return repoClient;
      };
      for (const repo of getSettings().repos) ensureRepoClient(repo);

      let checkedLogin = false;
      const refreshLogin = async () => {
        if (checkedLogin) return;
        checkedLogin = true;
        const login = await resolvedLogin(defaultClient);
        if (stopped || !login) return;
        usePrStore.getState().setUsername(login);
        const store = useSettingsStore.getState();
        if (store.settings.gitHub.username?.toLowerCase() !== login) {
          store.updateSettings({ gitHub: { ...store.settings.gitHub, username: login } });
        }
      };

      const enabled = settings.repos.filter((repo) => repo.enabled);
      // A late answer may replace only its own rows. Other repos may already have
      // published a newer poll or had a local action such as a merge.
      const replaceRows = (
        current: PullRequestWithChecks[],
        repo: Repo,
        rows: PullRequestWithChecks[],
      ) =>
        enabled.flatMap((other) =>
          other === repo ? rows : current.filter((row) => belongsTo(row, other)),
        );

      let requestedClosed = false;
      const loadClosed = async () => {
        if (requestedClosed || !(await backgroundDownloadsAllowed())) return;
        if (stopped || requestedClosed) return;
        requestedClosed = true;
        for (const repo of enabled) {
          void getClosedPRs(ensureRepoClient(repo), repo.owner, repo.name)
            .then((closed) => {
              if (stopped) return;
              const state = usePrStore.getState();
              state.setClosedPullRequests(
                replaceRows(
                  state.closedPullRequests,
                  repo,
                  closed.map((pr) => aggregatePrWithChecks(pr, [])),
                ),
              );
            })
            .catch(() => {
              // Closed PR fetching is best-effort.
            });
        }
      };

      const intervalMs = (settings.gitHub.pollIntervalSeconds || 60) * 1000;
      const active = new Set<Repo>();
      const readAt = new Map<Repo, number>();
      const failures = new Map<Repo, string>();
      const { syncProblem, lastPollTime } = usePrStore.getState();
      for (const repo of enabled) {
        const failed =
          syncProblem && (!syncProblem.repos.length || syncProblem.repos.includes(repo.name));
        const last = failed ? syncProblem.lastReadAt : lastPollTime?.getTime();
        if (last) readAt.set(repo, last);
        if (failed) failures.set(repo, syncProblem.reason);
      }

      // The rail reports the oldest read, so a fast repository can't hide a stale one.
      const finish = (repo: Repo, reason?: string) => {
        active.delete(repo);
        if (reason) failures.set(repo, reason);
        else {
          failures.delete(repo);
          readAt.set(repo, Date.now());
        }
        const failed = enabled.filter((r) => failures.has(r));
        const oldest = (repos: Repo[]) => Math.min(...repos.map((r) => readAt.get(r) ?? 0)) || null;
        const state = usePrStore.getState();
        state.setSyncProblem(
          failed.length
            ? {
                repos: failed.length === enabled.length ? [] : failed.map((r) => r.name),
                reason: failures.get(failed[0]!)!,
                lastReadAt: oldest(failed),
              }
            : null,
        );
        const healthy = enabled.filter((r) => !failures.has(r));
        const last = healthy.length ? oldest(healthy) : null;
        state.setPollingState(
          active.size > 0,
          last && last !== state.lastPollTime?.getTime() ? new Date(last) : undefined,
        );
        updateRateLimit(enabled);
      };

      for (const repo of enabled) {
        const { owner, name } = repo;
        const client = ensureRepoClient(repo);
        const manager = new PollingManager(
          async (signal) => {
            active.add(repo);
            usePrStore.getState().setPollingState(true);
            void refreshLogin();
            if (!getClient()) throw new Error('GitHub client not initialized');
            return readRepository(client, repo, signal);
          },
          intervalMs,
          async () => {
            const allowed = await backgroundDownloadsAllowed();
            if (!allowed && !stopped && !active.size) usePrStore.getState().setPollingState(false);
            return allowed;
          },
        );
        manager.rateLimitChecker = () => client.isRateLimitLow;
        manager.onResult = ({ prs, path, startedAt, incomplete }) => {
          // Only the manager can publish. It discards superseded, stopped and timed-out reads.
          const state = usePrStore.getState();
          state.setPullRequests(replaceRows(state.pullRequests, repo, prs));
          void saveCachedPRs(owner, name, prs);
          finish(repo, incomplete);
          log.info('poll: repo fetched', {
            repo: `${owner}/${name}`,
            path,
            prs: prs.length,
            durationMs: Date.now() - startedAt,
            incomplete,
          });
          if (incomplete) void gitHubRepositoryFailed(owner, name, client);
          else
            void ingestGitHubPoll({
              repositories: [{ owner, name, account: repo.githubAccount?.trim() ?? '', path }],
              startedAt,
              results: prs,
              clientFor: getClientForRepo,
            });
          void loadClosed();
          const changed = client.takeChangedEtagEntries();
          if (changed.length)
            void saveCachedEtags(changed).then((saved) => {
              if (saved) client.releaseSavedAnswers(changed);
            });
        };
        manager.onError = (error) => {
          log.error('poll: keeping last-known PRs', error, { repo: `${owner}/${name}` });
          finish(repo, syncFailureReason(error));
          void gitHubRepositoryFailed(owner, name, client);
        };
        managers.set(manager, trackPolling(manager));
        if (deferred) manager.startDeferred();
        else manager.start();
      }
      if (!enabled.length) {
        usePrStore.getState().setPullRequests([]);
        usePrStore.getState().setSyncProblem(null);
      }
      if (!deferred) usePrStore.getState().setPollingState(enabled.length > 0);
      void loadClosed();
    },
    stop() {
      stopped = true;
      for (const [manager, untrack] of managers) {
        manager.stop();
        untrack();
      }
      managers.clear();
      usePrStore.getState().setPollingState(false);
    },
    async refresh(waitFor: 'first' | 'all' = 'all') {
      if (!managers.size) return;
      const reads = [...managers.keys()].map(async (manager) => {
        await manager.pollNow();
        if (manager.error) throw manager.error;
      });
      // Cold startup can show the first readable repository. Manual Refresh
      // still waits for all the requested reads, which publish independently.
      if (waitFor === 'all') await Promise.allSettled(reads);
      try {
        await Promise.any(reads);
      } catch (error) {
        if (!stopped)
          throw new GitHubSyncError(error instanceof AggregateError ? error.errors[0] : error);
      }
    },
  };
}
