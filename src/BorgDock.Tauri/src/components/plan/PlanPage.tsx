import { forwardRef, useImperativeHandle, useRef } from 'react';
import { PreviewFrame, type PreviewFrameHandle } from '@/components/shared/PreviewFrame';
import { usePlanPage } from '@/hooks/usePlanPage';
import { keepPlace, type PlanScroller, placeIn } from './plan-place';

interface Props {
  html: string;
  title: string;
  /** The key its scroll position is kept under. */
  place: string;
}

/** A plan's own HTML page, in a sandboxed frame scaled to fit. */
export const PlanPage = forwardRef<PlanScroller, Props>(function PlanPage(
  { html, title, place },
  ref,
) {
  const page = usePlanPage(html);
  const frame = useRef<PreviewFrameHandle>(null);
  const start = useRef(placeIn(place));
  useImperativeHandle(ref, () => ({
    scrollBy: (y) => frame.current?.order({ kind: 'scrollBy', x: 0, y }),
  }));
  if (page.status !== 'ready')
    return (
      <p className="bd-plan__message" role="status">
        {page.status === 'loading' ? 'Opening the page…' : page.reason}
      </p>
    );
  return (
    <div className="bd-plan__page">
      <PreviewFrame
        ref={frame}
        url={page.value}
        title={`Plan: ${title}`}
        fit
        startAt={start.current}
        onScroll={(y) => keepPlace(place, y)}
      />
    </div>
  );
});
