import { describe, expect, it } from 'vitest';
import { focusTasks, type VaultTask } from '../focus-tasks';

const TODAY = 'Daily/2026-12-01.md';

function task(path: string, text: string, done = false, line = 1): VaultTask {
  return { path, text, done, line };
}

describe('focusTasks', () => {
  it("keeps today's open tasks and tasks tagged #focus, nothing else", () => {
    const tasks = [
      task('Projects/Shop kanban.md', 'Measure the counter'),
      task(TODAY, 'Reply to Sam'),
      task(TODAY, 'Book the release window', true),
      task('Pricing.md', 'Check VAT rounding with finance #focus'),
      task('Pricing.md', 'Read the #focused report'),
      task('Daily/2026-11-30.md', 'Yesterday’s leftover'),
    ];
    expect(focusTasks(tasks, TODAY).map((t) => t.text)).toEqual([
      'Reply to Sam',
      'Check VAT rounding with finance #focus',
    ]);
  });

  it('reads the tag in any case and skips templates', () => {
    const tasks = [
      task('Templates/Daily.md', 'Plan the day #focus'),
      task('Inbox.md', 'Call the printer shop #Focus'),
    ];
    expect(focusTasks(tasks, TODAY).map((t) => t.path)).toEqual(['Inbox.md']);
  });
});
