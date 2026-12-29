import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { showPrMock, openPrDetailMock, mergeMock, showGroupPrsMock } = vi.hoisted(() => ({
  showPrMock: vi.fn().mockResolvedValue(undefined),
  openPrDetailMock: vi.fn().mockResolvedValue(undefined),
  mergeMock: vi.fn(),
  showGroupPrsMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));
vi.mock('@/services/github/singleton', () => ({
  getClient: vi.fn(() => null),
  getClientForRepo: vi.fn(() => null),
}));
vi.mock('@/hooks/useClaudeActions', () => ({
  useClaudeActions: () => ({
    fixWithClaude: vi.fn(),
    monitorPr: vi.fn(),
    resolveConflicts: vi.fn(),
    getMonitorPrompt: vi.fn(),
    getFixPrompt: vi.fn(),
  }),
}));
vi.mock('@/services/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/navigation')>()),
  showPr: showPrMock,
}));
vi.mock('@/services/pr-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/pr-actions')>()),
  mergePrWithToast: mergeMock,
}));
vi.mock('@/services/ci-failures/actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/ci-failures/actions')>()),
  showGroupPrs: showGroupPrsMock,
}));
vi.mock('@/services/windows', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/windows')>()),
  openPrDetail: openPrDetailMock,
}));

import { makeGroup } from '@/services/ci-failures/__fixtures__/store';
import { useCiFailuresStore } from '@/stores/ci-failures-store';
import { usePrStore } from '@/stores/pr-store';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useUiStore } from '@/stores/ui-store';
import type { PullRequestWithChecks } from '@/types';
import { FIXTURE_ME, listPr } from '../__fixtures__/pr-list-data';
import { PrRow, rowActionFor } from '../PrRow';

const PR = listPr({ number: 42, title: 'Add cool feature', repo: 'acme/app' });
/** Same number, other repository. */
const TWIN = listPr({ number: 42, title: 'Site change', repo: 'acme/site' });
const DETAIL = { owner: 'acme', repo: 'app', number: 42 };
const POP_OUT = { owner: 'acme', repo: 'app', number: 42 };

function row(key = 'acme/app#42') {
  return document.querySelector<HTMLElement>(`.bd-wb-row[data-pr-key="${key}"]`)!;
}

describe('PrRow', () => {
  beforeEach(() => {
    showPrMock.mockClear();
    openPrDetailMock.mockClear();
    useUiStore.setState({ selectedPrNumber: null, selectedPrKey: null });
    render(
      <>
        <PrRow prWithChecks={PR} />
        <PrRow prWithChecks={TWIN} />
      </>,
    );
  });

  afterEach(cleanup);

  it('selects and opens the PR (showPr) on click, at once', () => {
    fireEvent.click(row());
    expect(useUiStore.getState().selectedPrKey).toBe('acme/app#42');
    // Callers that only know the number still read it.
    expect(useUiStore.getState().selectedPrNumber).toBe(42);
    expect(row()).toHaveAttribute('data-selected', 'true');
    expect(showPrMock).toHaveBeenCalledTimes(1);
    expect(showPrMock).toHaveBeenCalledWith(DETAIL);
    expect(openPrDetailMock).not.toHaveBeenCalled();
  });

  it('selects by owner/repo#number, so a same-numbered PR elsewhere stays unselected', () => {
    fireEvent.click(row());
    expect(row('acme/site#42')).not.toHaveAttribute('data-selected');
    fireEvent.click(row('acme/site#42'));
    expect(row('acme/site#42')).toHaveAttribute('data-selected', 'true');
    expect(row()).not.toHaveAttribute('data-selected');
  });

  it('opens the PR on Enter and Space from the focused row', () => {
    fireEvent.keyDown(row(), { key: 'Enter' });
    fireEvent.keyDown(row(), { key: ' ' });
    expect(showPrMock).toHaveBeenCalledTimes(2);
    expect(showPrMock).toHaveBeenCalledWith(DETAIL);
  });

  it('opens the pop-out on Ctrl+click and Cmd+click, and selects the row', () => {
    fireEvent.click(row(), { ctrlKey: true });
    fireEvent.click(row(), { metaKey: true });
    expect(openPrDetailMock).toHaveBeenCalledTimes(2);
    expect(openPrDetailMock).toHaveBeenCalledWith(POP_OUT);
    expect(showPrMock).not.toHaveBeenCalled();
    expect(row()).toHaveAttribute('data-selected', 'true');
  });

  it('opens the pop-out on Ctrl+Enter from the focused row', () => {
    fireEvent.keyDown(row(), { key: 'Enter', ctrlKey: true });
    expect(openPrDetailMock).toHaveBeenCalledWith(POP_OUT);
    expect(showPrMock).not.toHaveBeenCalled();
  });

  it('opens the pop-out on middle-click', () => {
    fireEvent(row(), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(openPrDetailMock).toHaveBeenCalledWith(POP_OUT);
    expect(showPrMock).not.toHaveBeenCalled();
  });

  it('ignores other auxiliary buttons', () => {
    fireEvent(row(), new MouseEvent('auxclick', { bubbles: true, button: 3 }));
    expect(openPrDetailMock).not.toHaveBeenCalled();
  });

  it('labels the row with its title and number', () => {
    expect(row()).toHaveAccessibleName('Add cool feature, #42');
  });

  it('opens the context menu on right-click, with "Open in window" in the Workbench layout', () => {
    const settings = useSettingsStore.getState().settings;
    act(() => {
      useSettingsStore.setState({
        settings: { ...settings, ui: { ...settings.ui } },
      });
    });
    fireEvent.contextMenu(row(), { clientX: 10, clientY: 10 });
    const item = screen.getByRole('menuitem', { name: 'Open in window' });
    fireEvent.click(item);
    expect(openPrDetailMock).toHaveBeenCalledWith(POP_OUT);
    act(() => {
      useSettingsStore.setState({ settings });
    });
  });
});

describe('PrRow action slot', () => {
  /** A review is requested from me. */
  const REVIEW = listPr({
    number: 7,
    title: 'Needs my eyes',
    repo: 'acme/app',
    author: 'mira',
    requestedReviewers: [FIXTURE_ME],
  });
  /** Approved, green, mergeable. */
  const MERGE = listPr({
    number: 8,
    title: 'Ready to go',
    repo: 'acme/app',
    reviewStatus: 'approved',
  });

  beforeEach(() => {
    showPrMock.mockClear();
    mergeMock.mockReset();
    usePrStore.setState({ username: FIXTURE_ME, teams: [] });
    useQuickReviewStore.getState().endSession();
  });
  afterEach(() => {
    cleanup();
    useQuickReviewStore.getState().endSession();
  });

  const slot = (key: string) =>
    document.querySelector(`.bd-wb-row[data-pr-key="${key}"] .bd-row-action`);

  it('replaces Review with Merge after my completed approval, even with a remaining request', () => {
    const approved: PullRequestWithChecks = {
      ...REVIEW,
      pullRequest: {
        ...REVIEW.pullRequest,
        reviewStatus: 'approved',
        latestReviews: [{ authorLogin: FIXTURE_ME, state: 'approved' }],
      },
    };
    expect(rowActionFor(approved, FIXTURE_ME)).toBe('merge');
    render(<PrRow prWithChecks={approved} />);
    expect(screen.queryByRole('button', { name: 'Review #7' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge' })).toBeInTheDocument();
  });

  it('offers Review again when new commits invalidate my approval', () => {
    const updated: PullRequestWithChecks = {
      ...REVIEW,
      pullRequest: {
        ...REVIEW.pullRequest,
        headSha: 'new-head',
        reviewStatus: 'pending',
        latestReviews: [{ authorLogin: FIXTURE_ME, state: 'approved', commitSha: 'reviewed-head' }],
      },
    };
    expect(rowActionFor(updated, FIXTURE_ME)).toBe('review');
  });

  it.each([
    ['a review requested from me', REVIEW, 'review'],
    ['an approved, green PR', MERGE, 'merge'],
    [
      'an approved, green PR with a remaining review request',
      listPr({
        number: 5,
        title: 'x',
        repo: 'a/b',
        author: 'mira',
        reviewStatus: 'approved',
        requestedReviewers: [FIXTURE_ME],
      }),
      'merge',
    ],
    [
      'a failing PR (rerun)',
      listPr({ number: 1, title: 'x', repo: 'a/b', checks: { total: 3, fail: 1 } }),
      null,
    ],
    [
      "a dependency bot's PR (approve, in place of review)",
      listPr({
        number: 10,
        title: 'Bump lodash from 4.17.20 to 4.17.21',
        repo: 'a/b',
        author: 'dependabot',
        requestedReviewers: [FIXTURE_ME],
      }),
      'approve',
    ],
    [
      "a dependency bot's ready PR (merge)",
      listPr({
        number: 11,
        title: 'Bump lodash from 4.17.20 to 4.17.21',
        repo: 'a/b',
        author: 'dependabot[bot]',
        reviewStatus: 'approved',
      }),
      'merge',
    ],
    [
      "a dependency bot's PR with conflicts",
      listPr({
        number: 12,
        title: 'Bump lodash from 4.17.20 to 4.17.21',
        repo: 'a/b',
        author: 'renovate',
        mergeable: false,
      }),
      null,
    ],
    ['my PR waiting on review (checkout)', listPr({ number: 2, title: 'x', repo: 'a/b' }), null],
    [
      'a PR by someone else (open)',
      listPr({ number: 3, title: 'x', repo: 'a/b', author: 'sasha' }),
      null,
    ],
    [
      'a merged PR',
      listPr({ number: 4, title: 'x', repo: 'a/b', reviewStatus: 'approved', mergedHoursAgo: 1 }),
      null,
    ],
  ] as const)('%s gets %s', (_label, pr, expected) => {
    expect(rowActionFor(pr, FIXTURE_ME)).toBe(expected);
    render(<PrRow prWithChecks={pr} />);
    const key = `${pr.pullRequest.repoOwner}/${pr.pullRequest.repoName}#${pr.pullRequest.number}`;
    if (expected)
      expect(slot(key)?.querySelector(`[data-row-action="${expected}"]`)).not.toBeNull();
    else expect(slot(key)).toBeNull();
  });

  it('puts the slot beside the row, never inside its role="button"', () => {
    render(<PrRow prWithChecks={REVIEW} />);
    const button = screen.getByRole('button', { name: 'Review #7' });
    expect(button.closest('[role="button"]')).toBeNull();
    const wrap = button.closest('.bd-wb-rowwrap');
    expect(wrap).toHaveAttribute('data-key', 'acme/app#7');
    expect(wrap?.querySelector('.bd-wb-row')).not.toHaveAttribute('data-key');
    // Tab order: the review queue's circle, the row, then its action.
    const tabbables = [...wrap!.querySelectorAll<HTMLElement>('[tabindex="0"], button')];
    expect(tabbables.map((el) => el.className.split(' ')[0])).toEqual([
      'bd-queue-toggle',
      'bd-wb-row',
      'bd-btn',
    ]);
  });

  it('keeps the wrapper when a PR has no action, so the row does not remount', () => {
    const own = listPr({ number: 2, title: 'x', repo: 'a/b' });
    render(<PrRow prWithChecks={own} />);
    expect(document.querySelector('.bd-wb-rowwrap')).not.toBeNull();
    expect(document.querySelector('.bd-row-action')).toBeNull();
  });

  it('Review opens Quick Review for the PR without opening the row', () => {
    render(<PrRow prWithChecks={REVIEW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review #7' }));
    expect(useQuickReviewStore.getState().state).toBe('reviewing');
    expect(useQuickReviewStore.getState().queue).toEqual([REVIEW]);
    expect(showPrMock).not.toHaveBeenCalled();
  });

  it('Enter on the slot button does not open the row', () => {
    render(<PrRow prWithChecks={REVIEW} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Review #7' }), { key: 'Enter' });
    expect(showPrMock).not.toHaveBeenCalled();
  });

  it('Merge fills while it runs, then reads Merged', async () => {
    let resolve: (ok: boolean) => void = () => {};
    mergeMock.mockReturnValue(new Promise<boolean>((r) => (resolve = r)));
    render(<PrRow prWithChecks={MERGE} />);
    const button = screen.getByRole('button', { name: 'Merge' });
    fireEvent.click(button);
    expect(mergeMock).toHaveBeenCalledWith({
      repoOwner: 'acme',
      repoName: 'app',
      number: 8,
      title: 'Ready to go',
      htmlUrl: 'https://github.com/acme/app/pull/8',
      headSha: 'sha8',
    });
    expect(button).toHaveAttribute('data-progress', 'busy');
    expect(button).toHaveTextContent('Merging');
    expect(showPrMock).not.toHaveBeenCalled();
    await act(async () => resolve(true));
    expect(button).toHaveAttribute('data-progress', 'done');
    expect(button).toHaveTextContent('Merged');
  });

  it('a failed merge goes back to rest', async () => {
    mergeMock.mockResolvedValue(false);
    render(<PrRow prWithChecks={MERGE} />);
    const button = screen.getByRole('button', { name: 'Merge' });
    await act(async () => fireEvent.click(button));
    expect(button).toHaveAttribute('data-progress', 'idle');
    expect(button).toHaveTextContent('Merge');
  });
});

describe('PrRow with a shared CI failure', () => {
  const SCOPE = 'github.com||acme/app';
  /** Red from one Actions job, waiting on my review. */
  function redPr(number: number, jobId: number): PullRequestWithChecks {
    const pr = listPr({
      number,
      title: `Red ${number}`,
      repo: 'acme/app',
      author: 'mira',
      requestedReviewers: [FIXTURE_ME],
      reviewStatus: 'pending',
      checks: { total: 4, fail: 1 },
    });
    return {
      ...pr,
      failedCheckNames: ['e2e'],
      ciJobs: [{ id: jobId, kind: 'actions', name: 'e2e', runId: 1, conclusion: 'failure' }],
    };
  }
  const first = redPr(7, 701);
  const second = redPr(8, 801);

  function seed(defaultBranchRuns: number[]) {
    usePrStore.setState({ pullRequests: [first, second], username: FIXTURE_ME, teams: [] });
    useCiFailuresStore.setState({
      loaded: true,
      groups: [
        makeGroup({
          id: 'g-checkout',
          scope: SCOPE,
          title: 'checkout > pays with card',
          prNumbers: [7, 8],
          prJobIds: [701, 801],
          defaultBranchRuns,
          occurrenceCount: 2,
        }),
      ],
    });
  }

  beforeEach(() => showGroupPrsMock.mockClear());
  afterEach(() => {
    cleanup();
    useCiFailuresStore.setState({ groups: [] });
  });

  it('names the failure and how many open PRs it fails', () => {
    seed([]);
    render(<PrRow prWithChecks={first} />);
    const marker = document.querySelector('[data-ci-marker]');
    expect(marker).toHaveTextContent('checkout > pays with card');
    expect(marker).toHaveTextContent('2 PRs');
    expect(marker).not.toHaveAttribute('data-not-caused');
    // Its failure may be its own: red still hides the review.
    expect(rowActionFor(first, FIXTURE_ME)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review #7' })).toBeNull();
  });

  it("says a failure that is also on the base branch is not the PR's, and keeps its review", () => {
    seed([4812]);
    render(<PrRow prWithChecks={first} />);
    const marker = document.querySelector('[data-ci-marker]');
    expect(marker).toHaveAttribute('data-not-caused', 'true');
    expect(marker).toHaveTextContent('Not caused by this PR');
    expect(marker?.getAttribute('aria-label')).toContain(
      'CI red, not caused by this PR: also fails on main',
    );
    expect(screen.getByRole('button', { name: 'Review #7' })).toBeInTheDocument();
  });

  it('shows the whole failure when its name is cut off', async () => {
    seed([4812]);
    render(<PrRow prWithChecks={first} />);
    const name = document.querySelector<HTMLElement>('.bd-ci-marker__name')!;
    Object.defineProperty(name, 'scrollWidth', { configurable: true, value: 600 });
    Object.defineProperty(name, 'clientWidth', { configurable: true, value: 90 });
    fireEvent.mouseEnter(name);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('checkout > pays with card');
    expect(tooltip).toHaveTextContent('fails 2 open PRs and main');
    expect(tooltip).toHaveTextContent('Not caused by this PR: also fails on main');
    expect(tooltip).toHaveTextContent('Click to show the 2 PRs it fails');
  });

  it('narrows the list to the failure on a marker click without opening the PR', () => {
    seed([]);
    render(<PrRow prWithChecks={first} />);
    fireEvent.click(document.querySelector('[data-ci-marker]')!);
    expect(showGroupPrsMock).toHaveBeenCalledWith({
      groupId: 'g-checkout',
      title: 'checkout > pays with card',
      scope: SCOPE,
      prNumbers: [7, 8],
    });
    expect(showPrMock).not.toHaveBeenCalled();
  });

  it('shows no marker once the failed job passed on a new push', () => {
    seed([]);
    const pushed = { ...first, ciJobs: [{ ...first.ciJobs![0]!, id: 702 }] };
    render(<PrRow prWithChecks={pushed} />);
    expect(document.querySelector('[data-ci-marker]')).toBeNull();
  });
});
