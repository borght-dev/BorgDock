import type { PullRequestWithChecks } from '@/types';
import type { GitHubClient } from './client';
import { type GqlPrNode, mapNode, PR_FIELDS } from './polling';

/**
 * Pull requests GitHub finds for a search the PR list has no match for:
 * merged, closed or open, in the configured repositories. Free text is one
 * GraphQL `search` per account (and per chunk of repositories, since GitHub
 * caps a search at 256 characters); a number reads that pull request in each
 * repository; a pull request's URL reads that one, configured or not.
 */

export interface SearchRepository {
  owner: string;
  name: string;
}

export type PrSearchPlan =
  | { kind: 'url'; owner: string; repo: string; number: number }
  | { kind: 'number'; number: number }
  | { kind: 'text'; text: string };

export type ClientFor = (owner: string, repo: string) => GitHubClient | null;

/** How many pull requests one search shows. */
export const SEARCH_LIMIT = 20;
/** GitHub refuses a search query longer than this. */
const MAX_QUERY_LENGTH = 256;
/** At most this many searches per account; more repositories than fit go unsearched. */
const MAX_CHUNKS = 4;

const PR_URL = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i;
const PR_NUMBER = /^#?(\d+)$/;

/** What the free text of the list's search asks GitHub, or `null` when it asks nothing. */
export function planPrSearch(text: string): PrSearchPlan | null {
  const trimmed = text.trim();
  const url = PR_URL.exec(trimmed);
  if (url) return { kind: 'url', owner: url[1]!, repo: url[2]!, number: Number(url[3]) };
  const number = PR_NUMBER.exec(trimmed);
  if (number) return { kind: 'number', number: Number(number[1]) };
  // One letter matches half of GitHub.
  if (trimmed.length < 2) return null;
  return { kind: 'text', text: trimmed };
}

/**
 * The search strings for `text` over `repos`: `is:pr <text> repo:a/b …`,
 * split so each stays under GitHub's length limit.
 */
export function searchQueries(text: string, repos: readonly SearchRepository[]): string[] {
  const base = `is:pr ${text.replace(/"/g, '')}`;
  const queries: string[] = [];
  let current = base;
  for (const repo of repos) {
    const qualifier = ` repo:${repo.owner}/${repo.name}`;
    if (current !== base && current.length + qualifier.length > MAX_QUERY_LENGTH) {
      queries.push(current);
      current = base;
    }
    current += qualifier;
  }
  if (current !== base) queries.push(current);
  return queries.slice(0, MAX_CHUNKS);
}

type SearchNode = GqlPrNode & { repository: { owner: { login: string }; name: string } };

const REPOSITORY_FIELDS = 'repository { owner { login } name }';

const SEARCH_QUERY = /* GraphQL */ `
  query SearchPullRequests($query: String!, $first: Int!) {
    search(query: $query, type: ISSUE, first: $first) {
      nodes { ... on PullRequest { ${REPOSITORY_FIELDS} ${PR_FIELDS} } }
    }
    rateLimit { remaining limit resetAt cost }
  }
`;

function pullRequestQuery(targets: readonly (SearchRepository & { number: number })[]): string {
  const aliases = targets
    .map(
      (t, i) =>
        `r${i}: repository(owner: ${JSON.stringify(t.owner)}, name: ${JSON.stringify(t.name)}) {
          pullRequest(number: ${t.number}) { ${REPOSITORY_FIELDS} ${PR_FIELDS} }
        }`,
    )
    .join('\n');
  return `query FindPullRequest {\n${aliases}\nrateLimit { remaining limit resetAt cost }\n}`;
}

function toPr(node: SearchNode | null | undefined): PullRequestWithChecks | null {
  if (!node?.repository || typeof node.number !== 'number') return null;
  return mapNode(node, node.repository.owner.login, node.repository.name);
}

/** Repositories grouped by the account that reads them. */
function byClient(
  repos: readonly SearchRepository[],
  clientFor: ClientFor,
): Map<GitHubClient, SearchRepository[]> {
  const groups = new Map<GitHubClient, SearchRepository[]>();
  for (const repo of repos) {
    const client = clientFor(repo.owner, repo.name);
    if (client) groups.set(client, [...(groups.get(client) ?? []), repo]);
  }
  return groups;
}

async function readNumber(
  client: GitHubClient,
  targets: readonly (SearchRepository & { number: number })[],
): Promise<PullRequestWithChecks[]> {
  // A repository without that number answers with an error next to the others' data.
  const data = await client.graphql<Record<string, { pullRequest: SearchNode | null } | null>>(
    pullRequestQuery(targets),
    undefined,
    { partial: true },
  );
  return targets.flatMap((_, i) => {
    const pr = toPr(data?.[`r${i}`]?.pullRequest);
    return pr ? [pr] : [];
  });
}

/**
 * Ask GitHub for `plan`. Results are newest first and unique; a search that
 * fails for every account rejects with the first error.
 */
export async function searchPullRequests(
  plan: PrSearchPlan,
  repos: readonly SearchRepository[],
  clientFor: ClientFor,
): Promise<PullRequestWithChecks[]> {
  const reads: Promise<PullRequestWithChecks[]>[] = [];
  if (plan.kind === 'url') {
    const client = clientFor(plan.owner, plan.repo);
    if (!client) throw new Error('GitHub is not set up.');
    reads.push(readNumber(client, [{ owner: plan.owner, name: plan.repo, number: plan.number }]));
  } else {
    for (const [client, group] of byClient(repos, clientFor)) {
      if (plan.kind === 'number') {
        reads.push(
          readNumber(
            client,
            group.map((repo) => ({ ...repo, number: plan.number })),
          ),
        );
        continue;
      }
      for (const query of searchQueries(plan.text, group)) {
        reads.push(
          client
            .graphql<{ search: { nodes: (SearchNode | null)[] } }>(SEARCH_QUERY, {
              query,
              first: SEARCH_LIMIT,
            })
            .then((data) => (data?.search?.nodes ?? []).flatMap((n) => toPr(n) ?? [])),
        );
      }
    }
  }
  if (reads.length === 0) throw new Error('GitHub is not set up.');

  const settled = await Promise.allSettled(reads);
  const found = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (found.length === 0) {
    const failure = settled.find((r) => r.status === 'rejected');
    if (failure) throw failure.reason;
  }
  const unique = new Map<string, PullRequestWithChecks>();
  for (const pr of found) {
    const p = pr.pullRequest;
    unique.set(`${p.repoOwner}/${p.repoName}#${p.number}`.toLowerCase(), pr);
  }
  return [...unique.values()]
    .sort((a, b) => b.pullRequest.updatedAt.localeCompare(a.pullRequest.updatedAt))
    .slice(0, SEARCH_LIMIT);
}
