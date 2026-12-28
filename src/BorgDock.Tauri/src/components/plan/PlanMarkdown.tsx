import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { Markdown } from '@/components/shared/Markdown';
import { wideTables } from '@/components/shared/wide-tables';
import { rehypeBreakableWords } from '@/services/plans/breakable-words';
import { remarkPlanLinks } from '@/services/plans/relative-links';
import { keepPlace, type PlanScroller, placeIn } from './plan-place';

const REHYPE_PLUGINS = [rehypeBreakableWords];

interface Props {
  text: string;
  /** Where the plan lives: its relative links start there. */
  address: string;
  /** The key its scroll position is kept under. */
  place: string;
}

/** A plan's Markdown as a page that scrolls on its own. */
export const PlanMarkdown = forwardRef<PlanScroller, Props>(function PlanMarkdown(
  { text, address, place },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    scrollBy: (y) => box.current?.scrollBy?.(0, y),
  }));
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = placeIn(place);
  }, [place]);
  const page = useMemo(
    () => (
      <Markdown
        components={wideTables}
        rehypePlugins={REHYPE_PLUGINS}
        remarkPlugins={[[remarkPlanLinks, { base: address }]]}
      >
        {text}
      </Markdown>
    ),
    [text, address],
  );
  return (
    <div
      ref={box}
      className="bd-plan__scroll"
      onScroll={(event) => keepPlace(place, event.currentTarget.scrollTop)}
    >
      <article className="bd-plan__markdown markdown-body">{page}</article>
    </div>
  );
});
