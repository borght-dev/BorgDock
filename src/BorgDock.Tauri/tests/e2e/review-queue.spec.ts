import { expect, type Page, test } from '@playwright/test';
import { bootApp, seedMainWindow } from './helpers/test-utils';

/**
 * The review queue (design/review-queue/mockups.html, direction A): the
 * circle on every PR row, the Queue tab in my order, Q and Alt+arrows, and
 * the way through the queue on a PR's page.
 */

const NOW = Date.parse('2026-05-08T10:00:00Z'); // the frozen e2e clock
const HOUR = 60 * 60 * 1000;

function makePr(number: number, author: string, title: string): unknown {
  return {
    pullRequest: {
      number,
      title,
      headRef: `feature/${number}`,
      headSha: `sha${number}`,
      baseRef: 'main',
      authorLogin: author,
      authorAvatarUrl: '',
      state: 'open',
      createdAt: new Date(NOW - (number + 48) * HOUR).toISOString(),
      updatedAt: new Date(NOW - number * HOUR).toISOString(),
      isDraft: false,
      mergeable: true,
      htmlUrl: `https://github.com/test-org/borgdock/pull/${number}`,
      body: '',
      repoOwner: 'test-org',
      repoName: 'borgdock',
      reviewStatus: 'none',
      commentCount: 0,
      labels: [],
      additions: 10 * number,
      deletions: number,
      changedFiles: 2,
      commitCount: 1,
      requestedReviewers: ['test-user'],
    },
    overallStatus: 'green',
    failedCheckNames: [],
    failedCheckSuiteIds: [],
    pendingCheckNames: [],
    passedCount: 4,
    skippedCount: 0,
    totalCheckCount: 4,
  };
}

const PRS = [
  makePr(11, 'mira', 'Importer: read an empty optional date as no value'),
  makePr(12, 'mira', 'Quotes: recover missing prices from the supplier feed'),
  makePr(13, 'sasha', 'Cart: keep the basket when the session renews'),
  makePr(14, 'jules', 'API: page the order history query'),
];

async function boot(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await bootApp(page, '', 'happy-path');
  await seedMainWindow(page, { prs: PRS });
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: /^Pull requests/ })
    .click();
  await expect(page.locator('.bd-wb-list .bd-wb-row')).toHaveCount(PRS.length);
}

const circle = (page: Page, number: number) =>
  page.locator(`.bd-wb-rowwrap:has([data-pr-number="${number}"]) .bd-queue-toggle`);
const queueTab = (page: Page) => page.getByRole('tab', { name: /^Queue/ });
const queueRows = (page: Page) => page.locator('[data-review-queue] .bd-wb-row[data-pr-key]');

test('the circle queues PRs, Shift-click adds the rows between, the Queue tab keeps my order', async ({
  page,
}) => {
  await boot(page);
  await circle(page, 13).hover();
  await circle(page, 13).click();
  await expect(circle(page, 13)).toHaveAttribute('data-place', '1');
  await expect(
    page.locator('.bd-wb-list .bd-wb-row[data-pr-number="13"] .bd-wb-row__meta'),
  ).toContainText('in your queue');

  // Shift-click from #13 down to #11 adds the rows between (#12, #11), in the order drawn.
  const order = await page
    .locator('.bd-wb-list .bd-wb-row[data-pr-number]')
    .evaluateAll((rows) => rows.map((row) => Number((row as HTMLElement).dataset.prNumber)));
  const last = order[order.length - 1]!;
  await circle(page, last).hover();
  await circle(page, last).click({ modifiers: ['Shift'] });
  await expect(queueTab(page).locator('.bd-prl-tab__count')).toHaveText(
    String(order.slice(order.indexOf(13)).length),
  );
  await expect(page.locator('[data-review-queue-start]')).toContainText('Review queue');

  await queueTab(page).click();
  await expect(queueRows(page).first()).toHaveAttribute('data-pr-number', '13');
  await page.screenshot({ path: 'test-results/review-queue-tab.png' });

  // Leaving Pull requests and coming back keeps the queue and the tab.
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: /^Focus/ })
    .click();
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: /^Pull requests/ })
    .click();
  await expect(queueTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(queueRows(page).first()).toHaveAttribute('data-pr-number', '13');
});

test('Q toggles the selected row; Alt+arrows reorder the queue; × takes one out', async ({
  page,
}) => {
  await boot(page);
  await page.keyboard.press('j');
  const first = page.locator('.bd-wb-list .bd-wb-row[data-selected="true"]');
  const firstNumber = Number(await first.getAttribute('data-pr-number'));
  await page.keyboard.press('q');
  await expect(circle(page, firstNumber)).toHaveAttribute('data-place', '1');
  await page.keyboard.press('j');
  const second = Number(
    await page.locator('.bd-wb-list .bd-wb-row[data-selected="true"]').getAttribute('data-pr-number'),
  );
  await page.keyboard.press('q');
  await expect(circle(page, second)).toHaveAttribute('data-place', '2');

  await queueTab(page).click();
  await expect(queueRows(page)).toHaveCount(2);
  // Select the second queued PR and move it up.
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(queueRows(page).first()).toHaveAttribute('data-pr-number', String(second));

  const row = page.locator(`[data-review-queue] .bd-rq-item[data-rq-key="test-org/borgdock#${second}"]`);
  await row.hover();
  await row.getByRole('button', { name: `Take #${second} out of the queue` }).click();
  await expect(queueRows(page)).toHaveCount(1);
});

test('a queued PR page says where it is in the queue and Shift+J opens the next', async ({
  page,
}) => {
  await boot(page);
  for (const number of [12, 14]) {
    await circle(page, number).hover();
    await circle(page, number).click();
  }
  await page.locator('.bd-wb-list .bd-wb-row[data-pr-number="12"] .bd-wb-row__title').click();
  const nav = page.getByRole('group', { name: 'Your review queue' });
  await expect(nav).toContainText('1');
  await expect(nav).toContainText('of 2 in your queue');
  await expect(page.locator('[data-action-bar-action="queue"]')).toContainText('In your queue');
  await page.screenshot({ path: 'test-results/review-queue-pr-page.png' });

  await page.keyboard.press('Shift+J');
  await expect(page.locator('.bd-detail__head')).toHaveAttribute(
    'data-pr-key',
    'test-org/borgdock#14',
  );
  await expect(nav).toContainText('of 2 in your queue');

  // Q on the page takes it out; the way through the queue goes with it.
  await page.keyboard.press('q');
  await expect(page.locator('[data-action-bar-action="queue"]')).toHaveText('Add to queue');
  await expect(nav).toHaveCount(0);
});
