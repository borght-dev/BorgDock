import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useClaudeActions } from '@/hooks/useClaudeActions';
import { fixLabel, monitorLabel } from '@/services/agent-labels';
import { startAuthorRun } from '@/services/author-run-session';
import { holdDependencyApprovals, readMergePreference } from '@/services/dependency-approve';
import {
  APPROVE_BLOCK_TEXT,
  approveBlockOf,
  dependencyUpdateOf,
} from '@/services/dependency-updates';
import { focusKey } from '@/services/focus-bucket';
import { bringBack, isSnoozedNow, snoozeUntilTomorrow } from '@/services/focus-later';
import { sendOsNotification } from '@/services/notification';
import {
  checkoutPrBranch,
  mergePr,
  openPrInBrowser,
  rerunChecks,
  reviewPr,
} from '@/services/pr-actions';
import { isClosedPr, isNeedsYou } from '@/services/pr-grouping';
import { copyBorgDockPrLink } from '@/services/pr-link';
import { findRepoConfig } from '@/services/repo-lookup';
import { isQueueable, queueKey } from '@/services/review-queue';
import { requestT3Thread } from '@/services/t3-thread';
import { openPrDetail } from '@/services/windows';
import { useDependencyUpdatesStore } from '@/stores/dependency-updates-store';
import { usePrStore } from '@/stores/pr-store';
import { isQueued, useReviewQueueStore } from '@/stores/review-queue-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useUiStore } from '@/stores/ui-store';
import type { PullRequestWithChecks } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import { parseError } from '@/utils/parse-error';
import { prRowKey } from './pr-card-data';

interface PrContextMenuProps {
  pr: PullRequestWithChecks;
  position: { x: number; y: number };
  onClose: () => void;
  onConfirmAction?: (action: 'close' | 'bypass' | 'draft') => void;
}

function Separator() {
  return <div role="separator" className="h-px bg-[var(--color-separator)] my-1" />;
}

interface MenuItemProps {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}

function MenuItem({ label, disabled, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`w-full text-left px-3 py-1.5 text-[13px] text-[var(--color-text-primary)] rounded transition-colors ${
        disabled
          ? 'opacity-40 pointer-events-none'
          : 'hover:bg-[var(--color-surface-hover)] cursor-default'
      }`}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {label}
    </button>
  );
}

export function PrContextMenu({ pr, position, onClose, onConfirmAction }: PrContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  // Adjusted position after measuring — clamps the menu inside the viewport
  // and flips it to the left/up of the cursor when there isn't room to the
  // right/below. Starts at the requested position so the first paint is close.
  const [resolvedPos, setResolvedPos] = useState(position);
  const settings = useSettingsStore((s) => s.settings);
  const { fixWithClaude, monitorPr, getMonitorPrompt, getFixPrompt } = useClaudeActions();
  const defaultProvider = settings.agents?.defaultProvider ?? 'claude';
  // A click opens the detail inside the main window, so the pop-out is the
  // explicit "Open in window" action.
  const popOutLabel = 'Open in window';

  // Close on click outside
  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        // Claim the key: Esc closes the menu, not the view under it.
        e.preventDefault();
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Clamp the menu inside the viewport. The trigger sits at the right edge of
  // the card row, so the natural anchor often overflows on the right.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const margin = 8;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = position.x;
    let y = position.y;
    if (x + rect.width + margin > vw) x = Math.max(margin, vw - rect.width - margin);
    if (y + rect.height + margin > vh) y = Math.max(margin, vh - rect.height - margin);
    setResolvedPos({ x, y });
  }, [position.x, position.y]);

  const { pullRequest, failedCheckNames, overallStatus } = pr;
  const username = usePrStore((s) => s.username);
  const teams = usePrStore((s) => s.teams);
  // Later lives on Focus: a PR that needs you waits until tomorrow.
  const onFocus = useUiStore((s) => s.activeSection === 'focus');
  const snoozed = useUiStore((s) => (s.focusSnoozes[focusKey(pr)] ?? 0) > Date.now());
  const canSnooze = onFocus && pullRequest.state === 'open' && isNeedsYou(pr, username, teams);
  const isMine = pullRequest.authorLogin.toLowerCase() === username.toLowerCase();
  const owner = pullRequest.repoOwner;
  const repo = pullRequest.repoName;

  // Find the repo config for worktree/checkout path
  const repoConfig = findRepoConfig(settings.repos, owner, repo);
  const repoPath = repoConfig?.worktreeBasePath || '';

  const queued = useReviewQueueStore(isQueued(queueKey(pullRequest)));
  const canQueue = queued || isQueueable(pr);

  const isDependencyUpdate = dependencyUpdateOf(pullRequest) !== null;
  const approveBlock = isDependencyUpdate ? approveBlockOf(pr, username) : null;
  const approving = useDependencyUpdatesStore((s) => s.pending.has(prRowKey(pullRequest)));

  const hasFailingChecks = failedCheckNames.length > 0;
  const canMerge =
    !pullRequest.isDraft && overallStatus === 'green' && pullRequest.state === 'open';

  // Pick the first failed check's suite for rerun.

  const handleAction = useCallback(
    (action: () => Promise<void>, errorTitle?: string) => {
      return () => {
        action().catch((err) => {
          void sendOsNotification({
            title: errorTitle ?? 'Action failed',
            body: parseError(err).message,
            severity: 'error',
          }).catch(() => {});
        });
        onClose();
      };
    },
    [onClose],
  );

  const handleApprove = handleAction(async () => {
    holdDependencyApprovals([pr], readMergePreference());
  });

  const handleApproveAll = handleAction(async () => {
    useDependencyUpdatesStore.getState().openSheet();
  });

  const handleAuthorRun = handleAction(async () => {
    await startAuthorRun(pr);
  });

  const handleQueue = handleAction(async () => {
    useReviewQueueStore.getState().toggle(pr);
  });

  const handleWalkThrough = handleAction(async () => {
    reviewPr(pr);
  });

  const handleLater = handleAction(async () => {
    if (isSnoozedNow(pr)) bringBack(pr);
    else snoozeUntilTomorrow(pr);
  });

  const handleOpenInGitHub = handleAction(async () => {
    await openPrInBrowser(pullRequest.htmlUrl);
  });

  const handleCopyBranch = handleAction(async () => {
    await copyToClipboard(pullRequest.headRef);
  });

  const handleCopyUrl = handleAction(async () => {
    await copyToClipboard(pullRequest.htmlUrl);
  });

  const handleCopyBorgDockLink = handleAction(async () => {
    await copyBorgDockPrLink(pullRequest);
  });

  const handleCopyErrors = handleAction(async () => {
    if (failedCheckNames.length === 0) return;
    const markdown = [
      `## Failed checks for PR #${pullRequest.number}`,
      '',
      ...failedCheckNames.map((name) => `- ${name}`),
    ].join('\n');
    await copyToClipboard(markdown);
  });

  const handleCheckout = handleAction(async () => {
    await checkoutPrBranch({
      repoOwner: owner,
      repoName: repo,
      headRef: pullRequest.headRef,
    });
  });

  const handleToggleDraft = useCallback(() => {
    onClose();
    onConfirmAction?.('draft');
  }, [onClose, onConfirmAction]);

  const handleRerunFailed = handleAction(async () => {
    await rerunChecks({
      repoOwner: owner,
      repoName: repo,
      ref: pullRequest.headSha || pullRequest.headRef,
    });
  }, 'Failed to re-run checks');

  const handleFixWithClaude = handleAction(
    async () => {
      await fixWithClaude(pr, failedCheckNames.length > 0 ? failedCheckNames : ['unknown']);
    },
    `${fixLabel(defaultProvider)} failed`,
  );

  const handleMonitorWithClaude = handleAction(
    async () => {
      await monitorPr(pr);
    },
    `${monitorLabel(defaultProvider)} failed`,
  );

  const handleOpenInT3 = handleAction(async () => {
    await requestT3Thread(pullRequest);
  }, 'Open in T3 failed');

  const handleCopyMonitorPrompt = handleAction(async () => {
    const prompt = getMonitorPrompt(pr);
    if (!prompt) throw new Error('Repo not configured in settings');
    await copyToClipboard(prompt);
  }, 'Failed to copy monitor prompt');

  const handleCopyFixPrompt = handleAction(async () => {
    const prompt = getFixPrompt(pr, failedCheckNames.length > 0 ? failedCheckNames : ['unknown']);
    if (!prompt) throw new Error('Repo not configured in settings');
    await copyToClipboard(prompt);
  }, 'Failed to copy fix prompt');

  const handleMerge = handleAction(async () => {
    await mergePr({
      repoOwner: owner,
      repoName: repo,
      number: pullRequest.number,
      title: pullRequest.title,
      htmlUrl: pullRequest.htmlUrl,
      headSha: pullRequest.headSha,
    });
  }, 'Merge failed');

  const handleBypassMerge = useCallback(() => {
    onClose();
    onConfirmAction?.('bypass');
  }, [onClose, onConfirmAction]);

  const handleClose = useCallback(() => {
    onClose();
    onConfirmAction?.('close');
  }, [onClose, onConfirmAction]);

  const handleOpenInDetailWindow = handleAction(async () => {
    await openPrDetail({ owner, repo, number: pullRequest.number });
  });

  // style: context menu anchor coords from right-click event position — dynamic pixel values
  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for pull request #${pr.pullRequest.number}`}
      className="fixed z-50 min-w-[200px] rounded-lg border shadow-lg py-1"
      style={{
        left: resolvedPos.x,
        top: resolvedPos.y,
        backgroundColor: 'var(--color-modal-bg)',
        borderColor: 'var(--color-modal-border)',
      }}
    >
      {canQueue && (
        <>
          <MenuItem
            label={queued ? 'Remove from review queue' : 'Add to review queue'}
            onClick={handleQueue}
          />
          <Separator />
        </>
      )}
      {isDependencyUpdate && (
        <>
          <MenuItem
            label={
              approveBlock
                ? `Approve (${APPROVE_BLOCK_TEXT[approveBlock].toLowerCase()})`
                : approving
                  ? 'Approve (waiting for Undo)'
                  : 'Approve'
            }
            onClick={handleApprove}
            disabled={approveBlock !== null || approving}
          />
          <MenuItem label="Approve all dependency updates…" onClick={handleApproveAll} />
          <Separator />
        </>
      )}
      {isMine || isClosedPr(pr) ? (
        <MenuItem label="Walk through this PR" onClick={handleWalkThrough} />
      ) : (
        <MenuItem
          label={`Review ${pullRequest.authorLogin}'s PRs, oldest first`}
          onClick={handleAuthorRun}
          disabled={pullRequest.isDraft}
        />
      )}
      {canSnooze && (
        <MenuItem
          label={snoozed ? 'Bring back to Needs you' : 'Later (snooze until tomorrow)'}
          onClick={handleLater}
        />
      )}
      <Separator />
      <MenuItem label="Open in GitHub" onClick={handleOpenInGitHub} />
      <MenuItem label={popOutLabel} onClick={handleOpenInDetailWindow} />
      <MenuItem label="Copy branch name" onClick={handleCopyBranch} />
      <MenuItem label="Copy PR URL" onClick={handleCopyUrl} />
      <MenuItem label="Copy BorgDock link" onClick={handleCopyBorgDockLink} />
      <MenuItem
        label="Copy errors for Claude"
        onClick={handleCopyErrors}
        disabled={!hasFailingChecks}
      />
      <MenuItem label="Copy monitor prompt" onClick={handleCopyMonitorPrompt} />
      <MenuItem
        label="Copy fix prompt"
        onClick={handleCopyFixPrompt}
        disabled={!hasFailingChecks}
      />

      <Separator />

      <MenuItem label="Checkout branch" onClick={handleCheckout} disabled={!repoPath} />
      <MenuItem label="Open a new thread in T3" onClick={handleOpenInT3} disabled={!repoPath} />
      <MenuItem
        label={pullRequest.isDraft ? 'Mark as ready' : 'Mark as draft'}
        onClick={handleToggleDraft}
      />

      <Separator />

      <MenuItem
        label="Rerun failed checks"
        onClick={handleRerunFailed}
        disabled={!hasFailingChecks}
      />
      <MenuItem label={fixLabel(defaultProvider)} onClick={handleFixWithClaude} />
      <MenuItem label={monitorLabel(defaultProvider)} onClick={handleMonitorWithClaude} />

      <Separator />

      <MenuItem label="Merge" onClick={handleMerge} disabled={!canMerge} />
      <MenuItem
        label="Bypass merge (admin)"
        onClick={handleBypassMerge}
        disabled={pullRequest.state !== 'open'}
      />
      <MenuItem label="Close PR" onClick={handleClose} disabled={pullRequest.state !== 'open'} />
    </div>
  );
}
