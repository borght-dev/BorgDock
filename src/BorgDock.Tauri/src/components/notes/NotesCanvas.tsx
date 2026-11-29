import { ImagePlus, Link2, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { commands } from '@/generated/commands';
import { commandData } from '@/services/native-command';
import { saveAttachment } from '@/services/notes/attachments';
import {
  type CanvasDocument,
  type CanvasNode,
  readCanvas,
  withoutCard,
} from '@/services/notes/canvas';
import { isRefToken, scanLine } from '@/services/notes/parse';
import { safeTitle } from '@/services/notes/paths';
import { useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import { CanvasSurface } from './CanvasSurface';
import './notes-collections.css';

const emptyBoard = { nodes: [], edges: [] };
type OpenBoard = { path: string; text: string; board: CanvasDocument };

export function NotesCanvas() {
  const folder = useNotesStore((s) => s.folder);
  const paths = useNotesStore((s) => s.texts);
  const [files, setFiles] = useState<string[]>([]);
  const [open, setOpen] = useState<OpenBoard | null>(null);
  const [saving, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const busy = saving || importing;
  const pending = useRef(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<'text' | 'file' | 'reference'>('text');
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const version = useRef(0);

  const load = useCallback(
    async (path: string) => {
      const token = ++version.current;
      setFailure('');
      setOpen(null);
      setSelected(null);
      setLinkFrom(null);
      setEditing(null);
      setInput('');
      try {
        const [file] = await commandData(commands.notesReadMany(folder ?? null, [path]));
        if (token !== version.current) return;
        if (typeof file?.contents !== 'string') {
          setFailure('This canvas could not be read.');
          return;
        }
        setOpen({ path, text: file.contents, board: readCanvas(file.contents) });
      } catch (error) {
        if (token === version.current) setFailure(String(error));
      }
    },
    [folder],
  );
  useEffect(() => {
    let live = true;
    const initialVersion = version.current;
    void commandData(commands.notesList(folder ?? null))
      .then((list) => {
        if (!live) return;
        const names = (list.canvases ?? []).map((f) => f.path);
        setFiles((current) => [...new Set([...names, ...current])].sort());
        if (names[0] && version.current === initialVersion) void load(names[0]);
      })
      .catch((error) => {
        if (live) setFailure(String(error));
      });
    return () => {
      live = false;
      version.current++;
    };
  }, [folder, load]);

  async function save(path: string, board: CanvasDocument, base: string | null) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    const token = base === null ? ++version.current : version.current;
    let saved = false;
    try {
      const text = `${JSON.stringify(board, null, 2)}\n`;
      const result = await commandData(commands.notesWrite(folder ?? null, path, text, base));
      if (token === version.current) {
        if (result.status === 'conflict') {
          setFailure(
            base === null
              ? 'A canvas with that name already exists.'
              : 'The canvas changed on disk. Reopen it before applying this change.',
          );
        } else {
          setFailure('');
          setOpen({ path, text, board });
          setFiles((current) => (current.includes(path) ? current : [...current, path].sort()));
          saved = true;
        }
      }
    } catch (error) {
      if (token === version.current) setFailure(String(error));
    }
    pending.current = false;
    setBusy(false);
    return saved;
  }
  function change(board: CanvasDocument) {
    return open ? save(open.path, board, open.text) : Promise.resolve(false);
  }
  const nodes = open?.board.nodes ?? [];
  const left = Math.min(0, ...nodes.map((n) => n.x));
  const top = Math.min(0, ...nodes.map((n) => n.y));
  const active = nodes.find((node) => node.id === selected);
  async function addNode(body: Pick<CanvasNode, 'type' | 'text' | 'file'>) {
    if (!open) return false;
    const columns = Math.max(1, Math.floor((scroller.current?.clientWidth ?? 840) / 260));
    const node = {
      ...body,
      id: crypto.randomUUID(),
      width: 226,
      height: 128,
      x: Math.round(
        (scroller.current?.scrollLeft ?? 0) + 26 + (nodes.length % columns) * 254 + left,
      ),
      y: Math.round(
        (scroller.current?.scrollTop ?? 0) + 26 + Math.floor(nodes.length / columns) * 150 + top,
      ),
    };
    if (!(await change({ ...open.board, nodes: [...nodes, node] }))) return false;
    setSelected(node.id);
    return true;
  }
  async function submit() {
    if (!open || !input.trim()) return;
    if (editing) {
      if (
        await change({
          ...open.board,
          nodes: nodes.map((n) => (n.id === editing ? { ...n, text: input.trim() } : n)),
        })
      ) {
        setEditing(null);
        setInput('');
      }
      return;
    }
    const value = input.trim();
    if (
      kind === 'reference' &&
      !scanLine(value).some((t) => isRefToken(t) && t.from === 0 && t.to === value.length)
    ) {
      setFailure('Enter a work item such as AB#123 or a pull request such as acme/shop#42.');
      return;
    }
    if (
      await addNode(kind === 'file' ? { type: 'file', file: value } : { type: 'text', text: value })
    )
      setInput('');
  }
  async function select(id: string) {
    if (linkFrom && open && id !== linkFrom) {
      const edges = open.board.edges;
      const existing = edges.find((e) => e.fromNode === linkFrom && e.toNode === id);
      await change({
        ...open.board,
        edges: existing
          ? edges.filter((e) => e.id !== existing.id)
          : [...edges, { id: crypto.randomUUID(), fromNode: linkFrom, toNode: id }],
      });
      setLinkFrom(null);
    }
    setSelected(id);
  }
  async function addImage(file: File) {
    const token = version.current;
    setImporting(true);
    try {
      const path = await saveAttachment(folder ?? null, file);
      if (token === version.current) await addNode({ type: 'file', file: path });
    } catch (error) {
      toastError('Image not added', error);
    }
    setImporting(false);
  }
  return (
    <section className="bd-collection bd-canvas" aria-label="Canvas">
      <div className="bd-collection__title">
        <h2>Canvas</h2>
        {open && (
          <span>
            {nodes.length} {nodes.length === 1 ? 'card' : 'cards'}
          </span>
        )}
      </div>
      <div className="bd-collection__controls">
        {files.length > 0 && (
          <select
            aria-label="Open canvas"
            disabled={busy}
            value={open?.path ?? ''}
            onChange={(e) => void load(e.target.value)}
          >
            <option value="" disabled>
              Choose canvas
            </option>
            {files.map((p) => (
              <option key={p} value={p}>
                {p.replace(/\.canvas$/i, '')}
              </option>
            ))}
          </select>
        )}
        {creating || !files.length ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                newName.trim() &&
                (await save(`${safeTitle(newName)}.canvas`, emptyBoard, null))
              ) {
                setCreating(false);
                setNewName('');
                setEditing(null);
                setInput('');
                setLinkFrom(null);
                setSelected(null);
              }
            }}
          >
            <input
              aria-label="Canvas name"
              disabled={busy}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Canvas name"
              required
            />
            <button disabled={busy} type="submit">
              Create canvas
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setCreating(true)}>
            <Plus size={13} />
            New canvas
          </button>
        )}
      </div>
      {failure && (
        <div role="alert" className="bd-collection__error">
          {failure}{' '}
          {open && (
            <button type="button" onClick={() => void load(open.path)}>
              Reload
            </button>
          )}
        </div>
      )}
      {open && (
        <>
          <div className="bd-collection__controls">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <select
                aria-label="Card type"
                disabled={busy || editing !== null}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind);
                  setInput('');
                }}
              >
                <option value="text">Text</option>
                <option value="file">Note</option>
                <option value="reference">PR or work item</option>
              </select>
              {kind === 'file' ? (
                <select
                  aria-label="Note for card"
                  disabled={busy}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  required
                >
                  <option value="">Choose note</option>
                  {Object.keys(paths)
                    .sort()
                    .map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                </select>
              ) : (
                <input
                  aria-label="Card text"
                  disabled={busy}
                  placeholder={kind === 'text' ? 'Question or idea' : 'acme/shop#42 or AB#123'}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  required
                />
              )}
              <button type="submit" disabled={busy || !input.trim()}>
                {editing ? 'Save card' : 'Add card'}
              </button>
            </form>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              aria-label="Canvas image"
              hidden
              ref={imageInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void addImage(file);
              }}
            />
            <button type="button" disabled={busy} onClick={() => imageInput.current?.click()}>
              <ImagePlus size={14} />
              Image
            </button>
            {active && (
              <>
                <button
                  type="button"
                  aria-pressed={linkFrom !== null}
                  disabled={busy}
                  onClick={() => setLinkFrom(linkFrom ? null : active.id)}
                >
                  <Link2 size={14} />
                  {linkFrom ? 'Cancel connection' : 'Connect'}
                </button>
                {active.type === 'text' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setEditing(active.id);
                      setKind('text');
                      setInput(active.text ?? '');
                    }}
                  >
                    Edit card
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Remove card"
                  onClick={async () => {
                    if (await change(withoutCard(open.board, active.id))) {
                      setSelected(null);
                      setLinkFrom(null);
                      setEditing(null);
                      setInput('');
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
          {linkFrom && (
            <div role="status">Select a destination card to add or remove its connection.</div>
          )}
          <CanvasSurface
            board={open.board}
            selected={selected}
            busy={busy}
            connecting={linkFrom !== null}
            left={left}
            top={top}
            scroller={scroller}
            select={select}
            move={(id, x, y) =>
              void change({
                ...open.board,
                nodes: nodes.map((node) => (node.id === id ? { ...node, x, y } : node)),
              })
            }
          />
        </>
      )}
    </section>
  );
}
