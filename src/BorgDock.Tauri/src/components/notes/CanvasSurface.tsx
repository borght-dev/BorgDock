import { FileText, GripHorizontal } from 'lucide-react';
import { type RefObject, useEffect, useId, useState } from 'react';
import { readAttachmentImage } from '@/services/notes/attachments';
import { type CanvasDocument, type CanvasNode, edgePoint } from '@/services/notes/canvas';
import { isRefToken, scanLine, titleOf } from '@/services/notes/parse';
import { useNotesStore } from '@/stores/notes-store';
import { RefChip } from './RefChip';

function CanvasContent({ node }: { node: CanvasNode }) {
  const path = node.file ?? '';
  const contents = useNotesStore((s) => s.buffers[path] ?? s.texts[path]);
  if (node.type === 'file') {
    if (!path.toLowerCase().endsWith('.md')) return <CanvasImage key={path} path={path} />;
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

interface CanvasSurfaceProps {
  board: CanvasDocument;
  selected: string | null;
  busy: boolean;
  connecting: boolean;
  left: number;
  top: number;
  scroller: RefObject<HTMLDivElement | null>;
  select(id: string): void;
  move(id: string, x: number, y: number): void;
}

export function CanvasSurface({
  board,
  selected,
  busy,
  connecting,
  left,
  top,
  scroller,
  select,
  move,
}: CanvasSurfaceProps) {
  const marker = useId();
  const [drag, setDrag] = useState<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
  } | null>(null);
  const nodes = board.nodes;
  const positions = new Map(
    nodes.map((node) => [node.id, drag?.id === node.id ? { ...node, x: drag.x, y: drag.y } : node]),
  );
  return (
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
            <marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0 0 L8 4 L0 8 Z" fill="currentColor" />
            </marker>
          </defs>
          {board.edges.map((e) => {
            const from = positions.get(e.fromNode),
              to = positions.get(e.toNode);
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
                move(n.id, n.x + delta[0], n.y + delta[1]);
              }}
              onPointerDown={(e) => {
                if (busy || e.button !== 0 || connecting) return;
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
                if (drag.x !== n.x || drag.y !== n.y) move(n.id, drag.x, drag.y);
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
  );
}
