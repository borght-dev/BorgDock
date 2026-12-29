import { useVirtualizer } from '@tanstack/react-virtual';
import { Fragment, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/shared/primitives';
import { lineKey, placeOf } from '@/services/diff-context';
import { computeInlineChanges, findLinePairs } from '@/services/diff-parser';
import type { DiffHunk, DiffLine, HighlightSpan, InlineChange, ReviewThread } from '@/types';
import { InlineThread } from '../InlineThread';
import { DiffLineContent } from './DiffLineContent';
import { DiffLineRow } from './DiffLineRow';
import { DiffSearchContext } from './diff-search';
import { HunkHeader } from './HunkHeader';

const VIRTUALIZE_THRESHOLD = 500;

/** Where the first `count` lines of the diff itself end; opened lines around them come on top. */
function endOfFirst(lines: readonly DiffLine[], count: number): number {
  let own = 0;
  for (const [i, line] of lines.entries()) if (!line.revealed && ++own > count) return i;
  return lines.length;
}

interface UnifiedDiffViewProps {
  hunks: DiffHunk[];
  syntaxHighlights?: Map<number, HighlightSpan[]> | null;
  threadsByLine?: Map<number, ReviewThread[]>;
  openThreadIds?: Set<string>;
  onToggleThread?: (id: string) => void;
  onResolve?: (id: string) => void;
  onUnresolve?: (id: string) => void;
  onReply?: (id: string, body: string) => void;
  highlightLine?: number | null;
  onAddComment?: (line: DiffLine) => void;
  renderLineAttachment?: (line: DiffLine) => ReactNode;
}

export function UnifiedDiffView({
  hunks,
  syntaxHighlights,
  threadsByLine,
  openThreadIds,
  onToggleThread,
  onResolve,
  onUnresolve,
  onReply,
  highlightLine,
  onAddComment,
  renderLineAttachment,
}: UnifiedDiffViewProps) {
  const [visibleCount, setVisibleCount] = useState(500);
  const allLines = useMemo(() => hunks.flatMap((h) => h.lines), [hunks]);

  const inlineMap = useMemo(() => {
    const pairs = findLinePairs(allLines);
    const map = new Map<number, { deleted: InlineChange[]; added: InlineChange[] }>();

    for (const [delIdx, addIdx] of pairs) {
      const delLine = allLines[delIdx]!;
      const addLine = allLines[addIdx]!;
      const result = computeInlineChanges(delLine.content, addLine.content);
      if (result) {
        map.set(delIdx, result);
        map.set(addIdx, result);
      }
    }
    return map;
  }, [allLines]);

  const ownCount = useMemo(() => allLines.filter((line) => !line.revealed).length, [allLines]);
  // A search that goes to a line further down shows the lines up to it.
  const searchedLine = useContext(DiffSearchContext)?.current;
  const ownUpToSearched = useMemo(() => {
    const at = searchedLine ? allLines.findIndex((l) => lineKey(l, -1) === searchedLine) : -1;
    return allLines.slice(0, at + 1).filter((line) => !line.revealed).length;
  }, [allLines, searchedLine]);
  if (ownUpToSearched > visibleCount) setVisibleCount(ownUpToSearched);
  const end = onAddComment ? endOfFirst(allLines, visibleCount) : allLines.length;

  if (ownCount > VIRTUALIZE_THRESHOLD && !onAddComment && !renderLineAttachment) {
    return (
      <VirtualUnifiedDiff
        allLines={allLines}
        inlineMap={inlineMap}
        syntaxHighlights={syntaxHighlights}
      />
    );
  }

  return (
    <table
      className="w-full border-collapse"
      // style: var(--font-code) custom property + exact pixel fontSize/lineHeight for diff alignment
      style={{ fontFamily: 'var(--font-code)', fontSize: '13px', lineHeight: '20px' }}
    >
      <colgroup>
        {/* style: exact gutter pixel widths — diff layout requires precise col sizing */}
        <col style={{ width: '44px' }} />
        <col style={{ width: '44px' }} />
        <col />
      </colgroup>
      <tbody>
        {allLines.slice(0, end).map((line, i) => {
          const inlineData = inlineMap.get(i);
          const inlineChanges: InlineChange[] | undefined = inlineData
            ? line.type === 'delete'
              ? inlineData.deleted
              : line.type === 'add'
                ? inlineData.added
                : undefined
            : undefined;
          const syntaxSpans = syntaxHighlights?.get(i);
          const lineNo = line.type !== 'hunk-header' ? line.newLineNumber : undefined;
          const lineThreads = lineNo != null ? (threadsByLine?.get(lineNo) ?? []) : [];
          const firstThread = lineThreads[0];
          const isOpen = firstThread ? (openThreadIds?.has(firstThread.id) ?? false) : false;
          const isHighlighted = lineNo != null && highlightLine != null && lineNo === highlightLine;
          const attachment = renderLineAttachment?.(line);

          return (
            <Fragment key={lineKey(line, i)}>
              <DiffLineRow
                line={line}
                inlineChanges={inlineChanges}
                syntaxSpans={syntaxSpans}
                hasThread={lineThreads.length > 0}
                threadCount={firstThread?.comments.length}
                threadOpen={isOpen}
                onToggleThread={firstThread ? () => onToggleThread?.(firstThread.id) : undefined}
                highlight={isHighlighted}
                onAddComment={onAddComment}
              />
              {attachment && (
                <tr>
                  <td colSpan={3} className="p-0 whitespace-normal">
                    {attachment}
                  </td>
                </tr>
              )}
              {isOpen && firstThread && (
                <tr>
                  <td colSpan={3} className="p-0">
                    <InlineThread
                      thread={firstThread}
                      onClose={() => onToggleThread?.(firstThread.id)}
                      onResolve={onResolve}
                      onUnresolve={onUnresolve}
                      onReply={onReply}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
        {end < allLines.length && (
          <tr>
            <td colSpan={3} className="p-3">
              <Button variant="secondary" size="md" onClick={() => setVisibleCount((n) => n + 500)}>
                Show next {Math.min(500, ownCount - visibleCount)} lines
              </Button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function VirtualUnifiedDiff({
  allLines,
  inlineMap,
  syntaxHighlights,
}: {
  allLines: DiffLine[];
  inlineMap: Map<number, { deleted: InlineChange[]; added: InlineChange[] }>;
  syntaxHighlights?: Map<number, HighlightSpan[]> | null;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: allLines.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 20,
    overscan: 30,
  });

  return (
    <div
      ref={parentRef}
      className="overflow-auto"
      // style: var(--font-code) custom property + exact pixel fontSize/lineHeight for diff alignment
      style={{ fontFamily: 'var(--font-code)', fontSize: '13px', lineHeight: '20px' }}
    >
      {/* style: virtualizer total height computed per render */}
      <div
        style={{ height: `${virtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const i = virtualRow.index;
          const line = allLines[i]!;

          if (line.type === 'hunk-header') {
            return (
              <div
                key={i}
                data-index={i}
                data-hunk-header={line.gap?.last ? undefined : ''}
                ref={virtualizer.measureElement}
                // style: virtualizer absolute positioning + translateY offset computed per row
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                <div
                  className="flex"
                  // style: hunk-header bg token + exact 28px height for diff row alignment
                  style={{ backgroundColor: 'var(--color-diff-hunk-header-bg)', height: '28px' }}
                >
                  <div className="px-2 text-[11px] text-[var(--color-diff-hunk-header-text)] select-none leading-[28px]">
                    <HunkHeader line={line} />
                  </div>
                </div>
              </div>
            );
          }

          const bgColor =
            line.type === 'add'
              ? 'var(--color-diff-added-bg)'
              : line.type === 'delete'
                ? 'var(--color-diff-deleted-bg)'
                : 'var(--color-diff-context-bg)';
          const gutterBg =
            line.type === 'add'
              ? 'var(--color-diff-added-gutter-bg)'
              : line.type === 'delete'
                ? 'var(--color-diff-deleted-gutter-bg)'
                : 'transparent';
          const prefix = line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' ';
          const inlineData = inlineMap.get(i);
          const inlineChanges = inlineData
            ? line.type === 'delete'
              ? inlineData.deleted
              : line.type === 'add'
                ? inlineData.added
                : undefined
            : undefined;
          const syntaxSpans = syntaxHighlights?.get(i);

          const lineKind: 'add' | 'del' | 'context' =
            line.type === 'add' ? 'add' : line.type === 'delete' ? 'del' : 'context';

          return (
            <div
              key={i}
              data-index={i}
              data-line-kind={lineKind}
              data-place={placeOf(line)}
              data-revealed={line.revealed || undefined}
              ref={virtualizer.measureElement}
              // style: virtualizer absolute positioning + line-type-driven bg — both computed per row
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
                backgroundColor: bgColor,
              }}
            >
              <div className="flex">
                <div
                  className="w-[44px] shrink-0 select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)]"
                  // style: line-type-driven gutter bg — computed per line
                  style={{ backgroundColor: gutterBg }}
                >
                  {line.oldLineNumber ?? ''}
                </div>
                <div
                  className="w-[44px] shrink-0 select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)]"
                  // style: line-type-driven gutter bg — computed per line
                  style={{ backgroundColor: gutterBg }}
                >
                  {line.newLineNumber ?? ''}
                </div>
                <div className="pl-2 whitespace-pre overflow-x-auto flex-1">
                  <span className="select-none text-[var(--color-diff-line-number)] mr-1">
                    {prefix}
                  </span>
                  <DiffLineContent
                    content={line.content}
                    place={lineKey(line, 0)}
                    inlineChanges={inlineChanges}
                    syntaxSpans={syntaxSpans}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
