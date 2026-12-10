import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listeners = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>());
vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, handler: (event: { payload: unknown }) => void) => {
    listeners.set(name, handler);
    return Promise.resolve(() => {});
  },
}));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    minimize: vi.fn(),
    close: vi.fn(),
    maximize: vi.fn(),
    unmaximize: vi.fn(),
    isMaximized: vi.fn().mockResolvedValue(false),
  }),
}));

const saveSettings = vi.fn().mockResolvedValue(undefined);
const updateSettings = vi.fn();
const loadSettings = vi.fn().mockResolvedValue(undefined);

vi.mock('@/stores/settings-store', () => ({
  flushSettings: vi.fn(),
  useSettingsStore: Object.assign(
    (sel: any) =>
      sel({ settings: defaultMockSettings(), saveSettings, updateSettings, hasLoaded: true }),
    {
      getState: () => ({
        updateSettings,
        loadSettings,
        settings: defaultMockSettings(),
        saveSettings,
        hasLoaded: true,
      }),
    },
  ),
}));

// Each section component depends on its slice — provide enough shape
// so they all render without throwing.
function defaultMockSettings(): any {
  return {
    setupComplete: true,
    gitHub: {
      authMethod: 'ghCli',
      personalAccessToken: undefined,
      pollIntervalSeconds: 60,
      username: '',
    },
    repos: [],
    ui: {
      theme: 'system',
      globalHotkey: '',
      flyoutHotkey: '',
      editorCommand: 'code',
      runAtStartup: false,
      quickReviewHotkey: '',
      startMinimizedToTray: false,
      restoreLastSelection: true,
    },
    notifications: {
      toastOnNewPR: false,
      onlyMyPRs: false,
      playMergeSound: false,
      reviewNudgeEnabled: true,
      reviewNudgeIntervalMinutes: 60,
      reviewNudgeEscalation: false,
      deduplicationWindowSeconds: 60,
      channels: { sound: true },
    },
    claudeReview: { botUsername: '' },
    updates: { autoCheckEnabled: true, autoDownload: false },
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
      linkMatchBy: 'branch',
      showWorkItemStateOnPrCard: true,
      updatePrStatusWhenWiDone: false,
    },
    sql: { connections: [], readOnlyByDefault: true, confirmDestructiveWithoutWhere: true },
  };
}

import { flushSettings } from '@/stores/settings-store';
import { SettingsApp } from '../SettingsApp';

describe('SettingsApp', () => {
  beforeEach(() => {
    localStorage.clear();
    location.hash = '';
    saveSettings.mockClear();
    updateSettings.mockClear();
    vi.mocked(flushSettings).mockClear();
    listeners.clear();
  });

  it('starts a visit clean when the kept window is shown again', () => {
    render(<SettingsApp />);
    const search = screen.getByPlaceholderText('Search settings…');
    fireEvent.change(search, { target: { value: 'poll' } });
    expect(search).toHaveValue('poll');

    act(() => listeners.get('settings:shown')?.({ payload: null }));

    expect(screen.getByPlaceholderText('Search settings…')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Repositories' })).toBeInTheDocument();
  });

  it('saves pending edits when the window is closed, which only hides it', () => {
    render(<SettingsApp />);
    expect(flushSettings).not.toHaveBeenCalled();
    fireEvent.blur(window);
    expect(flushSettings).toHaveBeenCalledTimes(1);
  });

  it('renders rail with all four group headers', () => {
    render(<SettingsApp />);
    expect(screen.getByText('Data sources')).toBeInTheDocument();
    expect(screen.getByText('Application')).toBeInTheDocument();
    expect(screen.getByText('AI')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
  });

  it('switches active section when a rail button is clicked, persists to localStorage', () => {
    render(<SettingsApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
    expect(localStorage.getItem('settings.lastSection')).toBe('repos');
  });

  it.each([
    'Pick up prompt',
    'Guide instructions',
  ])('starts the next section at the top after editing %s in Agents', (label) => {
    render(<SettingsApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
    const agents = screen.getByRole('main');
    agents.scrollTop = 900;
    fireEvent.change(screen.getByRole('textbox', { name: label }), {
      target: { value: 'Include a concise summary.' },
    });
    expect(updateSettings).toHaveBeenCalled();
    expect(agents.scrollTop).toBe(900);

    fireEvent.click(screen.getByRole('button', { name: 'Repositories' }));
    expect(screen.getByRole('main').scrollTop).toBe(0);
  });

  it('honors location.hash on mount', () => {
    location.hash = '#section=ado';
    render(<SettingsApp />);
    const adoBtn = screen.getByRole('button', { name: 'Azure DevOps' });
    expect(adoBtn.className).toMatch(/font-semibold/);
  });

  it('shows breadcrumb of active section in title bar meta slot', () => {
    render(<SettingsApp />);
    expect(screen.getAllByText('Settings').length).toBeGreaterThan(0);
    // Default active is github — breadcrumb and rail button both show "GitHub"
    expect(screen.getAllByText('GitHub').length).toBeGreaterThan(0);
  });

  it('clicking a search result switches section', async () => {
    render(<SettingsApp />);
    const search = screen.getByPlaceholderText('Search settings…');
    fireEvent.change(search, { target: { value: 'poll' } });
    const results = screen.getAllByText('Poll interval');
    expect(results.length).toBeGreaterThan(0);
    fireEvent.click(results[0]!.closest('button')!);
    expect(localStorage.getItem('settings.lastSection')).toBe('github');
  });

  it('search result for ADO field switches to ADO section', () => {
    render(<SettingsApp />);
    const search = screen.getByPlaceholderText('Search settings…');
    fireEvent.change(search, { target: { value: 'match by' } });
    const matchByBtn = screen.getByText('Match by').closest('button')!;
    fireEvent.click(matchByBtn);
    expect(localStorage.getItem('settings.lastSection')).toBe('ado');
  });
});
