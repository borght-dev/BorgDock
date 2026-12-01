import { expect, type Page, test } from '@playwright/test';
import { bootApp, seedMainWindow } from './helpers/test-utils';

/**
 * Focus (design/focus-overview/mockups.html): the tabs filter the list, the
 * page scrolls as one with the toolbar and tabs held in place, Merge on a
 * ready row runs to "Merged" and bumps the "Merged today" tally, and Review
 * opens Quick Review.
 *
 * The seeded user is `test-user` (the happy-path `check_github_auth`).
 */

const ME = 'test-user';
const NOW = Date.parse('2026-05-08T10:00:00Z'); // the frozen e2e clock
const HOUR = 60 * 60 * 1000;

interface Spec {
  number: number;
  author?: string;
  status?: 'red' | 'green';
  reviewStatus?: string;
  requestedReviewers?: string[];
  hoursAgo: number;
}

function makePr(spec: Spec): unknown {
  const status = spec.status ?? 'green';
  return {
    pullRequest: {
      number: spec.number,
      title: `Focus change ${spec.number}`,
      headRef: `feature/${spec.number}`,
      headSha: `sha${spec.number}`,
      baseRef: 'master',
      authorLogin: spec.author ?? ME,
      authorAvatarUrl: '',
      state: 'open',
      createdAt: new Date(NOW - (spec.hoursAgo + 48) * HOUR).toISOString(),
      updatedAt: new Date(NOW - spec.hoursAgo * HOUR).toISOString(),
      isDraft: false,
      mergeable: true,
      htmlUrl: `https://github.com/test-org/borgdock/pull/${spec.number}`,
      body: '',
      repoOwner: 'test-org',
      repoName: 'borgdock',
      reviewStatus: spec.reviewStatus ?? 'none',
      commentCount: 0,
      labels: [],
      additions: 10,
      deletions: 5,
      changedFiles: 2,
      commitCount: 1,
      requestedReviewers: spec.requestedReviewers ?? [],
    },
    overallStatus: status,
    failedCheckNames: status === 'red' ? ['ci / test'] : [],
    failedCheckSuiteIds: status === 'red' ? [1] : [],
    pendingCheckNames: [],
    passedCount: status === 'green' ? 12 : 11,
    skippedCount: 0,
    totalCheckCount: 12,
  };
}

/** Each PR's tab. */
const BUCKETS = {
  you: [1, 2, 3],
  wait: [6, 7],
  ready: [4, 5],
  stale: [8, 9],
};

const PRS = [
  // Needs you: my failing PR, a review requested from me, changes on mine.
  makePr({ number: 1, status: 'red', hoursAgo: 2 }),
  makePr({ number: 2, author: 'mira', requestedReviewers: [ME], hoursAgo: 3 }),
  makePr({ number: 3, reviewStatus: 'changesRequested', hoursAgo: 4 }),
  // Ready to merge: approved and green, mine and someone else's.
  makePr({ number: 4, reviewStatus: 'approved', hoursAgo: 5 }),
  makePr({ number: 5, author: 'sasha', reviewStatus: 'approved', hoursAgo: 30 }),
  // Waiting on others: someone else's quiet PR, mine waiting on a reviewer.
  makePr({ number: 6, author: 'jules', hoursAgo: 30 }),
  makePr({ number: 7, requestedReviewers: ['mira'], hoursAgo: 30 }),
  // Stale: no update in a week or more.
  makePr({ number: 8, author: 'sasha', hoursAgo: 10 * 24 }),
  makePr({ number: 9, hoursAgo: 12 * 24 }),
];

/** Accepts the merge of #4 and answers its refresh as merged; records the merge calls. */
async function routeMerge(page: Page) {
  const merges: string[] = [];
  await page.route(/api\.github\.com\/repos\/test-org\/borgdock\/pulls\/4(\/|\?|$)/, (route) => {
    const url = route.request().url();
    if (url.includes('/merge')) {
      merges.push(route.request().method());
      return route.fulfill({ status: 200, json: { merged: true, sha: 'merged4' } });
    }
    if (/\/(reviews|comments|files|commits)(\?|$)/.test(url)) return route.fulfill({ json: [] });
    return route.fulfill({
      json: {
        number: 4,
        title: 'Focus change 4',
        head: { sha: 'sha4', ref: 'feature/4' },
        base: { ref: 'master' },
        user: { login: ME },
        state: 'closed',
        merged_at: new Date(NOW).toISOString(),
        closed_at: new Date(NOW).toISOString(),
        created_at: new Date(NOW - 53 * HOUR).toISOString(),
        updated_at: new Date(NOW).toISOString(),
        html_url: 'https://github.com/test-org/borgdock/pull/4',
        draft: false,
        labels: [],
      },
    });
  });
  return merges;
}

async function bootFocus(page: Page) {
  await bootApp(page, '', 'happy-path');
  const merges = await routeMerge(page);
  await seedMainWindow(page, { prs: PRS });
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: /^Focus/ })
    .click();
  await expect(page.locator('.bd-focus-wb')).toBeVisible();
  return merges;
}

function rowNumbers(page: Page) {
  return page
    .locator('.bd-focus-list .bd-wb-row')
    .evaluateAll((rows) => rows.map((r) => Number((r as HTMLElement).dataset.prNumber)));
}

test('the tabs filter Focus, and Everything resets it', async ({ page }) => {
  await bootFocus(page);
  const rows = page.locator('.bd-focus-list .bd-wb-row');
  await expect(rows).toHaveCount(PRS.length);

  const tabs = page.getByRole('tablist', { name: 'Filter Focus' });
  for (const [bucket, label] of [
    ['you', /^Needs you/],
    ['wait', /^Waiting on others/],
    ['ready', /^Ready to merge/],
    ['stale', /^Stale/],
  ] as const) {
    await tabs.getByRole('tab', { name: label }).click();
    // The rows FLIP to the new tab: wait for the numbers, not just the count.
    await expect
      .poll(async () => (await rowNumbers(page)).sort((a, b) => a - b))
      .toEqual(BUCKETS[bucket]);
    await expect(tabs.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');
  }
  await page.screenshot({ path: test.info().outputPath('focus-list-stale.png') });
  await tabs.getByRole('tab', { name: /^Everything/ }).click();
  await expect(rows).toHaveCount(PRS.length);
  // The Board and its switch are gone.
  await expect(page.getByRole('group', { name: 'Focus layout' })).toHaveCount(0);
});

test('the page scrolls as one: the toolbar and the tabs stay in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await bootFocus(page);
  const section = page.locator('.bd-focus-wb');
  await section.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => section.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const top = await section.evaluate((el) => el.getBoundingClientRect().top);
  const bar = await page.locator('.bd-focus-bar').boundingBox();
  const tabs = await page.locator('.bd-focus-tabs').boundingBox();
  expect(Math.round(bar!.y)).toBe(Math.round(top));
  expect(Math.round(tabs!.y)).toBe(Math.round(bar!.y + bar!.height));
  // The last row is reachable.
  await expect(page.locator('.bd-focus-list .bd-wb-row').last()).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('focus-scrolled.png') });
});

test('Merge on a ready row completes and the Merged today tally increments', async ({
  page,
}) => {
  const merges = await bootFocus(page);
  const tally = page.locator('[data-merged-today]');
  await expect(tally).toHaveAttribute('data-merged-today', '0');

  const row = page.locator('.bd-wb-rowwrap', {
    has: page.locator('.bd-wb-row[data-pr-number="4"]'),
  });
  // The row's action shows on hover.
  await row.hover();
  await row.locator('[data-row-action="merge"]').click();
  await expect(tally).toHaveAttribute('data-merged-today', '1');
  await expect(page.locator('.bd-focus-done__count')).toHaveText('1');
  await expect(page.locator('.bd-wb-row[data-pr-number="4"]')).toHaveCount(0);
  expect(merges).toEqual(['PUT']);
});

test('Review on a row opens Quick Review for that PR', async ({ page }) => {
  await bootFocus(page);
  const row = page.locator('.bd-wb-rowwrap', {
    has: page.locator('.bd-wb-row[data-pr-number="2"]'),
  });
  await row.hover();
  await row.getByRole('button', { name: 'Review #2' }).click();
  const dialog = page.getByRole('dialog', { name: 'Quick Review' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('article', { name: 'Pull request #2' })).toBeVisible();
  // Review opened Quick Review, not the detail view.
  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '1');
});
