import { useEffect, useRef, useState } from 'react';
import { DetailDialog } from '@/components/shared/DetailDialog';
import { Button, Field, Select } from '@/components/shared/primitives';
import { commands } from '@/generated/commands';
import { commandData } from '@/services/native-command';
import { checkSaved, type NoteSelection, replaceSelection } from '@/services/notes/extract';
import { copyToClipboard } from '@/utils/clipboard';

export function NoteHistoryDialog({
  selection,
  onClose,
}: {
  selection: NoteSelection;
  onClose(): void;
}) {
  const { path, folder } = selection;
  const [ids, setIds] = useState<string[] | null>(null);
  const [id, setId] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const previewField = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    void checkSaved(path, folder)
      .then(() => commandData(commands.notesRevisions(folder, path)))
      .then((items) => {
        if (live) {
          setIds(items);
          setId(items[0] ?? '');
        }
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [folder, path]);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void commandData(commands.notesRevision(folder, path, id))
      .then((text) => {
        if (live) setPreview(text);
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [id, folder, path]);
  const readSelection = () => {
    const field = previewField.current;
    const passage = field?.value.slice(field.selectionStart, field.selectionEnd) ?? '';
    setError(passage ? '' : 'Select the passage in the revision text first.');
    return passage;
  };
  const restore = async (whole: boolean) => {
    if (preview === null) return;
    const passage = whole ? preview : readSelection();
    if (!whole && !passage) return;
    setBusy(true);
    try {
      await replaceSelection(
        whole
          ? { ...selection, from: 0, to: selection.text.length }
          : { ...selection, from: selection.head, to: selection.head },
        passage,
      );
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };
  return (
    <DetailDialog
      title="Note history"
      onClose={() => {
        if (!busy) onClose();
      }}
      className="[&_.bd-preview-dialog]:max-w-xl"
    >
      <div className="flex flex-col gap-3 p-4">
        {ids?.length ? (
          <>
            <Field label="Saved revision">
              <Select
                ariaLabel="Saved revision"
                value={id}
                options={ids.map((value, index) => ({
                  value,
                  label: `${new Date(Number(value.split('-')[0])).toLocaleString()} · ${ids.length - index} of ${ids.length}`,
                }))}
                onChange={(v) => {
                  setPreview(null);
                  setCopied(false);
                  setId(v);
                }}
              />
            </Field>
            <Field label="Revision text">
              <textarea
                readOnly
                aria-label="Revision text"
                rows={10}
                value={preview ?? ''}
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-input-bg)] p-3 font-mono text-xs"
                ref={previewField}
                onSelect={() => setCopied(false)}
              />
            </Field>
            <p className="text-xs text-[var(--color-text-muted)]">
              Select text above to copy it or insert it at your cursor.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={!preview || busy}
                onClick={async () => {
                  const passage = readSelection();
                  if (!passage) return;
                  const ok = await copyToClipboard(passage);
                  setCopied(ok);
                  if (!ok) setError('Could not copy the passage.');
                }}
              >
                {copied ? 'Copied' : 'Copy passage'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!preview || busy}
                onClick={() => void restore(false)}
              >
                Insert passage
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy || preview === null || preview === selection.text}
                onClick={() => void restore(true)}
              >
                Restore revision
              </Button>
            </div>
          </>
        ) : (
          !error && (
            <p role="status" className="text-sm">
              {ids
                ? 'No previous revisions. History starts with the next saved edit.'
                : 'Loading history…'}
            </p>
          )
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--color-text-danger)]">
            {error}
          </p>
        )}
      </div>
    </DetailDialog>
  );
}
