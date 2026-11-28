import { EditorView } from '@codemirror/view';
import { History, Scissors } from 'lucide-react';
import { type MouseEvent, useState } from 'react';
import { IconButton } from '@/components/shared/primitives';
import type { NoteSelection } from '@/services/notes/extract';
import { useNotesStore } from '@/stores/notes-store';
import { showToast } from '@/stores/toast-store';
import { ExtractSelectionDialog } from './ExtractSelectionDialog';
import { NoteHistoryDialog } from './NoteHistoryDialog';

export function NotePassageActions({ path }: { path: string }) {
  const [dialog, setDialog] = useState<{
    kind: 'extract' | 'history';
    selection: NoteSelection;
  } | null>(null);
  const open = (kind: 'extract' | 'history', event: MouseEvent<HTMLButtonElement>) => {
    const element = event.currentTarget.closest('article')?.querySelector('.cm-content');
    const view = element && EditorView.findFromDOM(element as HTMLElement);
    const { folder, textOf } = useNotesStore.getState();
    const text = textOf(path);
    if (!view || folder === undefined || text === undefined) return;
    const range = view.state.selection.main;
    if (kind === 'extract' && !view.state.sliceDoc(range.from, range.to).trim()) {
      showToast({ message: 'Select a passage in the note first.' });
      return;
    }
    const lineStarts = [0];
    for (const newline of text.matchAll(/\r\n|\r|\n/g))
      lineStarts.push(newline.index + newline[0].length);
    const offset = (position: number) => {
      const line = view.state.doc.lineAt(position);
      return lineStarts[line.number - 1]! + position - line.from;
    };
    if (text.replace(/\r\n?/g, '\n') !== view.state.doc.toString()) {
      showToast({ message: 'The note changed. Select the passage again.' });
      return;
    }
    setDialog({
      kind,
      selection: {
        path,
        folder,
        text,
        head: offset(range.head),
        from: offset(range.from),
        to: offset(range.to),
      },
    });
  };
  return (
    <>
      <IconButton
        icon={<Scissors size={14} />}
        tooltip="Extract selection"
        aria-label="Extract selection"
        onClick={(e) => open('extract', e)}
      />
      <IconButton
        icon={<History size={14} />}
        tooltip="Note history"
        aria-label="Note history"
        onClick={(e) => open('history', e)}
      />
      {dialog?.kind === 'extract' && (
        <ExtractSelectionDialog selection={dialog.selection} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'history' && (
        <NoteHistoryDialog selection={dialog.selection} onClose={() => setDialog(null)} />
      )}
    </>
  );
}
