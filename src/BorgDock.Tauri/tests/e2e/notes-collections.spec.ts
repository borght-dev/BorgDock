import { expect, test } from '@playwright/test';
import { bootApp } from './helpers/test-utils';

test('edits note properties, saves a filtered table, and persists a connected canvas', async ({
  page,
}, info) => {
  const plan =
    '---\nproject: Storefront\ntype: Decision\nstatus: Draft\n---\n# Export format\n\nKeep empty cells in CSV output.';
  await page.addInitScript((text) => {
    const w = window as unknown as {
      __notes: Record<string, { text: string; modifiedMs: number }>;
    };
    w.__notes = {
      'Decisions/Export format.md': { text, modifiedMs: 1 },
      'Projects/Batch exports.md': {
        text: '# Batch exports\n\nThe writer streams exports.',
        modifiedMs: 2,
      },
    };
  }, plan);
  await bootApp(page);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Notes', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Notes', level: 1 })).toBeVisible();
  const tab = (name: string) =>
    page
      .getByRole('group', { name: 'Show', exact: true })
      .getByRole('button', { name, exact: true });
  await tab('Library').click();
  const cell = page.getByLabel('status of Decisions/Export format.md');
  await cell.fill('Open');
  await cell.press('Enter');
  await expect(cell).toHaveValue('Open');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByLabel('Filter property').selectOption('status');
  await page.getByLabel('Filter value').fill('open');
  await page.getByRole('button', { name: 'Save as…' }).click();
  await page.getByLabel('View name', { exact: true }).fill('Open decisions');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('library.png') });
  await tab('Canvas').click();
  await page.getByLabel('Canvas name').fill('Export design');
  await page.getByRole('button', { name: 'Create canvas' }).click();
  await page.getByLabel('Card type').selectOption('file');
  await page.getByLabel('Note for card').selectOption('Decisions/Export format.md');
  await page.getByRole('button', { name: 'Add card' }).click();
  const first = page.getByRole('button', { name: 'Select or move Decisions/Export format.md' });
  await expect(first).toBeVisible();
  await page.getByLabel('Card type').selectOption('text');
  await page.getByLabel('Card text').fill('Should the writer keep empty fields?');
  await page.getByRole('button', { name: 'Add card' }).click();
  const second = page.getByRole('button', {
    name: 'Select or move Should the writer keep empty fields?',
  });
  const rect = await second.boundingBox();
  if (!rect) throw new Error('Card missing');
  await page.mouse.move(rect.x + 30, rect.y + 11);
  await page.mouse.down();
  await page.mouse.move(rect.x + 355, rect.y + 106, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(() => second.boundingBox().then((b) => b?.x ?? 0))
    .toBeGreaterThan(rect.x + 260);
  await first.click();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await second.click();
  await expect(page.locator('.bd-canvas__edges line')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('canvas.png') });
  await tab('Library').click();
  await page.getByLabel('Saved library view').selectOption('Open decisions');
  await expect(page.getByRole('row')).toHaveCount(2);
  await tab('Canvas').click();
  await expect(second).toBeVisible();
  await expect(page.locator('.bd-canvas__edges line')).toHaveCount(1);
  await page.getByLabel('Card type').selectOption('reference');
  await page.getByLabel('Card text').fill('AB#123');
  await page.getByRole('button', { name: 'Add card' }).click();
  await expect(
    page.locator('.bd-canvas__content').getByRole('button', { name: /AB#123/ }),
  ).toBeVisible();
  await page.getByLabel('Canvas image').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC',
      'base64',
    ),
  });
  const image = page.locator('.bd-canvas__content img');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(1);
});
