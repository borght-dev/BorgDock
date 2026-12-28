import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPRFiles, getPRReviewDetails } from '@/services/github/pulls';
import { openPlanWindow, readPlan } from '@/services/plans/read';
import { useQuickReviewStore } from '@/stores/quick-review-store';
import type { PullRequestWithChecks } from '@/types';
import { QuickReviewOverlay } from '../QuickReviewOverlay';
import { makePr, resetSeq } from './helpers';

vi.mock('@/services/plans/read', async (original) => ({
  ...(await original<typeof import('@/services/plans/read')>()),
  readPlan: vi.fn(),
  openPlanWindow: vi.fn(),
}));
vi.mock('@/services/github/pulls', () => ({ getPRFiles: vi.fn(), getPRReviewDetails: vi.fn() }));
vi.mock('@/services/github/reviews', () => ({
  getAllComments: vi.fn().mockResolvedValue([]),
  getReviews: vi.fn().mockResolvedValue([]),
}));
// One stable object: a new client per call re-runs effects that depend on it forever.
const client = vi.hoisted(() => ({ account: 'reviewer', get: vi.fn() }));
vi.mock('@/services/github/singleton', () => ({ getClientForRepo: () => client }));
vi.mock('@/stores/pr-store', () => {
  const state = () => ({
    needsMyReview: () => [] as PullRequestWithChecks[],
    pullRequests: [] as PullRequestWithChecks[],
    username: 'reviewer',
    refreshPr: vi.fn().mockResolvedValue(null),
    recordApproval: vi.fn(),
  });
  return {
    usePrStore: Object.assign(
      (selector: (s: ReturnType<typeof state>) => unknown) => selector(state()),
      { getState: state },
    ),
  };
});
vi.mock('@/hooks/useSyntaxHighlight', () => ({ useSyntaxHighlight: () => null }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));

const HUB = 'https://plans.example.com/plan-documents';
const PLAN = `## Plan: *Discount codes*\n**[HTML](${HUB}/discounts)** - **[PDF](${HUB}/discounts.pdf)** - **[MARKDOWN](${HUB}/discounts.md)**`;
const file = (name: string) => ({
  filename: name,
  sha: name,
  status: 'modified',
  additions: 1,
  deletions: 0,
  patch: '@@ -1,1 +1,2 @@\n context();\n+added();',
});
const files = [file('src/a.ts'), file('src/b.ts')];

/** The review snapshot is cached per number and head, so a PR of another test never answers. */
let number = 480;

async function openWalk(body: string) {
  number += 1;
  const pr = makePr({
    number,
    repoOwner: 'acme',
    repoName: 'shop',
    changedFiles: 2,
    body,
  });
  vi.mocked(getPRReviewDetails).mockResolvedValue({ pr: pr.pullRequest, baseSha: 'base' });
  vi.mocked(getPRFiles).mockResolvedValue(files);
  useQuickReviewStore.getState().startSinglePr(pr);
  render(<QuickReviewOverlay />);
  const start = () => screen.getByRole('button', { name: 'Review files' });
  await waitFor(() => expect(start()).toBeEnabled());
  return () => fireEvent.click(start());
}
function press(key: string) {
  fireEvent.keyDown(document, { key });
}
const walk = () => screen.getByRole('region', { name: 'File walk' });
/** The header's chip; the folded rail has a Plan button as well. */
const chip = () => walk().querySelector<HTMLElement>('.qr-prhead__plan')!;
const plan = () => screen.findByRole('heading', { name: 'The plan' });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetSeq();
  document.documentElement.classList.add('reduce-motion');
  useQuickReviewStore.getState().endSession();
  useQuickReviewStore.setState({ documents: {}, activity: {} });
  vi.mocked(readPlan).mockResolvedValue({ text: '# The plan', ageSeconds: 0 });
  vi.mocked(openPlanWindow).mockResolvedValue(undefined);
  client.get.mockRejectedValue(new Error('Unavailable'));
});
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('reduce-motion');
});

describe('the plan beside the diff', () => {
  it('opens with 5 or the Plan chip, next to the file being read', async () => {
    (await openWalk(PLAN))();
    expect(readPlan).not.toHaveBeenCalled();
    press('5');
    expect(await plan()).toBeInTheDocument();
    expect(within(walk()).getByRole('tab', { name: 'Plan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(walk()).toHaveAttribute('data-context', 'open');
    expect(chip()).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chip());
    expect(walk()).toHaveAttribute('data-context', 'rail');
    fireEvent.click(chip());
    expect(await plan()).toBeInTheDocument();
  });

  it('opens from the card, in the walk', async () => {
    await openWalk(PLAN);
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(await plan()).toBeInTheDocument();
    expect(walk()).toHaveAttribute('data-panel', 'plan');
  });

  it("takes the diff's place with Expand, until Escape or the next file", async () => {
    (await openWalk(PLAN))();
    press('5');
    await plan();
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    expect(walk()).toHaveAttribute('data-context', 'wide');
    press('Escape');
    expect(walk()).toHaveAttribute('data-context', 'open');
    expect(walk()).toHaveAttribute('data-state', 'open');

    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    press('n');
    expect(walk()).toHaveAttribute('data-context', 'open');
    expect(within(walk()).getByRole('tab', { name: 'Plan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it("scrolls the plan with J while it has the diff's place", async () => {
    (await openWalk(PLAN))();
    press('5');
    await plan();
    const scrollBy = vi.fn();
    document.querySelector<HTMLElement>('.bd-plan__scroll')!.scrollBy = scrollBy;
    press('j');
    expect(scrollBy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    press('j');
    expect(scrollBy).toHaveBeenCalledWith(0, 72);
  });

  it('pops the plan out under the name of its pull request', async () => {
    (await openWalk(PLAN))();
    press('5');
    await plan();
    fireEvent.click(screen.getByRole('button', { name: 'Pop out' }));
    expect(openPlanWindow).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Discount codes', url: `${HUB}/discounts` }),
      `acme/shop #${number}`,
    );
  });

  it('is not there for a pull request without a plan', async () => {
    (await openWalk('Just a fix.'))();
    expect(screen.queryByRole('button', { name: 'Plan' })).toBeNull();
    expect(within(walk()).queryByRole('tab', { name: 'Plan' })).toBeNull();
    press('5');
    expect(within(walk()).getByRole('tab', { name: 'Proof' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(readPlan).not.toHaveBeenCalled();
  });
});
