import { CalendarDays, Columns2, FolderPlus, PanelsTopLeft, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, IconButton, Kbd, Seg2 } from '@/components/shared/primitives';
import { ensureDailyNote } from '@/services/notes/daily';
import { DAILY_FOLDER, folderOf, OBSIDIAN_DAILY_FOLDER } from '@/services/notes/paths';
import type { Bookmark, PaneSide } from '@/services/notes/workspace';
import { type NotesView, useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import { FolderNameDialog } from './FolderNameDialog';
import { MentionsPane } from './MentionsPane';
import { headingsFor } from './NoteNavigation';
import { NotePane } from './NotePane';
import { NotesCanvas } from './NotesCanvas';
import { NotesLayoutsDialog } from './NotesLayoutsDialog';
import { NotesLibrary } from './NotesLibrary';
import { NoteTree } from './NoteTree';
import { QuickSwitcher, type SwitcherMode } from './QuickSwitcher';
import { openTaskCount, TasksView } from './TasksView';

const VIEWS = [
  { value: 'note', label: 'Notes' },
  { value: 'tasks', label: 'Tasks' },
  { value: 'library', label: 'Library' },
  { value: 'canvas', label: 'Canvas' },
] as const;

/** Open today's daily note, making it the first time. */
export async function openToday() {
  try {
    const path = await ensureDailyNote();
    useNotesStore.getState().open(path);
  } catch (error) {
    toastError("Today's note not opened", error);
  }
}

async function newNote() {
  const store = useNotesStore.getState();
  const folder = store.openPath ? folderOf(store.openPath) : '';
  try {
    const isDailyFolder = folder === DAILY_FOLDER || folder === OBSIDIAN_DAILY_FOLDER;
    store.open(await store.createNote('Untitled', isDailyFolder ? '' : folder));
  } catch (error) {
    toastError('Note not created', error);
  }
}

function EmptyVault({ vaultPath }: { vaultPath: string | null }) {
  return (
    <div className="bd-notes-empty">
      <h2>No notes yet</h2>
      <p>
        Notes are Markdown files in {vaultPath ?? 'your vault'}. Obsidian and VS Code open the same
        files.
      </p>
      <div className="bd-notes-empty__actions">
        <Button variant="primary" size="md" onClick={() => void openToday()}>
          Start today's note
        </Button>
        <Button variant="secondary" size="md" onClick={() => void newNote()}>
          New note
        </Button>
      </div>
    </div>
  );
}

/**
 * NotesSection — Obsidian-style notes in the main window: the vault's
 * folders and notes, the open note in a live-preview editor, and what links
 * to it. Ctrl+O opens a note by title, Ctrl+Shift+F searches every note,
 * Ctrl+N makes a new one.
 */
export function NotesSection() {
  const status = useNotesStore((s) => s.status);
  const error = useNotesStore((s) => s.error);
  const view = useNotesStore((s) => s.view);
  const openPath = useNotesStore((s) => s.openPath);
  const activeSide = useNotesStore((s) => s.activeSide);
  const otherPath = useNotesStore((s) => s.otherPath);
  const split = useNotesStore((s) => s.split);
  const showTree = useNotesStore((s) => s.showTree);
  const showMentions = useNotesStore((s) => s.showMentions);
  const vaultPath = useNotesStore((s) => s.vaultPath);
  const hasVaultEntries = useNotesStore(
    (s) => s.folders.length > 0 || Object.keys(s.texts).length > 0,
  );
  const tasks = useNotesStore((s) => s.index.tasks);
  const [switcher, setSwitcher] = useState<{ mode: SwitcherMode; query?: string } | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const [jump, setJump] = useState<{
    path: string;
    side: PaneSide;
    line: number;
    done(): void;
  } | null>(null);
  const [topLines, setTopLines] = useState<
    Partial<Record<PaneSide, { path: string; line: number }>>
  >({});
  const jumpTo = (line: number) => {
    const { openPath, activeSide } = useNotesStore.getState();
    if (openPath) setJump({ side: activeSide, path: openPath, line, done: () => setJump(null) });
  };
  const openBookmark = (b: Bookmark) => {
    if (b.kind === 'search') {
      setSwitcher({ mode: b.mode, query: b.query });
      return;
    }
    const store = useNotesStore.getState();
    if (store.textOf(b.path) === undefined) {
      toastError('Bookmarked note is missing', b.path);
      return;
    }
    store.open(b.path);
    if (b.kind === 'heading') {
      const h = headingsFor(b.path).filter((h) => h.text === b.heading)[b.occurrence];
      if (h) jumpTo(h.line);
      else toastError('Bookmarked heading is missing', b.heading);
    }
  };

  useEffect(() => {
    const openRight = (event: Event) => {
      const { path, line } = (event as CustomEvent).detail ?? {};
      if (typeof path !== 'string' || useNotesStore.getState().textOf(path) === undefined) return;
      useNotesStore.getState().openRight(path);
      if (Number.isInteger(line) && line >= 0)
        setJump({ path, side: 'right', line, done: () => setJump(null) });
    };
    window.addEventListener('notes:open-right', openRight);
    return () => window.removeEventListener('notes:open-right', openRight);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'o' && !e.shiftKey) {
        e.preventDefault();
        setSwitcher({ mode: 'titles' });
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setSwitcher({ mode: 'text' });
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault();
        void newNote();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const openTasks = openTaskCount(tasks);
  return (
    <div className="bd-wb-prs bd-notes">
      <header className="bd-wb-head bd-notes-head">
        <h1 className="bd-wb-head__title">Notes</h1>
        <Seg2
          ariaLabel="Show"
          size="sm"
          value={view}
          options={VIEWS.map((v) =>
            v.value === 'tasks' && openTasks ? { ...v, label: `Tasks ${openTasks}` } : v,
          )}
          onChange={(next) => useNotesStore.getState().setView(next as NotesView)}
        />
        <Button variant="ghost" size="sm" onClick={() => void openToday()}>
          <CalendarDays size={13} aria-hidden="true" /> Today
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-keyshortcuts="Control+N"
          onClick={() => void newNote()}
        >
          <Plus size={13} aria-hidden="true" /> New note
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCreatingFolder(true)}>
          <FolderPlus size={13} aria-hidden="true" /> New folder
        </Button>
        {view === 'note' && (
          <IconButton
            icon={<Columns2 size={15} />}
            aria-label={split ? 'Close right pane' : 'Split editor'}
            tooltip={split ? 'Close right pane' : 'Split editor'}
            aria-pressed={split}
            disabled={!split && !openPath}
            onClick={() => {
              const s = useNotesStore.getState();
              if (s.split) s.closeRight();
              else if (s.openPath) s.openRight(s.openPath);
            }}
          />
        )}
        <IconButton
          icon={<PanelsTopLeft size={15} />}
          aria-label="Workspace layouts"
          tooltip="Workspace layouts"
          onClick={() => setLayoutsOpen(true)}
        />
        <button
          type="button"
          className="bd-wb-head__search bd-notes-head__search"
          aria-keyshortcuts="Control+O"
          onClick={() => setSwitcher({ mode: 'titles' })}
        >
          <Search
            size={13}
            strokeWidth={2}
            aria-hidden="true"
            className="bd-wb-head__search-icon"
          />
          <span>Open or search</span>
          <Kbd>Ctrl O</Kbd>
        </button>
      </header>
      {status === 'error' && (
        <div className="bd-dp-notice" role="alert">
          <span>The notes vault could not be read: {error}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const store = useNotesStore.getState();
              void store.load(store.folder ?? null);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {view === 'canvas' ? (
        status === 'ready' && <NotesCanvas key={vaultPath} />
      ) : view === 'library' ? (
        status === 'ready' && <NotesLibrary key={vaultPath} />
      ) : status === 'ready' && !hasVaultEntries ? (
        <EmptyVault vaultPath={vaultPath} />
      ) : (
        <div className="bd-notes__body">
          {showTree && (
            <NoteTree
              line={topLines[activeSide]?.path === openPath ? (topLines[activeSide]?.line ?? 0) : 0}
              jump={jumpTo}
              onBookmark={openBookmark}
            />
          )}
          <main className="bd-notes__main">
            {view === 'tasks' ? (
              <TasksView />
            ) : (
              <div key={vaultPath} className="bd-notes-editors" data-split={split || undefined}>
                {(split ? (['left', 'right'] as const) : (['left'] as const)).map((side) => {
                  const path = side === activeSide ? openPath : otherPath;
                  return (
                    <section
                      key={side}
                      className="bd-notes-column"
                      aria-label={`${side === 'left' ? 'Left' : 'Right'} note pane`}
                      data-active={side === activeSide || undefined}
                      onPointerDownCapture={() => useNotesStore.getState().activate(side)}
                      onKeyDownCapture={() => useNotesStore.getState().activate(side)}
                      onFocusCapture={() => useNotesStore.getState().activate(side)}
                    >
                      {path ? (
                        <NotePane
                          key={path}
                          path={path}
                          active={side === activeSide}
                          jump={jump?.path === path && jump.side === side ? jump : undefined}
                          onViewportLine={(line) =>
                            setTopLines((prev) =>
                              prev[side]?.line === line && prev[side]?.path === path
                                ? prev
                                : { ...prev, [side]: { path, line } },
                            )
                          }
                        />
                      ) : (
                        <div className="bd-notes-pane bd-notes-pane--empty">
                          <p>Pick a note, or start today's.</p>
                          <Button variant="secondary" size="sm" onClick={() => void openToday()}>
                            Open today's note
                          </Button>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </main>
          {showMentions && view === 'note' && openPath && <MentionsPane path={openPath} />}
        </div>
      )}
      {switcher && (
        <QuickSwitcher
          initialMode={switcher.mode}
          initialQuery={switcher.query}
          onClose={() => setSwitcher(null)}
        />
      )}
      {layoutsOpen && <NotesLayoutsDialog onClose={() => setLayoutsOpen(false)} />}
      {creatingFolder && <FolderNameDialog onClose={() => setCreatingFolder(false)} />}
    </div>
  );
}
