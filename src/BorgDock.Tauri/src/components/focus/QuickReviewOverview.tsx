import type { ReactNode } from 'react';
import { PrDescription } from '@/components/shared/PrDescription';
import { reviewProgress } from '@/services/quick-review';
import type { PullRequest } from '@/types';
import { QuickReviewFolders } from './QuickReviewFolders';

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The card's body: the description to read, and beside it what you decide
 * with (the overlay's "Before you approve" list and the context panel).
 */
export function QuickReviewOverview({
  detail: p,
  guide,
  sidebar,
}: {
  detail: PullRequest;
  /** The review guide, above the description. */
  guide?: ReactNode;
  /** What you decide with, beside the reading column. */
  sidebar?: ReactNode;
}) {
  return (
    <div className="qr-overview-grid">
      <div className="qr-overview-reading">
        {guide}
        <section className="qr-overview-section" aria-label="PR description">
          <h3>PR description</h3>
          {p.body ? (
            <PrDescription body={p.body} />
          ) : (
            <p className="qr-muted">No description provided.</p>
          )}
        </section>
      </div>
      {sidebar && (
        <aside className="qr-overview-sidebar" aria-label="Review overview">
          {sidebar}
        </aside>
      )}
    </div>
  );
}

/** The card's Files tab: the files by folder with the PR's size, and how far the review has come. */
export function QuickReviewFiles({
  detail: p,
  files,
  failed,
  onRetry,
  reviewed,
  onFileSelect,
}: {
  detail: PullRequest;
  /** Changed file paths; `null` while they load or when they failed to load. */
  files: readonly string[] | null;
  failed?: boolean;
  onRetry?: () => void;
  reviewed: readonly string[];
  onFileSelect?: (path: string) => void;
}) {
  const progress = files ? reviewProgress(files, reviewed) : null;
  return (
    <div className="qr-card-files">
      <section className="qr-overview-section qr-progress" aria-label="Review progress">
        <h3>Review progress</h3>
        {progress ? (
          <>
            <p data-quick-review-left="">
              {progress.left} of {progress.toReview} to review, {progress.generated} generated
            </p>
            <progress
              max={Math.max(1, progress.toReview)}
              value={progress.toReview - progress.left}
              aria-label="Required files reviewed"
            />
          </>
        ) : (
          <p>{failed ? "Files didn't load" : 'Loading files…'}</p>
        )}
      </section>
      <QuickReviewFolders
        files={files}
        failed={failed}
        onRetry={onRetry}
        reviewed={reviewed}
        onFileSelect={onFileSelect}
        scope={
          <>
            {plural(p.changedFiles, 'file')} · <span className="qr-positive">+{p.additions}</span>{' '}
            <span className="qr-negative">−{p.deletions}</span> · {plural(p.commitCount, 'commit')}
          </>
        }
      />
    </div>
  );
}
