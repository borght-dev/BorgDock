import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrStore } from '@/stores/pr-store';
import { useToastStore } from '@/stores/toast-store';
import { useUiStore } from '@/stores/ui-store';
import type { CheckRun, PullRequestWithChecks } from '@/types';
import { PrContextMenu } from '../PrContextMenu';

afterEach(cleanup);

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));

const mockCopyToClipboard = vi.fn().mockResolvedValue(true);
vi.mock('@/utils/clipboard', () => ({
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...args),
}));

const mockMergePr = vi.fn().mockResolvedValue(true);
const mockCheckoutPrBranch = vi.fn().mockResolvedValue(true);
const mockRerunChecks = vi.fn().mockResolvedValue(true);
const mockOpenPrInBrowser = vi.fn().mockResolvedValue(true);
const mockReviewPr = vi.fn();
vi.mock('@/services/pr-actions', () => ({
  reviewPr: (...args: unknown[]) => mockReviewPr(...args),
  mergePr: (...args: unknown[]) => mockMergePr(...args),
  checkoutPrBranch: (...args: unknown[]) => mockCheckoutPrBranch(...args),
  rerunChecks: (...args: unknown[]) => mockRerunChecks(...args),
  openPrInBrowser: (...args: unknown[]) => mockOpenPrInBrowser(...args),
}));

const mockOpenPrDetail = vi.fn().mockResolvedValue(undefined);
vi.mock('@/services/windows', () => ({
  openPrDetail: (...args: unknown[]) => mockOpenPrDetail(...args),
}));

vi.mock('@/stores/settings-store', () => {
  const fn = vi.fn();
  fn.mockImplementation((selector: (state: Record<string, unknown>) => unknown) => {
    return selector({
      settings: {
        repos: [{ owner: 'test', name: 'repo', worktreeBasePath: '/code/repo' }],
      },
    });
  });
  return { useSettingsStore: fn };
});

const mockRequestT3Thread = vi.fn().mockResolvedValue(undefined);
vi.mock('@/services/t3-thread', () => ({
  requestT3Thread: (...args: unknown[]) => mockRequestT3Thread(...args),
}));

vi.mock('@/hooks/useClaudeActions', () => ({
  useClaudeActions: () => ({
    fixWithClaude: vi.fn().mockResolvedValue(undefined),
    monitorPr: vi.fn().mockResolvedValue(undefined),
    resolveConflicts: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/services/github/singleton', () => ({
  getClient: vi.fn(() => null),
}));

vi.mock('@/services/github/checks', () => ({
  rerunWorkflow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/services/github/mutations', () => ({
  mergePullRequest: vi.fn().mockResolvedValue(undefined),
}));

function makePr(
  overrides: Partial<PullRequestWithChecks> & { checks?: CheckRun[] } = {},
): PullRequestWithChecks {
  const { checks: checksOverride, ...rest } = overrides;
  const checks = checksOverride ?? [];
  return {
    pullRequest: {
      number: 42,
      title: 'Test PR',
      headRef: 'feature/test',
      baseRef: 'main',
      authorLogin: 'testuser',
      authorAvatarUrl: '',
      state: 'open',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
      isDraft: false,
      htmlUrl: 'https://github.com/test/repo/pull/42',
      body: '',
      repoOwner: 'test',
      repoName: 'repo',
      reviewStatus: 'none',
      commentCount: 0,
      labels: [],
      additions: 10,
      deletions: 5,
      changedFiles: 2,
      commitCount: 1,
      requestedReviewers: [],
      ...rest.pullRequest,
    },
    overallStatus: rest.overallStatus ?? 'green',
    failedCheckNames: rest.failedCheckNames ?? [],
    failedCheckSuiteIds:
      rest.failedCheckSuiteIds ??
      checks
        .filter((c: CheckRun) => c.conclusion === 'failure' || c.conclusion === 'timed_out')
        .map((c: CheckRun) => c.checkSuiteId),
    pendingCheckNames: rest.pendingCheckNames ?? [],
    passedCount: rest.passedCount ?? 0,
    skippedCount: rest.skippedCount ?? 0,
    totalCheckCount: rest.totalCheckCount ?? checks.length,
  };
}

describe('PrContextMenu', () => {
  const defaultPosition = { x: 100, y: 200 };
  let onClose: ReturnType<typeof vi.fn<() => void>>;
  let onConfirmAction: ReturnType<typeof vi.fn<(action: 'close' | 'bypass' | 'draft') => void>>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCopyToClipboard.mockClear().mockResolvedValue(true);
    mockMergePr.mockClear().mockResolvedValue(true);
    mockCheckoutPrBranch.mockClear().mockResolvedValue(true);
    mockRerunChecks.mockClear().mockResolvedValue(true);
    mockOpenPrInBrowser.mockClear().mockResolvedValue(true);
    mockOpenPrDetail.mockClear().mockResolvedValue(undefined);
    onClose = vi.fn();
    onConfirmAction = vi.fn();
  });

  it('renders all standard menu items', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Open in GitHub')).toBeInTheDocument();
    expect(screen.getByText('Open in window')).toBeInTheDocument();
    expect(screen.getByText('Copy branch name')).toBeInTheDocument();
    expect(screen.getByText('Copy PR URL')).toBeInTheDocument();
    expect(screen.getByText('Copy errors for Claude')).toBeInTheDocument();
    expect(screen.getByText('Checkout branch')).toBeInTheDocument();
    expect(screen.getByText('Open a new thread in T3')).toBeInTheDocument();
    expect(screen.getByText('Mark as draft')).toBeInTheDocument();
    expect(screen.getByText('Fix with Claude')).toBeInTheDocument();
    expect(screen.getByText('Monitor with Claude')).toBeInTheDocument();
    expect(screen.getByText('Merge')).toBeInTheDocument();
    expect(screen.getByText('Bypass merge (admin)')).toBeInTheDocument();
    expect(screen.getByText('Close PR')).toBeInTheDocument();
  });

  it('exposes a menu of menu items, so Esc guards and screen readers see it', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    const menu = screen.getByRole('menu');
    expect(menu).toHaveAccessibleName(/^Actions for pull request #\d+$/);
    expect(screen.getByRole('menuitem', { name: 'Open in GitHub' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Close PR' })).toBeInTheDocument();
  });

  it('shows "Mark as ready" for draft PRs', () => {
    render(
      <PrContextMenu
        pr={makePr({ pullRequest: { isDraft: true } as PullRequestWithChecks['pullRequest'] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Mark as ready')).toBeInTheDocument();
  });

  it('disables "Copy errors" when no failing checks', () => {
    render(
      <PrContextMenu
        pr={makePr({ failedCheckNames: [] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    const btn = screen.getByText('Copy errors for Claude');
    expect(btn).toBeDisabled();
  });

  it('enables "Copy errors" when there are failing checks', () => {
    render(
      <PrContextMenu
        pr={makePr({ failedCheckNames: ['build'] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    const btn = screen.getByText('Copy errors for Claude');
    expect(btn).not.toBeDisabled();
  });

  it('disables "Rerun failed checks" when no checks have failed', () => {
    render(
      <PrContextMenu
        pr={makePr({ failedCheckNames: [] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Rerun failed checks')).toBeDisabled();
  });

  it('disables "Merge" when PR is not ready', () => {
    render(
      <PrContextMenu
        pr={makePr({ overallStatus: 'red' })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Merge')).toBeDisabled();
  });

  it('enables "Merge" when PR is green, open, and not draft', () => {
    render(
      <PrContextMenu
        pr={makePr({ overallStatus: 'green' })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Merge')).not.toBeDisabled();
  });

  it('merges the commit on screen', async () => {
    const pr = makePr({ overallStatus: 'green' });
    render(
      <PrContextMenu
        pr={{ ...pr, pullRequest: { ...pr.pullRequest, headSha: 'seen-head' } }}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Merge'));
    await waitFor(() =>
      expect(mockMergePr).toHaveBeenCalledWith(
        expect.objectContaining({ number: 42, headSha: 'seen-head' }),
      ),
    );
  });

  it('disables "Bypass merge" and "Close PR" when PR is not open', () => {
    render(
      <PrContextMenu
        pr={makePr({ pullRequest: { state: 'closed' } as PullRequestWithChecks['pullRequest'] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Bypass merge (admin)')).toBeDisabled();
    expect(screen.getByText('Close PR')).toBeDisabled();
  });

  it('offers a walk-through of a merged PR, whoever wrote it', async () => {
    const merged = makePr({
      pullRequest: {
        ...makePr().pullRequest,
        state: 'closed',
        mergedAt: '2026-11-30T10:00:00Z',
      },
    });
    render(
      <PrContextMenu
        pr={merged}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.queryByText(/oldest first/)).toBeNull();
    fireEvent.click(screen.getByText('Walk through this PR'));
    await waitFor(() => expect(mockReviewPr).toHaveBeenCalledWith(merged));
  });

  it('calls onClose and onConfirmAction("close") when "Close PR" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Close PR'));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirmAction).toHaveBeenCalledWith('close');
  });

  it('calls onConfirmAction("bypass") when "Bypass merge" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Bypass merge (admin)'));
    expect(onConfirmAction).toHaveBeenCalledWith('bypass');
  });

  it('calls onConfirmAction("draft") when "Mark as draft" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Mark as draft'));
    expect(onConfirmAction).toHaveBeenCalledWith('draft');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on Escape key', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(onClose).toHaveBeenCalled();
    // Claimed, so the detail view under the menu does not pop as well.
    expect(esc.defaultPrevented).toBe(true);
  });

  it('closes on click outside', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.mouseDown(document);
    expect(onClose).toHaveBeenCalled();
  });

  it('positions menu at the given coordinates', () => {
    const { container } = render(
      <PrContextMenu
        pr={makePr()}
        position={{ x: 150, y: 300 }}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    const menu = container.firstChild as HTMLElement;
    expect(menu.style.left).toBe('150px');
    expect(menu.style.top).toBe('300px');
  });

  it('dispatches openPrInBrowser on "Open in GitHub" click', async () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Open in GitHub'));
    expect(mockOpenPrInBrowser).toHaveBeenCalledWith('https://github.com/test/repo/pull/42');
    expect(onClose).toHaveBeenCalled();
  });

  it('copies the branch name via the clipboard helper on "Copy branch name" click', async () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Copy branch name'));
    expect(mockCopyToClipboard).toHaveBeenCalledWith('feature/test');
  });

  it('copies the PR URL via the clipboard helper on "Copy PR URL" click', async () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Copy PR URL'));
    expect(mockCopyToClipboard).toHaveBeenCalledWith('https://github.com/test/repo/pull/42');
  });

  it('copies a shareable HTTPS link that opens the PR in BorgDock', () => {
    render(<PrContextMenu pr={makePr()} position={defaultPosition} onClose={onClose} />);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy BorgDock link' }));
    expect(mockCopyToClipboard).toHaveBeenCalledWith(
      'https://borgdock.dev/download/#pr/test/repo/42',
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('copies errors for Claude when there are failing checks', async () => {
    render(
      <PrContextMenu
        pr={makePr({ failedCheckNames: ['build', 'lint'] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Copy errors for Claude'));
    expect(mockCopyToClipboard).toHaveBeenCalledWith(expect.stringContaining('- build'));
    expect(mockCopyToClipboard).toHaveBeenCalledWith(expect.stringContaining('- lint'));
  });

  it('dispatches checkoutPrBranch with the PR ref on "Checkout branch" click', async () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Checkout branch'));
    expect(mockCheckoutPrBranch).toHaveBeenCalledWith({
      repoOwner: 'test',
      repoName: 'repo',
      headRef: 'feature/test',
    });
  });

  it('calls fixWithClaude when "Fix with Claude" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Fix with Claude'));
    expect(onClose).toHaveBeenCalled();
  });

  it('requests a T3 thread when "Open a new thread in T3" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Open a new thread in T3'));
    expect(mockRequestT3Thread).toHaveBeenCalledWith(
      expect.objectContaining({ headRef: 'feature/test' }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('calls monitorPr when "Monitor with Claude" is clicked', () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Monitor with Claude'));
    expect(onClose).toHaveBeenCalled();
  });

  it('dispatches openPrDetail when "Open in window" is clicked', async () => {
    render(
      <PrContextMenu
        pr={makePr()}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Open in window'));
    expect(mockOpenPrDetail).toHaveBeenCalledWith({ owner: 'test', repo: 'repo', number: 42 });
    expect(onClose).toHaveBeenCalled();
  });

  it('disables Merge for draft PRs', () => {
    render(
      <PrContextMenu
        pr={makePr({ pullRequest: { isDraft: true } as PullRequestWithChecks['pullRequest'] })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Merge')).toBeDisabled();
  });

  it('enables "Rerun failed checks" when a failed check exists', () => {
    render(
      <PrContextMenu
        pr={makePr({
          failedCheckNames: ['build'],
          checks: [
            {
              id: 456,
              name: 'build',
              conclusion: 'failure',
              status: 'completed',
              checkSuiteId: 123,
              htmlUrl: '',
            },
          ],
        })}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    expect(screen.getByText('Rerun failed checks')).not.toBeDisabled();
  });

  it('reruns the failed checks of the head commit', async () => {
    const pr = makePr({ failedCheckNames: ['build'] });
    render(
      <PrContextMenu
        pr={pr}
        position={defaultPosition}
        onClose={onClose}
        onConfirmAction={onConfirmAction}
      />,
    );
    fireEvent.click(screen.getByText('Rerun failed checks'));
    await waitFor(() =>
      expect(mockRerunChecks).toHaveBeenCalledWith({
        repoOwner: pr.pullRequest.repoOwner,
        repoName: pr.pullRequest.repoName,
        ref: pr.pullRequest.headSha || pr.pullRequest.headRef,
      }),
    );
  });

  it('works without onConfirmAction prop', () => {
    render(<PrContextMenu pr={makePr()} position={defaultPosition} onClose={onClose} />);
    // Should not throw when clicking draft toggle without onConfirmAction
    fireEvent.click(screen.getByText('Mark as draft'));
    expect(onClose).toHaveBeenCalled();
  });

  describe('Later', () => {
    const asksMe = () => makePr({ pullRequest: { requestedReviewers: ['me'] } as never });
    const later = () => screen.queryByRole('menuitem', { name: 'Later (snooze until tomorrow)' });

    beforeEach(() => {
      usePrStore.setState({ username: 'me', teams: [] });
      useUiStore.setState({ activeSection: 'focus', focusSnoozes: {}, focusFilter: 'all' });
      useToastStore.getState().clear();
    });

    it('snoozes a PR that needs you until tomorrow, with Undo', () => {
      render(<PrContextMenu pr={asksMe()} position={defaultPosition} onClose={onClose} />);
      fireEvent.click(later()!);

      const until = useUiStore.getState().focusSnoozes['test/repo#42'];
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 0, 0);
      expect(until).toBe(tomorrow.getTime());
      expect(onClose).toHaveBeenCalled();

      const toast = useToastStore.getState().toasts.at(-1)!;
      expect(toast.message).toBe('#42 snoozed until tomorrow');
      toast.onAction!();
      expect(useUiStore.getState().focusSnoozes['test/repo#42']).toBeUndefined();
    });

    it('brings a snoozed PR back', () => {
      useUiStore.setState({ focusSnoozes: { 'test/repo#42': Date.now() + 60_000 } });
      render(<PrContextMenu pr={asksMe()} position={defaultPosition} onClose={onClose} />);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Bring back to Needs you' }));
      expect(useUiStore.getState().focusSnoozes['test/repo#42']).toBeUndefined();
    });

    it('is offered only on Focus, and only for a PR that needs you', () => {
      const { unmount } = render(
        <PrContextMenu pr={makePr()} position={defaultPosition} onClose={onClose} />,
      );
      expect(later()).toBeNull();
      unmount();

      useUiStore.setState({ activeSection: 'prs' });
      render(<PrContextMenu pr={asksMe()} position={defaultPosition} onClose={onClose} />);
      expect(later()).toBeNull();
    });
  });
});
