import { useEffect, useRef } from 'react';
import { useQuickReviewStore } from '@/stores/quick-review-store';

/**
 * Keys Quick Review listens for (docs/plans/ui-overhaul-workbench.md, section 7
 * and phase 4). Letters are matched case-insensitively.
 *
 * - On the card: `ArrowRight` approve (when enabled), `ArrowLeft` review
 *   later, `Enter` review files, `Escape` close, `a` approve and `w` write
 *   a review.
 * - In the file walk: `v` mark reviewed and next, `n` / `p` change files,
 *   `j` / `k` scroll vertically, `h` / `l` scroll horizontally, `w` wraps
 *   lines, `e` switches a Markdown, HTML or SVG file between its rendered
 *   page and its diff, `f` between the diff and the full file, `d` opens the
 *   description, `]` folds the context panel, `1`–`4` pick its tab, `5` the
 *   plan of a PR that links to one, `s` switches between changes since the
 *   last review and all files, `r` request changes, `c` comment, `t` / `Shift+T`
 *   the next / previous open review thread, `Escape` back to the card. Once
 *   every file is reviewed: `Enter` / `a` approve. `/` or `Ctrl+F` searches
 *   the files, `Ctrl+F` also from a text field.
 * - Anywhere: `i` opens the first proof image or recording, `z` takes back
 *   an approval while its Undo toast is up.
 */
export type QuickReviewKey =
  | 'ArrowRight'
  | 'ArrowLeft'
  | 'Enter'
  | 'Escape'
  | 'v'
  | 'n'
  | 'p'
  | 'j'
  | 'k'
  | 'h'
  | 'l'
  | 'a'
  | 'w'
  | 'e'
  | 'f'
  | 'i'
  | 'd'
  | ']'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | 's'
  | 'r'
  | 'c'
  | 'o'
  | 't'
  | 'T'
  | '/'
  | 'Mod+F'
  | 'z';

export type QuickReviewKeymap = Partial<Record<QuickReviewKey, () => void>>;

/** Enter on these is theirs (a button press), not a Quick Review shortcut. */
const ACTIVATABLE = 'button,a[href],summary,[role="button"],[role="link"],[role="tab"]';
const TYPING = 'input,textarea,select,[contenteditable="true"]';

function isFind(event: KeyboardEvent): boolean {
  const mod = event.ctrlKey || event.metaKey;
  return mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
}

/**
 * The one keyboard listener of the Quick Review overlay. The caller passes the
 * keymap of the state it is in (card, walk, composer, summary); `undefined`
 * turns the listener off. Nothing but `Mod+F` fires while typing or with Ctrl /
 * Cmd / Alt held, and nothing while a review is being submitted, or when another handler already
 * took the key.
 */
export function useQuickReviewKeyboard(keymap?: QuickReviewKeymap) {
  const keymapRef = useRef(keymap);
  keymapRef.current = keymap;
  const enabled = keymap !== undefined;

  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const map = keymapRef.current;
      if (!map) return;
      if (event.defaultPrevented) return;
      const find = isFind(event);
      if (!find && (event.ctrlKey || event.metaKey || event.altKey)) return;
      const state = useQuickReviewStore.getState().state;
      if (state === 'idle' || state === 'submitting') return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('[data-detail-dialog]')) return;
      if (!find && target instanceof HTMLElement && target.closest(TYPING)) return;
      // Letters ignore Shift, unless the keymap gives the capital its own action (`T`).
      const typed = event.key as QuickReviewKey;
      const key = (
        find
          ? 'Mod+F'
          : event.key.length === 1 && !(event.shiftKey && map[typed])
            ? event.key.toLowerCase()
            : event.key
      ) as QuickReviewKey;
      if (key === 'Enter' && target instanceof HTMLElement && target.closest(ACTIVATABLE)) return;
      const action = map[key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
