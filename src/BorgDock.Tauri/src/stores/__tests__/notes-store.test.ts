import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryNotesStorage } from '@/services/notes/storage';
import { readTracked, trackThread } from '@/services/notes/thread-tracking';
import { setNotesStorage, useNotesStore } from '../notes-store';

let vault: ReturnType<typeof memoryNotesStorage>;
const store = () => useNotesStore.getState();

beforeEach(async () => {
  window.localStorage.clear();
  vault = memoryNotesStorage({
    'Plan.md': '# Plan\nShip it',
    'Daily/2026-10-28.md': 'Waiting on [[Plan]]',
  });
  setNotesStorage(vault);
  useNotesStore.setState({ openPath: null, buffers: {}, conflicts: {} });
  await store().load(null);
});

describe('notes store', () => {
  it('loads every note and indexes its links', () => {
    expect(store().status).toBe('ready');
    expect(Object.keys(store().texts).sort()).toEqual(['Daily/2026-10-28.md', 'Plan.md']);
    expect(store().index.backlinks.get('Plan.md')).toEqual([
      { path: 'Daily/2026-10-28.md', line: 0 },
    ]);
  });

  it('saves an edit over the text it read', async () => {
    store().edit('Plan.md', '# Plan\nShip it today');
    expect(store().textOf('Plan.md')).toBe('# Plan\nShip it today');
    await store().flush('Plan.md');
    expect(vault.files.get('Plan.md')?.text).toBe('# Plan\nShip it today');
    expect(store().buffers).toEqual({});
  });

  it('never writes over a change it has not read, and keeps both', async () => {
    store().edit('Plan.md', 'my edit');
    vault.files.set('Plan.md', { text: 'their edit', modifiedMs: 999 });
    await store().flush('Plan.md');
    expect(vault.files.get('Plan.md')?.text).toBe('their edit');
    expect(store().conflicts['Plan.md']).toBe('their edit');

    await store().resolveConflict('Plan.md', 'mine');
    expect(vault.files.get('Plan.md')?.text).toBe('my edit');
    expect(store().conflicts).toEqual({});
  });

  it('reloads a note changed on disk unless it holds an unsaved edit', async () => {
    vault.files.set('Plan.md', { text: 'from Obsidian', modifiedMs: 1000 });
    await store().refresh();
    expect(store().texts['Plan.md']).toBe('from Obsidian');

    store().edit('Daily/2026-10-28.md', 'typing');
    vault.files.set('Daily/2026-10-28.md', { text: 'from the phone', modifiedMs: 1001 });
    await store().refresh();
    expect(store().conflicts['Daily/2026-10-28.md']).toBe('from the phone');
    await store().resolveConflict('Daily/2026-10-28.md', 'disk');
    expect(store().textOf('Daily/2026-10-28.md')).toBe('from the phone');
  });

  it('notices notes added and deleted outside BorgDock', async () => {
    vault.files.set('New.md', { text: 'hi', modifiedMs: 2000 });
    vault.files.delete('Plan.md');
    await store().refresh();
    expect(Object.keys(store().texts).sort()).toEqual(['Daily/2026-10-28.md', 'New.md']);
  });

  it('creates numbered notes when the title is taken', async () => {
    expect(await store().createNote('Plan', '')).toBe('Plan 2.md');
    expect(vault.files.has('Plan 2.md')).toBe(true);
  });

  it('renames a note and points the links at it', async () => {
    const target = await store().rename('Plan.md', 'Launch plan');
    expect(target).toBe('Launch plan.md');
    expect(vault.files.get('Daily/2026-10-28.md')?.text).toBe('Waiting on [[Launch plan]]');
    expect(store().index.backlinks.get('Launch plan.md')).toHaveLength(1);
  });

  it('refuses to rename a note whose edit could not be saved, and keeps the edit', async () => {
    store().edit('Plan.md', 'my edit');
    vault.files.set('Plan.md', { text: 'their edit', modifiedMs: 999 });
    await expect(store().rename('Plan.md', 'Launch plan')).rejects.toThrow(/not saved/);
    expect(store().buffers['Plan.md']).toBe('my edit');
    expect(vault.files.get('Plan.md')?.text).toBe('their edit');
    expect(vault.files.has('Launch plan.md')).toBe(false);
  });

  it('saves a note once when the autosave and a note switch flush it together', async () => {
    store().edit('Plan.md', 'one save');
    await Promise.all([store().flush('Plan.md'), store().flush('Plan.md')]);
    expect(vault.files.get('Plan.md')?.text).toBe('one save');
    expect(store().conflicts).toEqual({});
    expect(store().buffers).toEqual({});
  });

  it('moves the threads started from a note along with a rename', async () => {
    trackThread({ path: 'Plan.md', hostId: 'local', threadId: 't-1', label: 'Run', startedAt: 1 });
    await store().rename('Plan.md', 'Launch plan');
    expect(readTracked()).toEqual([
      { path: 'Launch plan.md', hostId: 'local', threadId: 't-1', label: 'Run', startedAt: 1 },
    ]);
  });

  it('updates a note from what the file holds now', async () => {
    vault.files.set('Plan.md', { text: 'newer', modifiedMs: 3000 });
    expect(await store().update('Plan.md', (text) => `${text}\nappended`)).toBe(true);
    expect(vault.files.get('Plan.md')?.text).toBe('newer\nappended');
    expect(await store().update('Missing.md', (text) => (text === null ? 'created' : null))).toBe(
      true,
    );
    expect(vault.files.get('Missing.md')?.text).toBe('created');
  });
});

describe('vault workspace', () => {
  it('restores each vault independently, including pane focus, layout and bookmarks', async () => {
    store().open('Plan.md');
    store().openRight('Daily/2026-10-28.md');
    store().toggleBookmark({ kind: 'note', path: 'Plan.md' });
    useNotesStore.setState({ treeTab: 'outline', showMentions: false, collapsed: ['Daily'] });
    store().saveLayout('Review');
    store().closeRight();
    useNotesStore.setState({ showTree: false });
    await store().load('another');
    expect(store()).toMatchObject({
      openPath: null,
      split: false,
      showTree: true,
      layouts: [],
      bookmarks: [],
    });
    await store().load(null);
    expect(store()).toMatchObject({
      openPath: 'Plan.md',
      split: false,
      showTree: false,
      bookmarks: [{ kind: 'note', path: 'Plan.md' }],
    });
    store().restoreLayout('Review');
    expect(store()).toMatchObject({
      openPath: 'Daily/2026-10-28.md',
      otherPath: 'Plan.md',
      split: true,
      activeSide: 'right',
      treeTab: 'outline',
      showMentions: false,
      showTree: true,
      collapsed: ['Daily'],
    });
    store().activate('left');
    expect(store().openPath).toBe('Plan.md');
  });

  it('keeps both panes, bookmarks and named layouts pointing at a renamed note', async () => {
    store().open('Plan.md');
    store().openRight('Daily/2026-10-28.md');
    store().toggleBookmark({ kind: 'heading', path: 'Plan.md', heading: 'Plan', occurrence: 0 });
    store().saveLayout('Review');
    await store().rename('Plan.md', 'Revised plan');
    expect(store().otherPath).toBe('Revised plan.md');
    expect(store().bookmarks[0]).toHaveProperty('path', 'Revised plan.md');
    store().closeRight();
    store().restoreLayout('Review');
    expect(store().otherPath).toBe('Revised plan.md');
  });
});

it('preserves identities when a move shadows a title, including self links and embeds', async () => {
  await store().createAt('Projects/Plan.md', '# Details\n![[Projects/Plan#Details|Here]]');
  await store().createAt(
    'Old/Index.md',
    'See [[Plan]]. Embed ![[Projects/Plan#^a|block]]. Example `[[Projects/Plan]]`.',
  );
  await store().rename('Plan.md', 'Original');
  expect(store().textOf('Old/Index.md')).toContain('[[Original]]');
  await store().move('Projects/Plan.md', '');
  expect(store().textOf('Old/Index.md')).toBe(
    'See [[Original]]. Embed ![[Plan#^a|block]]. Example `[[Projects/Plan]]`.',
  );
  expect(store().textOf('Plan.md')).toContain('![[Plan#Details|Here]]');
});

const attachment = 'Attachments/01234567-89ab-cdef-0123-456789abcdef-plan.png';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function loadMoveFixture() {
  vault = memoryNotesStorage(
    {
      'Old/Plan.md': `![plan](../${attachment})`,
      'Index.md': 'Read [[Old/Plan]]',
    },
    ['Old'],
  );
  setNotesStorage(vault);
  await store().load(null);
}

it.each(['note', 'folder'])('repairs both versions of a conflict on a %s move', async (kind) => {
  await loadMoveFixture();
  store().edit('Index.md', 'mine [[Old/Plan#Next|label]]');
  vault.files.set('Index.md', { text: 'theirs [[Old/Plan]]', modifiedMs: 99 });
  const target = kind === 'note' ? 'Plan' : 'New/Plan';
  if (kind === 'note') await store().move('Old/Plan.md', '');
  else await store().saveFolder('New', 'Old');
  expect(store().conflicts['Index.md']).toBe(`theirs [[${target}]]`);
  await store().resolveConflict('Index.md', 'mine');
  expect(vault.files.get('Index.md')?.text).toBe(`mine [[${target}#Next|label]]`);
});

it.each([
  'read',
  'write',
  'write with new buffer',
])('isolates a vault switch during attachment %s', async (phase) => {
  await loadMoveFixture();
  const started = deferred();
  const resume = deferred();
  const pause = async () => {
    started.resolve();
    await resume.promise;
  };
  const implementation = vault.write;
  const write = vi.spyOn(vault, 'write');
  if (phase === 'read') {
    const read = vault.readMany;
    vi.spyOn(vault, 'readMany').mockImplementationOnce(async (...args) => {
      await pause();
      return read(...args);
    });
  } else {
    write.mockImplementationOnce(async (...args) => {
      await pause();
      return implementation(...args);
    });
  }
  const other = memoryNotesStorage({ 'Other.md': 'unrelated' });
  const otherWrite = vi.spyOn(other, 'write');
  const backend = (folder: string | null) => (folder === 'elsewhere' ? other : vault);
  setNotesStorage({
    ...vault,
    list: (folder) => backend(folder).list(folder),
    readMany: (folder, paths) => backend(folder).readMany(folder, paths),
    write: (folder, ...args) => backend(folder).write(folder, ...args),
  });
  const moving = store().move('Old/Plan.md', '');
  await started.promise;
  await store().load('elsewhere');
  if (phase === 'write with new buffer') store().edit('Plan.md', 'other vault edit');
  resume.resolve();
  await moving;
  expect(store().texts).toEqual({ 'Other.md': 'unrelated' });
  expect(store().index.notes.has('Plan.md')).toBe(false);
  expect(store().conflicts).toEqual({});
  expect(otherWrite).not.toHaveBeenCalled();
  if (phase === 'read') expect(write).not.toHaveBeenCalled();
  await store().load(null);
  await store().refresh();
  expect(vault.files.get('Plan.md')?.text).toBe(`![plan](${attachment})`);
  expect(vault.files.get('Index.md')?.text).toBe('Read [[Plan]]');
});

it('finishes other repairs and retries a failed attachment rewrite after the move', async () => {
  await loadMoveFixture();
  const rename = vi.spyOn(vault, 'rename');
  const write = vault.write;
  vi.spyOn(vault, 'write').mockImplementation(async (...args) => {
    if (args[1] === 'Plan.md') throw new Error('busy file');
    return write(...args);
  });
  await expect(store().move('Old/Plan.md', '')).rejects.toThrow(/moved.*Plan.md.*busy file/i);
  expect(vault.files.get('Index.md')?.text).toBe('Read [[Plan]]');
  vault.write = write;
  vault.files.set('Plan.md', { text: `newer ![plan](../${attachment})`, modifiedMs: 99 });
  await store().move('Old/Plan.md', '');
  expect(rename).toHaveBeenCalledTimes(1);
  expect(vault.files.get('Plan.md')?.text).toBe(`newer ![plan](${attachment})`);
});

it('repairs a link that exists only in a retained buffer', async () => {
  await store().createAt('C.md', 'no links');
  store().edit('C.md', 'local [[Plan]]');
  vault.files.set('C.md', { text: 'external', modifiedMs: 99 });
  await store().rename('Plan.md', 'B');
  expect(store().conflicts['C.md']).toBe('external');
  await store().resolveConflict('C.md', 'mine');
  expect(vault.files.get('C.md')?.text).toBe('local [[B]]');
});

it('resumes an exhausted folder link rewrite on refresh', async () => {
  await loadMoveFixture();
  const saveFolder = vi.spyOn(vault, 'saveFolder');
  const write = vi.spyOn(vault, 'write').mockResolvedValue({ status: 'conflict', disk: 'busy' });
  await expect(store().saveFolder('New', 'Old')).rejects.toThrow(/Index.md.*changing/i);
  expect(write).toHaveBeenCalledTimes(2);
  write.mockRestore();
  await store().refresh();
  expect(saveFolder).toHaveBeenCalledTimes(1);
  expect(vault.files.get('Index.md')?.text).toBe('Read [[New/Plan]]');
});
