import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { PreviewFrame, type PreviewFrameHandle } from '@/components/shared/PreviewFrame';
import { type Loaded, useFilePreview, useMergeBase } from '@/hooks/useRenderedFile';
import type { DiffFile } from '@/types';
import './rendered-file.css';

/** Which version of a changed page is on screen. */
export type HtmlView = 'after' | 'before' | 'both';

export interface RenderedHtmlHandle {
  /** Scrolls the page: the frame has its own scroll position. */
  scrollBy: (x: number, y: number) => void;
}

interface RenderedHtmlProps {
  owner: string;
  repo: string;
  file: DiffFile;
  baseSha: string;
  headSha: string;
  view: HtmlView;
  fit: boolean;
  /** Called when the page at the head commit cannot be drawn, with the reason. */
  onUnavailable: (reason: string) => void;
  onLeave?: () => void;
  /** For stories and tests: the pages' addresses, instead of reading them from GitHub. */
  pages?: { after: Loaded<string>; before?: Loaded<string> };
}

function short(sha: string) {
  return sha.slice(0, 7);
}

/** Whether the pull request changed an existing page, so there is an earlier version to show. */
export function hasEarlierVersion(file: Pick<DiffFile, 'status'>): boolean {
  return file.status === 'modified' || file.status === 'renamed';
}

/**
 * An HTML file drawn as a browser would, at the head commit, beside or
 * instead of the version the pull request started from. Changes are not
 * marked inside the page: nothing says which pixels a changed line drew.
 */
export const RenderedHtml = forwardRef<RenderedHtmlHandle, RenderedHtmlProps>(function RenderedHtml(
  { owner, repo, file, baseSha, headSha, view, fit, onUnavailable, onLeave, pages },
  ref,
) {
  const earlier = hasEarlierVersion(file);
  const shown: HtmlView = earlier ? view : 'after';
  const wantBefore = shown !== 'after';
  const mergeBase = useMergeBase(owner, repo, baseSha, headSha, wantBefore && !pages);
  const readAfter = useFilePreview(
    pages ? null : { owner, repo, path: file.filename, ref: headSha },
  );
  const readBefore = useFilePreview(
    !pages && wantBefore && mergeBase.status === 'ready'
      ? { owner, repo, path: file.previousFilename ?? file.filename, ref: mergeBase.value }
      : null,
  );
  const after = pages?.after ?? readAfter;
  const before: Loaded<string> =
    pages?.before ?? (mergeBase.status === 'unavailable' ? mergeBase : readBefore);
  const afterFrame = useRef<PreviewFrameHandle>(null);
  const beforeFrame = useRef<PreviewFrameHandle>(null);

  useImperativeHandle(ref, () => ({
    scrollBy: (x, y) => {
      afterFrame.current?.order({ kind: 'scrollBy', x, y });
      beforeFrame.current?.order({ kind: 'scrollBy', x, y });
    },
  }));

  const reason = after.status === 'unavailable' ? after.reason : null;
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;
  useEffect(() => {
    if (reason) unavailable.current(reason);
  }, [reason]);

  function side(
    label: 'Before' | 'After',
    page: Loaded<string>,
    sha: string | null,
    frame: React.RefObject<PreviewFrameHandle | null>,
    other: React.RefObject<PreviewFrameHandle | null>,
  ) {
    return (
      <figure className="bd-rendered-side" aria-label={`${label}: ${file.filename}`}>
        {shown === 'both' && (
          <figcaption>
            <strong>{label}</strong>
            {sha && <code className="bd-rendered-side__commit">{short(sha)}</code>}
          </figcaption>
        )}
        {page.status === 'ready' ? (
          <PreviewFrame
            ref={frame}
            url={page.value}
            title={`${label}: ${file.filename}`}
            fit={fit}
            // The two versions scroll as one, so the same part of the page stays side by side.
            onScroll={(y) => other.current?.order({ kind: 'scrollTo', y })}
            onLeave={onLeave}
          />
        ) : (
          <p className="bd-rendered-status" role="status">
            {page.status === 'loading' ? 'Reading the page…' : page.reason}
          </p>
        )}
      </figure>
    );
  }

  return (
    <div className="bd-rendered-html" data-view={shown}>
      {wantBefore &&
        side(
          'Before',
          before,
          mergeBase.status === 'ready' ? mergeBase.value : null,
          beforeFrame,
          afterFrame,
        )}
      {shown !== 'before' && side('After', after, headSha, afterFrame, beforeFrame)}
    </div>
  );
});
