import clsx from 'clsx';
import type { ReactNode } from 'react';
import { AiAccountsIntro } from '@/components/ai-usage/AiAccountsIntro';
import { RefreshIcon } from '@/components/shared/icons';
import { TitleBar, WindowControls } from '@/components/shared/primitives';
import { useStatusBar } from '@/hooks/useStatusBar';
import { useSyncLine } from '@/hooks/useSyncLine';
import { usePrStore } from '@/stores/pr-store';
import { type ActiveSection, type MainView, selectTopView, useUiStore } from '@/stores/ui-store';
import { Rail, SECTION_LABELS } from './Rail';
import { StatusBar } from './StatusBar';
import { UpdateChip } from './UpdateChip';

function dispatchRefresh() {
  document.dispatchEvent(new CustomEvent('borgdock-refresh'));
}

function TitleBarActions({ hasFailing }: { hasFailing: boolean }) {
  const isPolling = usePrStore((s) => s.isPolling);
  const sync = useSyncLine();
  const refresh = isPolling ? 'Refreshing…' : 'Refresh';
  return (
    <span className="bd-mainwindow__right" data-tauri-drag-region="false">
      <UpdateChip />
      <span className={clsx('bd-status-dot', hasFailing && 'bd-status-dot--red')} aria-hidden />
      <button
        type="button"
        className="bd-icon-btn"
        aria-label="Refresh"
        aria-busy={isPolling}
        title={sync.alert ? [sync.text, sync.reason, refresh].filter(Boolean).join(' · ') : refresh}
        data-alert={sync.alert || undefined}
        onClick={dispatchRefresh}
        data-tauri-drag-region="false"
      >
        <RefreshIcon spinning={isPolling} />
      </button>
      <WindowControls />
    </span>
  );
}

/** The title bar's title: the section, or the kind of detail view. */
function viewTitle(top: MainView, section: ActiveSection): string {
  if (top.kind === 'pr-detail') return 'Pull request';
  if (top.kind === 'work-item-detail') return 'Work item';
  return SECTION_LABELS[section];
}

interface MainWindowProps {
  children: ReactNode;
}

/**
 * MainWindow — top-level shell for the main BorgDock window: a grid of
 * `rail | main`. The Rail carries the logo, the sections and the sync state;
 * the main column has a title bar (the section or the kind of detail view on
 * top, then the update chip when an update asks for something, status dot,
 * launcher, Refresh, Settings and the window controls),
 * the body and the status bar.
 *
 * The body slot renders the ViewStack; StatusBar pulls per-view copy from
 * useStatusBar(activeSection).
 */
export function MainWindow({ children }: MainWindowProps) {
  const activeSection = useUiStore((s) => s.activeSection);
  const topView = useUiStore(selectTopView);
  const hasFailing = usePrStore((s) => s.counts().failing > 0);
  const sb = useStatusBar(activeSection);

  // Active-section persistence is handled inside useUiStore.setActiveSection
  // via persistToTauriStore (read back on mount by restorePersistedSection).

  const railCollapsed = useUiStore((s) => s.railCollapsed);

  return (
    <div
      className="bd-mainwindow bd-mainwindow--rail"
      data-rail-collapsed={railCollapsed ? 'true' : undefined}
    >
      <Rail />
      <div className="bd-mainwindow__main">
        <TitleBar
          data-tauri-drag-region
          left={
            <span className="bd-mainwindow__left" data-tauri-drag-region>
              <span className="bd-title-bar__title">{viewTitle(topView, activeSection)}</span>
            </span>
          }
          right={<TitleBarActions hasFailing={hasFailing} />}
        />
        <main className="bd-mainwindow__body">{children}</main>
        <StatusBar left={sb.left} right={sb.right} />
      </div>
      <AiAccountsIntro />
    </div>
  );
}
