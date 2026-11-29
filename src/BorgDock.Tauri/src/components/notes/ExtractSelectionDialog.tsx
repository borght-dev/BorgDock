import { useState } from 'react';
import { DetailDialog } from '@/components/shared/DetailDialog';
import { Button, Field, Input, Select } from '@/components/shared/primitives';
import { copySelection, type NoteSelection, replaceSelection } from '@/services/notes/extract';
import { parseNote } from '@/services/notes/parse';
import { useNotesStore } from '@/stores/notes-store';

export function ExtractSelectionDialog({
  selection,
  onClose,
}: {
  selection: NoteSelection;
  onClose(): void;
}) {
  const { path, text, from, to } = selection;
  const passage = text.slice(from, to);
  const texts = useNotesStore((s) => s.texts);
  const [target, setTarget] = useState('');
  const [title, setTitle] = useState(() => passage.trim().split(/\r?\n/)[0]!.slice(0, 60));
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const [base, setBase] = useState('');
  const headings = parseNote(target, base).headings;
  const submit = async () => {
    setBusy(true);
    let saved = copied;
    try {
      if (!saved) {
        saved = await copySelection(selection, {
          target,
          base,
          title,
          line: line === '' ? null : Number(line),
        });
        setCopied(saved);
      }
      const heading = line && headings.find((h) => h.line === Number(line))?.text;
      const anchor = heading && !/[\]|#]/.test(heading) ? `#${heading}` : '';
      await replaceSelection(selection, `[[${saved.replace(/\.md$/i, '')}${anchor}]]`);
      onClose();
    } catch (e) {
      setError(
        `${saved ? `Passage saved to ${saved}. ` : ''}${e instanceof Error ? e.message : String(e)}`,
      );
      setBusy(false);
    }
  };
  return (
    <DetailDialog
      title="Extract selection"
      onClose={() => {
        if (!busy) onClose();
      }}
      className="[&_.bd-preview-dialog]:max-w-md"
    >
      <div className="flex flex-col gap-3 p-4">
        <blockquote className="max-h-28 overflow-auto whitespace-pre-wrap border-l-2 border-[var(--color-accent)] pl-3 text-sm">
          {passage}
        </blockquote>
        <fieldset className="flex flex-col gap-3" disabled={busy || !!copied}>
          <Field label="Destination">
            <Select
              ariaLabel="Destination"
              value={target}
              onChange={(v) => {
                setBase(useNotesStore.getState().textOf(v) ?? '');
                setTarget(v);
                setLine('');
              }}
              options={[
                { value: '', label: 'New note' },
                ...Object.keys(texts)
                  .filter((p) => p !== path)
                  .sort()
                  .map((p) => ({ value: p, label: p })),
              ]}
            />
          </Field>
          {!target ? (
            <Field label="New note title">
              <Input
                aria-label="New note title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
          ) : (
            <Field label="Append under">
              <Select
                ariaLabel="Append under"
                value={line}
                onChange={setLine}
                options={[
                  { value: '', label: 'End of note' },
                  ...headings.map((h) => ({
                    value: String(h.line),
                    label: `${'#'.repeat(h.level)} ${h.text}`,
                  })),
                ]}
              />
            </Field>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-xs text-[var(--color-text-danger)]">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || (!target && !title.trim())}
            onClick={() => void submit()}
          >
            {copied ? 'Retry source link' : 'Extract and link'}
          </Button>
        </div>
      </div>
    </DetailDialog>
  );
}
