export interface CanvasNode {
  id: string;
  type: 'file' | 'text' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  file?: string;
  text?: string;
  url?: string;
  label?: string;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  toEnd?: 'arrow' | 'none';
  label?: string;
}

export interface CanvasDocument {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export function readCanvas(text: string): CanvasDocument {
  const data = JSON.parse(text);
  if (!data || Array.isArray(data) || typeof data !== 'object')
    throw new Error('Invalid canvas file.');
  const nodes = data.nodes ?? [];
  const edges = data.edges ?? [];
  if (
    !Array.isArray(nodes) ||
    !nodes.every(
      (n) =>
        n &&
        typeof n.id === 'string' &&
        ['file', 'text', 'link', 'group'].includes(n.type) &&
        [n.x, n.y, n.width, n.height].every(Number.isFinite) &&
        n.width > 0 &&
        n.height > 0 &&
        [n.file, n.text, n.label, n.url].every(
          (field) => field === undefined || typeof field === 'string',
        ),
    ) ||
    !Array.isArray(edges) ||
    !edges.every(
      (e) =>
        e &&
        typeof e.id === 'string' &&
        typeof e.fromNode === 'string' &&
        typeof e.toNode === 'string',
    )
  )
    throw new Error('Invalid canvas cards or connections.');
  return { ...data, nodes, edges };
}

export function withoutCard(board: CanvasDocument, id: string): CanvasDocument {
  return {
    ...board,
    nodes: board.nodes.filter((n) => n.id !== id),
    edges: board.edges.filter((e) => e.fromNode !== id && e.toNode !== id),
  };
}

/** Intersect the center-to-center line with the card boundary. */
export function edgePoint(node: CanvasNode, other: CanvasNode) {
  const cx = node.x + node.width / 2,
    cy = node.y + node.height / 2;
  const dx = other.x + other.width / 2 - cx,
    dy = other.y + other.height / 2 - cy;
  const t = Math.min(
    dx ? node.width / 2 / Math.abs(dx) : Infinity,
    dy ? node.height / 2 / Math.abs(dy) : Infinity,
  );
  return Number.isFinite(t) ? { x: cx + dx * t, y: cy + dy * t } : { x: cx, y: cy };
}
