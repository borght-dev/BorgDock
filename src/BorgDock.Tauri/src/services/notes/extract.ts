import { useNotesStore } from '@/stores/notes-store';
import { rebaseAttachments } from './attachments';
import { parseNote } from './parse';
import { folderOf } from './paths';

export type NoteSelection = {
  path: string;
  folder: string | null;
  text: string;
  head: number;
  from: number;
  to: number;
};

export function insertInSection(text: string, line: number | null, passage: string) {
  const headings = parseNote('', text).headings;
  const at = headings.findIndex((h) => h.line === line);
  if (line !== null && at < 0) throw new Error('The heading changed. Select it again.');
  const next =
    at < 0 ? undefined : headings.slice(at + 1).find((h) => h.level <= headings[at]!.level);
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let index = next?.line ?? lines.length;
  while (index > 0 && lines[index - 1]?.trim() === '') index--;
  const before = lines.slice(0, index);
  const after = lines.slice(index);
  return [
    ...before,
    ...(before.length ? [''] : []),
    passage.replace(/\r?\n/g, nl),
    ...(after[0] ? [''] : []),
    ...after,
  ].join(nl);
}

export async function checkSaved(path: string, folder: string | null) {
  const store = useNotesStore.getState();
  if (store.folder !== folder) throw new Error('The vault changed.');
  await store.flush(path);
  const now = useNotesStore.getState();
  if (now.folder !== folder || path in now.buffers || path in now.conflicts)
    throw new Error('Resolve unsaved changes before continuing.');
}

export async function copySelection(
  selection: NoteSelection,
  destination: { target: string; base: string; title: string; line: number | null },
) {
  const { path, folder, text, from, to } = selection;
  const { target, base, title, line } = destination;
  const store = useNotesStore.getState();
  await checkSaved(path, folder);
  if (store.textOf(path) !== text) throw new Error('The source changed. Select the passage again.');
  const passage = text.slice(from, to);
  if (!target) return store.createNote(title, folderOf(path), passage);
  await checkSaved(target, folder);
  const written = await store.update(target, (current) => {
    if (current !== base) throw new Error('The destination changed. Reopen it before extracting.');
    return insertInSection(current, line, rebaseAttachments(passage, path, target));
  });
  if (!written) throw new Error('Could not save the destination.');
  return target;
}

export async function replaceSelection(selection: NoteSelection, value: string) {
  const { path, folder, text, from, to } = selection;
  await checkSaved(path, folder);
  const next = text.slice(0, from) + value + text.slice(to);
  if (next === text) return;
  const ok = await useNotesStore.getState().update(path, (current) => {
    if (current !== text || useNotesStore.getState().folder !== folder)
      throw new Error('The note changed. Select the passage again.');
    return next;
  });
  if (!ok) throw new Error('The note changed before the edit could be saved.');
}
