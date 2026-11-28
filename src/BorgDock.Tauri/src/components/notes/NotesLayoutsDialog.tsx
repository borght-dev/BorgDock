import { Columns2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DetailDialog } from '@/components/shared/DetailDialog';
import { Button, Checkbox, IconButton, TextInput } from '@/components/shared/primitives';
import { useNotesStore } from '@/stores/notes-store';

export function NotesLayoutsDialog({ onClose }: { onClose(): void }) {
  const layouts = useNotesStore((s) => s.layouts);
  const showTree = useNotesStore((s) => s.showTree);
  const showMentions = useNotesStore((s) => s.showMentions);
  const [name, setName] = useState('');
  const existing = layouts.some((item) => item.name === name.trim());
  return (
    <DetailDialog
      title="Workspace layouts"
      onClose={onClose}
      className="[&_.bd-preview-dialog]:max-w-sm"
    >
      <div className="bd-notes-layouts">
        <div className="flex flex-wrap gap-4">
          <Checkbox
            label="Navigation"
            checked={showTree}
            onChange={(showTree) => useNotesStore.setState({ showTree })}
          />
          <Checkbox
            label="Note details"
            checked={showMentions}
            onChange={(showMentions) => useNotesStore.setState({ showMentions })}
          />
        </div>
        {layouts.length > 0 && (
          <ul aria-label="Saved layouts">
            {layouts.map(({ name }) => (
              <li key={name} className="bd-notes-navrow">
                <button
                  type="button"
                  className="bd-notes-navrow__target"
                  onClick={() => {
                    useNotesStore.getState().restoreLayout(name);
                    onClose();
                  }}
                >
                  <Columns2 size={14} />
                  {name}
                </button>
                <IconButton
                  icon={<Trash2 size={13} />}
                  aria-label={`Delete layout ${name}`}
                  tooltip="Delete layout"
                  onClick={() => useNotesStore.getState().deleteLayout(name)}
                />
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            useNotesStore.getState().saveLayout(name);
            onClose();
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
            Layout name
            <TextInput ariaLabel="Layout name" value={name} onChange={setName} />
          </label>
          <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>
            {existing ? 'Update layout' : 'Save layout'}
          </Button>
        </form>
      </div>
    </DetailDialog>
  );
}
