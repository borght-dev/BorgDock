import { useVirtualizer } from '@tanstack/react-virtual';
import { Fragment, type ReactNode, useMemo, useRef } from 'react';
import { lineKey, placeOf } from '@/services/diff-context';
import { computeInlineChanges, findLinePairs } from '@/services/diff-parser';
import type { DiffHunk, DiffLine, HighlightSpan, InlineChange, ReviewThread } from '@/types';
import { DiffLineContent } from './DiffLineContent';
import { HunkHeader } from './HunkHeader';

const VIRTUALIZE_THRESHOLD = 500;
const GUTTER_PX = 40;

interface SplitDiffViewProps {
  hunks: DiffHunk[];
  syntaxHighlights?: Map<number, HighlightSpan[]> | null;
  // Thread props forwarded from DiffFileSection — split-mode thread rendering is out of scope
  // but these props must be accepted so DiffFileSection can forward uniformly.
  threadsByLine?: Map<number, ReviewThread[]>;
  openThreadIds?: Set<string>;
  onToggleThread?: (id: string) => void;
  onResolve?: (id: string) => void;
  onUnresolve?: (id: string) => void;
  onReply?: (id: string, body: string) => void;
  highlightLine?: number | null;
  /** Drawn under a line across both sides (Quick Review's threads and risk marks). */
  renderLineAttachment?: (line: DiffLine) => ReactNode;
}

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
  /** Set on a row that spans both sides. */
  header?: DiffLine;
  leftInline?: InlineChange[];
  rightInline?: InlineChange[];
  leftOrigIdx?: number;
  rightOrigIdx?: number;
}

export function SplitDiffView({
  hunks,
  syntaxHighlights,
  // Thread props intentionally unused in split mode (out of scope for Task 19/20)
  threadsByLine: _threadsByLine,
  openThreadIds: _openThreadIds,
  onToggleThread: _onToggleThread,
  onResolve: _onResolve,
  onUnresolve: _onUnresolve,
  onReply: _onReply,
  highlightLine: _highlightLine,
  renderLineAttachment,
}: SplitDiffViewProps) {
  const rows = useMemo(() => buildSplitRows(hunks), [hunks]);

  // Attachments sit between rows, which the virtual list can't measure.
  const ownCount = rows.filter((row) => !row.right?.revealed).length;
  if (ownCount > VIRTUALIZE_THRESHOLD && !renderLineAttachment) {
    return <VirtualSplitDiff rows={rows} syntaxHighlights={syntaxHighlights} />;
  }

  // Content column widths split the remaining space after the two 40px
  // gutters, so the four columns sum exactly to the table width.
  const contentWidth = `calc((100% - ${GUTTER_PX * 2}px) / 2)`;

  return (
    <table
      className="w-full border-collapse"
      // style: var(--font-code) custom property + exact pixel fontSize/lineHeight/tableLayout for diff alignment
      style={{
        fontFamily: 'var(--font-code)',
        fontSize: '13px',
        lineHeight: '20px',
        // `table-layout: fixed` makes the colgroup widths authoritative.
        // Without it, wide diff lines override the 50% hints and one side
        // grows at the expense of the other.
        tableLayout: 'fixed',
      }}
    >
      <colgroup>
        {/* style: gutter pixel widths + computed contentWidth — exact col sizing for split layout */}
        <col style={{ width: `${GUTTER_PX}px` }} />
        <col style={{ width: contentWidth }} />
        <col style={{ width: `${GUTTER_PX}px` }} />
        <col style={{ width: contentWidth }} />
      </colgroup>
      <tbody>
        {rows.map((row, i) => {
          if (row.header) {
            // style: hunk-header bg token + exact 28px height for diff row alignment
            return (
              <tr
                key={lineKey(row.header, i)}
                data-hunk-header={row.header.gap?.last ? undefined : ''}
                style={{ backgroundColor: 'var(--color-diff-hunk-header-bg)' }}
              >
                <td
                  colSpan={4}
                  className="px-2 text-[11px] text-[var(--color-diff-hunk-header-text)] select-none"
                  // style: exact 28px height matches diff line height
                  style={{ height: '28px' }}
                >
                  <HunkHeader line={row.header} />
                </td>
              </tr>
            );
          }

          const leftBg = row.left
            ? row.left.type === 'delete'
              ? 'var(--color-diff-deleted-bg)'
              : row.left.type === 'context'
                ? 'var(--color-diff-context-bg)'
                : 'transparent'
            : 'var(--color-diff-context-bg)';

          const rightBg = row.right
            ? row.right.type === 'add'
              ? 'var(--color-diff-added-bg)'
              : row.right.type === 'context'
                ? 'var(--color-diff-context-bg)'
                : 'transparent'
            : 'var(--color-diff-context-bg)';

          const leftGutterBg =
            row.left?.type === 'delete' ? 'var(--color-diff-deleted-gutter-bg)' : 'transparent';
          const rightGutterBg =
            row.right?.type === 'add' ? 'var(--color-diff-added-gutter-bg)' : 'transparent';

          const leftKind: 'add' | 'del' | 'context' | undefined = row.left
            ? row.left.type === 'delete'
              ? 'del'
              : row.left.type === 'add'
                ? 'add'
                : 'context'
            : undefined;
          const rightKind: 'add' | 'del' | 'context' | undefined = row.right
            ? row.right.type === 'add'
              ? 'add'
              : row.right.type === 'delete'
                ? 'del'
                : 'context'
            : undefined;

          // A context line is the same line on both sides: attach it once.
          const attachments = renderLineAttachment
            ? [
                row.left && renderLineAttachment(row.left),
                row.right && row.right !== row.left && renderLineAttachment(row.right),
              ].filter(Boolean)
            : [];

          return (
            <Fragment key={lineKey(row.right ?? row.left, i)}>
              <tr
                data-place={placeOf(row.right ?? row.left)}
                data-revealed={row.right?.revealed || undefined}
              >
                {/* Left side */}
                {/* style: line-type-driven gutter bg + userSelect CSS property */}
                <td
                  className="select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)] border-r border-[var(--color-diff-border)]"
                  style={{ backgroundColor: leftGutterBg, userSelect: 'none' }}
                >
                  {row.left?.oldLineNumber ?? ''}
                </td>
                {/* style: line-type-driven cell bg + padding:0/overflow reset — cannot use className for per-row tokens */}
                <td
                  className="border-r border-[var(--color-diff-border)]"
                  data-line-kind={leftKind}
                  style={{ backgroundColor: leftBg, padding: 0, overflow: 'hidden' }}
                >
                  <div className="pl-2 whitespace-pre overflow-x-auto">
                    {row.left && (
                      <DiffLineContent
                        content={row.left.content}
                        place={lineKey(row.left, 0)}
                        inlineChanges={row.leftInline}
                        syntaxSpans={
                          row.leftOrigIdx !== undefined
                            ? syntaxHighlights?.get(row.leftOrigIdx)
                            : undefined
                        }
                      />
                    )}
                  </div>
                </td>
                {/* Right side */}
                {/* style: line-type-driven gutter bg + userSelect CSS property */}
                <td
                  className="select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)] border-r border-[var(--color-diff-border)]"
                  style={{ backgroundColor: rightGutterBg, userSelect: 'none' }}
                >
                  {row.right?.newLineNumber ?? ''}
                </td>
                {/* style: line-type-driven cell bg + padding:0/overflow reset — cannot use className for per-row tokens */}
                <td
                  data-line-kind={rightKind}
                  style={{ backgroundColor: rightBg, padding: 0, overflow: 'hidden' }}
                >
                  <div className="pl-2 whitespace-pre overflow-x-auto">
                    {row.right && (
                      <DiffLineContent
                        content={row.right.content}
                        place={lineKey(row.right, 0)}
                        inlineChanges={row.rightInline}
                        syntaxSpans={
                          row.rightOrigIdx !== undefined
                            ? syntaxHighlights?.get(row.rightOrigIdx)
                            : undefined
                        }
                      />
                    )}
                  </div>
                </td>
              </tr>
              {attachments.map((attachment, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: at most one per side, in a fixed order.
                <tr key={j}>
                  <td colSpan={4} className="p-0 whitespace-normal">
                    {attachment}
                  </td>
                </tr>
              ))}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function buildSplitRows(hunks: DiffHunk[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let globalOffset = 0;

  for (const hunk of hunks) {
    const lines = hunk.lines;
    const pairs = findLinePairs(lines);

    const inlineCache = new Map<number, { deleted: InlineChange[]; added: InlineChange[] }>();
    for (const [delIdx, addIdx] of pairs) {
      const result = computeInlineChanges(lines[delIdx]!.content, lines[addIdx]!.content);
      if (result) {
        inlineCache.set(delIdx, result);
        inlineCache.set(addIdx, result);
      }
    }

    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;

      if (line.type === 'hunk-header') {
        rows.push({ left: null, right: null, header: line });
        i++;
        continue;
      }

      if (line.type === 'context') {
        const orig = globalOffset + i;
        rows.push({ left: line, right: line, leftOrigIdx: orig, rightOrigIdx: orig });
        i++;
        continue;
      }

      if (line.type === 'delete') {
        const deletes: number[] = [];
        while (i < lines.length && lines[i]!.type === 'delete') {
          deletes.push(i);
          i++;
        }
        const adds: number[] = [];
        while (i < lines.length && lines[i]!.type === 'add') {
          adds.push(i);
          i++;
        }

        const maxLen = Math.max(deletes.length, adds.length);
        for (let j = 0; j < maxLen; j++) {
          const delIdx = j < deletes.length ? deletes[j]! : undefined;
          const addIdx = j < adds.length ? adds[j]! : undefined;
          const delLine = delIdx !== undefined ? (lines[delIdx] ?? null) : null;
          const addLine = addIdx !== undefined ? (lines[addIdx] ?? null) : null;

          const delInline = delIdx !== undefined ? inlineCache.get(delIdx) : undefined;
          const addInline = addIdx !== undefined ? inlineCache.get(addIdx) : undefined;

          rows.push({
            left: delLine,
            right: addLine,
            leftInline: delInline?.deleted,
            rightInline: addInline?.added,
            leftOrigIdx: delIdx !== undefined ? globalOffset + delIdx : undefined,
            rightOrigIdx: addIdx !== undefined ? globalOffset + addIdx : undefined,
          });
        }
        continue;
      }

      if (line.type === 'add') {
        rows.push({
          left: null,
          right: line,
          rightInline: inlineCache.get(i)?.added,
          rightOrigIdx: globalOffset + i,
        });
        i++;
        continue;
      }

      i++;
    }

    globalOffset += lines.length;
  }

  return rows;
}

function VirtualSplitDiff({
  rows,
  syntaxHighlights,
}: {
  rows: SplitRow[];
  syntaxHighlights?: Map<number, HighlightSpan[]> | null;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 20,
    overscan: 30,
  });

  return (
    <div
      ref={parentRef}
      className="overflow-auto h-full"
      // style: var(--font-code) custom property + exact pixel fontSize/lineHeight for diff alignment
      style={{ fontFamily: 'var(--font-code)', fontSize: '13px', lineHeight: '20px' }}
    >
      {/* style: virtualizer total height computed per render */}
      <div
        style={{ height: `${virtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const i = virtualRow.index;
          const row = rows[i]!;

          if (row.header) {
            return (
              <div
                key={i}
                data-index={i}
                data-hunk-header={row.header.gap?.last ? undefined : ''}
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
                  className="px-2 text-[11px] text-[var(--color-diff-hunk-header-text)] select-none"
                  // style: hunk-header bg token + exact 28px height/lineHeight for diff row alignment
                  style={{
                    backgroundColor: 'var(--color-diff-hunk-header-bg)',
                    height: '28px',
                    lineHeight: '28px',
                  }}
                >
                  <HunkHeader line={row.header} />
                </div>
              </div>
            );
          }

          const leftBg = row.left
            ? row.left.type === 'delete'
              ? 'var(--color-diff-deleted-bg)'
              : row.left.type === 'context'
                ? 'var(--color-diff-context-bg)'
                : 'transparent'
            : 'var(--color-diff-context-bg)';
          const rightBg = row.right
            ? row.right.type === 'add'
              ? 'var(--color-diff-added-bg)'
              : row.right.type === 'context'
                ? 'var(--color-diff-context-bg)'
                : 'transparent'
            : 'var(--color-diff-context-bg)';
          const leftGutterBg =
            row.left?.type === 'delete' ? 'var(--color-diff-deleted-gutter-bg)' : 'transparent';
          const rightGutterBg =
            row.right?.type === 'add' ? 'var(--color-diff-added-gutter-bg)' : 'transparent';

          const leftKind: 'add' | 'del' | 'context' | undefined = row.left
            ? row.left.type === 'delete'
              ? 'del'
              : row.left.type === 'add'
                ? 'add'
                : 'context'
            : undefined;
          const rightKind: 'add' | 'del' | 'context' | undefined = row.right
            ? row.right.type === 'add'
              ? 'add'
              : row.right.type === 'delete'
                ? 'del'
                : 'context'
            : undefined;

          return (
            <div
              key={i}
              data-index={i}
              data-place={placeOf(row.right ?? row.left)}
              data-revealed={row.right?.revealed || undefined}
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
              <div className="flex">
                <div
                  className="w-[40px] shrink-0 select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)] border-r border-[var(--color-diff-border)]"
                  // style: line-type-driven gutter bg — computed per row
                  style={{ backgroundColor: leftGutterBg }}
                >
                  {row.left?.oldLineNumber ?? ''}
                </div>
                <div
                  className="w-[calc(50%-40px)] shrink-0 pl-2 whitespace-pre overflow-x-auto border-r border-[var(--color-diff-border)]"
                  data-line-kind={leftKind}
                  // style: line-type-driven cell bg — computed per row
                  style={{ backgroundColor: leftBg }}
                >
                  {row.left && (
                    <DiffLineContent
                      content={row.left.content}
                      place={lineKey(row.left, 0)}
                      inlineChanges={row.leftInline}
                      syntaxSpans={
                        row.leftOrigIdx !== undefined
                          ? syntaxHighlights?.get(row.leftOrigIdx)
                          : undefined
                      }
                    />
                  )}
                </div>
                <div
                  className="w-[40px] shrink-0 select-none text-right pr-1 text-[12px] text-[var(--color-diff-line-number)] border-r border-[var(--color-diff-border)]"
                  // style: line-type-driven gutter bg — computed per row
                  style={{ backgroundColor: rightGutterBg }}
                >
                  {row.right?.newLineNumber ?? ''}
                </div>
                <div
                  className="flex-1 pl-2 whitespace-pre overflow-x-auto"
                  data-line-kind={rightKind}
                  // style: line-type-driven cell bg — computed per row
                  style={{ backgroundColor: rightBg }}
                >
                  {row.right && (
                    <DiffLineContent
                      content={row.right.content}
                      place={lineKey(row.right, 0)}
                      inlineChanges={row.rightInline}
                      syntaxSpans={
                        row.rightOrigIdx !== undefined
                          ? syntaxHighlights?.get(row.rightOrigIdx)
                          : undefined
                      }
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
