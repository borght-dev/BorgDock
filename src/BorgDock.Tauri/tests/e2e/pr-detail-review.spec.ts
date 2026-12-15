import { expect, test, type Page } from '@playwright/test';
import type { PullRequestWithChecks } from '../../src/types';
import { getInvokeLog } from './helpers/mock-tauri';
import { SAMPLE_PRS } from './helpers/seed';
import { bootApp } from './helpers/test-utils';

const filenames = [
  'Atlas/Atlas.Portal/src/components/planboard/PlanboardScheduler.test.tsx',
  'Atlas/Atlas.Portal/src/components/planboard/PlanboardScheduler.tsx',
  'Atlas/Atlas.Portal/src/components/planboard/bryntum-atlas-theme.scss',
  'Atlas/Atlas.Portal/e2e/tests/planboard/planboard-order-tooltip-drag-suppression.spec.ts',
  'Atlas/Atlas.Portal/e2e/test-mapping.json',
  'docs/customer/operations/planboard.md',
  'docs/internal/features/planboard.md',
  'Atlas.Tests/PlanboardTests.cs',
];
const pendingPr = {
  ...(SAMPLE_PRS[0] as PullRequestWithChecks),
  overallStatus: 'red',
  pullRequest: {
    ...(SAMPLE_PRS[0] as PullRequestWithChecks).pullRequest,
    title: 'Suppress the order hover card while dragging',
    changedFiles: filenames.length,
    mergeable: false,
  },
};
async function mockChanges(
  page: Page,
  onFiles = () => {},
  body = 'Keep order tooltips hidden while a drag is active.',
) {
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42**', (route) => {
    const url = route.request().url();
    if (url.includes('/files')) {
      onFiles();
      return route.fulfill({
        json: filenames.map((filename, i) => ({
          filename,
          sha: `file${i}`,
          status: 'modified',
          additions: 3,
          deletions: 1,
          patch:
            '@@ -1,2 +1,4 @@\n export function isDragging() {\n-  return false;\n+  return dragState.active;\n+}\n+export const delay = 300;',
        })),
      });
    }
    if (url.includes('/commits') || url.includes('/comments') || url.includes('/reviews'))
      return route.fulfill({ json: [] });
    return route.fulfill({
      json: {
        number: 42,
        title: pendingPr.pullRequest.title,
        head: { sha: 'sha42', ref: 'feature/42' },
        base: { sha: 'base', ref: 'master' },
        user: { login: 'author' },
        state: 'open',
        created_at: pendingPr.pullRequest.createdAt,
        updated_at: pendingPr.pullRequest.updatedAt,
        html_url: pendingPr.pullRequest.htmlUrl,
        body,
        changed_files: filenames.length,
        additions: 24,
        deletions: 8,
        commits: 1,
        labels: [],
      },
    });
  });
}

test('metered Wi-Fi defers the PR preload and proof image until opened', async ({ page }) => {
  const image = 'https://example.com/drag-proof.svg';
  const body = `## Proof\n\n![Order card while dragging](${image})`;
  await bootApp(page, 'pr-detail.html?owner=test-org&repo=borgdock&number=42', 'happy-path', {
    cache_load_prs: [{ ...pendingPr, pullRequest: { ...pendingPr.pullRequest, body } }],
    background_downloads_allowed: false,
  });
  let fileRequests = 0;
  let imageRequests = 0;
  await mockChanges(page, () => fileRequests++, body);
  await page.route(image, (route) => {
    imageRequests++;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>',
    });
  });
  await page.reload();
  await expect
    .poll(async () => (await getInvokeLog(page)).map(({ cmd }) => cmd))
    .toContain('background_downloads_allowed');
  expect(fileRequests).toBe(0);

  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review files', exact: true })).toBeEnabled();
  const dialog = page.getByRole('dialog', { name: 'Quick Review', exact: true });
  await dialog.getByRole('tab', { name: /^Proof/ }).click();
  const loadImage = dialog.getByText('Load image · Order card while dragging');
  await expect(loadImage).toBeVisible();
  expect(fileRequests).toBe(1);
  expect(imageRequests).toBe(0);
  await page.screenshot({ path: test.info().outputPath('metered-proof-deferred.png') });

  await loadImage.click();
  await expect(page.getByRole('img', { name: 'Order card while dragging' })).toBeVisible();
  await expect.poll(() => imageRequests).toBe(1);
});

test('preloads review files from the detail and reuses them when review opens', async ({ page }) => {
  test.slow();
  await bootApp(page, 'pr-detail.html?owner=test-org&repo=borgdock&number=42', 'happy-path', {
    cache_load_prs: [pendingPr],
  });
  let fileRequests = 0;
  await mockChanges(page, () => {
    fileRequests++;
  });
  await page.reload();
  await expect.poll(() => fileRequests).toBe(1);
  // Join the actual preload to wait for both head/base checks to finish.
  await page.evaluate(async (pr) => {
    const clientPath = '/src/services/github/singleton.ts';
    const snapshotPath = '/src/services/quick-review.ts';
    const { getClientForRepo } = await import(clientPath);
    const { loadCachedReviewSnapshot } = await import(snapshotPath);
    const client = getClientForRepo('test-org', 'borgdock');
    if (!client || !pr) throw new Error('Missing review fixture');
    await loadCachedReviewSnapshot(client, pr);
  }, pendingPr.pullRequest);
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const reviewFiles = page.getByRole('button', { name: 'Review files', exact: true });
  await expect(reviewFiles).toBeEnabled({ timeout: 20_000 });
  expect(fileRequests).toBe(1);
  await page.screenshot({ path: test.info().outputPath('preloaded-review-ready.png') });
  await reviewFiles.click();
  await expect(page.getByRole('navigation', { name: 'Review path' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('preloaded-review-files.png') });
});

test('detail file navigator groups readable names and launches a single PR review in its own window', async ({
  page,
}) => {
  // Quick Review is a lazy chunk: on a cold dev server its first compile takes a while.
  test.slow();
  await bootApp(page, 'pr-detail.html?owner=test-org&repo=borgdock&number=42', 'happy-path', {
    cache_load_prs: [pendingPr],
  });
  await mockChanges(page);
  await page.getByRole('tab', { name: /^Files/ }).click();
  const nav = page.getByRole('navigation', { name: 'Changed files' });
  await expect(nav.locator('[data-file-tree-row]')).toHaveCount(filenames.length);
  const groups = await nav
    .locator('[data-file-group]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-file-group')));
  expect(groups.at(-1)).toBe('Tests');
  expect(groups.at(-2)).toBe('Documentation');
  const rows = await nav
    .locator('[data-file-tree-row]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-filename')));
  expect(
    await page
      .locator('[data-diff-file]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-filename'))),
  ).toEqual(rows);
  const longName = nav.getByText('planboard-order-tooltip-drag-suppression.spec.ts', {
    exact: true,
  });
  await expect(longName).toBeVisible();
  expect(await longName.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The tracked design shot is only rewritten on request; a normal run writes
  // to test-results/ and leaves the working tree alone.
  await page.screenshot({
    path:
      process.env.UPDATE_DESIGN_SHOTS === '1'
        ? '../../design/quick-review/pr-detail-files.png'
        : test.info().outputPath('pr-detail-files.png'),
  });
  // Everything under e2e/ counts as a test, test-mapping.json too: four files.
  await nav.getByRole('button', { name: /Tests, 4 files/ }).click();
  await expect(longName).toHaveCount(0);
  await nav.getByRole('textbox').fill('drag-suppression');
  await expect(longName).toBeVisible();
  await longName.click();
  await expect(
    page
      .locator('[data-diff-file]')
      .filter({ has: page.getByText(filenames[3]!, { exact: true }) }),
  ).toBeInViewport();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Quick Review', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  // One PR in review: no queue position to show.
  await expect(page.getByText('PR 1 / 1', { exact: true })).toHaveCount(0);
  // Quick Review opens on the PR's card; its files are one click away.
  await expect(page.getByRole('button', { name: 'Review files', exact: true })).toBeEnabled();
  await expect(page.locator('[data-overlay="quick-review"]')).toHaveCount(1);
  await expect(page.locator('.qr-card[data-i="0"]')).toContainText('Keep order tooltips hidden');
});

test('merge-ready PRs keep their enabled Merge action', async ({ page }) => {
  const readyPr = {
    ...pendingPr,
    overallStatus: 'green',
    pullRequest: { ...pendingPr.pullRequest, mergeable: true, reviewStatus: 'approved' },
  };
  await bootApp(page, 'pr-detail.html?owner=test-org&repo=borgdock&number=42', 'happy-path', {
    cache_load_prs: [readyPr],
  });
  await expect(page.getByRole('button', { name: 'Merge', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Review', exact: true })).toHaveCount(0);
});

test('Discussion and Quick Review share comment filters and keep wide tables inside the card', async ({
  page,
}) => {
  test.slow();
  await bootApp(page, 'pr-detail.html?owner=test-org&repo=borgdock&number=42', 'happy-path', {
    cache_load_prs: [pendingPr],
  });
  await mockChanges(page);
  const recent = (minutes: number) =>
    new Date(Date.parse('2026-05-08T10:00:00Z') - minutes * 60_000).toISOString();
  const comments = [
    {
      id: 1,
      user: { login: 'github-actions[bot]' },
      created_at: recent(23),
      body: '**Export tests passed** · 24 scenarios covered.',
    },
    {
      id: 2,
      user: { login: 'test-user' },
      created_at: recent(4),
      body: 'All 11 staging checks passed. The exported file keeps the same column order when you change the sort.',
      body_html:
        '<p>All 11 staging checks passed. The exported file keeps the same column order when you change the sort.</p><table><thead><tr><th>Request</th><th>Trace</th><th>Result</th></tr></thead><tbody><tr><td>Stock export</td><td><code>' +
        'acde1234'.repeat(16) +
        '</code></td><td>Passed</td></tr></tbody></table>',
    },
  ];
  await page.route('https://api.github.com/repos/test-org/borgdock/issues/42/comments**', (route) =>
    route.fulfill({ json: comments }),
  );
  const thread = {
    id: 'thread1',
    path: filenames[1],
    line: 2,
    isResolved: false,
    comments: {
      nodes: [
        {
          id: 'one',
          databaseId: 123,
          author: { login: 'maya', __typename: 'User' },
          body: 'Can we add a test for dragging across two rows?',
          createdAt: recent(18),
          diffHunk: '@@ -1,2 +1,2 @@\n export function isDragging() {\n+  return dragState.active;',
        },
      ],
    },
  };
  await page.route('https://api.github.com/graphql', (route) =>
    route.fulfill({
      json: {
        data: {
          repository: {
            pullRequest: { reviewThreads: { nodes: [thread], pageInfo: { hasNextPage: false } } },
          },
        },
      },
    }),
  );
  await page.getByRole('tab', { name: /^Discussion/ }).click();
  await expect(page.getByText(/All 11 staging/)).toBeVisible();
  await expect(page.getByText(/dragging across/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('discussion.png') });
  await page.setViewportSize({ width: 700, height: 900 });
  const table = page.locator('.qr-comment-table');
  expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('discussion-narrow.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  const discussion = page.locator('.qr-discussion[data-detail]');
  await expect(discussion.getByRole('table')).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Discussion/ })).toContainText('1 open');
  await expect(discussion.getByText('PR author')).toBeVisible();
  await discussion.getByRole('button', { name: 'Show in file' }).click();
  await expect(page.getByRole('tab', { name: /^Files/ })).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.locator(
      `[data-diff-file][data-filename="${filenames[1]}"] [data-line-no="2"][data-line-kind="add"]`,
    ),
  ).toBeInViewport();
  await page.getByRole('tab', { name: /^Discussion/ }).click();
  await discussion.getByRole('button', { name: /^Actions/ }).click();
  await expect(discussion.getByText(/Export tests passed/)).toBeVisible();
  await expect(discussion.getByText(/All 11 staging/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Quick Review', exact: true });
  await dialog.getByRole('tab', { name: /^Comments/ }).click();
  await expect(dialog.getByRole('button', { name: /^Actions/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: /^Actions/ }).click();
  await expect(dialog.getByRole('table')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('quick-review-comments.png') });
  for (const pane of [discussion, dialog.getByRole('region', { name: 'PR comments' })]) {
    expect(await pane.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(discussion.getByRole('button', { name: /^Actions/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(discussion.getByRole('table')).toBeVisible();
});
