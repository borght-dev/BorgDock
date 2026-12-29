import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sent } = vi.hoisted(() => ({ sent: vi.fn(async (_line: string) => {}) }));
vi.mock('@tauri-apps/plugin-log', () => ({
  debug: vi.fn(async () => {}),
  info: vi.fn(async () => {}),
  warn: vi.fn(async () => {}),
  error: sent,
}));

import { startWindowLog } from '../logger';

const lines = () => sent.mock.calls.map(([line]) => line);

describe('startWindowLog', () => {
  // Once: the listeners stay for the life of the window.
  startWindowLog('settings');

  beforeEach(() => {
    sent.mockClear();
  });

  it('sends an uncaught error to the log with where it happened', () => {
    window.dispatchEvent(
      new ErrorEvent('error', { error: new Error('no such repo'), filename: 'a.js', lineno: 7 }),
    );
    expect(lines()).toEqual([expect.stringContaining('[settings-boot] window error')]);
    expect(lines()[0]).toContain('no such repo');
    expect(lines()[0]).toContain('lineno=7');
  });

  it('sends a rejected promise nobody handled', () => {
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: new Error('offline') }),
    );
    expect(lines()).toEqual([expect.stringContaining('unhandled promise rejection')]);
    expect(lines()[0]).toContain('offline');
  });

  it('sends what goes to console.error', () => {
    console.error('from a library');
    expect(lines()).toEqual(['[console] from a library']);
  });

  it("leaves out the browser's resize notes, which are not errors", () => {
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'ResizeObserver loop completed with undelivered notifications.',
      }),
    );
    expect(lines()).toEqual([]);
  });
});
