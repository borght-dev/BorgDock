import clsx from 'clsx';
import { Lock } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import {
  ROW_CHIP_LABEL,
  type RowChipKind,
  rowChipFor,
  toPrCardData,
} from '@/components/pr/pr-card-data';
import { Button, Pill } from '@/components/shared/primitives';
import type { useReviewReadiness } from '@/hooks/useReviewReadiness';
import { useWorkItemLinks } from '@/hooks/useWorkItemLinks';
import type { PullRequest, PullRequestWithChecks } from '@/types';
import { QuickReviewOverview } from './QuickReviewOverview';
import { QuickReviewPrHeader } from './QuickReviewPrHeader';

export { ciNote } from './quick-review-status';

type Readiness = ReturnType<typeof useReviewReadiness>;

/** The shared header draws these itself. */
const HEADER_PILLS: ReadonlySet<RowChipKind> = new Set(['conflicts', 'draft']);

/**
 * What only the card says about the PR, as grey chips beside the header's
 * shared ones: the review state, and that the required checks could not be
 * read. What needs you is in the "Before you approve" list.
 */
function StatusChips({
  pr,
  detail: p,
  readiness,
}: {
  pr: PullRequestWithChecks;
  detail: PullRequest;
  readiness: Readiness;
}) {
  const chip = rowChipFor(toPrCardData({ ...pr, pullRequest: p }, false));
  return (
    <>
      {!HEADER_PILLS.has(chip) && <Pill tone="ghost">{ROW_CHIP_LABEL[chip]}</Pill>}
      {!readiness.loading && !readiness.result?.complete && (
        <Pill tone="ghost">Required checks unverified</Pill>
      )}
    </>
  );
}

export interface QuickReviewCardProps {
  /** The PR as the list has it: checks come from here. */
  pr: PullRequestWithChecks;
  /** The freshly loaded PR, when there is one (title, body, sizes). */
  detail?: PullRequest;
  /** The base branch's required checks for the head, read once by the overlay. */
  readiness: Readiness;
  /** Beside the description: "Before you approve" and the context panel. */
  sidebar?: ReactNode;
  /** Load, stale or submission problems, drawn above the body. */
  alert?: ReactNode;
  /** The review guide, first in the overview's reading column. */
  guide?: ReactNode;
  /** The header's chips for what the PR touches. */
  signals?: ReactNode;
  /** Replaces the summary body (the review composer). */
  body?: ReactNode;
  /** The action row. */
  actions: ReactNode;
  /** One line under the actions, e.g. why Approve is not possible yet. */
  actionsNote?: ReactNode;
  commentCount?: number;
  reReview?: boolean;
  onOpenComments?: () => void;
  onOpenGitHub?: () => void;
  /** Click on the CI chip. */
  onOpenChecks?: () => void;
  /** Click on the Plan chip; without it there is no plan. */
  onOpenPlan?: () => void;
  now?: number;
}

export function QuickReviewCard({
  pr,
  detail,
  readiness,
  sidebar,
  alert,
  guide,
  signals,
  body,
  actions,
  actionsNote,
  commentCount,
  reReview,
  onOpenComments,
  onOpenGitHub,
  onOpenChecks,
  onOpenPlan,
  now,
}: QuickReviewCardProps) {
  const p = detail ?? pr.pullRequest;
  const links = useWorkItemLinks(p);
  const workItems = new Map(links.workItems.map((item) => [item.id, item]));
  return (
    <article
      className={clsx('qr-card', !body && 'qr-card--overview')}
      data-i="0"
      aria-label={`Pull request #${p.number}`}
    >
      <QuickReviewPrHeader
        pr={pr}
        detail={p}
        workItemIds={links.workItemIds}
        workItems={workItems}
        commentCount={commentCount}
        reReview={reReview}
        statusChips={body ? undefined : <StatusChips pr={pr} detail={p} readiness={readiness} />}
        signals={signals}
        onOpenComments={onOpenComments}
        onOpenGitHub={onOpenGitHub}
        onOpenChecks={onOpenChecks}
        onTogglePlan={onOpenPlan}
        now={now}
      />
      {alert}
      {body ?? <QuickReviewOverview detail={p} guide={guide} sidebar={sidebar} />}
      <div className="qr-card__actions">
        <div className="qr-act">{actions}</div>
        {actionsNote}
      </div>
    </article>
  );
}

export interface ApproveButtonProps {
  /** Why Approve is not possible yet ("3 files not reviewed yet"); null when it is. */
  issue: string | null;
  busy: boolean;
  onApprove: () => void;
  label?: string;
  shortcut?: boolean;
  enterShortcut?: boolean;
  /** Id of the visible line that says why, for `aria-describedby`. */
  reasonId?: string;
  /** What the button does beyond approving, shown on hover while it isn't blocked. */
  hint?: string;
}

/**
 * Blocked means `aria-disabled`, not
 * `disabled`: the button stays focusable, so a keyboard user reaches it and
 * hears the reason (`reasonId`, the line under the actions); a click does
 * nothing. A blocked button is dashed with a lock and stays that way on
 * hover, which shows the reason as a tooltip.
 */
export function ApproveButton({
  issue,
  busy,
  onApprove,
  reasonId,
  label = 'Approve',
  shortcut = true,
  enterShortcut = true,
  hint,
}: ApproveButtonProps) {
  const hintId = useId();
  return (
    <span
      className="qr-approve-wrap"
      data-blocked={issue ? 'true' : undefined}
      data-default={shortcut}
    >
      <Button
        variant="secondary"
        size="lg"
        className="qr-approve"
        aria-disabled={issue ? true : undefined}
        loading={busy}
        aria-describedby={issue ? reasonId : hint ? hintId : undefined}
        aria-keyshortcuts={
          shortcut && !issue ? (enterShortcut ? 'Enter A ArrowRight' : 'A ArrowRight') : undefined
        }
        leading={issue ? <Lock size={13} strokeWidth={2.25} aria-hidden="true" /> : undefined}
        onClick={() => {
          if (!issue) onApprove();
        }}
      >
        {label}
      </Button>
      {issue ? (
        <span className="qr-tip" aria-hidden="true">
          {issue}
        </span>
      ) : (
        hint && (
          <span id={hintId} className="qr-tip" data-hint="">
            {hint}
          </span>
        )
      )}
    </span>
  );
}
