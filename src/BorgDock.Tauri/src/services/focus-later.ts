import { flushSync } from 'react-dom';
import { showToast } from '@/stores/toast-store';
import { useUiStore } from '@/stores/ui-store';
import type { PullRequestWithChecks } from '@/types';
import { flip } from '@/utils/motion';
import { focusKey, startOfTomorrow } from './focus-bucket';

/** The Focus list's rows, for the FLIP when a snooze moves one between tabs. */
const LIST_SELECTOR = '.bd-focus-list';
const ROW_SELECTOR = '[data-key]';

/** Applies a snooze change, FLIPping the Focus list when it is on screen. */
function moveRow(key: string, leavesTab: 'you' | 'wait', change: () => void) {
  const list = document.querySelector<HTMLElement>(LIST_SELECTOR);
  const leaving = useUiStore.getState().focusFilter === leavesTab ? [key] : [];
  void flip(list, () => flushSync(change), ROW_SELECTOR, { leaving });
}

/** Snoozed with Later and not run out yet, read from the store. */
export function isSnoozedNow(pr: PullRequestWithChecks, now = Date.now()): boolean {
  const until = useUiStore.getState().focusSnoozes[focusKey(pr)];
  return until !== undefined && until > now;
}

/** Bring a snoozed PR back to Needs you. */
export function bringBack(pr: PullRequestWithChecks): void {
  const key = focusKey(pr);
  moveRow(key, 'wait', () => useUiStore.getState().unsnoozeFocusPr(key));
}

/**
 * Later: a PR that needs you waits until tomorrow (it moves to Waiting on
 * others), with an Undo toast.
 */
export function snoozeUntilTomorrow(pr: PullRequestWithChecks): void {
  const key = focusKey(pr);
  const until = startOfTomorrow(Date.now());
  moveRow(key, 'you', () => useUiStore.getState().snoozeFocusPr(key, until));
  showToast({
    message: `#${pr.pullRequest.number} snoozed until tomorrow`,
    actionLabel: 'Undo',
    onAction: () => bringBack(pr),
  });
}
