export type ReviewVerdict = 'approved' | 'changes-requested' | 'commented';

export interface ReviewThreadComment {
  /** GraphQL node id. */
  id: string;
  /** REST id (PullRequestReviewComment.databaseId) — used for in_reply_to_id when posting replies. */
  databaseId: number;
  author: string;
  authorIsBot: boolean;
  body: string;
  /** ISO timestamp. */
  createdAt: string;
  /** Severity heuristic from body. */
  severity?: 'critical' | 'suggestion' | 'praise';
  /** GitHub's rendered body: images in private repositories load from it. */
  bodyHtml?: string;
  /** The comment on github.com. */
  url?: string;
}

export interface ReviewThreadSnippetLine {
  /** The new side's line number, the old side's for a removed line; null when unknown. */
  lineNumber: number | null;
  marker: '+' | '-' | ' ';
  text: string;
  /** True for the anchor line — yellow-highlighted by the UI. */
  isAnchor: boolean;
}

export interface ReviewThread {
  /** GraphQL node id of the thread. Used to resolve / unresolve. */
  id: string;
  filePath: string;
  /** The line the thread anchors to, on `side`; 0 when the thread is outdated. */
  line: number;
  /** RIGHT: `line` numbers the PR's head. LEFT: it numbers the base (a removed line). */
  side?: 'LEFT' | 'RIGHT';
  /** The line it was left on, kept when later commits moved the code away. */
  originalLine?: number;
  /** The code it was left on is no longer in the PR's diff. */
  isOutdated?: boolean;
  isResolved: boolean;
  resolvedBy?: string;
  /** Up to ~6 lines of diff context centered on the anchor. */
  snippet: ReviewThreadSnippetLine[];
  comments: ReviewThreadComment[];
}
