import { listen } from '@tauri-apps/api/event';
import { useEffect, useMemo, useRef, useState } from 'react';
import { WindowTitleBar } from '@/components/shared/WindowTitleBar';
import { useSettingsSync } from '@/hooks/useSettingsSync';
import { ciFailureSettings } from '@/services/ci-failures/settings';
import { flushSettings, useSettingsStore } from '@/stores/settings-store';
import { applyTheme } from '@/utils/theme';
import { revealWindow } from '@/utils/window-reveal';
import { AdoSection } from './AdoSection';
import { AgentSection } from './AgentSection';
import { AiAccountsSection } from './AiAccountsSection';
import { AppearanceSection } from './AppearanceSection';
// Existing section components — bodies are rewritten in later tasks.
import { CiFailuresCard } from './CiFailuresCard';
import { CommentAuthorsCard } from './CommentAuthorsCard';
import { GitHubSection } from './GitHubSection';
import { MaintenanceSection } from './MaintenanceSection';
import { NotesSettingsSection } from './NotesSettingsSection';
import { NotificationSection } from './NotificationSection';
import { RailSearchInput } from './RailSearchInput';
import { RailSearchResults } from './RailSearchResults';
import { RailSectionList } from './RailSectionList';
import { RepoSection } from './RepoSection';
import { SqlSection } from './SqlSection';
import { SETTINGS_SECTIONS, type SettingsSectionId } from './sections-catalog';
import { UpdateSection } from './UpdateSection';
import { PulseProvider } from './useFieldPulse';

const STORAGE_KEY = 'settings.lastSection';

function readInitialSection(): SettingsSectionId {
  const fromHash = location.hash.match(/section=([\w-]+)/)?.[1];
  if (fromHash && SETTINGS_SECTIONS.some((s) => s.id === fromHash)) {
    return fromHash as SettingsSectionId;
  }
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && SETTINGS_SECTIONS.some((s) => s.id === saved)) {
    return saved as SettingsSectionId;
  }
  return 'github';
}

export function SettingsApp() {
  useSettingsSync();
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.updateSettings);
  const hasLoaded = useSettingsStore((s) => s.hasLoaded);
  const [active, setActive] = useState<SettingsSectionId>(readInitialSection);
  const [search, setSearch] = useState('');
  const [pulseAnchor, setPulseAnchor] = useState<string | null>(null);

  // Each Tauri window has its own JS context + Zustand store. Hydrate from
  // disk on first mount so we don't render defaults over the user's actual
  // configuration. Idempotent — bails if already loaded.
  useEffect(() => {
    if (!hasLoaded) {
      void useSettingsStore.getState().loadSettings();
    }
  }, [hasLoaded]);

  // Preview theme and reduced motion as they are edited here, before the
  // debounced save broadcasts them to every window. The saved values are
  // applied by startWindowTheme (settings-main.tsx), so only an edit after
  // the first load goes through here. applyTheme records the preview as the
  // window's current theme, so an OS switch during the save keeps it.
  const uiTheme = settings.ui.theme;
  const uiReduceMotion = settings.ui.reduceMotion;
  const loadedThemeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasLoaded) return;
    const key = `${uiTheme}|${uiReduceMotion ?? false}`;
    if (loadedThemeRef.current === null) {
      loadedThemeRef.current = key;
      return;
    }
    if (loadedThemeRef.current === key) return;
    loadedThemeRef.current = key;
    applyTheme({ theme: uiTheme, reduceMotion: uiReduceMotion });
  }, [hasLoaded, uiTheme, uiReduceMotion]);

  // The Rust side builds the window invisible to avoid a flash of the
  // unstyled default chrome at the wrong size. Reveal it after settings
  // hydrate and the first frame paints, so the user only ever sees the
  // fully-rendered UI.
  const revealedRef = useRef(false);
  useEffect(() => {
    if (revealedRef.current || !hasLoaded) return;
    revealedRef.current = true;
    requestAnimationFrame(() => {
      void revealWindow();
    });
  }, [hasLoaded]);

  // Persist active section + update hash
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, active);
    history.replaceState(null, '', `#section=${active}`);
  }, [active]);

  // Deep-link from Rust (open_settings_window emits this when a window
  // already exists and a `section` argument was passed)
  useEffect(() => {
    const unlistenP = listen<string>('settings:deep-link', (e) => {
      if (SETTINGS_SECTIONS.some((s) => s.id === e.payload)) {
        setActive(e.payload as SettingsSectionId);
      }
    });
    return () => {
      unlistenP.then((un) => un());
    };
  }, []);

  // The window is kept and shown again instead of built on every click
  // (src-tauri/src/settings/window.rs). A visit starts clean: no leftover
  // search, and the section mounts again, so what it read when it mounted
  // (credentials, cache sizes) is read again.
  const [visit, setVisit] = useState(0);
  const contentRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const unlistenP = listen('settings:shown', () => {
      setSearch('');
      setVisit((count) => count + 1);
      if (contentRef.current) contentRef.current.scrollTop = 0;
    });
    return () => {
      unlistenP.then((un) => un());
    };
  }, []);

  // Closing hides the window, so no unload follows: save what is pending as
  // soon as the window loses focus or goes out of view.
  useEffect(() => {
    function flush() {
      void flushSettings();
    }
    function flushWhenHidden() {
      if (document.visibilityState === 'hidden') flush();
    }
    window.addEventListener('beforeunload', flush);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', flushWhenHidden);
    };
  }, []);
  const sectionContent = useMemo(() => {
    switch (active) {
      case 'github':
        return (
          <>
            <GitHubSection github={settings.gitHub} onChange={(gitHub) => update({ gitHub })} />
            <CiFailuresCard
              ciFailures={ciFailureSettings(settings)}
              repos={settings.repos}
              onChange={(ciFailures) => update({ ciFailures })}
            />
          </>
        );
      case 'repos':
        return (
          <RepoSection
            repos={settings.repos}
            onChange={(repos) => update({ repos })}
            remoteWorktreeRepos={settings.remoteWorktreeRepos ?? []}
            onRemoteWorktreeReposChange={(remoteWorktreeRepos) => update({ remoteWorktreeRepos })}
          />
        );
      case 'ado':
        return (
          <AdoSection
            azureDevOps={settings.azureDevOps}
            onChange={(azureDevOps) => update({ azureDevOps })}
          />
        );
      case 'sql':
        return <SqlSection sql={settings.sql} onChange={(sql) => update({ sql })} />;
      case 'appearance':
        return <AppearanceSection ui={settings.ui} onChange={(ui) => update({ ui })} />;
      case 'notif':
        return (
          <NotificationSection
            notifications={settings.notifications}
            onChange={(notifications) => update({ notifications })}
          />
        );
      case 'agents':
        return (
          <>
            <AgentSection
              agents={
                settings.agents ?? {
                  defaultProvider: 'claude',
                  defaultPostFixAction: 'commitAndNotify',
                  t3Model: 'claude-fable-5',
                  t3ModelInstance: 'claudeAgent',
                }
              }
              summaries={
                settings.summaries ?? { enabled: true, provider: 'claude', model: 'sonnet' }
              }
              onAgentsChange={(agents) => update({ agents })}
              onSummariesChange={(summaries) => update({ summaries })}
            />
            <CommentAuthorsCard
              commentAuthors={settings.commentAuthors}
              onChange={(commentAuthors) => update({ commentAuthors })}
            />
          </>
        );
      case 'accounts':
        return (
          <AiAccountsSection
            aiUsage={settings.aiUsage}
            onChange={(aiUsage) => update({ aiUsage })}
          />
        );
      case 'notes':
        return <NotesSettingsSection settings={settings} onChange={update} />;
      case 'updates':
        return (
          <UpdateSection updates={settings.updates} onChange={(updates) => update({ updates })} />
        );
      case 'maintenance':
        return <MaintenanceSection />;
    }
  }, [active, settings, update]);

  const breadcrumb = SETTINGS_SECTIONS.find((s) => s.id === active)?.label ?? '';

  return (
    <PulseProvider value={{ pulseAnchor, setPulseAnchor }}>
      {/* `data-app-ready` flips on once the settings store finishes its first
        load. Playwright waits on this before driving the window. */}
      <div
        className="flex h-screen flex-col bg-[var(--color-background)] text-[var(--color-text-primary)]"
        data-app-ready={hasLoaded ? 'true' : undefined}
      >
        <WindowTitleBar
          title="BorgDock"
          meta={
            <span className="ml-2 flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)]">
              <span className="text-[var(--color-text-faint)]">›</span>
              <span className="font-medium text-[var(--color-text-secondary)]">Settings</span>
              <span className="text-[var(--color-text-faint)]">›</span>
              <span>{breadcrumb}</span>
            </span>
          }
        />
        <div className="grid flex-1 min-h-0" style={{ gridTemplateColumns: '232px 1fr' }}>
          <aside
            className="flex flex-col border-r border-[var(--color-subtle-border)]"
            style={{
              background:
                'linear-gradient(180deg, var(--color-sidebar-gradient-top), var(--color-sidebar-gradient-bottom))',
            }}
          >
            <div className="px-3.5 pb-2.5 pt-3.5">
              <RailSearchInput value={search} onChange={setSearch} />
            </div>
            <div className="flex-1 overflow-auto px-2 pb-3.5 pt-1">
              {search.trim() ? (
                <RailSearchResults
                  query={search}
                  onSelect={({ sectionId, anchorId }) => {
                    setActive(sectionId);
                    setSearch('');
                    // Wait one paint so the new section mounts before we try to scroll.
                    requestAnimationFrame(() => setPulseAnchor(anchorId));
                  }}
                />
              ) : (
                <RailSectionList active={active} onSelect={setActive} />
              )}
            </div>
            <div className="flex items-center gap-2 border-t border-[var(--color-subtle-border)] px-3.5 py-2.5 text-[10.5px] text-[var(--color-text-muted)]">
              <span className="ml-auto font-mono">v{__BORGDOCK_VERSION__}</span>
            </div>
          </aside>
          <main ref={contentRef} className="overflow-auto bg-[var(--color-background)]">
            {/* Keyed by section so a switch fades the new section in
              (--motion-base), and by visit so a reopened window reads again. */}
            <div
              key={`${active}:${visit}`}
              className="bd-settings-content bd-fade-in mx-auto max-w-[720px] px-9 pb-16 pt-7"
            >
              {sectionContent}
            </div>
          </main>
        </div>
      </div>
    </PulseProvider>
  );
}
