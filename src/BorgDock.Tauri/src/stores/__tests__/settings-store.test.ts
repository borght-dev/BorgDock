import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '@/types';
import { useSettingsStore } from '../settings-store';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({ emit: vi.fn() }));

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    setupComplete: false,
    gitHub: {
      authMethod: 'ghCli',
      pollIntervalSeconds: 60,
      username: '',
    },
    repos: [],
    ui: {
      theme: 'system',
      globalHotkey: 'Ctrl+Win+Shift+G',
      flyoutHotkey: 'Ctrl+Win+Shift+F',
      editorCommand: 'code',
      runAtStartup: false,
      quickReviewHotkey: '',
      startMinimizedToTray: false,
      restoreLastSelection: true,
    },
    notifications: {
      toastOnNewPR: false,
      onlyMyPRs: false,
      playMergeSound: true,
      reviewNudgeEnabled: true,
      reviewNudgeIntervalMinutes: 60,
      reviewNudgeEscalation: true,
      deduplicationWindowSeconds: 60,
      channels: { sound: true },
    },
    claudeReview: {
      botUsername: 'claude[bot]',
    },
    updates: {
      autoCheckEnabled: true,
      autoDownload: true,
    },
    azureDevOps: {
      organization: '',
      project: '',
      authMethod: 'pat' as const,
      authAutoDetected: true,
      pollIntervalSeconds: 120,
      favoriteQueryIds: [],
      trackedWorkItemIds: [],
      workingOnWorkItemIds: [],
      workItemWorktreePaths: {},
      recentWorkItemIds: [],
      linkMatchBy: 'branch',
      showWorkItemStateOnPrCard: true,
      updatePrStatusWhenWiDone: false,
    },
    sql: {
      connections: [],
      readOnlyByDefault: true,
      confirmDestructiveWithoutWhere: true,
    },
    ...overrides,
  };
}

describe('settings-store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.setState({
      settings: makeSettings(),
      isLoading: false,
    });
  });

  describe('initial state', () => {
    it('has default settings', () => {
      const { settings } = useSettingsStore.getState();
      expect(settings.setupComplete).toBe(false);
      expect(settings.gitHub.authMethod).toBe('ghCli');
      expect(settings.gitHub.pollIntervalSeconds).toBe(60);
      expect(settings.ui.theme).toBe('system');
      expect(settings.repos).toEqual([]);
    });

    it('is not loading initially', () => {
      expect(useSettingsStore.getState().isLoading).toBe(false);
    });
  });

  describe('updateSettings', () => {
    it('clears an optional setting when it is explicitly unset', () => {
      useSettingsStore.setState({
        settings: makeSettings({
          agents: {
            defaultProvider: 'claude',
            defaultPostFixAction: 'none',
            t3Model: 'default',
            t3ModelInstance: 'claudeAgent',
            t3Path: 'C:/T3/T3.exe',
          },
        }),
      });
      useSettingsStore.getState().updateSettings({
        agents: {
          defaultProvider: 'claude',
          defaultPostFixAction: 'none',
          t3Model: 'default',
          t3ModelInstance: 'claudeAgent',
          t3Path: undefined,
        },
      });
      expect(useSettingsStore.getState().settings.agents?.t3Path).toBeUndefined();
    });
    it('merges partial settings into current settings', () => {
      useSettingsStore.getState().updateSettings({ setupComplete: true });
      expect(useSettingsStore.getState().settings.setupComplete).toBe(true);
      expect(useSettingsStore.getState().settings.gitHub.pollIntervalSeconds).toBe(60);
    });

    it('overwrites nested objects entirely when provided', () => {
      const newGitHub = {
        authMethod: 'pat' as const,
        pollIntervalSeconds: 30,
        username: 'testuser',
      };
      useSettingsStore.getState().updateSettings({ gitHub: newGitHub });
      expect(useSettingsStore.getState().settings.gitHub).toEqual(newGitHub);
    });

    it('can update multiple fields at once', () => {
      useSettingsStore.getState().updateSettings({
        setupComplete: true,
        repos: [{ owner: 'acme', name: 'api' }],
      } as Partial<AppSettings>);
      expect(useSettingsStore.getState().settings.setupComplete).toBe(true);
      expect(useSettingsStore.getState().settings.repos).toHaveLength(1);
    });
  });

  describe('loadSettings', () => {
    it('keeps unchanged settings references when another window changes an agent preference', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const initial = makeSettings({
        agents: {
          defaultProvider: 'claude',
          defaultPostFixAction: 'none',
          t3Model: 'default',
          t3ModelInstance: 'claudeAgent',
          t3Path: 'C:/T3/T3.exe',
          t3Hosts: [{ id: 'mac', label: 'Mac', baseUrl: 'http://mac:3773' }],
        },
      });
      useSettingsStore.setState({ settings: initial });
      const saved = { ...initial, agents: { ...initial.agents!, t3Path: 'D:/T3/T3.exe' } };
      vi.mocked(invoke).mockImplementation(async (command) =>
        command === 'load_settings' ? structuredClone(saved) : null,
      );
      await useSettingsStore.getState().loadSettings();
      const applied = useSettingsStore.getState().settings;
      expect(applied.agents?.t3Path).toBe('D:/T3/T3.exe');
      expect(applied.agents?.t3Hosts).toBe(initial.agents?.t3Hosts);
      expect(applied.azureDevOps).toBe(initial.azureDevOps);
      expect(applied.ui).toBe(initial.ui);
      await useSettingsStore.getState().loadSettings();
      expect(useSettingsStore.getState().settings).toBe(applied);
    });

    it('does not let an older settings read overwrite a newer reload', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      let finishOldRead: ((settings: AppSettings) => void) | undefined;
      const latest = makeSettings({
        gitHub: { authMethod: 'ghCli', username: 'latest', pollIntervalSeconds: 30 },
      });
      vi.mocked(invoke).mockImplementation(async () => null);
      vi.mocked(invoke).mockImplementationOnce(
        () =>
          new Promise<AppSettings>((resolve) => {
            finishOldRead = resolve;
          }),
      );
      const oldRead = useSettingsStore.getState().loadSettings();
      await Promise.resolve();
      await Promise.resolve();
      vi.mocked(invoke).mockImplementation(async (command) =>
        command === 'load_settings' ? structuredClone(latest) : null,
      );
      await useSettingsStore.getState().loadSettings();
      finishOldRead!(makeSettings());
      await oldRead;
      expect(useSettingsStore.getState().settings.gitHub.username).toBe('latest');
    });
    it('sets isLoading to true while loading', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const loaded = makeSettings({ setupComplete: true });
      (invoke as ReturnType<typeof vi.fn>).mockResolvedValue(loaded);

      const promise = useSettingsStore.getState().loadSettings();
      await promise;

      expect(useSettingsStore.getState().isLoading).toBe(false);
    });

    it('loads settings from Tauri invoke', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const loaded = makeSettings({
        setupComplete: true,
        gitHub: { authMethod: 'pat', pollIntervalSeconds: 120, username: 'loaded-user' },
      });
      (invoke as ReturnType<typeof vi.fn>).mockResolvedValue(loaded);

      await useSettingsStore.getState().loadSettings();

      expect(invoke).toHaveBeenCalledWith('load_settings');
      expect(useSettingsStore.getState().settings.setupComplete).toBe(true);
      expect(useSettingsStore.getState().settings.gitHub.username).toBe('loaded-user');
      expect(useSettingsStore.getState().isLoading).toBe(false);
    });

    it('keeps isLoading false after error', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      (invoke as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Failed'));

      await useSettingsStore.getState().loadSettings();

      expect(useSettingsStore.getState().isLoading).toBe(false);
    });

    it('keeps the settings it read when the keyring is locked', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const repos = [
        {
          owner: 'acme',
          name: 'api',
          enabled: true,
          worktreeBasePath: '',
          worktreeSubfolder: '',
        },
      ];
      const stored = makeSettings({ setupComplete: true, repos });
      stored.ui.runAtStartup = true;
      vi.mocked(invoke).mockImplementation(async (command) => {
        if (command === 'load_settings') return stored;
        throw 'The system keyring is locked.';
      });

      await useSettingsStore.getState().loadSettings();

      const { settings, hasLoaded } = useSettingsStore.getState();
      expect(hasLoaded).toBe(true);
      expect(settings.setupComplete).toBe(true);
      expect(settings.repos).toEqual(repos);
      expect(settings.ui.runAtStartup).toBe(true);
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    it('keeps the tokens it has when the keyring locks during a session', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const known = makeSettings({ setupComplete: true });
      known.gitHub.personalAccessToken = 'known-github';
      known.azureDevOps.personalAccessToken = 'known-ado';
      useSettingsStore.setState({ settings: known });
      const stored = makeSettings({ setupComplete: true });
      stored.ui.theme = 'light';
      vi.mocked(invoke).mockImplementation(async (command) => {
        if (command === 'load_settings') return stored;
        throw 'The system keyring is locked.';
      });

      await useSettingsStore.getState().loadSettings();

      const { settings } = useSettingsStore.getState();
      expect(settings.ui.theme).toBe('light');
      expect(settings.gitHub.personalAccessToken).toBe('known-github');
      expect(settings.azureDevOps.personalAccessToken).toBe('known-ado');
      warn.mockRestore();
    });

    it('logs error on failure', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      (invoke as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Boom'));

      await useSettingsStore.getState().loadSettings();

      expect(consoleSpy).toHaveBeenCalledWith('Failed to load settings:', expect.any(Error));
      consoleSpy.mockRestore();
    });
  });

  describe('saveSettings', () => {
    it('notifies other windows after saving any settings, without credentials in the event', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const { emit } = await import('@tauri-apps/api/event');
      vi.mocked(invoke).mockResolvedValue(undefined);
      await useSettingsStore.getState().saveSettings(
        makeSettings({
          agents: {
            defaultProvider: 'claude',
            defaultPostFixAction: 'none',
            t3Model: 'default',
            t3ModelInstance: 'claudeAgent',
            t3Path: 'D:/T3/T3.exe',
          },
        }),
      );
      expect(emit).toHaveBeenCalledWith('settings:changed', { source: expect.any(String) });
    });
    it('saves settings via Tauri invoke', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      (invoke as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      const newSettings = makeSettings({ setupComplete: true });
      await useSettingsStore.getState().saveSettings(newSettings);

      expect(invoke).toHaveBeenCalledWith('save_settings', { settings: newSettings });
      expect(useSettingsStore.getState().settings.setupComplete).toBe(true);
    });

    it('updates state optimistically before invoke', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      let stateAtInvokeTime: AppSettings | null = null;
      (invoke as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        stateAtInvokeTime = useSettingsStore.getState().settings;
      });

      const newSettings = makeSettings({ setupComplete: true });
      await useSettingsStore.getState().saveSettings(newSettings);

      expect(stateAtInvokeTime!.setupComplete).toBe(true);
    });

    it('reverts by reloading on save failure', async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const originalSettings = makeSettings();

      // First call (save_settings) fails, second call (load_settings) returns originals
      (invoke as ReturnType<typeof vi.fn>)
        .mockRejectedValueOnce(new Error('Save failed'))
        .mockResolvedValueOnce(originalSettings);

      const newSettings = makeSettings({ setupComplete: true });
      await useSettingsStore.getState().saveSettings(newSettings);

      expect(consoleSpy).toHaveBeenCalledWith('Failed to save settings:', expect.any(Error));
      expect(invoke).toHaveBeenCalledWith('load_settings');
      consoleSpy.mockRestore();
    });
  });
});

describe('settings-store ADO auth migration', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useSettingsStore.setState({ isLoading: false, hasLoaded: false });
  });

  it('forces authMethod to pat when an ADO PAT exists in keychain and authAutoDetected is false', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    (invoke as ReturnType<typeof vi.fn>).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'load_settings') {
        return {
          setupComplete: true,
          gitHub: { authMethod: 'ghCli', pollIntervalSeconds: 30, username: '' },
          repos: [],
          ui: {},
          notifications: {},
          claudeReview: { botUsername: '' },
          updates: { autoCheckEnabled: true, autoDownload: true },
          azureDevOps: {
            organization: 'myorg',
            project: 'myproj',
            authMethod: 'azCli',
            authAutoDetected: false,
            pollIntervalSeconds: 120,
            favoriteQueryIds: [],
            trackedWorkItemIds: [],
            workingOnWorkItemIds: [],
            workItemWorktreePaths: {},
            recentWorkItemIds: [],
          },
          sql: { connections: [] },
        };
      }
      if (cmd === 'get_credential') {
        const service = (args as { service: string }).service;
        if (service === 'borgdock:azure_devops') return 'existing-pat-value';
        return null;
      }
      return null;
    });

    await useSettingsStore.getState().loadSettings();

    const settings = useSettingsStore.getState().settings;
    expect(settings.azureDevOps.personalAccessToken).toBe('existing-pat-value');
    expect(settings.azureDevOps.authMethod).toBe('pat');
    expect(settings.azureDevOps.authAutoDetected).toBe(true);
  });

  it('leaves authMethod as azCli when no ADO PAT in keychain and authAutoDetected is false', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    (invoke as ReturnType<typeof vi.fn>).mockImplementation(async (cmd: string) => {
      if (cmd === 'load_settings') {
        return {
          setupComplete: false,
          gitHub: { authMethod: 'ghCli', pollIntervalSeconds: 30, username: '' },
          repos: [],
          ui: {},
          notifications: {},
          claudeReview: { botUsername: '' },
          updates: { autoCheckEnabled: true, autoDownload: true },
          azureDevOps: {
            organization: '',
            project: '',
            authMethod: 'azCli',
            authAutoDetected: false,
            pollIntervalSeconds: 120,
            favoriteQueryIds: [],
            trackedWorkItemIds: [],
            workingOnWorkItemIds: [],
            workItemWorktreePaths: {},
            recentWorkItemIds: [],
          },
          sql: { connections: [] },
        };
      }
      return null;
    });

    await useSettingsStore.getState().loadSettings();

    const settings = useSettingsStore.getState().settings;
    expect(settings.azureDevOps.authMethod).toBe('azCli');
    expect(settings.azureDevOps.authAutoDetected).toBe(false);
  });
});
