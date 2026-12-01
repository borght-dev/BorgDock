import type { ReviewThread, ReviewThreadComment, ReviewThreadSnippetLine } from '@/types';
import type { GitHubClient } from './client';
import { detectSeverity } from './reviews';

export const REVIEW_THREADS_QUERY = /* GraphQL */ `
  query ReviewThreads($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviewThreads(first: 50, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            isResolved
            resolvedBy { login }
            isOutdated
            path
            line
            originalLine
            diffSide
            comments(first: 50) {
              nodes {
                id
                databaseId
                author { login __typename }
                body
                bodyHTML
                url
                diffHunk
                createdAt
              }
            }
          }
        }
      }
    }
  }
`;

const RESOLVE_MUTATION = /* GraphQL */ `
  mutation ResolveThread($threadId: ID!) {
    resolveReviewThread(input: { threadId: $threadId }) {
      thread { id isResolved }
    }
  }
`;

const REPLY_MUTATION = /* GraphQL */ `
  mutation ReplyToThread($threadId: ID!, $body: String!) {
    addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) {
      comment { id }
    }
  }
`;

const UNRESOLVE_MUTATION = /* GraphQL */ `
  mutation UnresolveThread($threadId: ID!) {
    unresolveReviewThread(input: { threadId: $threadId }) {
      thread { id isResolved }
    }
  }
`;

interface QueryResponse {
  repository: {
    pullRequest: {
      reviewThreads: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: Array<{
          id: string;
          isResolved: boolean;
          resolvedBy: { login: string } | null;
          isOutdated?: boolean;
          path: string;
          line: number | null;
          originalLine?: number | null;
          diffSide?: 'LEFT' | 'RIGHT' | null;
          comments: {
            nodes: Array<{
              id: string;
              databaseId: number;
              author: { login: string; __typename: string } | null;
              body: string;
              bodyHTML?: string;
              url?: string;
              diffHunk?: string;
              createdAt: string;
            }>;
          };
        }>;
      };
    };
  };
}

const SNIPPET_RADIUS = 2;

type Side = 'LEFT' | 'RIGHT';
type NumberedLine = ReviewThreadSnippetLine & { old: number | null };

/** A diff's lines, numbered: the new side's number, or the old side's for a removed line. */
function numberedLines(patch: string): NumberedLine[] {
  const lines: NumberedLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('@@')) {
      const m = raw.match(/-(\d+)(?:,\d+)? \+(\d+)/);
      if (m?.[1] && m[2]) {
        oldLine = Number.parseInt(m[1], 10) - 1;
        newLine = Number.parseInt(m[2], 10) - 1;
      }
      continue;
    }
    if (raw.startsWith('\\')) continue; // "\ No newline at end of file"
    const marker: '+' | '-' | ' ' = raw.startsWith('+') ? '+' : raw.startsWith('-') ? '-' : ' ';
    if (marker !== '+') oldLine += 1;
    if (marker !== '-') newLine += 1;
    lines.push({
      lineNumber: marker === '-' ? oldLine : newLine,
      old: marker === '+' ? null : oldLine,
      marker,
      text: raw.slice(1),
      isAnchor: false,
    });
  }
  return lines;
}

function isAnchorOf(line: NumberedLine, at: number, side: Side): boolean {
  return side === 'LEFT'
    ? line.marker !== '+' && line.old === at
    : line.marker !== '-' && line.lineNumber === at;
}

function snippetLines(lines: NumberedLine[], anchorIdx: number): ReviewThreadSnippetLine[] {
  return lines.map(({ old: _old, ...line }, i) => ({ ...line, isAnchor: i === anchorIdx }));
}

/**
 * Walk a unified diff patch and return up to ~5 lines of context around the anchor.
 * Returns just `[{ anchor }]` if patch is unavailable.
 */
export function buildSnippetFromPatch(
  patch: string | undefined,
  anchorLine: number,
  side: Side = 'RIGHT',
): ReviewThreadSnippetLine[] {
  return (
    snippetFromPatch(patch, anchorLine, side) ?? [
      { lineNumber: anchorLine, marker: ' ', text: '', isAnchor: true },
    ]
  );
}

function snippetFromPatch(
  patch: string | undefined,
  anchorLine: number,
  side: Side,
): ReviewThreadSnippetLine[] | null {
  if (!patch || !anchorLine) return null;
  const lines = numberedLines(patch);
  const anchorIdx = lines.findIndex((l) => isAnchorOf(l, anchorLine, side));
  if (anchorIdx === -1) return null;
  const start = Math.max(0, anchorIdx - SNIPPET_RADIUS);
  const end = Math.min(lines.length, anchorIdx + SNIPPET_RADIUS + 1);
  return snippetLines(lines.slice(start, end), anchorIdx - start);
}

/**
 * The code a comment was left on, from its `diffHunk`. GitHub ends that hunk
 * at the commented line, so it still shows the code after later commits
 * changed it (an outdated thread) and for a thread on a removed line.
 */
export function snippetFromDiffHunk(
  diffHunk: string | undefined,
): ReviewThreadSnippetLine[] | null {
  if (!diffHunk) return null;
  const lines = numberedLines(diffHunk).slice(-(SNIPPET_RADIUS + 1));
  if (lines.length === 0) return null;
  return snippetLines(lines, lines.length - 1);
}

function isBotLogin(author: { login: string; __typename: string } | null): boolean {
  if (!author) return false;
  if (author.__typename === 'Bot') return true;
  return author.login.endsWith('[bot]') || author.login.endsWith('-bot');
}

function mapSeverity(body: string): ReviewThreadComment['severity'] {
  const detected = detectSeverity(body);
  if (detected === 'critical' || detected === 'suggestion' || detected === 'praise') {
    return detected;
  }
  return undefined;
}

export async function getReviewThreads(
  client: GitHubClient,
  owner: string,
  repo: string,
  number: number,
  /** Map of file path → unified-diff patch, used to hydrate per-thread snippets. */
  filePatches: Map<string, string | undefined>,
): Promise<ReviewThread[]> {
  const all: ReviewThread[] = [];
  let cursor: string | null = null;

  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const data: QueryResponse = await client.graphql(REVIEW_THREADS_QUERY, {
      owner,
      repo,
      number,
      cursor,
    });
    const page = data.repository.pullRequest.reviewThreads;
    for (const node of page.nodes) {
      const line = node.line ?? 0;
      const side: Side = node.diffSide === 'LEFT' ? 'LEFT' : 'RIGHT';
      const first = node.comments.nodes[0];
      all.push({
        id: node.id,
        filePath: node.path,
        line,
        side,
        ...(node.originalLine ? { originalLine: node.originalLine } : {}),
        isOutdated: !!node.isOutdated || node.line === null,
        isResolved: node.isResolved,
        resolvedBy: node.resolvedBy?.login ?? undefined,
        snippet: snippetFromPatch(filePatches.get(node.path), line, side) ??
          snippetFromDiffHunk(first?.diffHunk) ?? [
            { lineNumber: line || null, marker: ' ', text: '', isAnchor: true },
          ],
        comments: node.comments.nodes.map(
          (c): ReviewThreadComment => ({
            id: c.id,
            databaseId: c.databaseId,
            author: c.author?.login ?? '',
            authorIsBot: isBotLogin(c.author),
            body: c.body,
            ...(c.bodyHTML ? { bodyHtml: c.bodyHTML } : {}),
            ...(c.url ? { url: c.url } : {}),
            createdAt: c.createdAt,
            severity: mapSeverity(c.body),
          }),
        ),
      });
    }
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    if (!cursor) break;
  }

  return all;
}

export async function resolveReviewThread(client: GitHubClient, threadId: string): Promise<void> {
  await client.graphql(RESOLVE_MUTATION, { threadId });
}

export async function unresolveReviewThread(client: GitHubClient, threadId: string): Promise<void> {
  await client.graphql(UNRESOLVE_MUTATION, { threadId });
}

/** Posts a reply in the thread right away; it does not wait for a review. */
export async function replyToReviewThread(
  client: GitHubClient,
  threadId: string,
  body: string,
): Promise<void> {
  await client.graphql(REPLY_MUTATION, { threadId, body });
}
