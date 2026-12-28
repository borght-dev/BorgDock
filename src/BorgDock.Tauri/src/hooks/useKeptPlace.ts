import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Set on the diff's own lines, which are there with and without the file around them. */
const PLACE = '[data-place]';

/** What scrolls `element` now. A short diff has nothing to scroll until its file comes in. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight)
      return node;
  }
  return null;
}

interface Place {
  at: string;
  top: number;
}

/** The first of the diff's own lines on screen, or else the last one above it. */
function placeIn(section: HTMLElement | null): Place | null {
  if (!section) return null;
  const lines = [...section.querySelectorAll<HTMLElement>(PLACE)];
  const edge = scrollerOf(section)?.getBoundingClientRect().top ?? 0;
  const line = lines.find((l) => l.getBoundingClientRect().bottom > edge) ?? lines.at(-1);
  return line?.dataset.place
    ? { at: line.dataset.place, top: line.getBoundingClientRect().top }
    : null;
}

/**
 * `next`, applied a moment later so the line being read stays where it is on
 * screen while lines appear or go above it.
 */
export function useKeptPlace<T>(section: RefObject<HTMLElement | null>, next: T): T {
  const [applied, setApplied] = useState(next);
  const place = useRef<Place | null>(null);

  useEffect(() => {
    if (Object.is(next, applied)) return;
    place.current = placeIn(section.current);
    setApplied(next);
  }, [next, applied, section]);

  useLayoutEffect(() => {
    void applied;
    const kept = place.current;
    place.current = null;
    if (!kept || !section.current) return;
    const line = section.current.querySelector<HTMLElement>(`[data-place="${kept.at}"]`);
    const scroller = scrollerOf(section.current);
    if (line && scroller) scroller.scrollTop += line.getBoundingClientRect().top - kept.top;
  }, [applied, section]);

  return applied;
}
