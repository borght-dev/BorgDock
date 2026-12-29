import { create } from 'zustand';
import { jobIndexOf, prCiLens } from '@/services/ci-failures/lens';
import { getPRWithChecks } from '@/services/github/pulls';
import { getClient, getClientForRepo } from '@/services/github/singleton';
import type { SyncProblem } from '@/services/github/sync-line';
import { syncViewerTeams } from '@/services/github/teams';
import { createLogger } from '@/services/logger';
import {
  isFailing,
  isMyPr,
  isNeedsYou,
  isReady,
  isReviewing,
  isWaitingOnMe,
} from '@/services/pr-grouping';
import type { HideFailing, PrViewKey } from '@/services/pr-list/model';
import {
  computePriorityScores,
  type PriorityScore,
  prScoreKey,
  reviewRequestKey,
  sortByPriority,
  teamReviewRequestKey,
} from '@/services/priority-scoring';
import { mergeTeamLists } from '@/services/team-membership';
import { computeTeamReviewLoad, type ReviewerLoad } from '@/services/team-review-load';
import { useCiFailuresStore } from '@/stores/ci-failures-store';
import { useSettingsStore } from '@/stores/settings-store';
import type { CheckRun, PrReview, PullRequestWithChecks } from '@/types';
import { shareEntities } from '@/utils/structural-sharing';
import { persistToTauriStore, readFromTauriStore } from '@/utils/tauri-persist';

const log = createLogger('pr-store');

/** DOM event broadcast after a single-PR refresh — pop-out windows that hold
 *  their own PR state subscribe to this to converge on server-truth without
 *  reading from the (window-local) zustand store. */
export const PR_REFRESHED_EVENT = 'borgdock-pr-refreshed';
export interface PrRefreshedDetail {
  owner: string;
  repo: string;
  number: number;
  pr: PullRequestWithChecks | null; // null = no longer accessible / removed
  /** Raw check runs from the refresh fetch. Absent on optimistic updates
   *  (e.g. mark-merged) — listeners keep their current runs in that case. */
  checks?: CheckRun[];
}

/**
 * The Pull requests list's built-in view (its tabs: All, Your turn, Mine,
 * Failing, Ready to merge, Stale). Session state, never persisted; the list
 * itself is derived in `services/pr-list/model.ts`.
 */
export type PrFilter = PrViewKey;

/** Counts for the rail and the window badge. */
export interface PrCounts {
  all: number;
  mine: number;
  failing: number;
  ready: number;
  reviewing: number;
  needsReview: number;
  needsYou: number;
  closed: number;
}

/**
 * A related CI failure group the list is narrowed to, next to the filter and
 * search. Session state like them; `prKeys` are `owner/repo#number`.
 */
export interface RelatedFailureFilter {
  groupId: string;
  title: string;
  prKeys: readonly string[];
}

/** Tauri-store key under which "Hide failing" is remembered across launches. */
export const PR_HIDE_FAILING_STORE_KEY = 'prHideFailing';

interface RateLimit {
  remaining: number;
  limit: number;
  resetAt: Date;
  /** Which GitHub pool this reading came from (REST core vs GraphQL). */
  pool?: 'rest' | 'graphql';
  /** GitHub CLI login whose quota is shown. */
  login?: string;
}

/**
 * Inputs the data-level selectors depend on. Every setter that changes one of
 * them assigns a *new* reference, so cache validity is four `===` checks — no
 * per-render fingerprint string over the whole PR list.
 */
interface DataDeps {
  prs: PullRequestWithChecks[];
  username: string;
  timestamps: Record<string, string>;
  teams: string[];
}

interface DerivedCache {
  _dataDeps: DataDeps | null;
  _cachedPriorityScores: Map<string, PriorityScore> | null;
  _cachedTeamReviewLoad: ReviewerLoad[] | null;
  _cachedCounts: PrCounts | null;
  _cachedNeedsMyReview: PullRequestWithChecks[] | null;
  _cachedFocusPrs: PullRequestWithChecks[] | null;
}

interface PrState extends DerivedCache {
  pullRequests: PullRequestWithChecks[];
  closedPullRequests: PullRequestWithChecks[];
  filter: PrFilter;
  /** The search box: free text and `field:value` qualifiers (`services/pr-list/query.ts`). */
  searchQuery: string;
  relatedFailure: RelatedFailureFilter | null;
  /**
   * Leave PRs with a failing check out of the list and its counts, next to
   * any filter but Failing and Closed. Remembered across launches.
   */
  hideFailing: HideFailing;
  username: string;
  /** Effective team memberships (manual settings list ∪ auto-detected). */
  teams: string[];
  _manualTeams: string[];
  _detectedTeams: string[];
  isPolling: boolean;
  lastPollTime: Date | null;
  /** Why the last sync could not read every repository; null once one did. */
  syncProblem: SyncProblem | null;
  rateLimit: RateLimit | null;
  /** Maps "owner/repo#number:reviewerLogin" (or ":team:slug") → ISO timestamp of first detection */
  reviewRequestTimestamps: Record<string, string>;

  /** How many open PRs each predicate matches (the rail, the window badge). */
  counts: () => PrCounts;
  /** PRs waiting on the current user's review (directly or via a team), longest-waiting first */
  needsMyReview: () => PullRequestWithChecks[];
  /** Get the review request timestamp for a specific PR + reviewer */
  getReviewRequestedAt: (prKey: string, reviewer: string) => string | undefined;
  /** Team review load — aggregate pending reviews per reviewer */
  teamReviewLoad: () => ReviewerLoad[];
  /** Priority scores for Focus Mode, keyed by `owner/repo#number` */
  priorityScores: () => Map<string, PriorityScore>;
  /** PRs sorted by priority for Focus Mode */
  focusPrs: () => PullRequestWithChecks[];
  /** Count of non-zero-score PRs for Focus badge */
  focusCount: () => number;

  setPullRequests: (prs: PullRequestWithChecks[]) => void;
  setClosedPullRequests: (prs: PullRequestWithChecks[]) => void;
  setFilter: (filter: PrFilter) => void;
  setSearchQuery: (query: string) => void;
  setRelatedFailure: (filter: RelatedFailureFilter | null) => void;
  setHideFailing: (hide: HideFailing) => void;
  /** Reads the remembered "Hide failing" choice. */
  restoreHideFailing: () => Promise<void>;
  setUsername: (username: string) => void;
  /** Team list typed in Settings → GitHub. */
  setManualTeams: (teams: string[]) => void;
  /** Team list detected from `GET /user/teams`. */
  setDetectedTeams: (teams: string[]) => void;
  setPollingState: (isPolling: boolean, lastPollTime?: Date) => void;
  setSyncProblem: (problem: SyncProblem | null) => void;
  setRateLimit: (rateLimit: RateLimit | null) => void;
  /** Re-fetch a single PR and merge it into the store. Open PRs replace the
   *  matching entry in {@link pullRequests}; closed/merged PRs are moved to
   *  {@link closedPullRequests}. Also broadcasts a `borgdock-pr-refreshed`
   *  DOM event for any window-local listeners (e.g. pop-out detail panels). */
  refreshPr: (owner: string, repo: string, number: number) => Promise<PullRequestWithChecks | null>;
  /** Synchronously mark a PR as merged in the local store and dispatch
   *  PR_REFRESHED_EVENT, without round-tripping through GitHub. Used by
   *  pr-actions to give the PR detail window an instant visual update
   *  after a successful merge / bypass-merge call. The eventual server
   *  refresh (scheduled by pr-actions) reconciles the optimistic state. */
  optimisticallyMarkMerged: (owner: string, repo: string, number: number) => void;
  recordApproval: (
    owner: string,
    repo: string,
    number: number,
    reviewer: string,
    headSha?: string,
    autoMergeEnabled?: boolean,
  ) => void;
}

/**
 * When my review was first requested on `pr`: the direct request, else the
 * earliest request to one of the PR's requested teams, else the PR's last
 * update. The "Needs you" heading and `needsMyReview`'s longest-waiting
 * order both use it.
 */
export function myReviewRequestedAt(
  pr: PullRequestWithChecks,
  username: string,
  timestamps: Record<string, string>,
): string {
  const p = pr.pullRequest;
  const direct = timestamps[reviewRequestKey(p, username)];
  if (direct) return direct;
  const viaTeam = (p.requestedTeams ?? [])
    .map((t) => timestamps[teamReviewRequestKey(p, t)])
    .filter((ts): ts is string => !!ts)
    .sort()[0];
  return viaTeam ?? p.updatedAt;
}

function sameDataDeps(a: DataDeps | null, b: DataDeps): a is DataDeps {
  return (
    a !== null &&
    a.prs === b.prs &&
    a.username === b.username &&
    a.timestamps === b.timestamps &&
    a.teams === b.teams
  );
}

/** Drop every data-level memo when one of its inputs was swapped. Mutates the
 *  state object in place (selectors are called during render; no `set`). */
function ensureDataCache(state: PrState): DataDeps {
  const deps: DataDeps = {
    prs: state.pullRequests,
    username: state.username,
    timestamps: state.reviewRequestTimestamps,
    teams: state.teams,
  };
  if (sameDataDeps(state._dataDeps, deps)) return state._dataDeps;
  state._dataDeps = deps;
  state._cachedPriorityScores = null;
  state._cachedTeamReviewLoad = null;
  state._cachedCounts = null;
  state._cachedNeedsMyReview = null;
  state._cachedFocusPrs = null;
  return deps;
}

/** Timestamps of first detection for every pending user/team review request. */
function nextReviewRequestTimestamps(
  prev: Record<string, string>,
  prs: PullRequestWithChecks[],
): Record<string, string> {
  const next = { ...prev };
  const activeKeys = new Set<string>();
  const now = new Date().toISOString();

  for (const pr of prs) {
    const p = pr.pullRequest;
    for (const reviewer of p.requestedReviewers) {
      const key = reviewRequestKey(p, reviewer);
      activeKeys.add(key);
      if (!next[key]) next[key] = now;
    }
    for (const team of p.requestedTeams ?? []) {
      const key = teamReviewRequestKey(p, team);
      activeKeys.add(key);
      if (!next[key]) next[key] = now;
    }
  }

  // Clean up timestamps for reviewers no longer requested
  for (const key of Object.keys(next)) {
    if (!activeKeys.has(key)) delete next[key];
  }
  return next;
}

export const usePrStore = create<PrState>()((set, get) => ({
  // ── Data slice ──
  pullRequests: [],
  closedPullRequests: [],
  username: '',
  teams: [],
  _manualTeams: [],
  _detectedTeams: [],
  isPolling: false,
  lastPollTime: null,
  syncProblem: null,
  rateLimit: null,
  reviewRequestTimestamps: {},

  // ── Derived cache ──
  _dataDeps: null,
  _cachedPriorityScores: null,
  _cachedTeamReviewLoad: null,
  _cachedCounts: null,
  _cachedNeedsMyReview: null,
  _cachedFocusPrs: null,

  // ── View slice ──
  filter: 'all',
  searchQuery: '',
  relatedFailure: null,
  hideFailing: false,

  // ── Computed selectors ──
  counts: () => {
    const state = get();
    const deps = ensureDataCache(state);
    if (state._cachedCounts && state.hideFailing !== 'except-unrelated') return state._cachedCounts;
    const { username, teams } = deps;
    // Under "Hide failing" every segment counts what it would show; Failing keeps its own count.
    const index =
      state.hideFailing === 'except-unrelated'
        ? jobIndexOf(useCiFailuresStore.getState().groups)
        : null;
    const prs = deps.prs.filter(
      (pr) =>
        !state.hideFailing ||
        !isFailing(pr) ||
        (index !== null && prCiLens(pr, index)?.outsideCause != null),
    );
    const counts = {
      all: prs.length,
      mine: prs.filter((pr) => isMyPr(pr, username)).length,
      failing: deps.prs.filter(isFailing).length,
      ready: prs.filter(isReady).length,
      reviewing: prs.filter(isReviewing).length,
      needsReview: prs.filter((pr) => isWaitingOnMe(pr, username, teams)).length,
      needsYou: prs.filter((pr) => isNeedsYou(pr, username, teams)).length,
      closed: state.closedPullRequests.length,
    };
    state._cachedCounts = counts;
    return counts;
  },

  needsMyReview: () => {
    const state = get();
    const deps = ensureDataCache(state);
    if (!deps.username) {
      state._cachedNeedsMyReview ??= [];
      return state._cachedNeedsMyReview;
    }
    if (state._cachedNeedsMyReview) return state._cachedNeedsMyReview;
    const { prs, username, timestamps, teams } = deps;
    const requestedAt = (pr: PullRequestWithChecks): string =>
      myReviewRequestedAt(pr, username, timestamps);
    const result = prs
      .filter((pr) => isWaitingOnMe(pr, username, teams))
      .sort(
        // Longest waiting first
        (a, b) => new Date(requestedAt(a)).getTime() - new Date(requestedAt(b)).getTime(),
      );
    state._cachedNeedsMyReview = result;
    return result;
  },

  getReviewRequestedAt: (prKeyStr, reviewer) => {
    const key = `${prKeyStr}:${reviewer.toLowerCase()}`;
    return get().reviewRequestTimestamps[key];
  },

  teamReviewLoad: () => {
    const state = get();
    const deps = ensureDataCache(state);
    if (state._cachedTeamReviewLoad) return state._cachedTeamReviewLoad;
    const result = computeTeamReviewLoad(deps.prs, deps.timestamps);
    state._cachedTeamReviewLoad = result;
    return result;
  },

  priorityScores: () => {
    const state = get();
    const deps = ensureDataCache(state);
    if (state._cachedPriorityScores) return state._cachedPriorityScores;
    const scores = computePriorityScores(deps.prs, deps.username, deps.timestamps, deps.teams);
    state._cachedPriorityScores = scores;
    return scores;
  },

  focusPrs: () => {
    const state = get();
    const deps = ensureDataCache(state);
    if (state._cachedFocusPrs) return state._cachedFocusPrs;
    const scores = state.priorityScores();
    const result = sortByPriority(deps.prs, scores).filter(
      (pr) => (scores.get(prScoreKey(pr.pullRequest))?.total ?? 0) > 0,
    );
    state._cachedFocusPrs = result;
    return result;
  },

  focusCount: () => {
    const scores = get().priorityScores();
    let count = 0;
    for (const score of scores.values()) {
      if (score.total > 0) count++;
    }
    return count;
  },

  setPullRequests: (prs) => {
    const current = get();
    const shared = shareEntities(current.pullRequests, prs, (value) =>
      prScoreKey(value.pullRequest),
    );
    if (shared === current.pullRequests) return;
    set({
      pullRequests: shared,
      reviewRequestTimestamps: nextReviewRequestTimestamps(current.reviewRequestTimestamps, shared),
    });
  },
  setClosedPullRequests: (prs) => {
    const shared = shareEntities(get().closedPullRequests, prs, (value) =>
      prScoreKey(value.pullRequest),
    );
    if (shared !== get().closedPullRequests)
      set({ closedPullRequests: shared, _cachedCounts: null });
  },
  setFilter: (filter) => set({ filter }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setRelatedFailure: (relatedFailure) => set({ relatedFailure }),
  setHideFailing: (hideFailing) => {
    set({ hideFailing, _cachedCounts: null });
    persistToTauriStore('ui-state.json', PR_HIDE_FAILING_STORE_KEY, hideFailing).catch((err) =>
      log.debug('failed to persist hideFailing', { error: String(err) }),
    );
  },
  restoreHideFailing: async () => {
    const stored = await readFromTauriStore<HideFailing>(
      'ui-state.json',
      PR_HIDE_FAILING_STORE_KEY,
    );
    if (
      (typeof stored === 'boolean' || stored === 'except-unrelated') &&
      stored !== get().hideFailing
    ) {
      set({ hideFailing: stored, _cachedCounts: null });
    }
  },
  setUsername: (username) => {
    set({ username });
    // Team memberships make "review requested from @org/team" count as
    // waiting on me. Best-effort and off the critical path: applies the
    // cached list first, refreshes from the API once per session.
    const client = username ? getClient() : null;
    if (client) syncViewerTeams(client, (teams) => get().setDetectedTeams(teams));
  },
  setManualTeams: (teams) =>
    set((state) => ({
      _manualTeams: teams,
      teams: mergeTeamLists(teams, state._detectedTeams),
    })),
  setDetectedTeams: (teams) =>
    set((state) => ({
      _detectedTeams: teams,
      teams: mergeTeamLists(state._manualTeams, teams),
    })),
  setPollingState: (isPolling, lastPollTime) =>
    set({ isPolling, ...(lastPollTime ? { lastPollTime } : {}) }),
  setSyncProblem: (syncProblem) => set({ syncProblem }),
  setRateLimit: (rateLimit) => set({ rateLimit }),
  refreshPr: async (owner, repo, number) => {
    const client = getClientForRepo(owner, repo) ?? getClient();
    if (!client) return null;

    let fresh: PullRequestWithChecks;
    let freshChecks: CheckRun[];
    try {
      const result = await getPRWithChecks(client, owner, repo, number);
      fresh = result.pr;
      freshChecks = result.checks;
    } catch (err) {
      log.warn('refreshPr fetch failed', { error: String(err), owner, repo, number });
      return null;
    }

    const matches = (p: PullRequestWithChecks) =>
      p.pullRequest.repoOwner === owner &&
      p.pullRequest.repoName === repo &&
      p.pullRequest.number === number;

    set((state) => {
      const isOpen = fresh.pullRequest.state === 'open';

      let pullRequests = state.pullRequests;
      let closedPullRequests = state.closedPullRequests;

      if (isOpen) {
        const idx = pullRequests.findIndex(matches);
        if (idx >= 0) {
          // Only the poll checks for pushed changes; `changesPushedOf` drops the
          // verdict once the fresh read moved the head or the review.
          const verdict = pullRequests[idx]!.changesPushed;
          pullRequests = [...pullRequests];
          pullRequests[idx] = verdict ? { ...fresh, changesPushed: verdict } : fresh;
        } else {
          pullRequests = [...pullRequests, fresh];
        }
        if (closedPullRequests.some(matches)) {
          closedPullRequests = closedPullRequests.filter((p) => !matches(p));
        }
      } else {
        if (pullRequests.some(matches)) {
          pullRequests = pullRequests.filter((p) => !matches(p));
        }
        // Prepend so a freshly-merged PR shows up at the top of the closed view.
        closedPullRequests = [fresh, ...closedPullRequests.filter((p) => !matches(p))];
      }

      return {
        pullRequests,
        closedPullRequests,
        reviewRequestTimestamps: nextReviewRequestTimestamps(
          state.reviewRequestTimestamps,
          pullRequests,
        ),
      };
    });

    if (typeof document !== 'undefined') {
      const detail: PrRefreshedDetail = { owner, repo, number, pr: fresh, checks: freshChecks };
      document.dispatchEvent(new CustomEvent<PrRefreshedDetail>(PR_REFRESHED_EVENT, { detail }));
    }
    return fresh;
  },
  recordApproval: (owner, repo, number, reviewer, headSha, autoMergeEnabled) => {
    if (!reviewer) return;
    const matches = (p: PullRequestWithChecks) =>
      p.pullRequest.repoOwner === owner &&
      p.pullRequest.repoName === repo &&
      p.pullRequest.number === number;
    const current = get().pullRequests.find(matches);
    if (
      !current ||
      current.pullRequest.state !== 'open' ||
      (headSha && current.pullRequest.headSha && current.pullRequest.headSha !== headSha)
    )
      return;
    const p = current.pullRequest;
    const approval = {
      authorLogin: reviewer,
      state: 'approved' as const,
      commitSha: headSha ?? p.headSha,
    };
    const withApproval = (reviews: PrReview[]) => [
      ...reviews.filter((r) => r.authorLogin.toLowerCase() !== reviewer.toLowerCase()),
      approval,
    ];
    const previous = p.latestReviews ?? [];
    const mine = previous.find((r) => r.authorLogin.toLowerCase() === reviewer.toLowerCase());
    const others = previous.filter((r) => r.authorLogin.toLowerCase() !== reviewer.toLowerCase());
    const blocked =
      others.some((r) => r.state === 'changesRequested') ||
      (p.reviewStatus === 'changesRequested' && !mine && previous.length === 0);
    const updated: PullRequestWithChecks = {
      ...current,
      pullRequest: {
        ...p,
        reviewStatus: blocked ? 'changesRequested' : 'approved',
        requestedReviewers: p.requestedReviewers.filter(
          (r) => r.toLowerCase() !== reviewer.toLowerCase(),
        ),
        latestReviews: withApproval(previous),
        ...(p.opinionatedReviews ? { opinionatedReviews: withApproval(p.opinionatedReviews) } : {}),
        ...(autoMergeEnabled === undefined ? {} : { autoMergeEnabled }),
      },
    };
    const pullRequests = get().pullRequests.map((pr) => (matches(pr) ? updated : pr));
    set({
      pullRequests,
      reviewRequestTimestamps: nextReviewRequestTimestamps(
        get().reviewRequestTimestamps,
        pullRequests,
      ),
    });
    if (typeof document !== 'undefined')
      document.dispatchEvent(
        new CustomEvent<PrRefreshedDetail>(PR_REFRESHED_EVENT, {
          detail: { owner, repo, number, pr: updated },
        }),
      );
  },
  optimisticallyMarkMerged: (owner, repo, number) => {
    const matches = (p: PullRequestWithChecks) =>
      p.pullRequest.repoOwner === owner &&
      p.pullRequest.repoName === repo &&
      p.pullRequest.number === number;

    const state = get();
    const idx = state.pullRequests.findIndex(matches);
    if (idx < 0) return;

    const current = state.pullRequests[idx]!;
    const merged: PullRequestWithChecks = {
      ...current,
      pullRequest: {
        ...current.pullRequest,
        state: 'closed',
        mergedAt: new Date().toISOString(),
        mergeable: undefined,
      },
    };

    const pullRequests = state.pullRequests.filter((_, i) => i !== idx);
    const closedPullRequests = [merged, ...state.closedPullRequests.filter((p) => !matches(p))];

    set({
      pullRequests,
      closedPullRequests,
      reviewRequestTimestamps: nextReviewRequestTimestamps(
        state.reviewRequestTimestamps,
        pullRequests,
      ),
    });

    if (typeof document !== 'undefined') {
      const detail: PrRefreshedDetail = { owner, repo, number, pr: merged };
      document.dispatchEvent(new CustomEvent<PrRefreshedDetail>(PR_REFRESHED_EVENT, { detail }));
    }
  },
}));

// The manual team list lives in settings (Settings → GitHub → Teams). Mirror
// it into the store so every selector sees one effective list. Guarded because
// some component tests stub the settings store with a bare selector function.
if (typeof useSettingsStore.subscribe === 'function') {
  const applyManual = (teams: string[] | undefined) =>
    usePrStore.getState().setManualTeams(teams ?? []);
  applyManual(useSettingsStore.getState?.().settings.gitHub.teams);
  useSettingsStore.subscribe((s, prev) => {
    if (s.settings.gitHub.teams !== prev.settings.gitHub.teams) {
      applyManual(s.settings.gitHub.teams);
    }
  });
}
