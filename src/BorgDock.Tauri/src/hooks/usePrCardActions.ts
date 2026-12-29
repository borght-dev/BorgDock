import { useCallback, useState } from 'react';
import { useClaudeActions } from '@/hooks/useClaudeActions';
import { sendOsNotification } from '@/services/notification';
import {
  bypassMergePr,
  checkoutPrBranch,
  closePr,
  mergePr,
  openPrInBrowser,
  rerunChecks,
  reviewPr,
  toggleDraftPr,
} from '@/services/pr-actions';
import { findRepoConfig } from '@/services/repo-lookup';
import { useSettingsStore } from '@/stores/settings-store';
import type { PullRequestWithChecks } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import { parseError } from '@/utils/parse-error';

/**
 * Hook bundling the action handlers used by the sidebar PR card +
 * `PrContextMenu`. Each handler delegates to the canonical implementation
 * in `services/pr-actions.ts`; this file owns only the dialog-state plumbing
 * (confirmAction, contextMenu) and the React event glue.
 */
export function usePrCardActions(prWithChecks: PullRequestWithChecks) {
  const { pullRequest: pr, failedCheckNames } = prWithChecks;
  const { fixWithClaude, monitorPr, resolveConflicts } = useClaudeActions();
  const settings = useSettingsStore((s) => s.settings);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirmAction, setConfirmAction] = useState<'close' | 'bypass' | 'draft' | null>(null);

  const repoConfig = findRepoConfig(settings.repos, pr.repoOwner, pr.repoName);
  const repoPath = repoConfig?.worktreeBasePath || '';

  const showError = useCallback((title: string, err: unknown) => {
    void sendOsNotification({
      title,
      body: parseError(err).message,
      severity: 'error',
    }).catch(() => {});
  }, []);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const handleRerun = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (failedCheckNames.length === 0) return;
      // The service fetches the failed runs for the head commit.
      void rerunChecks({
        repoOwner: pr.repoOwner,
        repoName: pr.repoName,
        ref: pr.headSha || pr.headRef,
      });
    },
    [failedCheckNames.length, pr.repoOwner, pr.repoName, pr.headSha, pr.headRef],
  );

  const handleFix = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      fixWithClaude(
        prWithChecks,
        failedCheckNames.length > 0 ? failedCheckNames : ['unknown'],
      ).catch((err) => showError('Fix with Claude failed', err));
    },
    [prWithChecks, failedCheckNames, fixWithClaude, showError],
  );

  const handleMonitor = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      monitorPr(prWithChecks).catch((err) => showError('Monitor with Claude failed', err));
    },
    [prWithChecks, monitorPr, showError],
  );

  const handleResolveConflicts = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      resolveConflicts(prWithChecks).catch((err) => showError('Resolve conflicts failed', err));
    },
    [prWithChecks, resolveConflicts, showError],
  );

  const handleOpenInBrowser = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      void openPrInBrowser(pr.htmlUrl);
    },
    [pr.htmlUrl],
  );

  // Review opens Quick Review for this PR (not the browser).
  const handleReview = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      reviewPr(prWithChecks);
    },
    [prWithChecks],
  );

  const handleCopyBranch = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      void copyToClipboard(pr.headRef).then((ok) => {
        if (ok) {
          void sendOsNotification({
            title: 'Copied',
            body: pr.headRef,
            severity: 'success',
          }).catch(() => {});
        } else {
          showError('Failed to copy branch', new Error('Clipboard unavailable'));
        }
      });
    },
    [pr.headRef, showError],
  );

  const handleCheckout = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      void checkoutPrBranch(
        { repoOwner: pr.repoOwner, repoName: pr.repoName, headRef: pr.headRef },
        { notifyOnSuccess: true },
      );
    },
    [pr.repoOwner, pr.repoName, pr.headRef],
  );

  const handleToggleDraft = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmAction('draft');
  }, []);

  const executeToggleDraft = useCallback(() => {
    void toggleDraftPr({
      repoOwner: pr.repoOwner,
      repoName: pr.repoName,
      number: pr.number,
      isDraft: pr.isDraft,
    });
    setConfirmAction(null);
  }, [pr.repoOwner, pr.repoName, pr.number, pr.isDraft]);

  const handleMerge = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      void mergePr({
        repoOwner: pr.repoOwner,
        repoName: pr.repoName,
        number: pr.number,
        title: pr.title,
        htmlUrl: pr.htmlUrl,
        headSha: pr.headSha,
      });
    },
    [pr.repoOwner, pr.repoName, pr.number, pr.title, pr.htmlUrl, pr.headSha],
  );

  const handleBypassMerge = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmAction('bypass');
  }, []);

  const executeBypassMerge = useCallback(() => {
    void bypassMergePr({
      repoOwner: pr.repoOwner,
      repoName: pr.repoName,
      number: pr.number,
      title: pr.title,
      htmlUrl: pr.htmlUrl,
      headSha: pr.headSha,
    });
    setConfirmAction(null);
  }, [pr.repoOwner, pr.repoName, pr.number, pr.title, pr.htmlUrl, pr.headSha]);

  const handleClose = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmAction('close');
  }, []);

  const executeClose = useCallback(() => {
    void closePr({ repoOwner: pr.repoOwner, repoName: pr.repoName, number: pr.number });
    setConfirmAction(null);
  }, [pr.repoOwner, pr.repoName, pr.number]);

  const handleCopyErrors = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (failedCheckNames.length === 0) return;
      const markdown = [
        `## Failed checks for PR #${pr.number}`,
        '',
        ...failedCheckNames.map((name: string) => `- ${name}`),
      ].join('\n');
      void copyToClipboard(markdown).then((ok) => {
        if (ok) {
          void sendOsNotification({
            title: 'Copied to clipboard',
            body: `${failedCheckNames.length} failed check(s) copied`,
            severity: 'success',
          }).catch(() => {});
        } else {
          showError('Failed to copy errors', new Error('Clipboard unavailable'));
        }
      });
    },
    [failedCheckNames, pr.number, showError],
  );

  return {
    // State
    contextMenu,
    setContextMenu,
    confirmAction,
    setConfirmAction,
    repoPath,

    // Handlers
    handleContextMenu,
    handleRerun,
    handleFix,
    handleMonitor,
    handleResolveConflicts,
    handleOpenInBrowser,
    handleReview,
    handleCopyBranch,
    handleCheckout,
    handleToggleDraft,
    executeToggleDraft,
    handleMerge,
    handleBypassMerge,
    executeBypassMerge,
    handleClose,
    executeClose,
    handleCopyErrors,
  };
}
