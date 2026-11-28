import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  changeProperty,
  defaultQuery,
  type LibraryQuery,
  queryNotes,
} from '@/services/notes/properties';
import { useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import './notes-collections.css';

interface SavedView {
  name: string;
  query: LibraryQuery;
}

function readViews(key: string): SavedView[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data)
      ? data.filter(
          (v) =>
            typeof v?.name === 'string' &&
            Array.isArray(v.query?.columns) &&
            Array.isArray(v.query?.filters) &&
            v.query.filters.every(
              (f: Partial<LibraryQuery['filters'][number]> | null) =>
                typeof f?.id === 'string' &&
                typeof f.key === 'string' &&
                typeof f.value === 'string',
            ) &&
            v.query.columns.every((c: unknown) => typeof c === 'string') &&
            typeof v.query.order === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

function PropertyCell({ path, field, value }: { path: string; field: string; value: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const startedWith = useRef(value);
  function apply() {
    if (draft === null || draft === value) {
      setDraft(null);
      return;
    }
    const store = useNotesStore.getState();
    const current = store.textOf(path);
    if (current === undefined) return;
    if (value !== startedWith.current) {
      toastError(
        'Property not changed',
        'This property changed while you were editing. Press Escape to load the current value.',
      );
      return;
    }
    try {
      store.edit(path, changeProperty(current, field, draft));
      setDraft(null);
    } catch (error) {
      toastError('Property not changed', error);
    }
  }
  return (
    <input
      aria-label={`${field} of ${path}`}
      placeholder="—"
      value={draft ?? value}
      onFocus={() => {
        if (draft === null) startedWith.current = value;
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault();
          startedWith.current = value;
          setDraft(null);
        }
      }}
    />
  );
}

export function NotesLibrary() {
  const notes = useNotesStore((s) => s.parsed);
  const vaultPath = useNotesStore((s) => s.vaultPath);
  const key = `borgdock.notes.library.${vaultPath}`;
  const [saved, setSaved] = useState(() => readViews(key));
  const [name, setName] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const selected = saved.find((v) => v.name === name);
  const [query, setQuery] = useState<LibraryQuery>(defaultQuery);
  const [property, setProperty] = useState('');
  const all = Object.values(notes);
  const keys = [
    ...new Set([...all.flatMap((n) => Object.keys(n.frontmatter)), ...query.columns]),
  ].sort();
  const rows = queryNotes(all, query);
  const [requestedPage, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  const page = Math.min(requestedPage, pages - 1);
  const visible = rows.slice(page * 50, (page + 1) * 50);
  function persist(views: SavedView[]) {
    try {
      localStorage.setItem(key, JSON.stringify(views));
      setSaved(views);
    } catch (error) {
      toastError('View not saved', error);
    }
  }
  function sort(field: string) {
    setQuery({ ...query, order: field, descending: query.order === field && !query.descending });
  }
  function heading(field: string, label: string) {
    return (
      <button type="button" onClick={() => sort(field)}>
        {label}
        {query.order === field &&
          (query.descending ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
      </button>
    );
  }
  return (
    <section className="bd-collection bd-library" aria-label="Note library">
      <div className="bd-collection__title">
        <h2>Library</h2>
        <span>
          {rows.length} {rows.length === 1 ? 'note' : 'notes'}
        </span>
      </div>
      <div className="bd-collection__controls">
        <select
          aria-label="Saved library view"
          value={selected?.name ?? ''}
          onChange={(e) => {
            const view = saved.find((v) => v.name === e.target.value);
            setNewName(null);
            setName(view?.name ?? '');
            setQuery(view?.query ?? defaultQuery);
            setPage(0);
          }}
        >
          <option value="">All notes</option>
          {saved.map((v) => (
            <option key={v.name}>{v.name}</option>
          ))}
        </select>
        {newName !== null ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const next = newName.trim();
              if (!next || saved.some((v) => v.name === next)) return;
              persist([...saved, { name: next, query }]);
              setName(next);
              setNewName(null);
            }}
          >
            <input
              aria-label="View name"
              placeholder="View name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <button
              type="submit"
              disabled={!newName.trim() || saved.some((v) => v.name === newName.trim())}
            >
              Save view
            </button>
            <button type="button" onClick={() => setNewName(null)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setNewName('')}>
            Save as…
          </button>
        )}
        {selected && JSON.stringify(selected.query) !== JSON.stringify(query) && (
          <button
            type="button"
            onClick={() => persist(saved.map((v) => (v === selected ? { name, query } : v)))}
          >
            Update view
          </button>
        )}
        {selected && (
          <button
            type="button"
            onClick={() => {
              persist(saved.filter((v) => v.name !== name));
              setName('');
            }}
          >
            Delete view
          </button>
        )}
      </div>
      <div className="bd-collection__controls">
        <button
          type="button"
          disabled={!keys.length}
          onClick={() =>
            setQuery({
              ...query,
              filters: [
                ...query.filters,
                { id: crypto.randomUUID(), key: keys[0] ?? '', value: '' },
              ],
            })
          }
        >
          <Plus size={13} /> Filter
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const field = property.trim();
            if (!/^[\w-]+$/.test(field)) return;
            setQuery({ ...query, columns: [...new Set([...query.columns, field])] });
            setProperty('');
          }}
        >
          <input
            aria-label="Property column"
            placeholder="Property name"
            list="bd-library-properties"
            pattern="[a-zA-Z0-9_\-]+"
            value={property}
            onChange={(e) => setProperty(e.target.value)}
            required
          />
          <button type="submit">Add column</button>
        </form>
        <datalist id="bd-library-properties">
          {keys.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      </div>
      {query.filters.map((filter, i) => (
        <div className="bd-collection__controls" key={filter.id}>
          <select
            aria-label="Filter property"
            value={filter.key}
            onChange={(e) =>
              setQuery({
                ...query,
                filters: query.filters.map((f, n) =>
                  i === n ? { ...f, key: e.target.value, value: '' } : f,
                ),
              })
            }
          >
            {keys.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <span>is</span>
          <input
            aria-label="Filter value"
            placeholder="Value"
            value={filter.value}
            onChange={(e) =>
              setQuery({
                ...query,
                filters: query.filters.map((f, n) =>
                  i === n ? { ...f, value: e.target.value } : f,
                ),
              })
            }
          />
          <button
            aria-label="Remove filter"
            type="button"
            onClick={() => setQuery({ ...query, filters: query.filters.filter((_, n) => n !== i) })}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="bd-library__scroll">
        <table>
          <thead>
            <tr>
              <th>{heading('', 'Note')}</th>
              {query.columns.map((k) => (
                <th key={k}>
                  {heading(k, k)}
                  <button
                    type="button"
                    aria-label={`Hide ${k}`}
                    onClick={() =>
                      setQuery({
                        ...query,
                        columns: query.columns.filter((c) => c !== k),
                        order: query.order === k ? '' : query.order,
                      })
                    }
                  >
                    <X size={11} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((note) => (
              <tr key={note.path}>
                <td>
                  <button
                    type="button"
                    title={note.path}
                    onClick={() => useNotesStore.getState().open(note.path)}
                  >
                    {note.title}
                  </button>
                </td>
                {query.columns.map((k) => (
                  <td key={k}>
                    <PropertyCell
                      path={note.path}
                      field={k}
                      value={[note.frontmatter[k]].flat().join(', ')}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>No matching notes.</p>}
      </div>
      {pages > 1 && (
        <nav className="bd-collection__controls" aria-label="Library pages">
          <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
