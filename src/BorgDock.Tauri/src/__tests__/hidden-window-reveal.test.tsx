import { cleanup, render, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn((_command: string) => Promise.resolve(undefined)));
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<typeof import('@tauri-apps/api/core')>()),
  invoke,
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
  emit: vi.fn(() => Promise.resolve()),
}));
// The list crashes on the empty answers above, and the window reveals without it.
vi.mock('@/components/activity/ActivitySection', () => ({ ActivitySection: () => null }));

import { ActivityHistoryApp } from '@/components/activity/ActivityHistoryApp';
import { SettingsApp } from '@/components/settings/SettingsApp';
import { WhatsNewApp } from '@/components/whats-new/WhatsNewApp';
import { WorkItemDetailApp } from '@/components/work-items/WorkItemDetailApp';
import { useSettingsStore } from '@/stores/settings-store';

const WINDOWS: Array<[string, ComponentType]> = [
  ['Settings', SettingsApp],
  ["What's new", WhatsNewApp],
  ['History', ActivityHistoryApp],
  ['Work item', WorkItemDetailApp],
];

/**
 * These windows are built invisible and show themselves with `window_ready`.
 * WebKitGTK draws no frames for a window that is not on screen, so one that
 * waits for a frame first stays invisible until something else shows it.
 */
describe('a window built invisible', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each(WINDOWS)('%s asks to be shown without an animation frame', async (_name, App) => {
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    useSettingsStore.setState({ hasLoaded: true });
    invoke.mockClear();
    render(<App />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('window_ready'));
  });
});
