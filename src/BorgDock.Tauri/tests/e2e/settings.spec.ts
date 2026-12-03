import { expect, test } from '@playwright/test';
import { bootApp, expectInvoked } from './helpers/test-utils';
import { getInvokeLog } from './helpers/mock-tauri';

/**
 * Settings window. Default section is 'github' (see SettingsApp readInitialSection).
 *
 * - Auth indicator copy: "Authenticated via gh as <username>" (GitHubSection).
 * - Theme is rendered by AppearanceSection's Seg2; each option is a
 *   <button aria-pressed=...> with label "System" / "Light" / "Dark".
 *   Clicking a non-pressed option triggers the debounced save_settings.
 */

test('settings shows authed providers (happy-path)', async ({ page }) => {
  await bootApp(page, 'settings.html', 'happy-path');
  await expect(page.getByText(/Authenticated via/i)).toBeVisible();
  await expect(page.getByText('test-user').first()).toBeVisible();
});

test('settings shows empty state for unauthed', async ({ page }) => {
  await bootApp(page, 'settings.html', 'empty');
  // Empty scenario uses authMethod='ghCli' but username='' → renders the
  // "Authenticated via gh as —" placeholder. The "—" em-dash is the
  // signal that no username has been resolved yet.
  await expect(page.getByText(/Authenticated via/i)).toBeVisible();
});

test('theme toggle calls save_settings', async ({ page }) => {
  await bootApp(page, 'settings.html', 'happy-path');
  // Navigate to the Appearance section first — the Seg2 lives there.
  await page.getByRole('button', { name: /^Appearance$/ }).click();
  // Click the Dark theme button. Seg2 buttons aren't role=radio; they're
  // plain buttons with aria-pressed.
  await page.getByRole('button', { name: 'Dark' }).click();
  // saveSettings is debounced 300ms in SettingsApp — wait for it.
  await page.waitForTimeout(500);
  await expectInvoked(page, 'save_settings');
});

test('a repository opts into opening desktop PR links', async ({ page }) => {
  await bootApp(page, 'settings.html', 'happy-path');
  await page.getByRole('button', { name: 'Repositories', exact: true }).click();
  const toggle = page.getByRole('checkbox', { name: 'Open PR links in BorgDock', exact: true });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect.poll(async () => (await getInvokeLog(page)).some(
    ({ cmd, args }) => cmd === 'save_settings' && JSON.stringify(args).includes('"openPrLinksInBorgDock":true'),
  )).toBe(true);
  await page.locator('#field-tracked-repositories').screenshot({
    path: test.info().outputPath('repository-pr-links.png'),
  });
});

test('Quick Review file requirement defaults off and saves when enabled', async ({ page }) => {
  await bootApp(page, 'settings.html', 'happy-path');
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Require file review before approving' });
  await expect(toggle).not.toBeChecked();
  await page.locator('#field-quick-review-require-all-files').screenshot({
    path: test.info().outputPath('quick-review-approval-setting.png'),
  });
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect.poll(async () => (await getInvokeLog(page)).some(
    ({ cmd, args }) => cmd === 'save_settings' && JSON.stringify(args).includes('"quickReviewRequireAllFiles":true'),
  )).toBe(true);
});

test('Notes settings saves the daily note folder', async ({ page }) => {
  await bootApp(page, 'settings.html', 'happy-path', {
    notes_list: { notes: [], folders: ['00 - Home', '02 - Daily'] },
  });
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  const folder = page.getByRole('combobox', { name: 'Daily note folder' });
  await folder.selectOption('02 - Daily');
  await expect.poll(async () => (await getInvokeLog(page)).find(
    ({ cmd, args }) => cmd === 'save_settings' && JSON.stringify(args).includes('"dailyNoteFolder":"02 - Daily"'),
  )).toBeTruthy();
  await page.screenshot({ path: 'test-results/daily-note-folder.png' });
});
