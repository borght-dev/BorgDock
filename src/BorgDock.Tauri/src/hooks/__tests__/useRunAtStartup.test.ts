import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '@/types';

const mockEnable = vi.fn();
const mockDisable = vi.fn();
const mockIsEnabled = vi.fn();
const mockInfo = vi.fn();
const mockError = vi.fn();

vi.mock('@tauri-apps/plugin-autostart', () => ({
  enable: (...args: unknown[]) => mockEnable(...args),
  disable: (...args: unknown[]) => mockDisable(...args),
  isEnabled: (...args: unknown[]) => mockIsEnabled(...args),
}));

vi.mock('@tauri-apps/plugin-log', () => ({
  info: (...args: unknown[]) => mockInfo(...args),
  error: (...args: unknown[]) => mockError(...args),
}));

const mockUseLauncher = vi.fn();
vi.mock('@/generated/commands', () => ({
  commands: { autostartUseLauncher: () => mockUseLauncher() },
}));

import { useRunAtStartup } from '../useRunAtStartup';

function makeSettings(runAtStartup: boolean): AppSettings {
  return {
    setupComplete: true,
    gitHub: { authMethod: 'ghCli', pollIntervalSeconds: 60, username: '' },
    repos: [],
    ui: {
      theme: 'system',
      globalHotkey: '',
      flyoutHotkey: '',
      editorCommand: 'code',
      runAtStartup,
      quickReviewHotkey: '',
      startMinimizedToTray: false,
      restoreLastSelection: true,
    },
    notifications: {
      toastOnNewPR: true,
      onlyMyPRs: false,
      playMergeSound: true,
      reviewNudgeEnabled: false,
      reviewNudgeIntervalMinutes: 30,
      reviewNudgeEscalation: false,
      deduplicationWindowSeconds: 60,
      channels: { sound: true },
    },
    claudeReview: { botUsername: '' },
    updates: { autoCheckEnabled: true, autoDownload: false },
    azureDevOps: {
      organization: '',
      project: '',
      authMethod: 'pat' as const,
      authAutoDetected: true,
      pollIntervalSeconds: 60,
      favoriteQueryIds: [],
      trackedWorkItemIds: [],
      workingOnWorkItemIds: [],
      workItemWorktreePaths: {},
      recentWorkItemIds: [],
      linkMatchBy: 'branch',
      showWorkItemStateOnPrCard: true,
      updatePrStatusWhenWiDone: false,
    },
    sql: { connections: [], readOnlyByDefault: true, confirmDestructiveWithoutWhere: true },
  };
}

describe('useRunAtStartup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLauncher.mockResolvedValue({ status: 'ok', data: null });
  });

  it('points the login entry at the launcher, after enabling and at every later start', async () => {
    mockIsEnabled.mockResolvedValue(false);
    const { unmount } = renderHook(() => useRunAtStartup(makeSettings(true), true));
    await vi.waitFor(() => expect(mockUseLauncher).toHaveBeenCalledTimes(1));
    expect(mockEnable.mock.invocationCallOrder[0]).toBeLessThan(
      mockUseLauncher.mock.invocationCallOrder[0]!,
    );
    unmount();

    mockIsEnabled.mockResolvedValue(true);
    renderHook(() => useRunAtStartup(makeSettings(true), true));
    await vi.waitFor(() => expect(mockUseLauncher).toHaveBeenCalledTimes(2));
  });

  it('leaves the launcher alone when BorgDock does not start at login', async () => {
    mockIsEnabled.mockResolvedValue(true);
    renderHook(() => useRunAtStartup(makeSettings(false), true));
    await vi.waitFor(() => expect(mockDisable).toHaveBeenCalled());
    expect(mockUseLauncher).not.toHaveBeenCalled();
  });

  it('enables autostart when setting is true and currently disabled', async () => {
    mockIsEnabled.mockResolvedValue(false);
    mockEnable.mockResolvedValue(undefined);

    renderHook(() => useRunAtStartup(makeSettings(true), true));

    // Wait for the async effect
    await vi.waitFor(() => {
      expect(mockEnable).toHaveBeenCalled();
    });
    expect(mockDisable).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith('[autostart] enabled successfully');
  });

  it('disables autostart when setting is false and currently enabled', async () => {
    mockIsEnabled.mockResolvedValue(true);
    mockDisable.mockResolvedValue(undefined);

    renderHook(() => useRunAtStartup(makeSettings(false), true));

    await vi.waitFor(() => {
      expect(mockDisable).toHaveBeenCalled();
    });
    expect(mockEnable).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith('[autostart] disabled successfully');
  });

  it('does nothing when setting matches current state (both true)', async () => {
    mockIsEnabled.mockResolvedValue(true);

    renderHook(() => useRunAtStartup(makeSettings(true), true));

    await vi.waitFor(() => {
      expect(mockIsEnabled).toHaveBeenCalled();
    });
    expect(mockEnable).not.toHaveBeenCalled();
    expect(mockDisable).not.toHaveBeenCalled();
  });

  it('does nothing when setting matches current state (both false)', async () => {
    mockIsEnabled.mockResolvedValue(false);

    renderHook(() => useRunAtStartup(makeSettings(false), true));

    await vi.waitFor(() => {
      expect(mockIsEnabled).toHaveBeenCalled();
    });
    expect(mockEnable).not.toHaveBeenCalled();
    expect(mockDisable).not.toHaveBeenCalled();
  });

  it('leaves autostart alone while the store still holds the defaults', async () => {
    mockIsEnabled.mockResolvedValue(true);

    const { rerender } = renderHook(({ on, loaded }) => useRunAtStartup(makeSettings(on), loaded), {
      initialProps: { on: false, loaded: false },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockIsEnabled).not.toHaveBeenCalled();

    rerender({ on: true, loaded: true });
    await vi.waitFor(() => expect(mockIsEnabled).toHaveBeenCalledTimes(1));
    expect(mockDisable).not.toHaveBeenCalled();
  });

  it('logs the current state on check', async () => {
    mockIsEnabled.mockResolvedValue(false);

    renderHook(() => useRunAtStartup(makeSettings(false), true));

    await vi.waitFor(() => {
      expect(mockInfo).toHaveBeenCalledWith('[autostart] setting=false, registry=false');
    });
  });

  it('handles errors gracefully', async () => {
    mockIsEnabled.mockRejectedValue(new Error('plugin not available'));

    renderHook(() => useRunAtStartup(makeSettings(true), true));

    await vi.waitFor(() => {
      expect(mockError).toHaveBeenCalledWith(expect.stringContaining('[autostart] failed to sync'));
    });
  });

  it('re-runs when runAtStartup setting changes', async () => {
    mockIsEnabled.mockResolvedValue(false);
    mockEnable.mockResolvedValue(undefined);

    const { rerender } = renderHook(({ settings }) => useRunAtStartup(settings, true), {
      initialProps: { settings: makeSettings(false) },
    });

    await vi.waitFor(() => {
      expect(mockIsEnabled).toHaveBeenCalledTimes(1);
    });

    rerender({ settings: makeSettings(true) });

    await vi.waitFor(() => {
      expect(mockEnable).toHaveBeenCalled();
    });
  });
});
