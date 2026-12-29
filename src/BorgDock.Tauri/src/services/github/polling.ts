import { createLogger } from '@/services/logger';
import type {
  CheckRun,
  CiJob,
  HeadDeployment,
  PrReview,
  PullRequest,
  PullRequestWithChecks,
} from '@/types';
import { aggregatePrWithChecks } from './aggregate';
import type { GitHubClient } from './client';
import { labelColorsOf, mapReviewState, reviewStatusOf } from './pulls';

const log = createLogger('github:polling');

const CHECK_CONTEXT_FIELDS = /* GraphQL */ `
  pageInfo { hasNextPage endCursor }
  nodes {
    __typename
    ... on CheckRun {
      databaseId
      name
      status
      conclusion
      startedAt
      completedAt
      checkSuite {
        databaseId
        app { slug }
        workflowRun {
          databaseId
          runNumber
          event
          workflow { name }
        }
      }
    }
    ... on StatusContext {
      context
      state
      createdAt
      description
    }
  }
`;

export const POLL_CHECK_CONTEXTS_QUERY = /* GraphQL */ `
  query PollCheckContexts($id: ID!, $after: String!) {
    node(id: $id) {
      ... on StatusCheckRollup {
        contexts(first: 100, after: $after) { ${CHECK_CONTEXT_FIELDS} }
      }
    }
    rateLimit { remaining limit resetAt cost }
  }
`;

/**
 * Fetch open PRs and check summaries in small pages to stay within GitHub's
 * query timeout. Large check rollups are paged separately.
 *
 * Check contexts are paged in batches of 100, reviews capped at 25.
 * `body` stays in the hot
 * query because two card-level consumers need it without a detail fetch —
 * `detectWorkItemIds` (AB#123 links live in PR descriptions) and the Quick
 * Review card.
 *
 * `rateLimit` sits at the query root (it is a Query field, not a Repository
 * field) so `GitHubClient.graphql` can read the GraphQL pool from the body.
 */
export const PR_FIELDS = /* GraphQL */ `
          number
          title
          body
          url
          state
          isDraft
          mergeable
          autoMergeRequest { enabledAt }
          createdAt
          updatedAt
          closedAt
          mergedAt
          additions
          deletions
          changedFiles
          author {
            login
            avatarUrl
          }
          baseRefName
          headRefName
          headRefOid
          labels(first: 20) {
            nodes {
              name
              color
            }
          }
          reviewRequests(first: 20) {
            nodes {
              requestedReviewer {
                __typename
                ... on User {
                  login
                }
                ... on Team {
                  name
                  slug
                }
              }
            }
          }
          commits(last: 1) {
            totalCount
            nodes {
              commit {
                statusCheckRollup {
                  id
                  state
                  contexts(first: 100) { ${CHECK_CONTEXT_FIELDS} }
                }
                deployments(last: 10) {
                  nodes {
                    databaseId
                    environment
                    createdAt
                    latestStatus { id state createdAt logUrl environmentUrl }
                  }
                }
              }
            }
          }
          latestReviews(first: 25) {
            nodes {
              databaseId
              state
              commit { oid }
              submittedAt
              author {
                login
              }
            }
          }
          latestOpinionatedReviews(first: 25) {
            nodes {
              databaseId
              state
              commit { oid }
              submittedAt
              author {
                login
              }
            }
          }
          comments {
            totalCount
          }
          reviewThreads {
            totalCount
          }
`;

export const POLL_OPEN_PRS_QUERY = /* GraphQL */ `
  query PollOpenPrs($owner: String!, $repo: String!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequests(states: OPEN, first: 100, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor }
        nodes { id }
      }
    }
    rateLimit { remaining limit resetAt cost }
  }
`;

export const POLL_PR_SUMMARIES_QUERY = /* GraphQL */ `
  query PollPrSummaries($ids: [ID!]!) {
    nodes(ids: $ids) { ... on PullRequest { ${PR_FIELDS} } }
    rateLimit { remaining limit resetAt cost }
  }
`;

type GqlMergeable = 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';

interface GqlActor {
  login: string;
  avatarUrl: string;
}

/** User exposes `login`, Team exposes `name` + `slug`; other reviewer types come back bare. */
interface GqlRequestedReviewer {
  __typename: string;
  login?: string;
  name?: string;
  slug?: string;
}

interface GqlReview {
  databaseId?: number | null;
  state: string;
  commit?: { oid: string } | null;
  submittedAt?: string | null;
  author: { login: string } | null;
}

interface GqlDeployment {
  databaseId: number | null;
  environment: string | null;
  createdAt: string;
  latestStatus: {
    id: string;
    state: string;
    createdAt: string;
    logUrl: string | null;
    environmentUrl: string | null;
  } | null;
}

/** Deployments of the head commit, newest last, as the activity journal reads them. */
function headDeploymentsOf(node: GqlPrNode): HeadDeployment[] {
  return (node.commits.nodes[0]?.commit.deployments?.nodes ?? []).flatMap((deployment) =>
    deployment.databaseId && deployment.environment
      ? [
          {
            id: deployment.databaseId,
            environment: deployment.environment,
            createdAt: deployment.createdAt,
            status: deployment.latestStatus
              ? {
                  id: deployment.latestStatus.id,
                  state: deployment.latestStatus.state.toLowerCase(),
                  createdAt: deployment.latestStatus.createdAt,
                  logUrl: deployment.latestStatus.logUrl,
                  environmentUrl: deployment.latestStatus.environmentUrl,
                }
              : null,
          },
        ]
      : [],
  );
}

interface GqlCheckRunContext {
  __typename: 'CheckRun';
  databaseId?: number | null;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  checkSuite: {
    databaseId: number | null;
    app?: { slug: string } | null;
    workflowRun?: {
      databaseId?: number | null;
      runNumber?: number | null;
      event: string;
      workflow: { name: string } | null;
    } | null;
  } | null;
}

interface GqlStatusContext {
  __typename: 'StatusContext';
  context: string;
  state: string;
  createdAt?: string;
  description?: string | null;
}

type GqlContext = GqlCheckRunContext | GqlStatusContext;

interface GqlStatusCheckRollup {
  id?: string;
  state: string;
  contexts: {
    pageInfo?: { hasNextPage: boolean; endCursor?: string | null };
    nodes: GqlContext[];
  };
}

export interface GqlPrNode {
  number: number;
  title: string;
  body: string | null;
  url: string;
  state: string;
  isDraft: boolean;
  mergeable: GqlMergeable;
  autoMergeRequest?: { enabledAt: string } | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  author: GqlActor | null;
  baseRefName: string;
  headRefName: string;
  headRefOid: string;
  labels: { nodes: Array<{ name: string; color: string }> } | null;
  reviewRequests: { nodes: Array<{ requestedReviewer: GqlRequestedReviewer | null }> } | null;
  commits: {
    totalCount: number;
    nodes: Array<{
      commit: {
        statusCheckRollup: GqlStatusCheckRollup | null;
        deployments?: { nodes: GqlDeployment[] } | null;
      };
    }>;
  };
  latestReviews: { nodes: GqlReview[] } | null;
  latestOpinionatedReviews?: { nodes: GqlReview[] } | null;
  comments: { totalCount: number };
  reviewThreads: { totalCount: number };
}

interface PollResponse {
  repository: {
    pullRequests: {
      pageInfo: { hasNextPage: boolean; endCursor?: string | null };
      nodes: Array<{ id: string }>;
    };
  } | null;
}

/**
 * Fetch all open PRs for a repo with their check summaries in paged GraphQL
 * calls, returning the same `PullRequestWithChecks` shape the REST fan-out
 * produced. The summary fields are derived by mapping rollup contexts to
 * `CheckRun`-shaped objects and reusing {@link aggregatePrWithChecks}, so
 * status semantics (including cancelled-as-non-blocking) stay identical.
 */
export async function pollOpenPrsAggregate(
  client: GitHubClient,
  owner: string,
  repo: string,
): Promise<PullRequestWithChecks[]> {
  const requests = limitClientRequests(client);
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let after: string | null = null;
  do {
    const data: PollResponse = await requests.graphql<PollResponse>(POLL_OPEN_PRS_QUERY, {
      owner,
      repo,
      after,
    });
    const pullRequests = data?.repository?.pullRequests;
    if (!pullRequests) {
      if (after) throw new Error('GitHub pull requests page is missing');
      log.warn('poll response missing repository.pullRequests', { owner, repo });
      return [];
    }
    if (!pullRequests.pageInfo) throw new Error('GitHub pull requests pagination is missing');
    for (const node of pullRequests.nodes) ids.add(node.id);
    if (!pullRequests.pageInfo.hasNextPage) break;
    const cursor = pullRequests.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) {
      throw new Error('Incomplete GitHub pull requests pagination');
    }
    cursors.add(cursor);
    after = cursor;
  } while (after);

  const allIds = [...ids];
  const batches: string[][] = [];
  for (let offset = 0; offset < allIds.length; offset += 10) {
    batches.push(allIds.slice(offset, offset + 10));
  }
  const results = await mapConcurrent(batches, async (ids) => {
    const data = await requests.graphql<{ nodes: Array<GqlPrNode | null> }>(
      POLL_PR_SUMMARIES_QUERY,
      {
        ids,
      },
    );
    if (!data?.nodes || data.nodes.length !== ids.length || data.nodes.some((node) => !node)) {
      throw new Error('GitHub pull request summaries are incomplete');
    }
    return Promise.all(
      (data.nodes as GqlPrNode[])
        .filter((node) => node.state === 'OPEN')
        .map(async (node) => {
          const rollup = node.commits.nodes[0]?.commit.statusCheckRollup;
          if (rollup) await loadRemainingCheckContexts(requests, rollup);
          return mapNode(node, owner, repo);
        }),
    );
  });
  return results.flat();
}

const requestLimits = new WeakMap<GitHubClient, Pick<GitHubClient, 'graphql'>>();

function limitClientRequests(client: GitHubClient): Pick<GitHubClient, 'graphql'> {
  const existing = requestLimits.get(client);
  if (existing) return existing;
  let active = 0;
  const waiting: Array<() => void> = [];
  const limited: Pick<GitHubClient, 'graphql'> = {
    async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
      if (active === 4) await new Promise<void>((resolve) => waiting.push(resolve));
      else active++;
      try {
        return await client.graphql<T>(query, variables);
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active--;
      }
    },
  };
  requestLimits.set(client, limited);
  return limited;
}

async function mapConcurrent<T, R>(items: T[], map: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await map(items[index]!);
      }
    }),
  );
  return results;
}

async function loadRemainingCheckContexts(
  client: Pick<GitHubClient, 'graphql'>,
  rollup: GqlStatusCheckRollup,
): Promise<void> {
  let pageInfo = rollup.contexts.pageInfo;
  const cursors = new Set<string>();
  while (pageInfo?.hasNextPage) {
    const after = pageInfo.endCursor;
    if (!rollup.id || !after || cursors.has(after)) {
      throw new Error('Incomplete GitHub check contexts pagination');
    }
    cursors.add(after);
    const data = await client.graphql<{ node: Pick<GqlStatusCheckRollup, 'contexts'> | null }>(
      POLL_CHECK_CONTEXTS_QUERY,
      { id: rollup.id, after },
    );
    if (!data.node?.contexts.pageInfo) {
      throw new Error('GitHub check contexts page is missing');
    }
    rollup.contexts.nodes.push(...data.node.contexts.nodes);
    pageInfo = data.node.contexts.pageInfo;
  }
}

function latestCheckContexts(contexts: GqlContext[]): GqlContext[] {
  const latest = new Map<string, GqlContext>();
  const timestamp = (ctx: GqlContext) =>
    Date.parse(ctx.__typename === 'CheckRun' ? (ctx.startedAt ?? '') : (ctx.createdAt ?? '')) || 0;
  for (const ctx of contexts) {
    const workflow = ctx.__typename === 'CheckRun' ? ctx.checkSuite?.workflowRun : null;
    const key = JSON.stringify(
      ctx.__typename === 'CheckRun'
        ? [ctx.__typename, ctx.name, workflow?.workflow?.name ?? '', workflow?.event ?? '']
        : [ctx.__typename, ctx.context],
    );
    const prior = latest.get(key);
    const newerRunWithoutStart =
      ctx.__typename === 'CheckRun' &&
      prior?.__typename === 'CheckRun' &&
      (!ctx.startedAt || !prior.startedAt) &&
      ctx.databaseId != null &&
      prior.databaseId != null;
    const newer = newerRunWithoutStart
      ? ctx.databaseId! > prior.databaseId!
      : timestamp(ctx) > (prior ? timestamp(prior) : 0);
    if (!prior || newer) latest.set(key, ctx);
  }
  return [...latest.values()];
}

function reviewsOf(nodes: readonly GqlReview[]): PrReview[] {
  const reviews: PrReview[] = [];
  for (const r of nodes) {
    const state = mapReviewState(r.state);
    if (!r.author || !state) continue;
    reviews.push({
      ...(r.databaseId ? { id: r.databaseId } : {}),
      authorLogin: r.author.login,
      state,
      submittedAt: r.submittedAt ?? undefined,
      ...(r.commit ? { commitSha: r.commit.oid } : {}),
    });
  }
  return reviews;
}

export function mapNode(node: GqlPrNode, owner: string, repo: string): PullRequestWithChecks {
  const rollup = node.commits.nodes[0]?.commit.statusCheckRollup ?? null;
  const latest = latestCheckContexts(rollup?.contexts.nodes ?? []);
  const checkRuns = latest.map(contextToCheckRunLite);

  // Users and teams are kept apart: a team request is matched against the
  // viewer's team memberships by the scorer, never against the login.
  const requestedReviewers: string[] = [];
  const requestedTeams: string[] = [];
  for (const rr of node.reviewRequests?.nodes ?? []) {
    const r = rr.requestedReviewer;
    if (!r) continue;
    if (r.__typename === 'Team') {
      const slug = r.slug ?? r.name ?? '';
      if (slug) requestedTeams.push(slug);
    } else if (r.login) {
      requestedReviewers.push(r.login);
    }
  }

  const reviewNodes = node.latestReviews?.nodes ?? [];
  const latestReviews = reviewsOf(reviewNodes);
  const opinionatedReviews = node.latestOpinionatedReviews
    ? reviewsOf(node.latestOpinionatedReviews.nodes)
    : undefined;
  const reviewStatus = reviewStatusOf(
    reviewNodes.map((r) => ({
      state: r.state,
      user: r.author ? { login: r.author.login, avatar_url: '' } : null,
    })),
    opinionatedReviews,
  );

  const pr: PullRequest = {
    number: node.number,
    title: node.title,
    headRef: node.headRefName,
    headSha: node.headRefOid,
    baseRef: node.baseRefName,
    authorLogin: node.author?.login ?? '',
    authorAvatarUrl: node.author?.avatarUrl ?? '',
    state: node.state.toLowerCase(),
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    isDraft: node.isDraft,
    mergeable: mapMergeable(node.mergeable),
    autoMergeEnabled: !!node.autoMergeRequest,
    htmlUrl: node.url,
    body: node.body ?? '',
    repoOwner: owner,
    repoName: repo,
    reviewStatus,
    commentCount: node.comments.totalCount + node.reviewThreads.totalCount,
    labels: (node.labels?.nodes ?? []).map((l) => l.name).filter((n) => n.length > 0),
    labelColors: labelColorsOf(node.labels?.nodes ?? []),
    additions: node.additions,
    deletions: node.deletions,
    changedFiles: node.changedFiles,
    commitCount: node.commits.totalCount,
    mergedAt: node.mergedAt ?? undefined,
    closedAt: node.closedAt ?? undefined,
    requestedReviewers,
    requestedTeams,
    latestReviews,
    ...(opinionatedReviews ? { opinionatedReviews } : {}),
  };

  return {
    ...aggregatePrWithChecks(pr, checkRuns, latest.flatMap(ciJobOf)),
    headDeployments: headDeploymentsOf(node),
  };
}

/** A completed rollup context as a `CiJob`; pending ones are left out. */
function ciJobOf(ctx: GqlContext): CiJob[] {
  if (ctx.__typename === 'StatusContext') {
    const state = ctx.state.toUpperCase();
    if (state === 'PENDING' || state === 'EXPECTED') return [];
    return [
      {
        id: 0,
        kind: 'status',
        name: ctx.context,
        conclusion: state === 'SUCCESS' ? 'success' : 'failure',
        ...(ctx.createdAt ? { completedAt: ctx.createdAt } : {}),
        ...(ctx.description ? { description: ctx.description } : {}),
      },
    ];
  }
  if (!ctx.conclusion || ctx.databaseId == null) return [];
  const suite = ctx.checkSuite;
  const run = suite?.workflowRun;
  return [
    {
      id: ctx.databaseId,
      kind: run ? 'actions' : 'check',
      name: ctx.name,
      ...(run?.workflow?.name ? { workflowName: run.workflow.name } : {}),
      ...(run?.event ? { workflowEvent: run.event } : {}),
      ...(run?.databaseId ? { runId: run.databaseId } : {}),
      ...(run?.runNumber ? { runNumber: run.runNumber } : {}),
      ...(suite?.databaseId ? { checkSuiteId: suite.databaseId } : {}),
      ...(suite?.app?.slug ? { appSlug: suite.app.slug } : {}),
      conclusion: ctx.conclusion.toLowerCase(),
      ...(ctx.completedAt ? { completedAt: ctx.completedAt } : {}),
    },
  ];
}

function mapMergeable(state: GqlMergeable): boolean | undefined {
  if (state === 'MERGEABLE') return true;
  if (state === 'CONFLICTING') return false;
  return undefined; // UNKNOWN — GitHub is still computing mergeability
}

/** GraphQL check statuses with no REST equivalent — all "not started yet". */
const PENDING_CHECK_STATUSES = new Set(['waiting', 'pending', 'requested']);

/**
 * Map a rollup context to the REST `CheckRun` shape so the existing
 * aggregation rules apply unchanged. These lites never reach the UI — the
 * aggregate keeps only derived counts/names/suite-ids.
 */
function contextToCheckRunLite(ctx: GqlContext): CheckRun {
  if (ctx.__typename === 'CheckRun') {
    const status = ctx.status.toLowerCase();
    return {
      id: 0,
      name: ctx.name,
      status: PENDING_CHECK_STATUSES.has(status) ? 'queued' : status,
      conclusion: ctx.conclusion?.toLowerCase(),
      htmlUrl: '',
      checkSuiteId: ctx.checkSuite?.databaseId ?? 0,
    };
  }

  const state = ctx.state.toUpperCase();
  const isPending = state === 'PENDING' || state === 'EXPECTED';
  return {
    id: 0,
    name: ctx.context,
    status: isPending ? 'queued' : 'completed',
    conclusion: isPending
      ? undefined
      : state === 'SUCCESS'
        ? 'success'
        : state === 'FAILURE' || state === 'ERROR'
          ? 'failure'
          : undefined,
    htmlUrl: '',
    checkSuiteId: 0,
  };
}
