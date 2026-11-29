import { expect, type Page, test } from '@playwright/test';
import { bootApp } from './helpers/test-utils';
import { seedScenario } from './helpers/seed';

/**
 * Notes: the vault is the in-page folder `window.__notes` (mock-tauri.ts),
 * written with the same rule as the Rust storage. Each spec seeds it before
 * boot, works in the Notes section and reads the files back.
 */

const VAULT: Record<string, string> = {
  'Plan.md': '# Plan\n\nShip the export fix. See [[Spec]].\n\n- [ ] Ask QA\n',
  'Projects/Spec.md': '# Spec\n\nThe writer keeps the last column.\n',
  'Templates/Daily.md': '# {{title}}\n\n## Notes\n',
};

async function seedVault(page: Page, notes: Record<string, string> = VAULT) {
  await page.addInitScript((seed) => {
    const w = window as unknown as { __notes?: Record<string, { text: string; modifiedMs: number }> };
    w.__notes = Object.fromEntries(
      Object.entries(seed).map(([path, text], i) => [path, { text, modifiedMs: i + 1 }]),
    );
  }, notes);
}

async function vaultText(page: Page, path: string): Promise<string | null> {
  return page.evaluate(
    (p) =>
      (window as unknown as { __notes?: Record<string, { text: string }> }).__notes?.[p]?.text ??
      null,
    path,
  );
}

async function openNotes(page: Page) {
  await page.getByRole('button', { name: /^Notes/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Notes', level: 1 })).toBeVisible();
}

test('opens a note from the tree and saves what you type to its file', async ({ page }) => {
  await seedVault(page);
  await bootApp(page);
  await openNotes(page);

  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: 'Plan' }).click();
  const editor = page.getByRole('textbox', { name: /Plan, note text/ });
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nSaved from BorgDock.');
  await expect.poll(() => vaultText(page, 'Plan.md')).toContain('Saved from BorgDock.');
});

test('a [[link]] opens the note it names, and lists the linking note', async ({ page }) => {
  await seedVault(page);
  await bootApp(page);
  await openNotes(page);
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: 'Spec' }).click();
  await expect(page.getByRole('textbox', { name: 'Note title' })).toHaveValue('Spec');
  // Spec's linked mentions name Plan, which links to it.
  const mentions = page.getByRole('complementary', { name: 'About this note' });
  await mentions.locator('.bd-notes-mention', { hasText: 'Plan' }).click();
  await expect(page.getByRole('textbox', { name: 'Note title' })).toHaveValue('Plan');
});

test('Ctrl+O opens a note by title, and creates one nobody has', async ({ page }) => {
  await seedVault(page);
  await bootApp(page);
  await openNotes(page);
  await page.keyboard.press('Control+o');
  const dialog = page.getByRole('dialog', { name: 'Open a note' });
  await dialog.getByRole('textbox').fill('spe');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Note title' })).toHaveValue('Spec');

  await page.keyboard.press('Control+o');
  await page.getByRole('dialog', { name: 'Open a note' }).getByRole('textbox').fill('Retro notes');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Note title' })).toHaveValue('Retro notes');
  await expect.poll(() => vaultText(page, 'Retro notes.md')).toBe('');
});

test('collapses all folders and restores mixed folder state after reload', async ({ page }) => {
  await seedVault(page, { ...VAULT, 'Projects/Drafts/Idea.md': '# Idea' });
  await bootApp(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  const projects = tree.getByRole('button', { name: 'Projects', exact: true });
  const drafts = tree.getByRole('button', { name: 'Drafts', exact: true });
  const templates = tree.getByRole('button', { name: 'Templates', exact: true });
  await expect(drafts).toHaveAttribute('aria-expanded', 'true');
  await tree.getByRole('button', { name: 'Collapse all folders' }).click();
  await expect(projects).toHaveAttribute('aria-expanded', 'false');
  await expect(drafts).toHaveCount(0);
  await page.screenshot({ path: 'test-results/notes-collapse-all.png' });
  await projects.click();
  await expect(drafts).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await openNotes(page);
  await expect(projects).toHaveAttribute('aria-expanded', 'true');
  await expect(drafts).toHaveAttribute('aria-expanded', 'false');
  await expect(templates).toHaveAttribute('aria-expanded', 'false');
});

test('creates a note in a folder and moves notes between folders and the vault root', async ({ page }) => {
  await seedVault(page, {
    ...VAULT,
    'Index.md': '[[Projects/Spec#Details|Specification]]',
    'Occupied/Spec.md': '# Another spec',
  });
  await page.addInitScript(() => {
    (window as unknown as { __notesFolders: string[] }).__notesFolders = ['Ideas', 'Occupied', 'Projects', 'Templates'];
  });
  await bootApp(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  await tree.getByRole('button', { name: 'New note in Projects' }).click();
  await expect.poll(() => vaultText(page, 'Projects/Untitled.md')).toBe('');
  await expect(page.getByRole('textbox', { name: 'Untitled, note text' })).toBeVisible();
  const project = tree.getByRole('group', { name: 'Projects' });
  await project.getByRole('button', { name: 'Spec', exact: true }).click();
  await page.getByRole('button', { name: 'Move note', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Move note' });
  const destination = dialog.getByRole('combobox', { name: 'Destination' });
  const move = dialog.getByRole('button', { name: 'Move', exact: true });
  await destination.selectOption('Occupied');
  await move.click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  expect(await vaultText(page, 'Occupied/Spec.md')).toBe('# Another spec');
  await destination.selectOption('Ideas');
  await page.screenshot({ path: 'test-results/notes-move-note.png' });
  await move.click();
  await expect.poll(() => vaultText(page, 'Ideas/Spec.md')).toContain('# Spec');
  expect(await vaultText(page, 'Projects/Spec.md')).toBeNull();
  await expect.poll(() => vaultText(page, 'Index.md')).toBe('[[Ideas/Spec#Details|Specification]]');
  await page.getByRole('button', { name: 'Move note', exact: true }).click();
  await destination.selectOption({ label: 'Vault root' });
  await move.click();
  await expect.poll(() => vaultText(page, 'Spec.md')).toContain('# Spec');
  expect(await vaultText(page, 'Ideas/Spec.md')).toBeNull();
  await expect.poll(() => vaultText(page, 'Index.md')).toBe('[[Spec#Details|Specification]]');
});

test('creates nested folders and renames a folder with its notes', async ({ page }) => {
  await seedVault(page, { ...VAULT, 'Index.md': '[[Projects/Spec|Spec]]' });
  await bootApp(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Folder name' }).fill('Ideas');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(tree.getByRole('button', { name: 'Ideas', exact: true })).toBeVisible();
  await tree.getByRole('button', { name: 'New folder in Ideas' }).click();
  await dialog.getByRole('textbox', { name: 'Folder name' }).fill('Drafts');
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(tree.getByRole('group', { name: 'Ideas' }).getByRole('button', { name: 'Drafts', exact: true })).toBeVisible();
  await tree.getByRole('button', { name: 'Spec', exact: true }).click();
  await tree.getByRole('button', { name: 'Rename Projects' }).click();
  await dialog.getByRole('textbox', { name: 'Folder name' }).fill('Work');
  await page.screenshot({ path: 'test-results/notes-rename-folder.png' });
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(tree.getByRole('group', { name: 'Work' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Spec, note text/ })).toBeVisible();
  await expect.poll(() => vaultText(page, 'Work/Spec.md')).toContain('# Spec');
  await expect.poll(() => vaultText(page, 'Index.md')).toBe('[[Work/Spec|Spec]]');
});

test('moves a note and a folder to trash after confirmation', async ({ page }) => {
  await seedVault(page);
  await bootApp(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  await tree.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Move note to trash', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(await vaultText(page, 'Plan.md')).toContain('# Plan');
  await page.getByRole('button', { name: 'Move note to trash', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect.poll(() => vaultText(page, 'Plan.md')).toBeNull();
  await tree.getByRole('button', { name: 'Move Projects to trash' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: 'test-results/notes-folder-trash.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect(tree.getByRole('button', { name: 'Projects', exact: true })).toHaveCount(0);
  await expect.poll(() => vaultText(page, 'Projects/Spec.md')).toBeNull();
});

test('tasks across notes are ticked in their files', async ({ page }) => {
  await seedVault(page);
  await bootApp(page);
  await openNotes(page);
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: /Tasks/ }).click();
  await page.getByRole('checkbox', { name: 'Ask QA' }).click();
  await expect.poll(() => vaultText(page, 'Plan.md')).toContain('- [x] Ask QA');
});

test('Today creates a note from the template without inserting Activity', async ({ page }) => {
  await seedVault(page, {
    '00 - Home/Home.md': '# Home',
    '08 - Templates/Daily Note.md': '# {{title}}\n\n## Notes\n',
    'Daily/2026-05-08.md': '# Old daily note\n',
  });
  await page.addInitScript(() => {
    (window as unknown as { __notesFolders: string[] }).__notesFolders = [
      '00 - Home',
      '02 - Daily',
      '08 - Templates',
      '09 - Attachments',
      '99 - Archive',
      '99 - Archive/Needs Review',
    ];
  });
  await bootApp(page, '', 'happy-path', {
    load_settings: {
      ...(seedScenario('happy-path').load_settings as Record<string, unknown>),
      dailyNoteFolder: '02 - Daily',
    },
    activity_list: {
      entries: [
        {
          id: '1',
          category: 'github.pr',
          entity: { kind: 'pr', key: 'gh:acme/planner#7', title: 'Export fix', url: null },
          observedAt: '2026-05-08T09:00:00Z',
          summary: 'Merged the export fix',
        },
      ],
      total: 1,
      revision: 1,
    },
  });
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  await expect(tree.getByRole('button', { name: '09 - Attachments', exact: true })).toBeVisible();
  await expect(tree.getByRole('group', { name: '99 - Archive' }).getByText('Needs Review')).toBeVisible();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  const daily = await page.evaluate(() =>
    Object.keys(
      (window as unknown as { __notes: Record<string, unknown> }).__notes,
    ).find((p) => p.startsWith('02 - Daily/')),
  );
  expect(daily).toMatch(/^02 - Daily\/\d{4}-\d{2}-\d{2}\.md$/);
  await expect.poll(() => vaultText(page, daily!)).toMatch(/^# [^\n]+\n\n## Notes\n\n$/);
  await expect(page.getByRole('textbox', { name: /note text/ })).toContainText('Notes');
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect.poll(() => vaultText(page, daily!)).toMatch(/^# [^\n]+\n\n## Notes\n\n$/);
  await page.screenshot({ path: 'test-results/today-note.png' });
});

test('the quick note window appends to today’s note', async ({ page }) => {
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  const input = page.getByRole('textbox', { name: 'Quick note' });
  await expect(input).toBeEnabled();
  await input.fill('Call the customer back');
  await expect(page.getByRole('status')).toContainText('Saved.');
  const daily = await page.evaluate(() =>
    Object.entries((window as unknown as { __notes: Record<string, { text: string }> }).__notes).find(
      ([p]) => p.startsWith('Daily/'),
    ),
  );
  expect(daily?.[1].text).toContain('Call the customer back');
});

test('quick capture formats code live and updates one saved capture', async ({ page }) => {
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  const input = page.getByRole('textbox', { name: 'Quick note' });
  await expect(input).toBeEditable();
  await input.fill('Initial draft');
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await input.fill('```\nHello\n```\n\n```sql\nSELECT * FROM Tests\n```\n');
  await expect(page.locator('.bd-note-codeblock', { hasText: 'Hello' })).toBeVisible();
  await expect(page.locator('.bd-note-keyword', { hasText: 'SELECT' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  const dailyPath = 'Daily/2026-05-08.md';
  const text = await vaultText(page, dailyPath);
  expect(text).toContain('SELECT * FROM Tests');
  expect(text).not.toContain('Initial draft');
  expect(text?.match(/<!-- borgdock:capture /g)).toHaveLength(1);
  await input.press('Control+End');
  await input.press('Enter');
  await page.keyboard.type('Next line');
  await expect.poll(() => vaultText(page, dailyPath)).toContain('Next line');
  await page.setViewportSize({ width: 760, height: 420 });
  await page.screenshot({ path: 'test-results/quick-note-live-formatting.png' });
  await page.setViewportSize({ width: 420, height: 200 });
  await expect(page.getByRole('button', { name: 'New note', exact: true })).toBeInViewport();
  await page.screenshot({ path: 'test-results/quick-note-compact.png' });
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await expect(input).toHaveText('');
  await input.fill('Second capture');
  await expect.poll(() => vaultText(page, dailyPath)).toContain('Second capture');
  const final = await vaultText(page, dailyPath);
  expect(final).toContain('Next line');
  expect(final?.match(/<!-- borgdock:capture /g)).toHaveLength(2);
});


test('quick capture previews Markdown as typed and highlights multiple languages', async ({ page }) => {
  test.setTimeout(90_000);
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  await page.setViewportSize({ width: 760, height: 650 });
  const input = page.getByRole('textbox', { name: 'Quick note' });
  await expect(input).toBeEditable();
  await input.click();
  await page.keyboard.type('# Hello');
  const heading = input.locator('.bd-note-h1', { hasText: 'Hello' });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThan(20);
  await input.press('Enter');
  await page.keyboard.type('**Bold** and *italic*');
  await input.press('Enter');
  await input.press('Enter');
  await expect(input.locator('.bd-note-strong')).toHaveText('Bold');
  await expect(input.locator('.bd-note-em')).toHaveText('italic');
  await expect(input.locator('.bd-note-heading-1')).toHaveText('Hello');
  await page.keyboard.insertText('```typescript\nconst greeting: string = "Hello";\n```\n\n```python\ndef hello():\n    return "Hello"\n```\n\n```sql\nSELECT * FROM Tests\n```\n\n```\nPlain text\n```\n\n');
  await expect(input.locator('.bd-note-keyword', { hasText: 'const' })).toBeVisible();
  await expect(input.locator('.bd-note-type', { hasText: 'string' })).toBeVisible();
  await expect(input.locator('.bd-note-keyword', { hasText: 'return' })).toBeVisible();
  await expect(input.locator('.bd-note-keyword', { hasText: 'SELECT' })).toBeVisible();
  await expect(input.locator('.bd-note-codeblock', { hasText: 'Plain text' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await page.screenshot({ path: 'test-results/quick-note-markdown-languages.png' });
});

test('quick capture renders tables and images and returns to Markdown for editing', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('https://example.com/note-image.svg', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect width="480" height="160" rx="12" fill="#e8e5ff"/><text x="24" y="86" font-size="24" fill="#352878">Embedded image preview</text></svg>',
  }));
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  await page.setViewportSize({ width: 760, height: 650 });
  const input = page.getByRole('textbox', { name: 'Quick note' });
  await expect(input).toBeEditable();
  const source = '# Release notes\n\n| Feature | Status | Count |\n| :--- | :---: | ---: |\n| **Tables** | Ready | 2 |\n| Images | *Ready* | 1 |\n\n![Example diagram](https://example.com/note-image.svg)\n\nText below the previews.\n';
  await input.fill(source);
  await input.press('Control+End');
  const table = input.getByRole('table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Feature' })).toBeVisible();
  await expect(table.locator('strong')).toHaveText('Tables');
  await expect(table.getByRole('columnheader', { name: 'Count' })).toHaveCSS('text-align', 'right');
  const image = input.getByRole('img', { name: 'Example diagram' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await page.screenshot({ path: 'test-results/quick-note-tables-images.png' });
  await table.getByRole('cell', { name: 'Tables' }).click();
  await expect(table).toHaveCount(0);
  await expect(input).toContainText('| Feature | Status | Count |');
  await input.press('Control+End');
  await expect(table).toBeVisible();
  await image.click();
  await expect(image).toHaveCount(0);
  await expect(input).toContainText('![Example diagram]');
  await input.press('Control+End');
  await expect(image).toBeVisible();
  await expect.poll(() => vaultText(page, 'Daily/2026-05-08.md')).toContain(source.trim());
});

test('embedded images use reference definitions and show alt text on failure', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('https://example.com/missing.png', (route) => route.fulfill({ status: 404, body: '' }));
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  const input = page.getByRole('textbox', { name: 'Quick note' });
  await expect(input).toBeEditable();
  await input.fill('![Missing diagram][diagram]\n\n[diagram]: https://example.com/missing.png\n\nEnd\n');
  await input.press('Control+End');
  await expect(input.locator('.bd-note-image-error')).toHaveText('Missing diagram');
});

test('edits split notes and restores bookmarked headings, searches and workspace layouts', async ({ page }) => {
  const cases = Array.from({ length: 45 }, (_, n) => `Row ${n + 1}: compare the exported values with the input record.\n`).join('\n');
  const questions = ['Should empty values round-trip?', 'Do quoted empty strings need a separate fixture?', 'Which spreadsheet readers preserve the trailing comma?'].join('\n\n');
  await seedVault(page, {
    ...VAULT,
    'Projects/Spec.md': `# Export specification\n\nKeep the final column when a row ends in an empty value.\n\n## Cases\n\n${cases}\n## Open questions\n\n${questions}\n\n## Acceptance criteria\n\n- [ ] Compare the header and data row widths.\n- [ ] Open a sample export in Excel.\n- [ ] Import it again and check each value.\n\n## Samples\n\n${cases}`,
  });
  await bootApp(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', {name:'Notes'});
  const left = page.getByRole('region', {name:'Left note pane'});
  const right = page.getByRole('region', {name:'Right note pane'});
  await tree.getByRole('button', {name:'Plan', exact:true}).click();
  await left.getByRole('button', {name:'Bookmark note'}).click();
  await left.locator('[data-note-target="Spec"]').click({ modifiers: ['ControlOrMeta'] });
  await expect(right.getByRole('textbox', {name:'Note title'})).toHaveValue('Spec');
  await right.getByRole('textbox', {name:'Spec, note text'}).press('Control+End');
  await page.keyboard.type('Round-trip checked.');
  await expect.poll(() => vaultText(page, 'Projects/Spec.md')).toContain('Round-trip checked.');
  const editor = left.getByRole('textbox', {name:'Plan, note text'});
  await editor.click();
  await editor.press('Control+End');
  await page.keyboard.type('Reviewed.');
  await expect.poll(() => vaultText(page, 'Plan.md')).toContain('Reviewed.');
  await right.getByRole('textbox', {name:'Note title'}).click();
  await page.getByRole('button', {name:'Outline', exact:true}).click();
  const outline = page.getByRole('region', {name:'Note outline'});
  await outline.getByRole('button', {name:'Open questions', exact:true}).click();
  await expect(outline.getByRole('button', {name:'Open questions', exact:true})).toHaveAttribute('aria-current', 'location');
  await outline.getByRole('button', {name:'Bookmark heading Open questions'}).click();
  await page.screenshot({path: 'test-results/notes-split-outline.png'});
  await right.locator('.cm-scroller').evaluate((el) => { el.scrollTop = 250; });
  await expect(outline.getByRole('button', {name:'Cases', exact:true})).toHaveAttribute('aria-current', 'location');
  const layouts = page.getByRole('button', {name:'Workspace layouts', exact:true});
  await layouts.click();
  const layout = page.getByRole('dialog', {name:'Workspace layouts'});
  await layout.getByText('Note details', { exact: true }).click();
  await layout.getByRole('textbox', {name:'Layout name'}).fill('Export review');
  await layout.getByRole('button', {name:'Save layout'}).click();
  await page.getByRole('button', {name:'Close right pane'}).click();
  await tree.getByRole('button', {name:'Files', exact:true}).click();
  await page.keyboard.press('Control+Shift+f');
  const search = page.getByRole('dialog', {name:'Search notes'});
  await search.getByRole('textbox').fill('export');
  await search.getByRole('button', {name:'Bookmark search'}).click();
  await search.getByRole('textbox').press('Escape');
  const bookmarks = tree.getByRole('region', {name:'Bookmarks'});
  await bookmarks.getByRole('button', {name:'export', exact:true}).click();
  await expect(search.getByRole('textbox')).toHaveValue('export');
  await search.getByRole('textbox').press('Escape');
  await bookmarks.getByRole('button', {name:/^Open questions/}).click();
  await expect(left.getByRole('textbox', {name:'Note title'})).toHaveValue('Spec');
  await expect.poll(() => left.locator('.cm-scroller').evaluate((el) => el.scrollTop)).toBeGreaterThan(250);
  await page.screenshot({path:'test-results/notes-workspace-bookmarks.png'});
  await page.reload();
  await openNotes(page);
  await layouts.click();
  await page.screenshot({path:'test-results/notes-saved-layouts.png'});
  await layout.getByRole('button', {name:'Export review', exact:true}).click();
  await expect(left.getByRole('textbox', {name:'Note title'})).toHaveValue('Plan');
  await expect(right.getByRole('textbox', {name:'Note title'})).toHaveValue('Spec');
  await expect(outline).toBeVisible();
  await expect(page.getByRole('complementary', {name:'About this note'})).toHaveCount(0);
});

async function resumeClockForEditor(page: Page) {
  // The hover timer compares Date.now() with the last pointer movement.
  await page.evaluate(() => {
    const start = Date.now() - performance.now();
    Date.now = () => start + performance.now();
  });
}

test('links notes by alias, previews a section, jumps to its heading and converts an unlinked alias', async ({
  page,
}) => {
  await seedVault(page, {
    'Meeting.md':
      '# Meeting\n\nSee [[Platform#Decisions|the decisions]].\n\n![[Platform#Decisions]]\n',
    'Platform.md':
      '---\naliases: [Atlas]\n---\n# Platform\n\n## Decisions\nUse a shared release calendar.\n\n## Owners\nQA leads the rollout.',
    'Standup.md': '# Standup\n\nAtlas ships on Friday.',
  });
  await bootApp(page);
  await resumeClockForEditor(page);
  await openNotes(page);
  const tree = page.getByRole('navigation', { name: 'Notes' });
  await tree.getByRole('button', { name: 'Meeting', exact: true }).click();
  const embed = page.locator('.bd-note-embed');
  await expect(embed).toContainText('Use a shared release calendar.');
  await expect(embed).not.toContainText('QA leads');
  const link = page.locator('[data-note-target="Platform#Decisions"]').first();
  await link.hover();
  await expect(page.getByRole('button', { name: 'Open right' })).toBeVisible();
  await page.screenshot({ path: 'test-results/notes-links-preview.png' });
  await link.click();
  await expect(page.getByRole('textbox', { name: 'Note title' })).toHaveValue('Platform');
  const mention = page.getByRole('button', { name: 'Link Atlas in Standup.md' });
  await expect(mention).toBeVisible();
  await page.screenshot({ path: 'test-results/notes-unlinked.png' });
  await mention.click();
  await expect.poll(() => vaultText(page, 'Standup.md')).toContain('[[Platform|Atlas]]');
  await tree.getByRole('button', { name: 'Meeting', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Meeting, note text' });
  await input.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('@Atl');
  await expect(page.getByRole('option', { name: /Atlas/ }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/notes-at-alias.png' });
  await page.keyboard.press('Enter');
  await expect.poll(() => vaultText(page, 'Meeting.md')).toContain('[[Platform|Atlas]]');
  await link.hover();
  const openedRight = page.evaluate(
    () =>
      new Promise((resolve) =>
        window.addEventListener(
          'notes:open-right',
          (event) => resolve((event as CustomEvent).detail),
          { once: true },
        ),
      ),
  );
  await page.getByRole('button', { name: 'Open right' }).click();
  expect(await openedRight).toEqual({ path: 'Platform.md', anchor: 'Decisions', line: 5 });
});

test('Quick Note creates an inline target and keeps the capture focused', async ({ page }) => {
  await seedVault(page);
  await bootApp(page, 'note-capture.html');
  await page.setViewportSize({ width: 760, height: 420 });
  await resumeClockForEditor(page);
  const editor = page.getByRole('textbox', { name: 'Quick note' });
  await editor.click();
  await page.keyboard.type('Follow up @Release retro');
  await expect(page.getByRole('option', { name: /Create “Release retro”/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/notes-quick-create.png' });
  await page.keyboard.press('Enter');
  await page.keyboard.type(' tomorrow');
  await expect(editor).toContainText('Follow up [[Release retro]] tomorrow');
  await expect(editor).toBeFocused();
  await expect.poll(() => vaultText(page, 'Release retro.md')).toBe('');
});

test('Quick Note can open a section in the right pane before the Notes screen mounts', async ({page}) => {
  await seedVault(page, {'Projects/Spec.md': '# Spec\n\n' + 'Item under review.\n\n'.repeat(60) + '## Decisions\nKeep empty cells.\n'});
  await bootApp(page, '', 'happy-path', {
    'plugin:event|listen': (args:Record<string,unknown>) => {
      if(args.event==='open-note') {
        const w=window as unknown as { deliverNote?:unknown };
        w.deliverNote=args.handler;
      }
      return 1;
    },
  });
  await page.waitForFunction(()=>typeof (window as unknown as {deliverNote?:unknown}).deliverNote==='function');
  await page.evaluate(() => {
    const w=window as unknown as {deliverNote(event:unknown):void};
    w.deliverNote({event:'open-note',id:1,payload:{path:'Projects/Spec.md',anchor:'Decisions',right:true}});
  });
  const right=page.getByRole('region',{name:'Right note pane'});
  await expect(right.getByRole('textbox',{name:'Note title'})).toHaveValue('Spec');
  await expect.poll(()=>right.locator('.cm-scroller').evaluate(el=>el.scrollTop)).toBeGreaterThan(250);
});
