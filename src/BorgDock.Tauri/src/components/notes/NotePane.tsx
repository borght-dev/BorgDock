import { Bot, FolderOpen, FolderOutput, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { IconButton } from '@/components/shared/primitives';
import { commands } from '@/generated/commands';
import { titleOf } from '@/services/notes/parse';
import { folderOf, safeTitle } from '@/services/notes/paths';
import { resolveLink } from '@/services/notes/vault-index';
import { useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import { ConflictBanner } from './ConflictBanner';
import { NoteEditor } from './editor/NoteEditor';
import {
  completionSources,
  notePreview,
  openNoteUrl,
  renderChip,
  useNotePreviewVersion,
} from './editor-support';
import { MoveNoteDialog } from './MoveNoteDialog';
import { BookmarkButton } from './NoteNavigation';
import { NotePassageActions } from './NotePassageActions';
import { NoteThreadSheet } from './NoteThreadSheet';
import { NoteTrashDialog } from './NoteTrashDialog';

/** Open the note a `[[link]]` names, making it first when it doesn't exist. */
async function followLink(link: string, currentPath: string) {
  const [target = '', anchor] = link.split('#');
  const store = useNotesStore.getState();
  const found = target ? resolveLink(store.index, target) : currentPath;
  if (found) {
    store.open(found, anchor);
    return;
  }
  try {
    const folder = target.includes('/') ? folderOf(`${target}.md`) : '';
    const title = target.includes('/') ? target.slice(target.lastIndexOf('/') + 1) : target;
    store.open(await store.createNote(title, folder), anchor);
  } catch (error) {
    toastError('Note not created', error);
  }
}

function TitleField({ path }: { path: string }) {
  const [draft, setDraft] = useState(titleOf(path));
  const commit = async () => {
    const next = safeTitle(draft);
    if (next === titleOf(path)) {
      setDraft(titleOf(path));
      return;
    }
    try {
      await useNotesStore.getState().rename(path, next);
    } catch (error) {
      toastError('Note not renamed', error);
      setDraft(titleOf(path));
    }
  };
  return (
    <input
      className="bd-notes-pane__title"
      aria-label="Note title"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(titleOf(path));
      }}
    />
  );
}

/**
 * NotePane — the open note: its title (renaming moves the file and the
 * links to it), its actions, and the live-preview editor. Edits save half a
 * second after the last keystroke. Keyed by path, so each note starts with
 * its own title draft and undo history.
 */
export function NotePane({
  path,
  jump,
  onViewportLine,
  active = true,
}: {
  path: string;
  active?: boolean;
  jump?: { line: number; done(): void };
  onViewportLine?(line: number): void;
}) {
  const text = useNotesStore((s) => s.buffers[path] ?? s.texts[path]);
  const anchorRequest = useNotesStore((s) => s.anchorRequest);
  const previewVersion = useNotePreviewVersion(path);
  const vaultPath = useNotesStore((s) => s.vaultPath);
  const [threadText, setThreadText] = useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [moving, setMoving] = useState(false);

  if (text === undefined) {
    return (
      <div className="bd-notes-pane bd-notes-pane--empty" role="status">
        Opening {titleOf(path)}…
      </div>
    );
  }
  const folder = folderOf(path);
  const fullPath = vaultPath ? `${vaultPath}/${path}` : path;

  return (
    <article className="bd-notes-pane" aria-label={titleOf(path)}>
      <header className="bd-notes-pane__head">
        <div className="bd-notes-pane__heading">
          {folder && <span className="bd-notes-pane__folder">{folder}</span>}
          <TitleField path={path} />
        </div>
        <BookmarkButton bookmark={{ kind: 'note', path }} label="note" />
        <NotePassageActions path={path} />
        <IconButton
          icon={<Bot size={14} />}
          tooltip="Start a T3 thread from this note"
          aria-label="Start a T3 thread from this note"
          onClick={() => {
            const selection = window.getSelection()?.toString().trim();
            setThreadText(selection || text);
          }}
        />
        <IconButton
          icon={<FolderOpen size={14} />}
          tooltip="Show in folder"
          aria-label="Show in folder"
          onClick={() =>
            void commands
              .revealInFileManager(fullPath)
              .then((r) => r.status === 'error' && toastError('Folder not opened', r.error))
          }
        />
        <IconButton
          icon={<FolderOutput size={14} />}
          tooltip="Move note"
          aria-label="Move note"
          onClick={() => setMoving(true)}
        />
        <IconButton
          icon={<Trash2 size={14} />}
          tooltip="Move note to trash"
          aria-label="Move note to trash"
          onClick={() => setConfirmTrash(true)}
        />
      </header>
      {confirmTrash && <NoteTrashDialog path={path} onClose={() => setConfirmTrash(false)} />}
      {moving && <MoveNoteDialog path={path} onClose={() => setMoving(false)} />}
      <ConflictBanner path={path} />
      <NoteEditor
        className="bd-notes-pane__editor"
        path={path}
        jump={jump}
        onViewportLine={onViewportLine}
        text={text}
        ariaLabel={`${titleOf(path)}, note text`}
        onChange={(next) => useNotesStore.getState().edit(path, next)}
        renderChip={renderChip}
        onOpenLink={(target) => void followLink(target, path)}
        onOpenUrl={(url, sourceNote) => openNoteUrl(url, sourceNote ?? path)}
        anchorRequest={active ? anchorRequest : null}
        preview={(target) => notePreview(target, path)}
        previewVersion={previewVersion}
        completions={completionSources(() => titleOf(path), path)}
      />
      {threadText !== null && (
        <NoteThreadSheet path={path} text={threadText} onClose={() => setThreadText(null)} />
      )}
    </article>
  );
}
