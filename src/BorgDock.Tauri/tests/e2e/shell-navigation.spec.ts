import { expect, type Page, test } from '@playwright/test';
import { getInvokeLog, type MockHandlers } from './helpers/mock-tauri';
import { SAMPLE_PRS } from './helpers/seed';
import { bootApp, seedMainWindow } from './helpers/test-utils';

/**
 * Workbench shell (docs/plans/ui-overhaul-workbench.md, phase 1): the left rail
 * and the main window's view stack.
 *
 * The plugin-store commands are backed by sessionStorage so a persisted
 * section survives `page.reload()` the way it survives an app restart
 * (sessionStorage outlives the reload; the init scripts that install the
 * mocks run again).
 */

function railHandlers(): MockHandlers {
  return {
    'plugin:store|set': (args: Record<string, unknown>) => {
      sessionStorage.setItem(`e2e-store:${String(args.key)}`, JSON.stringify(args.value));
      return null;
    },
    'plugin:store|get': (args: Record<string, unknown>) => {
      const raw = sessionStorage.getItem(`e2e-store:${String(args.key)}`);
      return raw === null ? [null, false] : [JSON.parse(raw), true];
    },
  };
}

function railButton(page: Page, name: RegExp) {
  return page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name });
}

type PushView = (view: Record<string, unknown>) => void;

/** Pushes a view through the dev-only hook in src/test-support/test-seed.ts. */
function pushView(page: Page, view: Record<string, unknown>) {
  return page.evaluate((v) => {
    (window as unknown as { __borgdock_test_push_view: PushView }).__borgdock_test_push_view(v);
  }, view);
}

async function bootRail(page: Page) {
  await bootApp(page, '', 'happy-path', railHandlers());
  await seedMainWindow(page, { prs: SAMPLE_PRS });
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
}

test('the rail replaces the title-bar tabs', async ({ page }) => {
  await bootRail(page);
  await expect(page.getByRole('tab', { name: 'PRs' })).toHaveCount(0);
  for (const name of [/^Focus/, /^Dispatch/, /^Pull requests/, /^Work items/, /^Notes/]) {
    await expect(railButton(page, name)).toBeVisible();
  }
  // Workstreams, Worktrees and Activity are not sections any more.
  await expect(
    page.getByRole('navigation', { name: 'Sections' }).getByRole('button'),
  ).toHaveCount(5);
});

test('the rail ends in a bar: Settings in the corner, Open window, Recent and the fold toggle', async ({
  page,
}) => {
  await bootRail(page);
  const rail = page.getByRole('complementary', { name: 'Navigation' });
  const bar = rail.locator('.bd-rail__tools');
  await expect(bar.getByRole('button')).toHaveCount(4);

  // Settings sits in the bottom left corner of the window.
  const settings = bar.getByRole('button', { name: 'Settings' });
  const corner = await settings.boundingBox();
  const viewport = page.viewportSize();
  expect(corner?.x ?? 999).toBeLessThan(40);
  expect((viewport?.height ?? 0) - ((corner?.y ?? 0) + (corner?.height ?? 0))).toBeLessThan(40);
  await settings.click();
  await expect
    .poll(async () => (await getInvokeLog(page)).some((e) => e.cmd === 'open_settings_window'))
    .toBe(true);

  // Open window lists the tool windows beside the rail, without Settings.
  await bar.getByRole('button', { name: 'Open window' }).click();
  const menu = page.getByRole('menu', { name: 'Windows' });
  await expect(menu.getByRole('menuitem')).toHaveCount(5);
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toHaveCount(0);
  const railBox = await rail.boundingBox();
  const menuBox = await menu.boundingBox();
  expect(menuBox?.x ?? 0).toBeGreaterThanOrEqual((railBox?.x ?? 0) + (railBox?.width ?? 0));
  await menu.getByRole('menuitem', { name: /Worktrees/ }).click();
  await expect
    .poll(async () =>
      (await getInvokeLog(page)).some(
        (e) => e.cmd === 'open_tool_window' && (e.args as { tool?: string }).tool === 'worktrees',
      ),
    )
    .toBe(true);

  // The bell opens Recent; the title bar keeps Refresh and loses the other two.
  await bar.getByRole('button', { name: /^Recent/ }).click();
  await expect(page.getByRole('dialog', { name: /^Recent/ })).toBeVisible();
  await page.keyboard.press('Escape');
  const titleBar = page.locator('.bd-mainwindow__right');
  await expect(titleBar.getByRole('button', { name: 'Refresh' })).toBeVisible();
  await expect(titleBar.getByRole('button', { name: 'Settings' })).toHaveCount(0);
  await expect(titleBar.getByRole('button', { name: 'Open window' })).toHaveCount(0);
});

test("the rail's foot shows this machine and opens its card", async ({ page }) => {
  await bootRail(page);
  const machines = page.getByRole('button', { name: /^Machines/ });
  await expect(machines).toBeVisible();
  await machines.click();
  const card = page.getByRole('dialog', { name: /^Machines/ });
  await expect(card).toBeVisible();
  // Keyboard users land in the card, not on the trigger.
  await expect(card).toBeFocused();
  await expect(card.getByText('Open worktrees')).toBeVisible();
});

test('switching section in the rail persists it across a restart', async ({ page }) => {
  await bootRail(page);

  await railButton(page, /^Pull requests/).click();
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-pr-row][data-pr-number="42"]')).toBeVisible();

  const log = await getInvokeLog(page);
  expect(
    log.some(
      (e) =>
        e.cmd === 'plugin:store|set' &&
        (e.args as { key?: string; value?: unknown }).key === 'activeSection' &&
        (e.args as { value?: unknown }).value === 'prs',
    ),
  ).toBe(true);

  await page.reload();
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');
  await expect(railButton(page, /^Focus/)).not.toHaveAttribute('aria-current', 'page');
});

test('number keys switch sections', async ({ page }) => {
  await bootRail(page);
  await page.locator('body').click();

  await page.keyboard.press('5');
  await expect(railButton(page, /^Notes/)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1, name: 'Notes' })).toBeVisible();

  await page.keyboard.press('4');
  await expect(railButton(page, /^Work items/)).toHaveAttribute('aria-current', 'page');

  await page.keyboard.press('3');
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');

  await page.keyboard.press('2');
  await expect(railButton(page, /^Dispatch/)).toHaveAttribute('aria-current', 'page');

  await page.keyboard.press('1');
  await expect(railButton(page, /^Focus/)).toHaveAttribute('aria-current', 'page');
});

test('the rail folds to icons from its button and [, and stays folded after a restart', async ({
  page,
}) => {
  await bootRail(page);
  const rail = page.getByRole('complementary', { name: 'Navigation' });
  const width = async () => (await rail.boundingBox())?.width ?? 0;
  expect(await width()).toBeGreaterThan(150);

  await page.getByRole('button', { name: 'Collapse navigation' }).click();
  await expect(rail).toHaveAttribute('data-collapsed', 'true');
  await expect.poll(width).toBeLessThan(70);
  // The sections still work, by their names.
  await railButton(page, /^Pull requests/).click();
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');

  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
  await expect(rail).toHaveAttribute('data-collapsed', 'true');

  await page.locator('body').click();
  await page.keyboard.press('[');
  await expect(rail).not.toHaveAttribute('data-collapsed');
  await expect.poll(width).toBeGreaterThan(150);
});

test('Esc at depth 1 does nothing', async ({ page }) => {
  await bootRail(page);
  await railButton(page, /^Pull requests/).click();
  await page.locator('body').click();

  await page.keyboard.press('Escape');

  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '1');
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-pr-row][data-pr-number="42"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0);
});

test('a pushed detail view pops with Esc and returns to the same list', async ({ page }) => {
  await bootRail(page);
  await railButton(page, /^Pull requests/).click();
  await expect(page.locator('[data-pr-row][data-pr-number="42"]')).toBeVisible();

  await pushView(page, { kind: 'pr-detail', owner: 'test-org', repo: 'borgdock', number: 42 });

  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '2');
  // PR #42 is in the list, so the detail shows its title straight away.
  await expect(page.getByRole('heading', { level: 1, name: 'Add cool feature' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
  // The list stays mounted underneath, inert.
  await expect(page.locator('.bd-viewstack__list')).toHaveAttribute('inert', '');

  await page.keyboard.press('Escape');

  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '1');
  await expect(page.getByRole('heading', { level: 1, name: 'Add cool feature' })).toHaveCount(0);
  // The push/pop direction marker is cleared once the view transition ends.
  await expect(page.locator('html')).not.toHaveAttribute('data-view-transition', /.*/);
  await expect(railButton(page, /^Pull requests/)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-pr-row][data-pr-number="42"]')).toBeVisible();
});

test('the Back button and Alt+ArrowLeft pop too', async ({ page }) => {
  await bootRail(page);
  const push = () => pushView(page, { kind: 'work-item-detail', id: 9001 });

  await push();
  await expect(page.getByRole('article', { name: 'Work item AB#9001' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '1');

  await push();
  await expect(page.getByRole('article', { name: 'Work item AB#9001' })).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.bd-viewstack')).toHaveAttribute('data-depth', '1');
});
