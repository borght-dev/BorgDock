import { create } from 'zustand';
import { createLogger } from '@/services/logger';
import { rebaseAttachments } from '@/services/notes/attachments';
import { type ParsedNote, parseNote } from '@/services/notes/parse';
import { folderOf, pathFor, uniquePath } from '@/services/notes/paths';
import { rememberNote } from '@/services/notes/recent-notes';
import { type NotesStorage, nativeNotesStorage } from '@/services/notes/storage';
import { replaceWikiTargets } from '@/services/notes/text-edits';
import { retargetThreads } from '@/services/notes/thread-tracking';
import {
  buildIndex,
  EMPTY_INDEX,
  linkName,
  type RefContext,
  resolveLink,
  type VaultIndex,
} from '@/services/notes/vault-index';
import {
  availableLayout,
  type Bookmark,
  bookmarkKey,
  defaultLayout,
  type NotesLayout,
  type NotesView,
  type PaneSide,
  readWorkspace,
  retargetWorkspace,
  snapshotLayout,
  type VaultWorkspace,
  writeWorkspace,
} from '@/services/notes/workspace';
import { useSettingsStore } from './settings-store';

const log = createLogger('notes');

/** How long the editor waits after the last keystroke before it saves. */
export const AUTOSAVE_MS = 500;

let storage: NotesStorage = nativeNotesStorage;

type Rewrite = { path: string; change: (text: string) => string };
type MoveRepairs = {
  from: string;
  to: string;
  remaining: Set<Rewrite>;
  running?: Promise<void>;
};
const pendingMoves = new Map<string, MoveRepairs>();

/** Tests and Storybook swap the native vault for one in memory. */
export function setNotesStorage(next: NotesStorage) {
  if (next !== storage) pendingMoves.clear();
  storage = next;
}

export type { NotesView } from '@/services/notes/workspace';

interface NotesState extends NotesLayout {
  bookmarks: Bookmark[];
  layouts: VaultWorkspace['layouts'];
  openRight(path: string, anchor?: string): void;
  activate(side: PaneSide): void;
  closeRight(): void;
  toggleBookmark(bookmark: Bookmark): void;
  saveLayout(name: string): void;
  restoreLayout(name: string): void;
  deleteLayout(name: string): void;
  /** The sync folder the vault sits in; `undefined` until loaded. */
  folder: string | null | undefined;
  vaultPath: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  files: Record<string, { modifiedMs: number; size: number }>;
  folders: string[];
  /** What each note held on disk when it was last read: the base of every write. */
  texts: Record<string, string>;
  parsed: Record<string, ParsedNote>;
  index: VaultIndex;
  context: RefContext;
  /** Unsaved edits, by path. */
  buffers: Record<string, string>;
  /** Notes whose file changed under an unsaved edit: what the file holds now (`null`: gone). */
  conflicts: Record<string, string | null>;

  load(folder: string | null): Promise<void>;
  refresh(): Promise<void>;
  setContext(context: RefContext): void;
  anchorRequest: { path: string; anchor: string } | null;
  /** Open a vault-relative .md path. An anchor is heading text or ^block-id, without #.
   * Repeating a request jumps again, including when the note is already open. */
  open(path: string | null, anchor?: string): void;
  setView(view: NotesView): void;
  /** The text the editor shows: the unsaved edit, else what the file holds. */
  textOf(path: string): string | undefined;
  edit(path: string, text: string): void;
  flush(path?: string): Promise<void>;
  /** A new note in `folder` titled `title` (numbered when taken); its path. */
  createNote(title: string, folder: string, text?: string): Promise<string>;
  /** Write a new note at `path`; `false` when one exists there. */
  createAt(path: string, text: string): Promise<boolean>;
  rename(path: string, title: string): Promise<string>;
  move(path: string, destination: string): Promise<string>;
  saveFolder(path: string, from?: string): Promise<void>;
  trash(path: string, isFolder?: boolean): Promise<void>;
  resolveConflict(path: string, keep: 'disk' | 'mine'): Promise<void>;
  /**
   * Change a note on disk: `change` gets what the file holds now (`null`
   * when it doesn't exist) and returns the new text, or `null` to leave it.
   * Retries once when the file changes in between.
   */
  update(path: string, change: (text: string | null) => string | null): Promise<boolean>;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** The save in flight for each note: the next one waits, then reads the buffer again. */
const writing = new Map<string, Promise<void>>();
let generation = 0;

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const { [key]: _gone, ...rest } = record;
  return rest;
}

function workspaceOf(s: NotesState): VaultWorkspace {
  return { current: snapshotLayout(s), bookmarks: s.bookmarks, layouts: s.layouts };
}

export const useNotesStore = create<NotesState>()((set, get) => {
  const reindex = (parsed: Record<string, ParsedNote>, context = get().context) =>
    buildIndex(Object.values(parsed), context);

  /** A note's text is now `text` on disk. */
  const stored = (path: string, text: string, modifiedMs = Date.now()) => {
    const state = get();
    const parsed = { ...state.parsed, [path]: parseNote(path, text) };
    const buffer = state.buffers[path];
    set({
      texts: { ...state.texts, [path]: text },
      parsed,
      index: reindex(parsed),
      files: { ...state.files, [path]: { modifiedMs, size: text.length } },
      buffers: buffer === text ? without(state.buffers, path) : state.buffers,
    });
  };

  const retarget = (from: string, to: string | null) => {
    const { current, bookmarks, layouts } = retargetWorkspace(workspaceOf(get()), from, to);
    set({ ...current, bookmarks, layouts });
  };

  const forget = (path: string) => {
    const state = get();
    const parsed = without(state.parsed, path);
    set({
      texts: without(state.texts, path),
      parsed,
      index: reindex(parsed),
      files: without(state.files, path),
      buffers: without(state.buffers, path),
      conflicts: without(state.conflicts, path),
    });
  };

  const movePaths = (from: string, to: string, folderMove: boolean) => {
    const state = get();
    const moved = (path: string) =>
      path === from || (folderMove && path.startsWith(`${from}/`))
        ? to + path.slice(from.length)
        : path;
    const remap = <T>(record: Record<string, T>): Record<string, T> =>
      Object.fromEntries(Object.entries(record).map(([path, value]) => [moved(path), value]));
    const parsed = { ...state.parsed };
    for (const [path, text] of Object.entries(state.texts)) {
      const next = moved(path);
      if (next === path) continue;
      clearTimeout(timers.get(path));
      timers.delete(path);
      delete parsed[path];
      parsed[next] = parseNote(next, text);
      retargetThreads(path, next);
    }
    const { current, bookmarks, layouts } = retargetWorkspace(workspaceOf(state), from, to);
    set({
      ...current,
      bookmarks,
      layouts,
      parsed,
      index: reindex(parsed),
      texts: remap(state.texts),
      files: remap(state.files),
      buffers: remap(state.buffers),
      conflicts: remap(state.conflicts),
      folders: folderMove ? state.folders.map(moved) : state.folders,
    });
    return moved;
  };

  /** Write a note's unsaved edit over the text last read from its file. */
  const saveBuffer = async (p: string, mine: number) => {
    if (mine !== generation || get().status === 'loading') return;
    const state = get();
    const buffer = state.buffers[p];
    if (buffer === undefined || p in state.conflicts || state.folder === undefined) return;
    const base = state.texts[p] ?? null;
    try {
      const outcome = await storage.write(state.folder, p, buffer, base);
      if (mine !== generation) return;
      if (outcome.status === 'written') {
        // A keystroke during the write keeps its own, newer buffer.
        const now = get().buffers[p];
        stored(p, buffer);
        if (now !== undefined && now !== buffer) {
          clearTimeout(timers.get(p));
          timers.set(
            p,
            setTimeout(() => void get().flush(p), AUTOSAVE_MS),
          );
        }
      } else {
        set({ conflicts: { ...get().conflicts, [p]: outcome.disk } });
      }
    } catch (error) {
      log.error(`saving ${p} failed`, error);
    }
  };

  const updateDisk = async (
    path: string,
    change: (text: string | null) => string | null,
    mine: number,
  ) => {
    const folder = get().folder;
    if (folder === undefined || mine !== generation || get().status === 'loading') return 'stale';
    for (let attempt = 0; attempt < 2; attempt++) {
      const disk = (await storage.readMany(folder, [path])).get(path) ?? null;
      if (mine !== generation) return 'stale';
      const next = change(disk);
      if (mine !== generation) return 'stale';
      if (next === null || next === disk) return 'unchanged';
      const outcome = await storage.write(folder, path, next, disk);
      if (mine !== generation) return 'stale';
      if (outcome.status === 'written') {
        const { buffers, conflicts } = get();
        if (path in conflicts || (buffers[path] !== undefined && buffers[path] !== next)) {
          set({ conflicts: { ...conflicts, [path]: next } });
        } else {
          stored(path, next);
        }
        return 'written';
      }
    }
    return 'conflict';
  };

  const finishRepairs = (vault: string, job: MoveRepairs, mine: number): Promise<void> => {
    if (job.running) return job.running;
    const run = async () => {
      const failures: string[] = [];
      for (const rewrite of job.remaining) {
        if (mine !== generation) return;
        const { path, change } = rewrite;
        try {
          if (get().buffers[path] !== undefined) await get().flush(path);
          const result = await updateDisk(
            path,
            (disk) => (disk === null ? null : change(disk)),
            mine,
          );
          if (result === 'stale' || mine !== generation) return;
          if (result === 'conflict') throw new Error('File kept changing during repair.');
          const { buffers } = get();
          if (buffers[path] !== undefined) {
            const repaired = change(buffers[path]);
            if (repaired !== buffers[path]) get().edit(path, repaired);
          }
          job.remaining.delete(rewrite);
        } catch (error) {
          if (mine !== generation) return;
          failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (failures.length) {
        throw new Error(
          `Moved ${job.from} to ${job.to}. Unfinished repairs will retry on refresh. ${failures.join('; ')}`,
        );
      }
      pendingMoves.delete(vault);
    };
    job.running = run().finally(() => {
      job.running = undefined;
    });
    return job.running;
  };

  const resumeMove = async (from: string, to: string, mine: number) => {
    const vault = get().vaultPath;
    const job = vault === null ? undefined : pendingMoves.get(vault);
    if (!job || vault === null) return false;
    await finishRepairs(vault, job, mine);
    return (
      from === job.from && to === job.to && !get().files[from] && !get().folders.includes(from)
    );
  };

  const repairMove = async (
    from: string,
    to: string,
    before: VaultIndex,
    moved: (path: string) => string,
    mine: number,
  ) => {
    if (mine !== generation) return;
    const { index: after, buffers, texts, vaultPath } = get();
    if (vaultPath === null) return;
    const replacement = (name: string) => {
      const old = resolveLink(before, name);
      if (!old) return;
      const next = moved(old);
      if (resolveLink(after, name) === next) return;
      return name.includes('/') ? next.replace(/\.md$/i, '') : linkName(after, next);
    };
    const remaining = new Set<Rewrite>();
    for (const old of before.notes.keys()) {
      const path = moved(old);
      if (
        folderOf(old) !== folderOf(path) &&
        (texts[path]?.includes('Attachments/') || buffers[path]?.includes('Attachments/'))
      ) {
        remaining.add({ path, change: (text) => rebaseAttachments(text, old, path) });
      }
    }
    const linkPaths = new Set(Object.keys(buffers));
    for (const note of after.notes.values()) {
      if (note.tokens.some((t) => t.kind === 'wikilink' && replacement(t.target)))
        linkPaths.add(note.path);
    }
    const changeLinks = (text: string) => replaceWikiTargets(text, replacement);
    for (const path of linkPaths) remaining.add({ path, change: changeLinks });
    const job = { from, to, remaining };
    pendingMoves.set(vaultPath, job);
    await finishRepairs(vaultPath, job, mine);
  };

  let lastMove: Promise<unknown> = Promise.resolve();
  const queueMove = <T>(action: () => Promise<T>) => {
    const mine = generation;
    const next = lastMove.then(() => {
      if (mine !== generation || get().status !== 'ready')
        throw new Error('The vault changed. Try again.');
      return action();
    });
    lastMove = next.catch(() => {});
    return next;
  };

  const relocateNote = async (path: string, target: string) => {
    const state = get();
    const { folder } = state;
    if (folder === undefined || path === target) return path;
    const mine = generation;
    if (await resumeMove(path, target, mine)) return target;
    if (mine !== generation) throw new Error('The vault changed. Try again.');
    await get().flush(path);
    if (mine !== generation) throw new Error('The vault changed. Try again.');
    if (get().buffers[path] !== undefined || path in get().conflicts) {
      throw new Error('The note has changes that are not saved yet. Resolve them first.');
    }
    const before = get().index;
    await storage.rename(folder, path, target);
    if (mine !== generation) return target;
    const moved = movePaths(path, target, false);
    await repairMove(path, target, before, moved, mine);
    return target;
  };

  return {
    folder: undefined,
    vaultPath: null,
    status: 'idle',
    error: null,
    files: {},
    folders: [],
    texts: {},
    parsed: {},
    index: EMPTY_INDEX,
    context: { adoOrganization: null, adoProject: null, repos: [] },
    buffers: {},
    conflicts: {},
    ...defaultLayout,
    bookmarks: [],
    layouts: [],
    anchorRequest: null,

    load: async (folder) => {
      const mine = ++generation;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      set({ folder, status: 'loading', error: null });
      try {
        const [vaultPath, { notes: list, folders }] = await Promise.all([
          storage.folderPath(folder),
          storage.list(folder),
        ]);
        const read = await storage.readMany(
          folder,
          list.map((f) => f.path),
        );
        if (mine !== generation) return;
        const texts: Record<string, string> = {};
        const parsed: Record<string, ParsedNote> = {};
        const files: NotesState['files'] = {};
        for (const file of list) {
          const text = read.get(file.path);
          if (text == null) continue;
          texts[file.path] = text;
          parsed[file.path] = parseNote(file.path, text);
          files[file.path] = { modifiedMs: file.modifiedMs, size: file.size };
        }
        const workspace = readWorkspace(vaultPath);
        if (!get().vaultPath && get().openPath)
          workspace.current = { ...workspace.current, openPath: get().openPath };
        set({
          vaultPath,
          folders,
          texts,
          parsed,
          files,
          index: reindex(parsed),
          buffers: {},
          conflicts: {},
          status: 'ready',
          ...availableLayout(workspace.current, texts),
          bookmarks: workspace.bookmarks,
          layouts: workspace.layouts,
        });
      } catch (error) {
        if (mine !== generation) return;
        log.error('loading the vault failed', error);
        set({ status: 'error', error: String(error) });
      }
    },

    refresh: async () => {
      const state = get();
      if (state.folder === undefined || state.status === 'loading') return;
      const mine = generation;
      const folder = state.folder;
      try {
        const pending = state.vaultPath && pendingMoves.get(state.vaultPath);
        if (pending && state.vaultPath) {
          await finishRepairs(state.vaultPath, pending, mine).catch((error) =>
            log.warn('retrying move repairs failed', { error: String(error) }),
          );
        }
        if (mine !== generation) return;
        const { notes: list, folders } = await storage.list(folder);
        if (mine !== generation) return;
        const known = get().files;
        const changed = list.filter((file) => {
          const before = known[file.path];
          return !before || before.modifiedMs !== file.modifiedMs || before.size !== file.size;
        });
        const listed = new Set(list.map((f) => f.path));
        const removed = Object.keys(known).filter((path) => !listed.has(path));
        if (!changed.length && !removed.length) {
          const previous = get().folders;
          if (
            previous.length !== folders.length ||
            previous.some((path, i) => path !== folders[i])
          ) {
            set({ folders });
          }
          return;
        }
        const read = changed.length
          ? await storage.readMany(
              folder,
              changed.map((f) => f.path),
            )
          : new Map<string, string | null>();
        if (mine !== generation) return;

        let { texts, parsed, files, buffers, conflicts } = get();
        texts = { ...texts };
        parsed = { ...parsed };
        files = { ...files };
        conflicts = { ...conflicts };
        for (const file of changed) {
          const text = read.get(file.path);
          if (text == null) continue;
          files[file.path] = { modifiedMs: file.modifiedMs, size: file.size };
          if (texts[file.path] === text) continue;
          const buffer = buffers[file.path];
          if (buffer !== undefined && buffer !== text) {
            conflicts[file.path] = text;
            continue;
          }
          texts[file.path] = text;
          parsed[file.path] = parseNote(file.path, text);
        }
        for (const path of removed) {
          if (buffers[path] !== undefined) {
            conflicts[path] = null;
            continue;
          }
          delete texts[path];
          delete parsed[path];
          delete files[path];
        }

        set({
          texts,
          folders,
          parsed,
          files,
          conflicts,
          index: reindex(parsed),
          ...availableLayout(snapshotLayout(get()), { ...texts, ...buffers }),
        });
      } catch (error) {
        log.warn('refreshing the vault failed', { error: String(error) });
      }
    },

    setContext: (context) => {
      set({ context, index: reindex(get().parsed, context) });
    },

    open: (path, anchor) => {
      const previous = get().openPath;
      if (previous && previous !== path) void get().flush(previous);
      if (path) rememberNote(get().vaultPath, path);
      set({
        openPath: path,
        view: 'note',
        anchorRequest: path && anchor ? { path, anchor } : null,
      });
    },

    openRight: (path, anchor) => {
      const state = get();
      if (state.textOf(path) === undefined) return;
      const left = state.activeSide === 'left' ? state.openPath : state.otherPath;
      rememberNote(state.vaultPath, path);
      set({
        split: true,
        activeSide: 'right',
        openPath: path,
        otherPath: left,
        view: 'note',
        anchorRequest: anchor ? { path, anchor } : null,
      });
    },

    activate: (side) => {
      const s = get();
      if (s.split && side !== s.activeSide)
        set({
          activeSide: side,
          openPath: s.otherPath,
          otherPath: s.openPath,
          anchorRequest: null,
        });
    },

    closeRight: () => {
      const s = get();
      set({
        split: false,
        activeSide: 'left',
        openPath: s.activeSide === 'left' ? s.openPath : s.otherPath,
        otherPath: null,
      });
    },

    toggleBookmark: (b) => {
      const key = bookmarkKey(b);
      const items = get().bookmarks;
      set({
        bookmarks: items.some((item) => bookmarkKey(item) === key)
          ? items.filter((item) => bookmarkKey(item) !== key)
          : [...items, b],
      });
    },

    saveLayout: (name) => {
      const s = get();
      if (name.trim())
        set({
          layouts: [
            ...s.layouts.filter((item) => item.name !== name.trim()),
            { name: name.trim(), layout: snapshotLayout(s) },
          ],
        });
    },

    restoreLayout: (name) => {
      const s = get();
      const item = s.layouts.find((layout) => layout.name === name);
      if (item) set(availableLayout(item.layout, s.texts));
    },

    deleteLayout: (name) => set({ layouts: get().layouts.filter((item) => item.name !== name) }),

    setView: (view) => set({ view }),

    textOf: (path) => get().buffers[path] ?? get().texts[path],

    edit: (path, text) => {
      const state = get();
      if (state.buffers[path] === text) return;
      if (text === state.texts[path] && !(path in state.conflicts)) {
        set({ buffers: without(state.buffers, path) });
        clearTimeout(timers.get(path));
        return;
      }
      set({ buffers: { ...state.buffers, [path]: text } });
      clearTimeout(timers.get(path));
      timers.set(
        path,
        setTimeout(() => void get().flush(path), AUTOSAVE_MS),
      );
    },

    flush: async (path) => {
      const mine = generation;
      const paths = path ? [path] : Object.keys(get().buffers);
      for (const p of paths) {
        if (mine !== generation) return;
        clearTimeout(timers.get(p));
        timers.delete(p);
        const pending = (writing.get(p) ?? Promise.resolve()).then(() => saveBuffer(p, mine));
        writing.set(p, pending);
        await pending;
        if (writing.get(p) === pending) writing.delete(p);
      }
    },

    createNote: async (title, folder, text = '') => {
      const taken = new Set(Object.keys(get().texts));
      let path = uniquePath(folder, title, taken);
      for (let attempt = 0; attempt < 5; attempt++) {
        if (await get().createAt(path, text)) return path;
        taken.add(path);
        path = uniquePath(folder, title, taken);
      }
      throw new Error(`Could not create a note called ${title}.`);
    },

    createAt: async (path, text) => {
      const folder = get().folder;
      if (folder === undefined) throw new Error('The vault is not loaded yet.');
      const outcome = await storage.write(folder, path, text, null);
      if (outcome.status === 'conflict') {
        if (outcome.disk !== null) stored(path, outcome.disk);
        return false;
      }
      stored(path, text);
      return true;
    },

    rename: (path, title) => queueMove(() => relocateNote(path, pathFor(folderOf(path), title))),

    move: (path, destination) =>
      queueMove(async () => {
        if (destination && !get().folders.includes(destination)) {
          throw new Error('The destination folder is no longer available.');
        }
        const name = path.slice(path.lastIndexOf('/') + 1);
        const target = destination ? `${destination}/${name}` : name;
        return relocateNote(path, target);
      }),

    saveFolder: (path, from) =>
      queueMove(async () => {
        const { folder } = get();
        if (folder === undefined) throw new Error('The vault is not loaded yet.');
        if (path === from) return;
        const mine = generation;
        if (from && (await resumeMove(from, path, mine))) return;
        if (mine !== generation) throw new Error('The vault changed. Try again.');
        const prefix = from ? `${from}/` : '';
        const inside = (note: string) => !!prefix && note.startsWith(prefix);
        await Promise.all(
          Object.keys(get().buffers)
            .filter(inside)
            .map((note) => get().flush(note)),
        );
        if (mine !== generation) throw new Error('The vault changed. Try again.');
        if (Object.keys(get().buffers).some(inside)) {
          throw new Error('Resolve unsaved changes in the folder before renaming it.');
        }
        const before = get().index;
        await storage.saveFolder(folder, path, from ?? null);
        if (mine !== generation) return;
        if (from) {
          const moved = movePaths(from, path, true);
          const settings = useSettingsStore.getState();
          const daily = settings.settings.dailyNoteFolder;
          if (daily && (daily === from || inside(daily))) {
            settings.updateSettings({ dailyNoteFolder: path + daily.slice(from.length) });
          }
          await repairMove(from, path, before, moved, mine);
        }
        if (mine === generation) await get().refresh();
      }),

    trash: async (path, isFolder = false) => {
      const folder = get().folder;
      if (folder === undefined) return;
      const mine = generation;
      const includes = (note: string) => (isFolder ? note.startsWith(`${path}/`) : note === path);
      const dirty = Object.keys(get().buffers).filter(includes);
      await Promise.all(dirty.map((note) => get().flush(note)));
      if (mine !== generation) return;
      if (Object.keys(get().buffers).some(includes)) {
        throw new Error('Resolve unsaved changes before moving to trash.');
      }
      await storage.trash(folder, path, isFolder);
      if (mine !== generation) return;
      retarget(path, null);
      if (isFolder) await get().refresh();
      else forget(path);
    },

    resolveConflict: async (path, keep) => {
      const state = get();
      if (!(path in state.conflicts)) return;
      const disk = state.conflicts[path] ?? null;
      const conflicts = without(state.conflicts, path);
      if (keep === 'disk') {
        clearTimeout(timers.get(path));
        set({ conflicts, buffers: without(state.buffers, path) });
        if (disk === null) {
          retarget(path, null);
          forget(path);
        } else stored(path, disk);
        return;
      }
      // Keep mine: what the file holds now becomes the base the edit is written over.
      const texts = disk === null ? without(state.texts, path) : { ...state.texts, [path]: disk };
      set({ conflicts, texts });
      await get().flush(path);
    },

    update: async (path, change) => (await updateDisk(path, change, generation)) === 'written',
  };
});

const layoutKeys = Object.keys(defaultLayout) as (keyof NotesLayout)[];

useNotesStore.subscribe((state, prev) => {
  if (!state.vaultPath || state.status !== 'ready') return;
  if (
    state.layouts !== prev.layouts ||
    state.bookmarks !== prev.bookmarks ||
    layoutKeys.some((key) => state[key] !== prev[key])
  ) {
    writeWorkspace(state.vaultPath, workspaceOf(state));
  }
});
