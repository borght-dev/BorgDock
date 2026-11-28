import { Facet, Prec } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { attachmentMarkdown, saveAttachment } from '@/services/notes/attachments';
import { useNotesStore } from '@/stores/notes-store';

type Upload = { from: number; to: number };
export const attachmentNote = Facet.define<() => string, () => string>({
  combine: (paths) => paths[0] ?? (() => ''),
});

export function attachmentInput(
  notePath: () => string,
  report: (error: unknown) => void,
  busy: (pending: boolean) => void,
) {
  const uploads = ViewPlugin.fromClass(
    class {
      pending = new Set<Upload>();
      update(update: ViewUpdate) {
        if (!update.docChanged) return;
        for (const operation of this.pending) {
          operation.from = update.changes.mapPos(operation.from, 1);
          operation.to = Math.max(operation.from, update.changes.mapPos(operation.to, -1));
        }
      }
      destroy() {
        this.pending.clear();
        busy(false);
      }
    },
  );
  function insert(view: EditorView, files: FileList | undefined, operation: Upload) {
    if (!files?.length || view.state.readOnly) return false;
    const pending = view.plugin(uploads)?.pending;
    const folder = useNotesStore.getState().folder;
    if (!pending || folder === undefined) return false;
    const note = notePath();
    const original = view.state.sliceDoc(operation.from, operation.to);
    pending.add(operation);
    busy(true);
    void (async () => {
      const links = [];
      for (const file of Array.from(files)) {
        try {
          links.push(
            attachmentMarkdown(note, await saveAttachment(folder, file), file.name || 'Attachment'),
          );
        } catch (error) {
          report(error);
        }
      }
      if (!links.length || !pending.has(operation) || useNotesStore.getState().folder !== folder)
        return;
      // If the selected text changed during import, insert beside it.
      const { from, to } = operation;
      view.dispatch({
        changes: {
          from,
          to: view.state.sliceDoc(from, to) === original ? to : from,
          insert: links.join('\n'),
        },
      });
    })()
      .catch(report)
      .finally(() => {
        pending.delete(operation);
        busy(pending.size > 0);
      });
    return true;
  }
  return [
    attachmentNote.of(notePath),
    uploads,
    Prec.highest(
      EditorView.domEventHandlers({
        paste(event, view) {
          const { from, to } = view.state.selection.main;
          return insert(view, event.clipboardData?.files, { from, to });
        },
        dragover(event) {
          if (!event.dataTransfer?.types.includes('Files')) return false;
          event.preventDefault();
          return true;
        },
        drop(event, view) {
          const at =
            view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
            view.state.selection.main.head;
          return insert(view, event.dataTransfer?.files, { from: at, to: at });
        },
      }),
    ),
  ];
}
