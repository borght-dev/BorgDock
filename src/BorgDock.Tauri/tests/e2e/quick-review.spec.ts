import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { PullRequestWithChecks } from '../../src/types';
import { getInvokeLog } from './helpers/mock-tauri';
import { SAMPLE_PRS } from './helpers/seed';
import { bootApp, seedMainWindow } from './helpers/test-utils';

const paths = [
  'src/orders/handler.ts',
  'src/orders/request.ts',
  'docs/orders.md',
  'Orders.Tests/Handler.cs',
  'src/orders/handler.test.ts',
];
const pr = {
  ...(SAMPLE_PRS[0] as PullRequestWithChecks),
  pullRequest: {
    ...(SAMPLE_PRS[0] as PullRequestWithChecks).pullRequest,
    // Someone else's PR: on your own, Quick Review is a walk-through without Approve.
    authorLogin: 'author',
    changedFiles: paths.length,
  },
};
const longPatch =
  '@@ -0,0 +1,120 @@\n' +
  Array.from({ length: 120 }, (_, i) => `+const value${i} = ${i};`).join('\n');
const detail = {
  number: 42,
  title: pr.pullRequest.title,
  head: { sha: 'sha42', ref: 'feature/42' },
  base: { sha: 'base', ref: 'master' },
  user: { login: 'author' },
  state: 'open',
  html_url: pr.pullRequest.htmlUrl,
  body:
    '# Complete description\n\n' +
    Array.from(
      { length: 35 },
      (_, i) => `Paragraph ${i + 1}. All description content is available.`,
    ).join('\n\n'),
  changed_files: paths.length,
  additions: 124,
  deletions: 0,
  commits: 1,
  labels: [],
};
async function openReview(page: Page) {
  await page.evaluate(async (value) => {
    const path = '/src/stores/quick-review-store.ts';
    const { useQuickReviewStore } = await import(path);
    useQuickReviewStore.getState().startSinglePr(value);
  }, pr);
  // The overlay is a lazy chunk: on a cold dev server its first compile takes a while.
  await expect(
    page.getByRole('button', { name: /^(Review files|Continue reviewing · \d+ left|Review files again)$/ }),
  ).toBeEnabled({ timeout: 20_000 });
}
/** From the card into the file walk. */
async function openWalk(page: Page) {
  await page
    .getByRole('button', { name: /^(Review files|Continue reviewing · \d+ left|Review files again)$/ })
    .click();
  await expect(page.locator('.qr-next')).toBeVisible();
}
async function setup(page: Page, state = detail.state, open = true) {
  await bootApp(page);
  const reviews: unknown[] = [];
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42**', (route) => {
    const url = route.request().url();
    if (route.request().method() === 'POST') {
      reviews.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, json: { id: 1 } });
    }
    if (url.includes('/files?'))
      return route.fulfill({
        json: paths.map((filename, i) => ({
          filename,
          sha: `blob${i}`,
          status: 'added',
          additions: i === 0 ? 120 : 1,
          deletions: 0,
          patch: i === 0 ? longPatch : '@@ -0,0 +1 @@\n+const value = 1;',
        })),
      });
    return route.fulfill({ json: /\/(reviews|comments)(?:\?|$)/.test(url) ? [] : { ...detail, state } });
  });
  if (open) await openReview(page);
  return reviews;
}

test('reviews every file in the walk, then approves from the card', async ({ page }) => {
  // Approvals wait 5 s for Undo before they are posted.
  test.slow();
  const reviews = await setup(page, 'OPEN', false);
  await seedMainWindow(page, { settings: { ui: { quickReviewRequireAllFiles: true } } });
  await openReview(page);
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).toBeDisabled();
  await page.getByRole('tab', { name: /Files/ }).click();
  await expect(page.getByText('5 of 5 to review, 0 generated')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('card-unreviewed.png') });

  await openWalk(page);
  const locked = page.getByRole('button', { name: 'Approve · 5 left' });
  await expect(locked).toBeDisabled();
  await page.locator('.qr-foot').screenshot({ path: test.info().outputPath('walk-approval-locked.png') });
  for (let i = 0; i < paths.length; i++) await page.keyboard.press('v');
  await expect(page.locator('[data-quick-review-progress]')).toHaveText('5 of 5 revieweddone');
  await expect(page.getByText('All 5 files reviewed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve & auto-merge' })).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('walk-all-reviewed.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Review files again' })).toBeVisible();

  // Requesting changes needs an explanation.
  await page.getByRole('button', { name: /^Write review/ }).click();
  await page.getByRole('button', { name: 'Request changes' }).click();
  await expect(page.getByText('Add an overall comment before requesting changes.')).toBeVisible();
  await expect(page.locator('.qr-submit')).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('compose-disabled-reason.png') });
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await expect(approve).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('card-approve-enabled.png') });
  await approve.click();
  await expect(page.getByText('Review complete', { exact: true })).toBeVisible();
  // The approval is posted once its Undo toast runs out.
  await expect
    .poll(() => reviews, { timeout: 10_000 })
    .toEqual([{ event: 'APPROVE', body: '', commit_id: 'sha42', comments: [] }]);
});

test('reads the plan a description links to beside the diff, and pops it out', async ({ page }) => {
  await setup(page, 'open', false);
  const plan = 'https://plans.example.com/plan-documents/orders';
  const links = `**[HTML](${plan})** - **[PDF](${plan}.pdf)** - **[MARKDOWN](${plan}.md)**`;
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42', (route) =>
    route.fulfill({ json: { ...detail, body: `## Plan: *Order plan*\n${links}` } }),
  );
  await openReview(page);
  await openWalk(page);
  await page.keyboard.press('5');
  const reader = page.getByRole('region', { name: 'Plan: Order plan' });
  await expect(reader.getByRole('heading', { name: 'Decisions' })).toBeVisible();
  await expect(page.locator('.qr-pane')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('plan-beside-diff.png') });
  // A long path in a table wraps or scrolls there; the plan itself never scrolls sideways.
  const sideways = await reader
    .locator('.bd-plan__scroll')
    .evaluate((box) => box.scrollWidth - box.clientWidth);
  expect(sideways).toBe(0);

  // The plan's own page. A link in it never takes the reader off the plan.
  await reader.getByRole('button', { name: 'HTML' }).click();
  const planPage = page.frameLocator('iframe[title="Plan: Order plan"]');
  await planPage.getByRole('link', { name: 'Board' }).click();
  await expect(planPage.getByRole('heading', { name: 'Order plan' })).toBeVisible();

  await reader.getByRole('button', { name: 'Expand' }).click();
  await expect(page.locator('.qr-pane')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('.qr-pane')).toBeVisible();

  await reader.getByRole('button', { name: 'Pop out' }).click();
  await expect
    .poll(async () => (await getInvokeLog(page)).filter((call) => call.cmd === 'open_plan_window'))
    .toHaveLength(1);
});

test('can approve with unread files by default', async ({ page }) => {
  const reviews = await setup(page, 'open', false);
  await seedMainWindow(page, {
    settings: { summaries: { autoReviewGuide: false } },
  });
  await openReview(page);
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
  await page.getByRole('tab', { name: /Files/ }).click();
  await expect(page.getByText('5 of 5 to review, 0 generated')).toBeVisible();
  await page.getByRole('dialog', { name: 'Quick Review' }).screenshot({
    path: test.info().outputPath('card-approval-available.png'),
  });
  await page.getByRole('button', { name: 'Write review' }).click();
  await page.getByRole('group', { name: 'Review decision' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('button', { name: 'Submit approval' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await openWalk(page);
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  await expect(approve).toBeEnabled();
  await expect(page.locator('[data-quick-review-progress]')).toHaveText('0 of 5 reviewed5 left');
  await page.locator('.qr-foot').screenshot({ path: test.info().outputPath('walk-approval-available.png') });
  await approve.click();
  await expect.poll(() => reviews, { timeout: 10_000 }).toEqual([
    expect.objectContaining({ event: 'APPROVE', commit_id: 'sha42' }),
  ]);
});

test('walk footer stays fixed across diffs, comments, and widths', async ({ page }) => {
  await setup(page);
  await openWalk(page);
  const initial = await page.locator('.qr-next').boundingBox();
  expect(initial?.height).toBe(34);
  await page.locator('[data-quick-review-content]').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.locator('.qr-next').click();
  expect(await page.locator('.qr-next').boundingBox()).toEqual(initial);
  expect(await page.locator('[data-quick-review-content]').evaluate((el) => el.scrollTop)).toBe(0);
  await page.locator('.qr-prev').click();
  await page.getByRole('button', { name: 'Comment on new line 110', exact: true }).click();
  await page.getByPlaceholder('Describe the issue or suggest a change...').fill('Handle failure.');
  expect(await page.locator('.qr-next').boundingBox()).toMatchObject({
    y: initial?.y, width: initial?.width, height: initial?.height,
  });
  await page.getByRole('button', { name: 'Save draft' }).click();
  const withSavedDraft = await page.locator('.qr-next').boundingBox();
  expect(withSavedDraft).toMatchObject({
    y: initial?.y, width: initial?.width, height: initial?.height,
  });
  for (let i = 1; i < paths.length; i++) {
    await page.locator('.qr-next').click();
    expect(await page.locator('.qr-next').boundingBox()).toEqual(withSavedDraft);
  }
  for (const width of [736, 360]) {
    await page.setViewportSize({ width, height: 900 });
    const before = await page.locator('.qr-next').boundingBox();
    await page.locator('.qr-prev').click();
    await page.locator('.qr-next').click();
    expect(await page.locator('.qr-next').boundingBox()).toEqual(before);
  }
});

test('persists drafts through reload and submits the whole review against the viewed SHA', async ({
  page,
}) => {
  const reviews = await setup(page);
  await openWalk(page);
  await page.getByRole('button', { name: 'Comment on new line 1', exact: true }).click();
  await page.getByPlaceholder('Describe the issue or suggest a change...').fill('Handle failure.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.reload();
  await openReview(page);
  await expect(page.getByRole('button', { name: 'Continue reviewing · 5 left' })).toBeVisible();
  await openWalk(page);
  await expect(page.getByText('Handle failure.', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Write review · 1' }).click();
  await page.getByPlaceholder('Add overall feedback...').fill('Please fix the comment.');
  await page.locator('.qr-submit').click();
  await expect(page.getByText('Review complete', { exact: true })).toBeVisible();
  expect(reviews).toEqual([
    {
      event: 'COMMENT',
      body: 'Please fix the comment.',
      commit_id: 'sha42',
      comments: [
        { path: 'src/orders/handler.ts', line: 1, side: 'RIGHT', body: 'Handle failure.' },
      ],
    },
  ]);
});

test('skims screenshot comments by author and returns to the same diff position', async ({
  page,
}) => {
  await setup(page, detail.state, false);
  const proof = 'https://github.com/user-attachments/assets/review-proof';
  const resolvedProof =
    'https://private-user-images.githubusercontent.com/123/review-proof?jwt=fixture';
  await page.route(resolvedProof, (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: readFileSync('../../docs/whats-new/1.0.11/close-pr.png'),
    }),
  );
  await page.route('https://api.github.com/repos/test-org/borgdock/issues/42/comments?*', (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          user: { login: 'author' },
          body: `![Raw private attachment](${proof})`,
          body_html: `<h2>Browser evidence</h2><p><img src="${resolvedProof}" alt="Passing screenshot" /></p>`,
          created_at: '2026-09-09T12:00:00Z',
          html_url: `${pr.pullRequest.htmlUrl}#issuecomment-1`,
        },
        {
          id: 2,
          user: { login: 'agent[bot]' },
          body: 'Other commenter evidence',
          created_at: '2026-09-09T13:00:00Z',
          html_url: pr.pullRequest.htmlUrl,
        },
      ],
    }),
  );
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42/comments?*', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42/reviews?*', (route) =>
    route.fulfill({ json: [] }),
  );
  // Exercise the packaged app's image policy, which Vite does not inject in dev.
  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const imagePolicy = config.app.security.csp
    .split(';')
    .find((directive: string) => directive.trim().startsWith('img-src'));
  await page.evaluate((policy) => {
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = policy;
    document.head.append(meta);
  }, imagePolicy);
  await openReview(page);
  await openWalk(page);
  await page.locator('[data-quick-review-content]').evaluate((el) => {
    el.scrollTop = 600;
  });
  const scroll = await page.locator('[data-quick-review-content]').evaluate((el) => el.scrollTop);
  const nextPosition = await page.locator('.qr-next').boundingBox();
  await page.getByRole('tab', { name: /^Comments/ }).click();
  const comments = page.getByRole('tabpanel', { name: 'Comments' });
  const screenshot = comments.getByAltText('Passing screenshot');
  await expect(screenshot).toBeVisible();
  await expect(screenshot).toHaveAttribute('src', resolvedProof);
  await expect
    .poll(() =>
      screenshot.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);
  expect(await page.locator('.qr-next').boundingBox()).toEqual(nextPosition);
  await page.screenshot({ path: test.info().outputPath('comments.png') });
  const humans = comments.getByRole('button', { name: /^Humans/ });
  const bots = comments.getByRole('button', { name: /^Bots/ });
  await humans.click();
  await expect(comments.getByText('Browser evidence')).toBeVisible();
  await expect(comments.getByText('Other commenter evidence')).toHaveCount(0);
  await humans.click();
  await bots.click();
  await expect(comments.getByText('Other commenter evidence')).toBeVisible();
  await expect(comments.getByText('Browser evidence')).toHaveCount(0);
  // The comments sit beside the diff, which kept its place.
  expect(await page.locator('[data-quick-review-content]').evaluate((el) => el.scrollTop)).toBe(
    scroll,
  );
  await expect(page.getByText('1 of 5', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 900 });
  await expect(bots).toBeVisible();
  await expect(page.locator('.qr-next')).toBeInViewport();
  expect(await page.locator('.qr-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({ path: test.info().outputPath('comments-mobile.png') });
});


test('shows description proof only and uses the full description width', async ({ page }) => {
  test.slow();
  await setup(page, detail.state, false);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route('https://api.github.com/repos/test-org/borgdock/issues/42/comments?*', (route) =>
    route.fulfill({ json: [{
      id: 123, user: { login: 'coderabbitai[bot]' },
      body: 'Verified review. ![Review in Change Stack](https://example.com/promo.svg)',
      body_html: '<p>Verified review.</p><img src="https://example.com/promo.svg" alt="Review in Change Stack">',
      created_at: '2026-10-29T12:00:00Z', html_url: pr.pullRequest.htmlUrl,
    }] }),
  );
  const image = 'https://example.com/before.png';
  await page.route('https://example.com/badge.png', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="20"><rect width="100" height="20" fill="#eee"/><text x="5" y="14" font-size="11">Generated badge</text></svg>',
  }));
  await page.route(image, (route) => route.fulfill({
    contentType: 'image/png', body: readFileSync('../../docs/whats-new/1.0.11/close-pr.png'),
  }));
  await page.route('https://api.github.com/repos/test-org/borgdock/pulls/42', (route) =>
    route.fulfill({ json: { ...detail, body: `## Changes
This description should use the same available width as its table. The paragraph contains enough text to wrap across the page and demonstrate that the old narrow reading measure has been removed.

| Change | Result |
| --- | --- |
| Description | Full width |

![Before](${image})
Generated with [Claude Code](https://claude.ai)
![Blacksmith](https://example.com/badge.png)` } }),
  );
  await openReview(page);
  const description = page.locator('.qr-card__desc .markdown-body');
  const paragraph = description.locator('p').first();
  expect(await paragraph.evaluate((el) => getComputedStyle(el).maxWidth)).toBe('none');
  expect(await paragraph.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(800);
  await page.screenshot({ path: '../../docs/proof/4.9.4/description-wide.png' });
  await page.setViewportSize({ width: 600, height: 900 });
  expect(await description.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: '../../docs/proof/4.9.4/description-narrow.png' });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openWalk(page);
  await page.getByRole('tab', { name: /^Proof/ }).click();
  const panel = page.getByRole('tabpanel', { name: 'Proof' });
  const shot = panel.getByAltText('Before', { exact: true });
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(panel.getByAltText('Blacksmith')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /^Comments/ })).toContainText('1');
  await expect(panel.getByText('coderabbitai[bot]')).toHaveCount(0);
  await expect(panel.getByAltText('Review in Change Stack')).toHaveCount(0);
  await page.screenshot({ path: '../../docs/proof/4.9.4/proof-description-only.png' });
  await shot.click();
  await expect(page.getByRole('dialog', { name: /image/i })).toBeVisible();
});
