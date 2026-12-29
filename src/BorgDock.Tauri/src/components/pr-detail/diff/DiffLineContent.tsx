import { type CSSProperties, type ReactNode, useContext, useEffect, useRef } from 'react';
import { splitByMatch } from '@/services/review-search';
import { getHighlightClass } from '@/services/syntax-highlighter';
import type { HighlightSpan, InlineChange } from '@/types';
import { type DiffSearch, DiffSearchContext } from './diff-search';
import './diff-search.css';

interface DiffLineContentProps {
  content: string;
  /** The line's `lineKey`: a search scrolls to the line it is on. */
  place?: string;
  inlineChanges?: InlineChange[];
  syntaxSpans?: HighlightSpan[];
}

/** Part of a line drawn in one style. */
interface Piece {
  text: string;
  style?: CSSProperties;
}

export function DiffLineContent({
  content,
  place,
  inlineChanges,
  syntaxSpans,
}: DiffLineContentProps) {
  const search = useContext(DiffSearchContext);
  const pieces = piecesOf(content, inlineChanges, syntaxSpans);
  const marked = search && markedPieces(pieces, search, !!place && place === search.current);
  return (
    <>
      {pieces.map((piece, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a line's pieces have no other name and keep their order.
        <span key={i} style={piece.style}>
          {marked?.[i] ?? piece.text}
        </span>
      ))}
    </>
  );
}

/** Priority: inline changes > syntax highlighting > plain text. */
function piecesOf(
  content: string,
  inlineChanges: InlineChange[] | undefined,
  syntaxSpans: HighlightSpan[] | undefined,
): Piece[] {
  if (inlineChanges?.length) return inlineChanges.map(inlinePiece);
  const pieces = syntaxSpans?.length ? syntaxPieces(content, syntaxSpans) : [{ text: content }];
  // An empty line keeps its height.
  return content ? pieces : [{ text: '\n' }];
}

function inlinePiece(change: InlineChange): Piece {
  if (change.type === 'unchanged') return { text: change.text };
  const side = change.type === 'added' ? 'added' : 'deleted';
  return {
    text: change.text,
    // style: the change's type picks the highlight token.
    style: { backgroundColor: `var(--color-diff-${side}-bg-highlight)`, borderRadius: '2px' },
  };
}

function syntaxPieces(text: string, spans: HighlightSpan[]): Piece[] {
  const pieces: Piece[] = [];
  let pos = 0;
  for (const span of spans) {
    const start = Math.max(span.start, pos);
    const end = Math.min(span.end, text.length);
    if (pos < start) pieces.push({ text: text.slice(pos, start) });
    if (start < end)
      pieces.push({
        text: text.slice(start, end),
        // style: the span's category picks the syntax token.
        style: { color: `var(${getHighlightClass(span.category)})` },
      });
    pos = end;
  }
  if (pos < text.length) pieces.push({ text: text.slice(pos) });
  return pieces;
}

/** What each piece holds with the matches marked; null when the line has none. A match can cross pieces. */
function markedPieces(pieces: Piece[], search: DiffSearch, current: boolean): ReactNode[] | null {
  const parts = splitByMatch(pieces.map((piece) => piece.text).join(''), search.pattern);
  if (!parts.some((part) => part.hit)) return null;
  let part = 0;
  let used = 0;
  let first = true;
  return pieces.map((piece) => {
    const nodes: ReactNode[] = [];
    let at = 0;
    while (at < piece.text.length) {
      const { text, hit } = parts[part]!;
      const cut = piece.text.slice(at, at + text.length - used);
      if (!hit) nodes.push(cut);
      else if (current && first) nodes.push(<CurrentMatch key={at} search={search} text={cut} />);
      else
        nodes.push(
          <mark key={at} className="bd-match" data-current={current || undefined}>
            {cut}
          </mark>,
        );
      if (hit) first = false;
      at += cut.length;
      used += cut.length;
      if (used === text.length) {
        part += 1;
        used = 0;
      }
    }
    return nodes;
  });
}

function CurrentMatch({ search, text }: { search: DiffSearch; text: string }) {
  const ref = useRef<HTMLElement>(null);
  const { reveal } = search;
  useEffect(() => {
    if (ref.current) reveal(ref.current);
  }, [reveal]);
  return (
    <mark ref={ref} className="bd-match" data-current>
      {text}
    </mark>
  );
}
