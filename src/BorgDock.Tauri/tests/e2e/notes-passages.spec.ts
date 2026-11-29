import { expect, test, type Page } from '@playwright/test';
import { bootApp } from './helpers/test-utils';
import { getInvokeLog } from './helpers/mock-tauri';

async function setup(page: Page, quick = false, nested = false) {
  await page.addInitScript((nested) => {
    Object.assign(window, {
      __notes: {
        [nested ? 'Maintenance/Pumps/Handoff.md' : 'Handoff.md']: {
          text: 'Review the installation drawing.',
          modifiedMs: 1,
        },
        'Inspection.md': { text: '# Inspection\n\n## Field notes\n\n## Sign-off\n', modifiedMs: 2 },
      },
    });
  }, nested);
  await bootApp(page, quick ? 'note-capture.html' : 'index.html');
  if (!quick) {
    await page
      .getByRole('button', { name: /^Notes/ })
      .first()
      .click();
    await page
      .getByRole('navigation', { name: 'Notes' })
      .getByRole('button', { name: 'Handoff' })
      .click();
  }
  return page.getByRole('textbox', { name: quick ? 'Quick note' : 'Handoff, note text' });
}

function disk(page: Page, path: string) {
  return page.evaluate(
    (p) => (window as unknown as { __notes: Record<string, { text: string }> }).__notes[p]?.text,
    path,
  );
}
test('extracts under a heading then restores a passage from history', async ({ page }) => {
  const editor = await setup(page);
  await editor.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Extract selection' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Destination').selectOption('Inspection.md');
  await dialog.getByLabel('Append under').selectOption({ label: '## Field notes' });
  await page.screenshot({ path: 'test-results/note-extraction.png' });
  await dialog.getByRole('button', { name: 'Extract and link' }).click();
  await expect.poll(() => disk(page, 'Handoff.md')).toBe('[[Inspection#Field notes]]');
  expect(await disk(page, 'Inspection.md')).toContain(
    '## Field notes\n\nReview the installation drawing.\n\n## Sign-off',
  );
  const history = page.getByRole('button', { name: 'Note history' });
  await history.click();
  const original = await dialog.getByLabel('Saved revision').inputValue();
  await dialog.getByRole('button', { name: 'Close Note history' }).click();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText('Current draft: ');
  await expect.poll(() => disk(page, 'Handoff.md')).toBe('Current draft: ');
  await editor.press('ControlOrMeta+a');
  await history.click();
  const revisions = dialog.getByLabel('Saved revision');
  if ((await revisions.inputValue()) !== original) await revisions.selectOption(original);
  const preview = dialog.getByRole('textbox', { name: 'Revision text' });
  await expect(preview).toHaveValue('Review the installation drawing.');
  await preview.dblclick({ position: { x: 22, y: 15 } });
  await expect
    .poll(() =>
      preview.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd).trim(),
      ),
    )
    .toBe('Review');
  await expect(dialog.getByRole('button', { name: 'Insert passage' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/note-revisions.png' });
  await dialog.getByRole('button', { name: 'Copy passage' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Insert passage' }).click();
  await expect
    .poll(() => disk(page, 'Handoff.md'))
    .toMatch(/^Current draft: Review ?$/);
  await page.getByRole('button', { name: 'Note history' }).click();
  if ((await dialog.getByLabel('Saved revision').inputValue()) !== original) {
    await dialog.getByLabel('Saved revision').selectOption(original);
  }
  await expect(preview).toHaveValue('Review the installation drawing.');
  await dialog.getByRole('button', { name: 'Restore revision' }).click();
  await expect.poll(() => disk(page, 'Handoff.md')).toBe('Review the installation drawing.');
});
test('extracts to a new note without overwriting an existing title', async ({ page }) => {
  const editor = await setup(page);
  await editor.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Extract selection' }).click();
  await page.getByLabel('New note title').fill('Inspection');
  await page.getByRole('button', { name: 'Extract and link' }).click();
  await expect.poll(() => disk(page, 'Handoff.md')).toBe('[[Inspection 2]]');
  expect(await disk(page, 'Inspection 2.md')).toBe('Review the installation drawing.');
});
test('keeps the destination and concurrent source when linking fails', async ({ page }) => {
  const editor = await setup(page);
  await editor.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Extract selection' }).click();
  await page.getByLabel('New note title').fill('Drawing');
  await page.evaluate(() => {
    const w = window as unknown as {
      __notes: Record<string, { text: string; modifiedMs: number }>;
    };
    w.__notes['Handoff.md'] = { text: 'Changed in another window.', modifiedMs: 10 };
  });
  await page.getByRole('button', { name: 'Extract and link' }).click();
  await expect(page.getByRole('alert')).toContainText('Passage saved to Drawing.md.');
  expect(await disk(page, 'Drawing.md')).toBe('Review the installation drawing.');
  expect(await disk(page, 'Handoff.md')).toBe('Changed in another window.');
  const retry = page.getByRole('button', { name: 'Retry source link' });
  await retry.click();
  await expect(retry).toBeEnabled();
  expect(await disk(page, 'Drawing.md')).toBe('Review the installation drawing.');
  expect(await disk(page, 'Handoff.md')).toBe('Changed in another window.');
  expect(await disk(page, 'Drawing 2.md')).toBeUndefined();
});
for (const quick of [false, true]) {
  test(
    'pastes screenshots and drops PDFs into ' + (quick ? 'Quick Note' : 'the note editor'),
    async ({ page }) => {
      const editor = await setup(page, quick, true);
      if (quick) await page.setViewportSize({ width: 760, height: 510 });
      await editor.fill('# Installation check\n\n');
      await editor.press('Control+End');
      await editor.evaluate(async (el) => {
        const canvas = document.createElement('canvas');
        canvas.width = 420;
        canvas.height = 92;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#d5e8ef';
        ctx.fillRect(0, 0, 420, 92);
        ctx.fillStyle = '#193745';
        ctx.font = '18px sans-serif';
        ctx.fillText('Pump P-04   /   Inspection drawing', 20, 33);
        ctx.strokeStyle = '#39778b';
        ctx.lineWidth = 3;
        ctx.strokeRect(22, 54, 80, 18);
        ctx.beginPath();
        ctx.moveTo(102, 63);
        ctx.lineTo(295, 63);
        ctx.stroke();
        ctx.strokeRect(295, 54, 76, 18);
        const image = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!)));
        const transfer = new DataTransfer();
        transfer.items.add(new File([image], 'Pump layout.png', { type: 'image/png' }));
        el.dispatchEvent(
          new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }),
        );
      });
      await expect
        .poll(
          async () =>
            (await getInvokeLog(page)).filter((e) => e.cmd === 'notes_save_attachment').length,
        )
        .toBe(1);
      await expect(editor).toContainText('Pump layout');
      await editor.press('Control+End');
      await editor.press('Enter');
      await editor.evaluate((el) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File(['%PDF-1.4'], 'Inspection report.pdf', { type: 'application/pdf' }),
        );
        const rect = el.getBoundingClientRect();
        el.dispatchEvent(
          new DragEvent('drop', {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientX: rect.left + 20,
            clientY: rect.bottom - 2,
          }),
        );
      });
      await expect
        .poll(
          async () =>
            (await getInvokeLog(page)).filter((e) => e.cmd === 'notes_save_attachment').length,
        )
        .toBe(2);
      await editor.press('Control+End');
      await editor.press('Enter');
      const img = editor.getByRole('img', { name: 'Pump layout.png' });
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(420);
      const pdf = editor.locator('[data-note-url]', { hasText: 'Inspection report.pdf' }).first();
      await expect(pdf).toBeVisible();
      await pdf.click();
      await expect
        .poll(async () => (await getInvokeLog(page)).some((e) => e.cmd === 'notes_open_attachment'))
        .toBe(true);
      await expect
        .poll(() => disk(page, quick ? 'Daily/2026-05-08.md' : 'Maintenance/Pumps/Handoff.md'))
        .toContain('Inspection_report.pdf');
      expect(
        await disk(page, quick ? 'Daily/2026-05-08.md' : 'Maintenance/Pumps/Handoff.md'),
      ).toContain(quick ? '](../Attachments/' : '](../../Attachments/');
      await page.screenshot({
        path: 'test-results/' + (quick ? 'quick-note-attachments' : 'note-attachments') + '.png',
      });
    },
  );
}
