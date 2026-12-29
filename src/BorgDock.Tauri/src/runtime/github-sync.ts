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
import { getClosedPRs, getOpenPRs } from '@/services/github/pulls';
import {
  bindRepoClient,
  getClient,
  getClientForRepo,
  initClient,
} from '@/services/github/singleton';
import type { SyncProblem } from '@/services/github/sync-line';
import { GitHubSyncError, syncFailureReason } from '@/services/github/sync-problem';
import { createLogger } from '@/services/logger';
import { PollingManager } from '@/services/polling';
import { usePrStore } from '@/stores/pr-store';
import { useSettingsStore } from '@/stores/settings-store';
import type { AppSettings, PullRequestWithChecks } from '@/types';

const log = createLogger('polling');

import { trackPolling } from './visibility';

/** One finished poll. A poll given up on may still end; nothing of it lives outside this. */
interface PollOutcome {
  prs: PullRequestWithChecks[];
  /** The repositories it read and how, for the activity journal. */
  repositories: FreshRepository[];
  startedAt: number;
  problem: SyncProblem | null;
}

export function createGitHubSync(getSettings: () => AppSettings) {
  let manager: PollingManager<PollOutcome> | null = null;
  let stopped = true;
  let untrack: (() => void) | undefined;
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
      const ensureRepoClient = (repo: (typeof settings.repos)[number]) => {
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

      let requestedClosed = false;
      const loadClosed = async () => {
        if (requestedClosed || !(await backgroundDownloadsAllowed())) return;
        if (stopped || requestedClosed) return;
        requestedClosed = true;
        try {
          const closedResults = (
            await Promise.all(
              getSettings()
                .repos.filter((repo) => repo.enabled)
                .map(async (repo) => {
                  const closedPrs = await getClosedPRs(
                    ensureRepoClient(repo),
                    repo.owner,
                    repo.name,
                  );
                  return closedPrs.map((pr) => aggregatePrWithChecks(pr, []));
                }),
            )
          ).flat();
          if (!stopped) usePrStore.getState().setClosedPullRequests(closedResults);
        } catch {
          // Closed PR fetching is best-effort.
        }
      };

      /** When each repository was last read, by `owner/name`. */
      const readAt = new Map<string, number>();
      /** A repository this sync has not read yet was last read by the sync before it. */
      const { syncProblem: problemBefore, lastPollTime } = usePrStore.getState();
      const readBefore = problemBefore
        ? problemBefore.lastReadAt
        : (lastPollTime?.getTime() ?? null);
      /** When the one that waits longest was read; null when one never was. */
      const lastReadOf = (repos: AppSettings['repos']): number | null => {
        let oldest: number | null = null;
        for (const repo of repos) {
          const time = readAt.get(`${repo.owner}/${repo.name}`) ?? readBefore;
          if (!time) return null;
          if (!oldest || time < oldest) oldest = time;
        }
        return oldest;
      };

      // The poll function reads from the ref so it always uses current repos
      const pollFn = async (): Promise<PollOutcome> => {
        usePrStore.getState().setPollingState(true);
        void refreshLogin();
        if (!getClient()) {
          log.error('poll skipped — GitHub client not initialized');
          throw new Error('GitHub client not initialized');
        }
        const enabledRepos = getSettings().repos.filter((r) => r.enabled);
        if (enabledRepos.length === 0) {
          log.debug('poll skipped — no enabled repos');
          return { prs: [], repositories: [], startedAt: 0, problem: null };
        }

        // Snapshot prior state so a transient repo-level fetch failure keeps the
        // repo's last-known PRs in the list instead of dropping them for a cycle.
        // Otherwise they "reappear" on the next successful poll and fire spurious
        // new-PR / status-transition notifications.
        const priorByKey = new Map<string, PullRequestWithChecks>();
        for (const prior of usePrStore.getState().pullRequests) {
          const p = prior.pullRequest;
          priorByKey.set(`${p.repoOwner}/${p.repoName}#${p.number}`, prior);
        }

        // Requests for changes I gave whose PR moved on: was the change pushed?
        const withChangesPushed = async (
          repoClient: GitHubClient,
          prs: PullRequestWithChecks[],
        ): Promise<PullRequestWithChecks[]> => {
          try {
            const login = await resolvedLogin(repoClient);
            if (!login) return prs;
            return await annotateChangesPushed(repoClient, prs, {
              login,
              previous: (pr) =>
                priorByKey.get(
                  `${pr.pullRequest.repoOwner}/${pr.pullRequest.repoName}#${pr.pullRequest.number}`,
                ),
            });
          } catch (error) {
            log.warn('changes-pushed check failed', { error: String(error) });
            return prs;
          }
        };

        const pollStart = performance.now();
        const startedAt = Date.now();
        const failed: Array<{ repo: (typeof enabledRepos)[number]; error: unknown }> = [];
        const freshRepositories: FreshRepository[] = [];
        const fresh = (repo: (typeof enabledRepos)[number], path: FreshRepository['path']) => {
          freshRepositories.push({
            owner: repo.owner,
            name: repo.name,
            account: repo.githubAccount?.trim() ?? '',
            path,
          });
          readAt.set(`${repo.owner}/${repo.name}`, Date.now());
        };
        log.info('poll cycle start', { repoCount: enabledRepos.length });
        const perRepo = await Promise.all(
          enabledRepos.map(async (repo) => {
            const repoLabel = `${repo.owner}/${repo.name}`;
            const repoClient = ensureRepoClient(repo);
            repoClient.markPollStart();
            try {
              const repoStart = performance.now();
              const prs = await withChangesPushed(
                repoClient,
                await pollOpenPrsAggregate(repoClient, repo.owner, repo.name),
              );
              fresh(repo, 'graphql');

              log.debug('poll: repo fetched', {
                repo: repoLabel,
                prs: prs.length,
                durationMs: Math.round(performance.now() - repoStart),
              });
              return prs;
            } catch (err) {
              log.warn('GraphQL poll failed; trying REST open list', {
                repo: repoLabel,
                error: String(err),
              });
              try {
                const open = await getOpenPRs(repoClient, repo.owner, repo.name, {
                  hydrateDetails: false,
                });
                const reconciled: PullRequestWithChecks[] = [];
                for (let offset = 0; offset < open.length; offset += 4) {
                  const batch = await Promise.all(
                    open.slice(offset, offset + 4).map(async (pr) => {
                      const previous = priorByKey.get(
                        `${pr.repoOwner}/${pr.repoName}#${pr.number}`,
                      );
                      const sameHead = !!pr.headSha && previous?.pullRequest.headSha === pr.headSha;
                      const prior = sameHead ? previous.pullRequest : undefined;
                      const refreshed = prior
                        ? {
                            ...pr,
                            reviewStatus: prior.reviewStatus,
                            latestReviews: prior.latestReviews,
                            opinionatedReviews: prior.opinionatedReviews,
                            mergeable: pr.mergeable ?? prior.mergeable,
                            additions: pr.additions ?? prior.additions,
                            deletions: pr.deletions ?? prior.deletions,
                            changedFiles: pr.changedFiles ?? prior.changedFiles,
                            commitCount: pr.commitCount ?? prior.commitCount,
                          }
                        : pr;
                      try {
                        const checks = await getCheckSummaryForRef(
                          repoClient,
                          repo.owner,
                          repo.name,
                          pr.headSha ?? pr.headRef,
                        );
                        return aggregatePrWithChecks(refreshed, checks);
                      } catch (checkError) {
                        log.warn('REST check fetch failed', {
                          repo: repoLabel,
                          number: pr.number,
                          error: String(checkError),
                        });
                        return sameHead
                          ? {
                              ...previous,
                              pullRequest: refreshed,
                              overallStatus: 'gray' as const,
                              checksUnavailable: true,
                            }
                          : aggregatePrWithChecks(refreshed, undefined);
                      }
                    }),
                  );
                  reconciled.push(...batch);
                }
                log.info('poll: repo reconciled via REST', {
                  repo: repoLabel,
                  prs: reconciled.length,
                });
                fresh(repo, 'rest');
                return withChangesPushed(repoClient, reconciled);
              } catch (restError) {
                log.error('poll: both APIs failed — keeping last-known PRs', restError, {
                  repo: repoLabel,
                });
                failed.push({ repo, error: restError });
                void gitHubRepositoryFailed(repo.owner, repo.name, repoClient);
                return [...priorByKey.values()].filter((prior) => {
                  const p = prior.pullRequest;
                  return p.repoOwner === repo.owner && p.repoName === repo.name;
                });
              }
            }
          }),
        );
        if (failed.length === enabledRepos.length) throw new GitHubSyncError(failed[0]!.error);
        const allPrs = perRepo.flat();

        log.info('poll cycle done', {
          totalPrs: allPrs.length,
          durationMs: Math.round(performance.now() - pollStart),
          accounts: [...new Set(enabledRepos.map((repo) => repo.githubAccount || 'active'))],
        });

        return {
          prs: allPrs,
          repositories: freshRepositories,
          startedAt,
          problem:
            failed.length === 0
              ? null
              : {
                  repos: failed.map(({ repo }) => repo.name),
                  reason: syncFailureReason(failed[0]!.error),
                  lastReadAt: lastReadOf(failed.map(({ repo }) => repo)),
                },
        };
      };

      const intervalMs = (settings.gitHub.pollIntervalSeconds || 60) * 1000;
      manager = new PollingManager(pollFn, intervalMs, async () => {
        const allowed = await backgroundDownloadsAllowed();
        if (!allowed && !stopped && !manager?.isPolling) {
          usePrStore.getState().setPollingState(false);
        }
        return allowed;
      });

      manager.rateLimitChecker = () =>
        getSettings()
          .repos.filter((repo) => repo.enabled)
          .some((repo) => getClientForRepo(repo.owner, repo.name)?.isRateLimitLow);

      manager.onResult = ({ prs: results, repositories, startedAt, problem }) => {
        if (stopped) return;
        void loadClosed();
        usePrStore.getState().setPullRequests(results);
        usePrStore.getState().setPollingState(false, new Date());
        usePrStore.getState().setSyncProblem(problem);
        void ingestGitHubPoll({
          repositories,
          startedAt,
          results,
          clientFor: (owner, name) => getClientForRepo(owner, name) ?? null,
        });

        // REST and GraphQL are separate pools — surface whichever is tighter
        // (polling spends GraphQL points; cold paths still spend REST).
        const limits = getSettings()
          .repos.filter((repo) => repo.enabled)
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

        // Persist PRs and ETags to SQLite cache (fire-and-forget)
        const enabledRepos = getSettings().repos.filter((r) => r.enabled);
        for (const repo of enabledRepos) {
          const repoPrs = results.filter(
            (r) => r.pullRequest.repoOwner === repo.owner && r.pullRequest.repoName === repo.name,
          );
          saveCachedPRs(repo.owner, repo.name, repoPrs);
        }
        const accountClients = new Set(
          enabledRepos.map((repo) => getClientForRepo(repo.owner, repo.name)).filter(Boolean),
        );
        for (const accountClient of accountClients) {
          const changed = accountClient?.takeChangedEtagEntries() ?? [];
          if (changed.length === 0) continue;
          void saveCachedEtags(changed).then((saved) => {
            if (saved) accountClient?.releaseSavedAnswers(changed);
          });
        }
      };

      manager.onError = (error) => {
        log.error('polling manager error', error);
        usePrStore.getState().setPollingState(false);
        usePrStore.getState().setSyncProblem({
          repos: [],
          reason: syncFailureReason(error),
          lastReadAt: lastReadOf(getSettings().repos.filter((repo) => repo.enabled)),
        });
      };

      void loadClosed();
      untrack = trackPolling(manager);
      if (deferred) manager.startDeferred();
      else {
        usePrStore.getState().setPollingState(true);
        manager.start();
      }
      log.info('polling manager started', { intervalMs });
    },
    stop() {
      stopped = true;
      if (manager) {
        manager.stop();
        manager = null;
        usePrStore.getState().setPollingState(false);
      }
      untrack?.();
    },
    async refresh() {
      const current = manager;
      if (!current) return;
      usePrStore.getState().setPollingState(true);
      await current.pollNow();
      if (current.error) throw current.error;
    },
  };
}
