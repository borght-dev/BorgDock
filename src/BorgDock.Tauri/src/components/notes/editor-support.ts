/**
 * What the note editor reads from the rest of BorgDock: chips for references
 * and the lists `[[`, `AB#`, `#` and `/` complete from. Read at the moment of
 * use, so a completion always offers what the stores hold now.
 */

import { openUrl } from '@tauri-apps/plugin-opener';
import { useShallow } from 'zustand/react/shallow';
import { commands } from '@/generated/commands';
import { rawId } from '@/services/dispatch/hosts';
import { commandData } from '@/services/native-command';
import { attachmentId, resolveAttachment } from '@/services/notes/attachments';
import { openReference, renderChipNode } from '@/services/notes/chips';
import { anchorRange, embeddedText } from '@/services/notes/note-anchor';
import type { InlineToken } from '@/services/notes/parse';
import { isRefToken, parseNote, scanLine, titleOf } from '@/services/notes/parse';
import { folderOf, isTemplatePath, pathFor } from '@/services/notes/paths';
import { recentNotes } from '@/services/notes/recent-notes';
import { fillTemplate, withoutFrontmatter } from '@/services/notes/text-edits';
import { aliasesOf, linkName, resolveLink } from '@/services/notes/vault-index';
import { useDispatchStore } from '@/stores/dispatch-store';
import { useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import { useWorkItemsStore } from '@/stores/work-items-store';
import { getField } from '@/utils/work-item-helpers';
import type { NoteCompletionSources } from './editor/NoteEditor';

export function renderChip(token: InlineToken): HTMLElement | null {
  if (!isRefToken(token)) return null;
  return renderChipNode(token, useNotesStore.getState().context);
}

/** Follow vault attachments, T3 references and web links. */
export function openNoteUrl(url: string, note: string) {
  const id = attachmentId(resolveAttachment(note, url) ?? '');
  if (id) {
    const folder = useNotesStore.getState().folder;
    if (folder !== undefined)
      void commandData(commands.notesOpenAttachment(folder, id)).catch((e) =>
        toastError('Attachment not opened', e),
      );
    return;
  }
  const [token] = scanLine(`[x](${url})`);
  if (token && isRefToken(token)) {
    void openReference(token, useNotesStore.getState().context);
    return;
  }
  if (/^https?:\/\//i.test(url)) void openUrl(url).catch(() => {});
}

function now() {
  const date = new Date();
  return {
    date: date.toISOString().slice(0, 10),
    time: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
  };
}

/** Refresh embedded notes after disk changes and while another pane is still typing. */
export function useNotePreviewVersion(currentPath?: string) {
  return useNotesStore(
    useShallow((state) => [
      state.index,
      ...Object.keys(state.buffers)
        .filter((path) => path !== currentPath)
        .flatMap((path) => [path, state.buffers[path]]),
    ]),
  );
}

export function notePreview(link: string, currentPath?: string) {
  const [target, anchor] = link.split('#');
  const store = useNotesStore.getState();
  const path = target ? resolveLink(store.index, target) : currentPath;
  if (!path) return;
  const text = store.textOf(path);
  if (text === undefined) return;
  const range = anchor ? anchorRange(text, anchor) : undefined;
  if (anchor && !range) return;
  const body = embeddedText(text, anchor, range);
  if (body !== undefined) return { path, text: body, line: range?.start };
}

export function completionSources(
  currentTitle: () => string,
  currentPath?: string,
): NoteCompletionSources {
  return {
    notes: () => {
      const { index, files, vaultPath } = useNotesStore.getState();
      const recent = recentNotes(vaultPath);
      const rank = (path: string) => {
        const i = recent.indexOf(path);
        return i === -1 ? Infinity : i;
      };
      return [...index.notes.values()]
        .filter((note) => !isTemplatePath(note.path) && !/[#|[\]\n]/.test(note.path))
        .sort(
          (a, b) =>
            rank(a.path) - rank(b.path) ||
            (files[b.path]?.modifiedMs ?? 0) - (files[a.path]?.modifiedMs ?? 0),
        )
        .map((note) => ({
          title: note.title,
          path: note.path,
          target: linkName(index, note.path),
          aliases: aliasesOf(note),
        }));
    },
    anchors: (target) => {
      const { index, textOf } = useNotesStore.getState();
      const path = target ? resolveLink(index, target) : currentPath;
      const source = path && textOf(path);
      if (!source || !path) return [];
      const note = parseNote(path, source);
      return [...note.headings.map((h) => h.text), ...note.blocks.map((b) => '^' + b.id)];
    },
    create: (title) => {
      const path = pathFor(folderOf(title), titleOf(title));
      void useNotesStore
        .getState()
        .createAt(path, '')
        .catch((error) => toastError('Note not created', error));
    },
    tags: () => [...useNotesStore.getState().index.tags.keys()],
    workItems: () => {
      const seen = new Map<number, string>();
      for (const item of useDispatchStore.getState().items) seen.set(item.id, item.title);
      for (const item of useWorkItemsStore.getState().workItems) {
        if (!seen.has(item.id)) seen.set(item.id, getField(item, 'System.Title'));
      }
      return [...seen.entries()].map(([id, title]) => ({ id, title }));
    },
    threads: () => {
      const { threads, hosts } = useDispatchStore.getState();
      return threads.flatMap((thread) => {
        const environmentId = hosts.find((h) => h.id === thread.hostId)?.environmentId;
        if (!environmentId) return [];
        const id = rawId(thread.hostId, thread.id);
        return [
          {
            label: thread.title || `Thread ${id.slice(0, 8)}`,
            url: `t3code://threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(id)}`,
          },
        ];
      });
    },
    templates: () => {
      const { texts } = useNotesStore.getState();
      const { date, time } = now();
      return Object.entries(texts)
        .filter(([path]) => isTemplatePath(path))
        .map(([path, text]) => ({
          name: titleOf(path),
          text: fillTemplate(withoutFrontmatter(text), {
            date,
            time,
            title: currentTitle(),
          }).trim(),
        }));
    },
  };
}
