import { createContext } from 'react';

/** A search over the diff on screen: every match is marked. */
export interface DiffSearch {
  pattern: RegExp;
  /** `lineKey` of the line the search is on, when it is in this diff. */
  current: string | null;
  /** Called with the current line's match once it is drawn. */
  reveal: (match: HTMLElement) => void;
}

/** Without a provider a diff marks nothing. */
export const DiffSearchContext = createContext<DiffSearch | null>(null);
