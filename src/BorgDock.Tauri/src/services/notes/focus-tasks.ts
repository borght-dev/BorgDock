import type { Task } from './parse';
import { scanLine } from './parse';
import { isTemplatePath } from './paths';

/** The tag that brings a task from any note onto Focus. */
export const FOCUS_TAG = 'focus';

/** An open task from the vault, with the note it sits in. */
export type VaultTask = Task & { path: string };

function taggedFocus(text: string): boolean {
  return scanLine(text).some((token) => token.kind === 'tag' && token.tag === FOCUS_TAG);
}

/**
 * The tasks Focus shows: open ones in today's note, and open ones tagged
 * `#focus` anywhere else. Every other task (a project board, a backlog note)
 * stays in Notes → Tasks. Today's tasks come first, each group in note order.
 */
export function focusTasks(tasks: readonly VaultTask[], todayPath: string): VaultTask[] {
  const open = tasks.filter((task) => !task.done && !isTemplatePath(task.path));
  const today = open.filter((task) => task.path === todayPath);
  const tagged = open.filter((task) => task.path !== todayPath && taggedFocus(task.text));
  return [...today, ...tagged];
}
