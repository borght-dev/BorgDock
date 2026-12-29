import clsx from 'clsx';
import { MessageSquare } from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/shared/primitives';
import type { ReviewSearch } from '@/hooks/useReviewSearch';
import {
  isGeneratedPath,
  type ReviewDocument,
  type ReviewFileGroup,
  type ReviewProgress,
} from '@/services/quick-review';
import type { FileNoise } from '@/services/review-noise';
import type { SearchHit } from '@/services/review-search';
import type { ThreadCounts } from '@/services/review-threads';
import { BreakTreeMark } from './QuickReviewGuide';
import { Marked, QuickReviewHitLines } from './QuickReviewSearch';

interface Props {
  document: ReviewDocument;
  groups: ReviewFileGroup[];
  currentPath: string | null;
  onNavigate: (path: string) => void;
  /** Progress over the files listed (the changed ones on a re-review). */
  progress: ReviewProgress;
  /** Files changed since the viewer's last review, dotted in the tree. */
  changed?: ReadonlySet<string>;
  /** On a re-review limited to changed files: how many are left out, and since when. */
  unchanged?: { count: number; reviewedAgo: string; onShowAll: () => void };
  /** The file's checkbox marks it reviewed, or takes the mark back. */
  onToggleReviewed?: (path: string) => void;
  /** Drawn above the progress: the reading order switch and the guide's state. */
  header?: ReactNode;
  /** Files whose every hunk is noise are drawn muted, with what they hold. */
  noise?: ReadonlyMap<string, FileNoise>;
  /** What a done file is: `reviewed`, or `read` on a walk-through of my own PR. */
  doneWord?: 'reviewed' | 'read';
  /** How many of the guide's breaks quote a line of each file, marked beside it. */
  breakCounts?: ReadonlyMap<string, number>;
  /** Each file's review threads: a count beside it, amber while one is open. */
  threads?: ReadonlyMap<string, ThreadCounts>;
  /** While it has a query, only the files it found are listed, with the lines it found. */
  search: ReviewSearch;
  onOpenHit: (hit: SearchHit) => void;
}

/** Characters a long file name keeps at its end when it is cut in the middle. */
const NAME_TAIL = 12;

/**
 * A file name that is cut in the middle when it does not fit, so the end
 * that tells similar names apart (`…Workspace.test.tsx`) stays readable.
 */
function FileName({ name }: { name: string }) {
  if (name.length <= NAME_TAIL * 2) return <span className="qr-path">{name}</span>;
  return (
    <span className="qr-path qr-path--split">
      <span className="qr-path__head">{name.slice(0, -NAME_TAIL)}</span>
      <span className="qr-path__tail">{name.slice(-NAME_TAIL)}</span>
    </span>
  );
}

/** A path the search looked in, whole: its folder too when the match is there. */
function SearchedName({ path, pattern }: { path: string; pattern: RegExp }) {
  const cut = path.lastIndexOf('/');
  const name = path.slice(cut + 1);
  const matchElsewhere = name.search(pattern) < 0 && path.search(pattern) >= 0;
  return (
    <span className="qr-path qr-path--searched">
      <Marked text={name} pattern={pattern} />
      {matchElsewhere && (
        <small>
          <Marked text={path.slice(0, cut)} pattern={pattern} />
        </small>
      )}
    </span>
  );
}

/**
 * The file walk's tree (the iteration 2 mockup's `.qr-tree`): progress over
 * the files listed, then the files grouped by folder (tests, docs and
 * generated files in their own groups, tests last), each folder with how
 * many of its files are done. Each file's checkbox marks it reviewed (like
 * GitHub's "Viewed"); the current file is highlighted. Clicking a file opens
 * it. The line counts stay muted so the checkmarks are the tree's one green.
 */
export function QuickReviewNavigation({
  document: doc,
  groups,
  currentPath,
  onNavigate,
  progress,
  changed,
  unchanged,
  onToggleReviewed,
  header,
  noise,
  breakCounts,
  threads,
  doneWord = 'reviewed',
  search,
  onOpenHit,
}: Props) {
  const [open, setOpen] = useState(false);
  const reviewed = new Set(doc.reviewed);
  const commented = new Set(doc.comments.map((c) => c.path));
  const currentRef = useRef<HTMLButtonElement>(null);
  const percent = progress.total ? (progress.reviewed / progress.total) * 100 : 0;

  const { pattern } = search;
  const searching = !!pattern;

  // Keep the current file in view as the walk moves through the tree, and once a search ends.
  useEffect(() => {
    if (currentPath && !searching) currentRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [currentPath, searching]);

  return (
    <nav
      className={clsx('qr-tree', (open || searching) && 'qr-files-open')}
      aria-label="Review path"
    >
      <div className="qr-tree__mobile">
        <Button
          variant="ghost"
          size="sm"
          className="qr-mobile-files"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          Files
        </Button>
      </div>
      {header}
      <div className="qr-tree__progress" data-quick-review-progress="">
        <div className="qr-tree__counts">
          <span>
            <b>{progress.reviewed}</b> of {progress.total} {unchanged ? 'changed files' : doneWord}
          </span>
          <span>{progress.left ? `${progress.left} left` : 'done'}</span>
        </div>
        <span className="qr-tree__bar" aria-hidden="true">
          <i style={{ width: `${percent}%` }} />
        </span>
      </div>
      <div className="qr-file-groups">
        {pattern && !search.hits.length && !search.reading && (
          <p className="qr-tree__none">No file name or line has “{search.query.trim()}”.</p>
        )}
        {groups.map((group) => {
          const listed = pattern
            ? group.files.filter((f) => search.files.has(f.filename))
            : group.files;
          if (!listed.length) return null;
          const done = group.files.filter((f) => reviewed.has(f.filename)).length;
          return (
            <div
              key={group.name}
              className="qr-fold"
              data-chapter={group.number ? 'true' : undefined}
              role="group"
              aria-label={group.number ? `${group.number}. ${group.name}` : group.name}
            >
              <div className="qr-fold__head">
                {group.number && (
                  <span className="qr-fold__num" aria-hidden="true">
                    {group.number}
                  </span>
                )}
                <span className="qr-fold__name" title={group.name}>
                  {group.name}
                </span>
                <span
                  className="qr-fold__count"
                  data-done={done === group.files.length || undefined}
                  title={`${done} of ${group.files.length} ${doneWord}`}
                >
                  {done}/{group.files.length}
                </span>
              </div>
              {group.note && !pattern && <p className="qr-fold__note">{group.note}</p>}
              {listed.map((file) => {
                const isDone = reviewed.has(file.filename);
                const current = currentPath === file.filename;
                const name = file.filename.split('/').pop() ?? file.filename;
                const hits = search.files.get(file.filename);
                const talk = threads?.get(file.filename);
                const mechanical = noise?.get(file.filename)?.mechanical
                  ? noise.get(file.filename)?.label
                  : null;
                return (
                  <Fragment key={file.filename}>
                    <div className="qr-file-row">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={`${doneWord === 'read' ? 'Read' : 'Reviewed'}: ${name}`}
                        className="qr-cb"
                        data-done={isDone || undefined}
                        disabled={!onToggleReviewed}
                        onClick={() => onToggleReviewed?.(file.filename)}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="m5 12 5 5L20 7" />
                        </svg>
                      </button>
                      <button
                        ref={current ? currentRef : undefined}
                        type="button"
                        className="qr-file"
                        data-done={isDone ? 'true' : undefined}
                        data-generated={isGeneratedPath(file.filename) ? 'true' : undefined}
                        data-mechanical={mechanical ? 'true' : undefined}
                        aria-current={current ? 'step' : undefined}
                        title={file.filename}
                        onClick={() => {
                          setOpen(false);
                          if (pattern) onOpenHit({ path: file.filename, line: null });
                          else onNavigate(file.filename);
                        }}
                      >
                        {pattern ? (
                          <SearchedName path={file.filename} pattern={pattern} />
                        ) : (
                          <FileName name={name} />
                        )}
                        <span className="qr-delta">
                          <BreakTreeMark count={breakCounts?.get(file.filename) ?? 0} />
                          {talk && (
                            <span
                              className="qr-tree-threads"
                              data-open={talk.open > 0 || undefined}
                              role="img"
                              aria-label={
                                talk.open > 0
                                  ? `${talk.open} open ${talk.open === 1 ? 'thread' : 'threads'}`
                                  : `${talk.total} ${talk.total === 1 ? 'thread' : 'threads'}, none open`
                              }
                              title={
                                talk.open > 0
                                  ? `${talk.open} open of ${talk.total} ${talk.total === 1 ? 'thread' : 'threads'}`
                                  : `${talk.total} ${talk.total === 1 ? 'thread' : 'threads'}, none open`
                              }
                            >
                              <MessageSquare size={10} strokeWidth={2.5} aria-hidden="true" />
                              {talk.open || talk.total}
                            </span>
                          )}
                          {commented.has(file.filename) && (
                            <span
                              className="qr-has-draft"
                              role="img"
                              aria-label="Has draft comment"
                            >
                              •
                            </span>
                          )}
                          {mechanical && (
                            <span
                              className="qr-mechanical"
                              role="img"
                              aria-label={`Mechanical: ${mechanical}`}
                              title={`${mechanical}: folded in the diff`}
                            >
                              ≈
                            </span>
                          )}
                          {changed?.has(file.filename) && (
                            <span
                              className="qr-changed"
                              role="img"
                              aria-label="Changed since your review"
                            />
                          )}
                          <em>+{file.additions}</em> <i>−{file.deletions}</i>
                        </span>
                      </button>
                    </div>
                    {pattern && hits && (
                      <QuickReviewHitLines
                        path={file.filename}
                        hits={hits}
                        pattern={pattern}
                        target={search.target}
                        onOpen={onOpenHit}
                      />
                    )}
                  </Fragment>
                );
              })}
            </div>
          );
        })}
        {unchanged && unchanged.count > 0 && (
          <button type="button" className="qr-unchanged" onClick={unchanged.onShowAll}>
            <span className="qr-cb" data-done="true" aria-hidden="true">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m5 12 5 5L20 7" />
              </svg>
            </span>
            {unchanged.count} unchanged {unchanged.count === 1 ? 'file' : 'files'}, reviewed{' '}
            {unchanged.reviewedAgo}
          </button>
        )}
      </div>
    </nav>
  );
}
