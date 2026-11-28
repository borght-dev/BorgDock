import { FileText, GripHorizontal, ImagePlus, Link2, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { commands } from '@/generated/commands';
import { commandData } from '@/services/native-command';
import { readAttachmentImage, saveAttachment } from '@/services/notes/attachments';
import {
  type CanvasDocument,
  type CanvasNode,
  edgePoint,
  readCanvas,
  withoutCard,
} from '@/services/notes/canvas';
import { isRefToken, scanLine, titleOf } from '@/services/notes/parse';
import { safeTitle } from '@/services/notes/paths';
import { useNotesStore } from '@/stores/notes-store';
import { toastError } from '@/stores/toast-store';
import { RefChip } from './RefChip';
import './notes-collections.css';

const emptyBoard = { nodes: [], edges: [] };
type OpenBoard = { path: string; text: string; board: CanvasDocument };

function CanvasContent({ node }: { node: CanvasNode }) {
  const path = node.file ?? '';
  const contents = useNotesStore((s) => s.buffers[path] ?? s.texts[path]);
  if (node.type === 'file') {
    if (!path.toLowerCase().endsWith('.md')) return <CanvasImage path={path} />;
    return (
      <>
        <button
          className="bd-canvas__file"
          type="button"
          disabled={contents === undefined}
          onClick={() => useNotesStore.getState().open(path)}
        >
          <FileText size={13} />
          {titleOf(path)}
        </button>
        <p>
          {contents
            ?.replace(/^---\r?\n[\s\S]*?\n---(?:\r?\n|$)/, '')
            .split('\n')
            .filter((line) => line.trim() && !line.startsWith('#'))
            .slice(0, 3)
            .join(' ') ?? 'Note unavailable'}
        </p>
      </>
    );
  }
  const text = node.text ?? node.label ?? node.url ?? '';
  const ref = scanLine(text).find((t) => isRefToken(t) && t.from === 0 && t.to === text.length);
  if (ref && isRefToken(ref)) return <RefChip token={ref} />;
  return <p>{text}</p>;
}

function CanvasImage({ path }: { path: string }) {
  const folder = useNotesStore((s) => s.folder);
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    setSrc('');
    void readAttachmentImage(folder ?? null, path)
      .then((url) => {
        if (live) setSrc(url);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [folder, path]);
  return src ? (
    <img src={src} alt={path.split('/').pop() ?? 'Canvas image'} />
  ) : (
    <span>{path}</span>
  );
}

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
  const [drag, setDrag] = useState<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [failure, setFailure] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const marker = useId();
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
        if (typeof file?.contents !== 'string') throw new Error('This canvas could not be read.');
        setOpen({ path, text: file.contents, board: readCanvas(file.contents) });
      } catch (error) {
        if (token === version.current) setFailure(String(error));
      }
    },
    [folder],
  );
  useEffect(() => {
    let live = true;
    void commandData(commands.notesList(folder ?? null))
      .then((list) => {
        if (!live) return;
        const names = (list.canvases ?? []).map((f) => f.path);
        setFiles(names);
        if (names[0]) void load(names[0]);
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
    const token = version.current;
    try {
      const text = `${JSON.stringify(board, null, 2)}\n`;
      const result = await commandData(commands.notesWrite(folder ?? null, path, text, base));
      if (token !== version.current) return false;
      if (result.status === 'conflict') {
        setFailure(
          base === null
            ? 'A canvas with that name already exists.'
            : 'The canvas changed on disk. Reopen it before applying this change.',
        );
        return false;
      }
      setFailure('');
      setOpen({ path, text, board });
      setFiles((current) => (current.includes(path) ? current : [...current, path].sort()));
      return true;
    } catch (error) {
      if (token === version.current) setFailure(String(error));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function change(board: CanvasDocument) {
    return open ? save(open.path, board, open.text) : Promise.resolve(false);
  }
  const nodes = open?.board.nodes ?? [];
  const left = Math.min(0, ...nodes.map((n) => n.x));
  const top = Math.min(0, ...nodes.map((n) => n.y));
  const nodeById = (id: string) => nodes.find((n) => n.id === id);
  const active = selected ? nodeById(selected) : undefined;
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
    } finally {
      setImporting(false);
    }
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
          <div className="bd-canvas__scroll" ref={scroller}>
            <div
              className="bd-canvas__board"
              style={{
                width: Math.max(880, ...nodes.map((n) => n.x - left + n.width + 260)),
                height: Math.max(540, ...nodes.map((n) => n.y - top + n.height + 200)),
              }}
            >
              <svg className="bd-canvas__edges" aria-label="Connections" role="img">
                <title>Connections</title>
                <defs>
                  <marker
                    id={marker}
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0 0 L8 4 L0 8 Z" fill="currentColor" />
                  </marker>
                </defs>
                {open.board.edges.map((e) => {
                  const from = nodeById(e.fromNode),
                    to = nodeById(e.toNode);
                  if (!from || !to) return null;
                  const a = edgePoint(from, to),
                    b = edgePoint(to, from);
                  return (
                    <line
                      key={e.id}
                      x1={a.x - left}
                      y1={a.y - top}
                      x2={b.x - left}
                      y2={b.y - top}
                      stroke="currentColor"
                      strokeWidth="2"
                      markerEnd={e.toEnd === 'none' ? undefined : `url(#${marker})`}
                    />
                  );
                })}
              </svg>
              {nodes.map((n) => (
                <article
                  key={n.id}
                  className="bd-canvas__card"
                  data-selected={selected === n.id}
                  style={{
                    left: (drag?.id === n.id ? drag.x : n.x) - left,
                    top: (drag?.id === n.id ? drag.y : n.y) - top,
                    width: n.width,
                    height: n.height,
                  }}
                >
                  <button
                    type="button"
                    className="bd-canvas__handle"
                    aria-label={`Select or move ${n.text ?? n.file ?? n.label ?? 'card'}`}
                    onClick={() => void select(n.id)}
                    onKeyDown={(e) => {
                      const delta = (
                        {
                          ArrowLeft: [-12, 0],
                          ArrowRight: [12, 0],
                          ArrowUp: [0, -12],
                          ArrowDown: [0, 12],
                        } as Record<string, [number, number]>
                      )[e.key];
                      if (!delta || busy) return;
                      e.preventDefault();
                      void change({
                        ...open.board,
                        nodes: nodes.map((v) =>
                          v.id === n.id ? { ...v, x: v.x + delta[0], y: v.y + delta[1] } : v,
                        ),
                      });
                    }}
                    onPointerDown={(e) => {
                      if (busy || e.button !== 0 || linkFrom) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ id: n.id, x: n.x, y: n.y, startX: e.clientX, startY: e.clientY });
                    }}
                    onPointerMove={(e) => {
                      if (drag?.id === n.id)
                        setDrag({
                          ...drag,
                          x: Math.round(n.x + e.clientX - drag.startX),
                          y: Math.round(n.y + e.clientY - drag.startY),
                        });
                    }}
                    onPointerCancel={() => setDrag(null)}
                    onPointerUp={() => {
                      if (drag?.id !== n.id) return;
                      setDrag(null);
                      if (drag.x !== n.x || drag.y !== n.y)
                        void change({
                          ...open.board,
                          nodes: nodes.map((v) =>
                            v.id === n.id ? { ...v, x: drag.x, y: drag.y } : v,
                          ),
                        });
                    }}
                  >
                    <span>
                      {n.type === 'file'
                        ? n.file?.endsWith('.md')
                          ? 'Note'
                          : 'Image'
                        : n.type === 'text'
                          ? 'Card'
                          : n.type}
                    </span>
                    <GripHorizontal size={14} />
                  </button>
                  <div className="bd-canvas__content">
                    <CanvasContent node={n} />
                  </div>
                </article>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
