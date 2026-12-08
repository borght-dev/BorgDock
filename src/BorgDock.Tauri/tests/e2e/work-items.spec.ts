import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { installMockTauri } from './helpers/mock-tauri';
import { SAMPLE_WORK_ITEMS, seedScenario } from './helpers/seed';
import { bootApp, seedMainWindow } from './helpers/test-utils';

/**
 * Work items (docs/plans/ui-overhaul-workbench.md, phase 5): the rows render grouped by state, a row
 * click pushes the full-screen work item view (header with Back, AB#id,
 * type, state line and title, then the tabs), Back returns to the list with
 * the row still selected, and J / K / Enter move and open.
 *
 * The seeded items are AB#9001 "Bug 1" (Bug, Active) and AB#9002 "Task 2"
 * (Task, New); the happy-path `ado_fetch` answers the detail's refetch.
 */

async function bootWorkItems(page: Page) {
  await bootApp(page, '', 'happy-path');
  await seedMainWindow(page, { workItems: SAMPLE_WORK_ITEMS });
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: /^Work items/ })
    .click();
  await expect(page.locator('.bd-wi-wb')).toBeVisible();
}

function row(page: Page, id: number) {
  return page.locator(`.bd-wi-wb-row[data-wi-id="${id}"]`);
}

const viewstack = (page: Page) => page.locator('.bd-viewstack');

test('authenticated screenshots render in the work item under the packaged image policy', async ({
  page,
}) => {
  test.slow(); // The first work-item pop-out visit compiles its Vite entry on demand.
  await installMockTauri(page, {
    ...seedScenario('happy-path'),
    ado_resolve_auth_header: 'Basic ado-fixture',
    ado_fetch: ({ request }: Record<string, unknown>) => {
      const { url } = request as { url: string };
      return {
        status: 200,
        status_text: 'OK',
        body: JSON.stringify(
          /workitems\/9001\?/i.test(url)
            ? {
                id: 9001,
                rev: 1,
                relations: [],
                fields: {
                  'System.Title': 'Check item pricing',
                  'System.State': 'Active',
                  'System.WorkItemType': 'Bug',
                  'Microsoft.VSTS.TCM.ReproSteps': '<ol><li>Enable pricing</li><li><img src="https://dev.azure.com/test-org/test-project/_apis/wit/attachments/11111111-1111-1111-1111-111111111111?fileName=repro.png" alt="Repro screenshot"></li></ol>',
                  'Custom.DeveloperNotes': '<p>The calculated length now uses the correct unit.</p><p><img src="https://dev.azure.com/test-org/test-project/_apis/wit/attachments/22222222-2222-2222-2222-222222222222?fileName=proof.png" alt="Developer screenshot"></p>',
                },
              }
            : { value: [] },
        ),
        body_base64: null,
        headers: { 'content-type': 'application/json' },
      };
    },
  });
  const tauriConfig = JSON.parse(
    readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
  );
  const csp: string = tauriConfig.app.security.csp;
  const imagePolicy = csp.split(';').find((entry) => entry.trim().startsWith('img-src'))!.trim();
  await page.route('**/workitem-detail.html?id=9001', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': imagePolicy },
    });
  });
  await page.route('https://dev.azure.com/test-org/test-project/_apis/wit/attachments/**', (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (route.request().headers().authorization !== 'Basic ado-fixture') {
      return route.fulfill({ status: 200, contentType: 'text/html', body: 'Sign in to Azure DevOps' });
    }
    return route.fulfill({
      headers,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="90"><rect width="320" height="90" fill="#146173"/><text x="20" y="52" fill="white" font-size="24">Work item screenshot</text></svg>',
    });
  });

  await page.goto('/workitem-detail.html?id=9001', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Check item pricing' })).toBeVisible({
    timeout: 20_000,
  });
  for (const name of ['Repro screenshot', 'Developer screenshot']) {
    const image = page.locator(`img[alt="${name}"]`);
    await expect(image).toHaveJSProperty('naturalWidth', 320, { timeout: 15_000 });
    await expect(image).toBeVisible();
  }
  await page.screenshot({
    path: test.info().outputPath('ado-inline-screenshots.png'),
    animations: 'disabled',
  });
});

test('rows render as Workbench rows grouped by state', async ({ page }) => {
  await bootWorkItems(page);
  await expect(page.locator('.bd-wi-wb-row')).toHaveCount(2);
  await expect(page.locator('.bd-wb-group__label')).toHaveText(['Active', 'New']);

  const bug = row(page, 9001);
  await expect(bug.locator('.bd-wi-type')).toHaveText('Bug');
  await expect(bug.locator('.bd-wi-type')).toHaveAttribute('data-type-tone', 'bug');
  await expect(bug.locator('.bd-wi-wb-row__id')).toHaveText('AB#9001');
  await expect(bug.locator('.bd-wi-wb-row__state')).toHaveText('Active, P2');
  await expect(row(page, 9002).locator('.bd-wi-type')).toHaveAttribute('data-type-tone', 'task');
  // Rows only: no queries rail | list | detail panes.
  await expect(page.locator('.bd-workitems__detail')).toHaveCount(0);
  await expect(page.locator('.bd-statusbar')).toContainText(
    '/ search · R refresh · J K move · Enter open',
  );
  await page.screenshot({ path: test.info().outputPath('work-items-list.png') });
});

test('a row click opens the full-screen detail and Back returns with the row selected', async ({
  page,
}) => {
  await bootWorkItems(page);
  await row(page, 9001).click();

  await expect(viewstack(page)).toHaveAttribute('data-view', 'work-item-detail');
  await expect(viewstack(page)).toHaveAttribute('data-depth', '2');
  const detail = page.getByRole('article', { name: 'Work item AB#9001' });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { level: 1, name: 'Bug 1' })).toBeVisible();
  await expect(detail.locator('.bd-wid-id')).toHaveText('AB#9001');
  await expect(detail.locator('.bd-wid-typepill')).toHaveText(/Bug/);
  // Every fact once, in the header's fact strip.
  await expect(detail.locator('[data-wid-facts]')).toContainText('Active');
  await expect(detail.getByRole('tablist')).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Open in ADO' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('work-items-detail.png') });

  // Tabs switch with the sliding underline.
  await detail.getByRole('tab', { name: /Links/ }).click();
  await expect(detail.getByRole('tab', { name: /Links/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await detail.getByRole('button', { name: 'Back' }).click();
  await expect(viewstack(page)).toHaveAttribute('data-depth', '1');
  await expect(row(page, 9001)).toHaveAttribute('data-selected', 'true');
  await expect(row(page, 9002)).not.toHaveAttribute('data-selected', 'true');
});

test('Esc goes back from the detail view', async ({ page }) => {
  await bootWorkItems(page);
  await row(page, 9002).click();
  await expect(page.getByRole('article', { name: 'Work item AB#9002' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewstack(page)).toHaveAttribute('data-depth', '1');
  await expect(row(page, 9002)).toHaveAttribute('data-selected', 'true');
});

test('J / K move the selection and Enter opens the selected item', async ({ page }) => {
  await bootWorkItems(page);
  // Keys go to the list, not to the search box.
  await page.locator('.bd-wb-head__title').click();

  await page.keyboard.press('j');
  await expect(row(page, 9001)).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('j');
  await expect(row(page, 9002)).toHaveAttribute('data-selected', 'true');
  await expect(row(page, 9001)).not.toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('k');
  await expect(row(page, 9001)).toHaveAttribute('data-selected', 'true');

  await page.keyboard.press('Enter');
  await expect(viewstack(page)).toHaveAttribute('data-depth', '2');
  await expect(page.getByRole('article', { name: 'Work item AB#9001' })).toBeVisible();

  // J / K now step through the detail view's tabs.
  const tabs = page.getByRole('article', { name: 'Work item AB#9001' }).getByRole('tablist');
  const first = await tabs.getByRole('tab').first().textContent();
  await page.keyboard.press('j');
  await expect(tabs.getByRole('tab', { selected: true })).not.toHaveText(first ?? '');
});

test('work items list renders seeded items', async ({ page }) => {
  await bootWorkItems(page);
  await expect(page.getByText('Bug 1')).toBeVisible();
  await expect(page.getByText('Task 2')).toBeVisible();
});
