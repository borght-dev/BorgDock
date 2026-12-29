import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, reviewPrMock, mergeMock, showPrMock } = vi.hoisted(() => ({
  invokeMock: vi.fn((..._args: unknown[]) => Promise.resolve(undefined)),
  reviewPrMock: vi.fn(),
  mergeMock: vi.fn((..._args: unknown[]) => Promise.resolve(true)),
  showPrMock: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));
vi.mock('@/services/github/singleton', () => ({
  getClient: vi.fn(() => null),
  getClientForRepo: vi.fn(() => null),
}));
vi.mock('@/hooks/useClaudeActions', () => ({
  useClaudeActions: () => ({
    fixWithClaude: vi.fn(() => Promise.resolve()),
    monitorPr: vi.fn(),
    resolveConflicts: vi.fn(),
  }),
}));
vi.mock('@/services/pr-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/pr-actions')>()),
  reviewPr: reviewPrMock,
  mergePrWithToast: mergeMock,
}));
vi.mock('@/services/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/navigation')>()),
  showPr: showPrMock,
}));

import { FIXTURE_ME, listPr, workbenchPrs } from '@/components/pr/__fixtures__/pr-list-data';
import { useKeyboardNav } from '@/hooks/useKeyboardNav';
import { usePrStore } from '@/stores/pr-store';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useUiStore } from '@/stores/ui-store';
import type { PullRequestWithChecks } from '@/types';
import { FocusList } from '../FocusList';

// To the minute, like the clock the Focus rows use, so ages read the same.
const NOW = Math.floor(Date.now() / 60_000) * 60_000;
const SETTINGS = useSettingsStore.getState().settings;

function seed({ prs = workbenchPrs(NOW), closed = [] as PullRequestWithChecks[] } = {}) {
  useSettingsStore.setState({ settings: SETTINGS });
  usePrStore.setState({
    pullRequests: prs,
    closedPullRequests: closed,
    filter: 'all',
    searchQuery: '',
    username: FIXTURE_ME,
    teams: [],
    reviewRequestTimestamps: {},
    isPolling: false,
    lastPollTime: new Date(NOW),
  });
  useUiStore.setState({
    activeSection: 'focus',
    focusFilter: 'all',
    focusSnoozes: {},
    selectedPrKey: null,
    selectedPrNumber: null,
    viewStack: [{ kind: 'list' }],
  });
}

function tally(): string {
  return document.querySelector('[data-merged-today]')?.getAttribute('data-merged-today') ?? '';
}

describe('Focus', () => {
  beforeEach(() => {
    document.documentElement.classList.add('reduce-motion');
    vi.clearAllMocks();
    seed();
  });

  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove('reduce-motion');
  });

  function rows(): number[] {
    return [...document.querySelectorAll<HTMLElement>('.bd-focus-list .bd-wb-row')].map((r) =>
      Number(r.dataset.prNumber),
    );
  }

  function tabs() {
    return screen.getByRole('tablist', { name: 'Filter Focus' });
  }

  function tab(label: RegExp) {
    return within(tabs()).getByRole('tab', { name: label });
  }

  it('lists the Focus PRs with a reason each, and says why the others are left out', () => {
    render(<FocusList />);
    // Renovate's draft scores nothing and needs no one: it stays in Pull requests.
    expect(rows()).toHaveLength(17);
    expect(rows()).not.toContain(84);
    const row479 = document.querySelector('.bd-wb-row[data-pr-number="479"]')!;
    expect(row479.querySelector('[data-focus-reason]')?.textContent).toBe(
      'mira asked for your review 5 h ago.',
    );

    fireEvent.click(screen.getByRole('button', { name: '1 left out' }));
    const card = screen.getByRole('dialog', { name: '1 left out' });
    expect(card).toHaveTextContent('Focus shows 17 of 18 open pull requests.');
  });

  it('keeps the ages moving while no sync succeeds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    try {
      render(<FocusList />);
      const reason = () =>
        document.querySelector('[data-pr-number="479"] [data-focus-reason]')?.textContent;
      expect(reason()).toBe('mira asked for your review 5 h ago.');
      act(() => {
        vi.advanceTimersByTime(3 * 3_600_000);
      });
      expect(reason()).toBe('mira asked for your review 8 h ago.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts Start Quick Review in the toolbar, with the size of its queue', () => {
    const startSession = vi.fn();
    useQuickReviewStore.setState({ startSession });
    render(<FocusList />);
    const button = screen.getByRole('button', { name: /^Start Quick Review, \d+ pull requests$/ });
    expect(button.closest('.bd-focus-bar')).not.toBeNull();
    fireEvent.click(button);
    expect(startSession).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent(String(startSession.mock.calls[0]![0].length));
  });

  it('has no List / Board switch', () => {
    render(<FocusList />);
    expect(screen.queryByRole('group', { name: 'Focus layout' })).toBeNull();
    expect(document.querySelector('[data-focus-board]')).toBeNull();
  });

  it('the tabs filter the list, and Everything resets it', () => {
    render(<FocusList />);
    expect(tab(/^Needs you/).textContent).toBe('Needs you5');
    expect(tab(/^Waiting on others/).textContent).toBe('Waiting on others4');
    expect(tab(/^Ready to merge/).textContent).toBe('Ready to merge2');
    expect(tab(/^Stale/).textContent).toBe('Stale6');
    expect(tab(/^Everything/).textContent).toBe('Everything17');

    fireEvent.click(tab(/^Ready to merge/));
    expect(rows()).toEqual([482, 3655]);
    expect(tab(/^Ready to merge/).getAttribute('aria-selected')).toBe('true');
    expect(useUiStore.getState().focusFilter).toBe('ready');

    fireEvent.click(tab(/^Needs you/));
    expect(rows().sort((a, b) => a - b)).toEqual([86, 88, 471, 479, 3668]);

    fireEvent.click(tab(/^Everything/));
    expect(rows()).toHaveLength(17);
  });

  it('a snoozed row offers Bring back next to Review', async () => {
    useUiStore.setState({ focusSnoozes: { 'borght-dev/BorgDock#479': Date.now() + 60_000 } });
    render(<FocusList />);
    const row = () =>
      document.querySelector<HTMLElement>('.bd-wb-rowwrap[data-key="borght-dev/BorgDock#479"]')!;
    expect(row().querySelector('[data-focus-reason]')?.textContent).toBe('Snoozed until tomorrow.');
    expect(row().querySelector('[data-row-action="review"]')).not.toBeNull();
    fireEvent.click(within(row()).getByRole('button', { name: 'Bring #479 back to Needs you' }));
    await waitFor(() =>
      expect(useUiStore.getState().focusSnoozes['borght-dev/BorgDock#479']).toBeUndefined(),
    );
    expect(row().querySelector('[data-row-action="unsnooze"]')).toBeNull();
  });

  it('counts only my merges in Merged today', () => {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const sinceMidnight = (Date.now() - midnight.getTime()) / 3_600_000;
    const mine = listPr(
      { number: 900, title: 'Mine', repo: 'a/b', mergedHoursAgo: sinceMidnight / 2 },
      NOW,
    );
    const theirs = listPr(
      {
        number: 901,
        title: 'Theirs',
        repo: 'a/b',
        author: 'mira',
        mergedHoursAgo: sinceMidnight / 2,
      },
      NOW,
    );
    seed({ closed: [mine, theirs] });
    render(<FocusList />);
    expect(tally()).toBe('1');
  });
});

describe('Focus keys', () => {
  function Harness() {
    useKeyboardNav();
    return <FocusList />;
  }

  function press(key: string) {
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    });
  }

  function selected(): number | null {
    const el = document.querySelector<HTMLElement>('.bd-wb-row[data-selected="true"]');
    return el ? Number(el.dataset.prNumber) : null;
  }

  beforeEach(() => {
    document.documentElement.classList.add('reduce-motion');
    vi.clearAllMocks();
    seed();
  });

  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove('reduce-motion');
  });

  it('M in the filtered list merges the selected row, not the one at that index', () => {
    const queueMerge = vi.fn();
    (window as unknown as Record<string, unknown>).__borgdockQueueMerge = queueMerge;
    try {
      render(<Harness />);
      fireEvent.click(
        within(screen.getByRole('tablist', { name: 'Filter Focus' })).getByRole('tab', {
          name: /^Ready to merge/,
        }),
      );
      press('j');
      press('j');
      expect(selected()).toBe(3655);
      press('m');
      expect(queueMerge).toHaveBeenCalledTimes(1);
      expect(queueMerge).toHaveBeenCalledWith('initech', 'atlas-api', 3655, 'sha3655');
    } finally {
      delete (window as unknown as Record<string, unknown>).__borgdockQueueMerge;
    }
  });

  it('Enter on a button or a tab is theirs, not the selected row', () => {
    render(<Harness />);
    press('j');
    expect(selected()).not.toBeNull();
    const targets = [
      screen.getByRole('button', { name: /^Start Quick Review/ }),
      within(screen.getByRole('tablist', { name: 'Filter Focus' })).getByRole('tab', {
        name: /^Stale/,
      }),
      screen.getByRole('button', { name: '1 left out' }),
    ];
    for (const target of targets) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      act(() => {
        target.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
    }
    expect(showPrMock).not.toHaveBeenCalled();
    // Enter from the page still opens the selected row.
    press('Enter');
    expect(showPrMock).toHaveBeenCalledTimes(1);
  });

  it('R starts Quick Review for the selected row', () => {
    const startSinglePr = vi.fn();
    useQuickReviewStore.setState({ startSinglePr });
    render(<Harness />);
    press('j');
    press('j');
    const second = selected();
    press('r');
    expect(startSinglePr).toHaveBeenCalledTimes(1);
    expect(startSinglePr.mock.calls[0]![0].pullRequest.number).toBe(second);
  });
});
