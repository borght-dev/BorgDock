import { useNow } from '@/hooks/useNow';
import { syncLineOf } from '@/services/github/sync-line';
import { usePrStore } from '@/stores/pr-store';
import { useSettingsStore } from '@/stores/settings-store';
import { type ActiveSection, selectTopView, useUiStore } from '@/stores/ui-store';

export interface StatusBarCopy {
  left: string;
  right: string;
}

const SYNC_TICK_MS = 10_000;

/** Key hint for leaving a detail view. */
const BACK_KEYS = 'Esc back · Alt+← back';

/**
 * useStatusBar — returns the status bar copy for the current view. The
 * MainWindow pipes this into <StatusBar left={...} right={...} />. On the
 * list, each section gets one bit of dynamic state (last sync, ADO
 * org/project) and one bit of keyboard hint copy; a detail view names what
 * is open and how to go back.
 */
export function useStatusBar(section: ActiveSection): StatusBarCopy {
  const lastPollTime = usePrStore((s) => s.lastPollTime);
  const problem = usePrStore((s) => s.syncProblem);
  const now = useNow(SYNC_TICK_MS);
  const rate = usePrStore((s) => s.rateLimit);
  const adoOrg = useSettingsStore((s) => s.settings.azureDevOps.organization);
  const adoProject = useSettingsStore((s) => s.settings.azureDevOps.project);
  const top = useUiStore(selectTopView);
  // The list keys (plan section 7): `/` focuses the section's search and
  // plain R refreshes everywhere but Focus, where R starts Quick Review.
  const keys = (hint: string) => ['/ search', 'R refresh', hint].join(' · ');

  if (top.kind === 'pr-detail') {
    return { left: `${top.owner}/${top.repo} #${top.number}`, right: BACK_KEYS };
  }
  if (top.kind === 'work-item-detail') {
    return { left: `work item AB#${top.id}`, right: BACK_KEYS };
  }

  switch (section) {
    case 'focus':
      return {
        left: 'focus computed just now · weights from settings',
        right: 'R Quick Review · Ctrl+R refresh',
      };
    case 'dispatch':
      return {
        left: 'your work in Azure DevOps and its T3 threads',
        right: keys('J K move · Enter open · A act · S start · M move state · O open in T3'),
      };
    case 'prs': {
      // REST and GraphQL are separate 5000/h pools — say which one this is.
      const poolPart = rate?.pool ? ` (${rate.pool})` : '';
      const loginPart = rate?.login ? ` ${rate.login}` : '';
      const ratePart = rate ? ` · rate${loginPart} ${rate.remaining}/${rate.limit}${poolPart}` : '';
      // The age, also while a sync runs: the rail already says "Syncing…".
      const sync = syncLineOf({ isPolling: false, lastPollTime, problem, now });
      const syncPart = sync.reason ? `${sync.text} · ${sync.reason}` : sync.text;
      return {
        left: `${syncPart}${ratePart}`,
        right: keys('Q queue · Ctrl+F7 worktrees · Ctrl+F8 quick note · Ctrl+F9 ADO'),
      };
    }
    case 'workitems':
      return {
        left: `ado: ${adoOrg || '—'}/${adoProject || '—'}`,
        // The rows move with J / K and open with Enter.
        right: keys('J K move · Enter open'),
      };
    case 'notes':
      return {
        left: 'markdown notes, linked to your pull requests, items and threads',
        right: keys(
          'Ctrl+O open · Ctrl+Shift+F search · Ctrl+Enter tick task · Ctrl+F8 quick note',
        ),
      };
  }
}
