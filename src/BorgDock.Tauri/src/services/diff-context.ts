import type { DiffHunk, DiffLine } from '@/types';

/**
 * The parts of a file a diff leaves out: the unchanged lines before, between
 * and after its hunks, and the diff with some or all of them put back. Pure.
 *
 * A gap is named by the hunk it comes before; `hunks.length` is the one after
 * the last hunk. The hunks keep their number and order, so whatever is keyed
 * by a hunk's index (Quick Review's folds) still fits.
 */

/** Lines one click on ↑ or ↓ adds. */
export const CONTEXT_STEP = 20;
/** A longer file is not drawn whole: every line is a table row. */
export const MAX_FULL_FILE_LINES = 5000;
/** GitHub shows this many unchanged lines after a change, unless the file ends first. */
const PATCH_CONTEXT = 3;

/** `down` continues the hunk above, `up` leads into the hunk below, `all` opens the gap. */
export type ContextStep = 'down' | 'up' | 'all';

/** How many of a gap's lines are open, from its top and from its bottom. */
export interface OpenedGap {
  down: number;
  up: number;
}

export type OpenedGaps = ReadonlyMap<number, OpenedGap>;

const CLOSED: OpenedGap = { down: 0, up: 0 };

export function openGap(opened: OpenedGaps, gap: number, step: ContextStep): OpenedGaps {
  const before = opened.get(gap) ?? CLOSED;
  const after =
    step === 'all'
      ? { ...before, down: Number.POSITIVE_INFINITY }
      : { ...before, [step]: before[step] + CONTEXT_STEP };
  return new Map(opened).set(gap, after);
}

/** The first line after a hunk, on each side. */
function endOf(hunk: DiffHunk): { old: number; new: number } {
  // A side without lines names the line before the change, not its first line.
  return {
    old: hunk.oldStart + (hunk.oldCount || 1),
    new: hunk.newStart + (hunk.newCount || 1),
  };
}

function startOf(hunk: DiffHunk): { old: number; new: number } {
  return {
    old: hunk.oldCount === 0 ? hunk.oldStart + 1 : hunk.oldStart,
    new: hunk.newCount === 0 ? hunk.newStart + 1 : hunk.newStart,
  };
}

/** How many lines the diff leaves out in front of hunk `index`. */
function linesBefore(hunks: readonly DiffHunk[], index: number): number {
  const hunk = hunks[index];
  if (!hunk) return 0;
  const previous = hunks[index - 1];
  return Math.max(0, startOf(hunk).new - (previous ? endOf(previous).new : 1));
}

/** Whether the file may go on after its last hunk; only the file itself can say for how long. */
function mayGoOn(hunks: readonly DiffHunk[]): boolean {
  const lines = hunks.at(-1)?.lines ?? [];
  if (lines.length <= PATCH_CONTEXT || lines.at(-1)?.noNewline) return false;
  return lines.slice(-PATCH_CONTEXT).every(isContext);
}

function isContext(line: DiffLine): boolean {
  return line.type === 'context';
}

/** A name for a line of the diff itself, the same with and without the file around it. */
export function placeOf(line: DiffLine | null | undefined): string | undefined {
  if (!line || line.revealed || line.type === 'hunk-header') return undefined;
  return line.newLineNumber ? `new:${line.newLineNumber}` : `old:${line.oldLineNumber}`;
}

/** A row's key: a line keeps its row, and what is open under it, when lines come in above it. */
export function lineKey(line: DiffLine | null | undefined, index: number): string {
  if (line?.newLineNumber) return `new:${line.newLineNumber}`;
  if (line?.oldLineNumber) return `old:${line.oldLineNumber}`;
  return line?.gap ? `gap:${line.gap.index}` : `row:${index}`;
}

/** Whether the diff leaves out any of the file. */
export function hasHiddenLines(hunks: readonly DiffHunk[]): boolean {
  return mayGoOn(hunks) || hunks.some((_, index) => linesBefore(hunks, index) > 0);
}

/** A patch keeps a file's byte order mark, a file read as text may not. */
function withoutMark(line: string): string {
  return line.startsWith('\ufeff') ? line.slice(1) : line;
}

function fileLines(text: string): string[] {
  const lines = withoutMark(text).split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * The lines of every gap, from `text`: the file as it is on the diff's new
 * side. Null when `text` is another version of the file than the diff's.
 */
export function readGaps(hunks: readonly DiffHunk[], text: string): DiffLine[][] | null {
  const lines = fileLines(text);
  const sameFile = hunks.every((hunk) =>
    hunk.lines.every(
      (line) =>
        line.newLineNumber === undefined ||
        lines[line.newLineNumber - 1] ===
          (line.newLineNumber === 1 ? withoutMark(line.content) : line.content),
    ),
  );
  if (!sameFile) return null;

  const gap = (from: { old: number; new: number }, count: number): DiffLine[] =>
    lines.slice(from.new - 1, from.new - 1 + count).map((content, i) => ({
      type: 'context',
      content,
      oldLineNumber: from.old + i,
      newLineNumber: from.new + i,
      revealed: true,
    }));

  const last = hunks.at(-1);
  return [
    ...hunks.map((_, index) => {
      const previous = hunks[index - 1];
      return gap(previous ? endOf(previous) : { old: 1, new: 1 }, linesBefore(hunks, index));
    }),
    last ? gap(endOf(last), lines.length) : [],
  ];
}

/**
 * The hunks with the opened lines in place. A hunk's header says how many
 * lines are still hidden there (`gap`) and goes once none are; a gap after the
 * last hunk gets a header of its own. `gaps` is null until the file is read.
 */
export function withContext(
  hunks: DiffHunk[],
  gaps: readonly DiffLine[][] | null,
  opened: OpenedGaps | 'all',
): DiffHunk[] {
  const part = (index: number) => {
    const lines = gaps?.[index];
    if (!lines) return { down: [], up: [], hidden: linesBefore(hunks, index), length: null };
    const open = opened === 'all' ? { down: lines.length, up: 0 } : (opened.get(index) ?? CLOSED);
    const down = Math.min(open.down, lines.length);
    const up = Math.min(open.up, lines.length - down);
    return {
      down: lines.slice(0, down),
      up: lines.slice(lines.length - up),
      hidden: lines.length - down - up,
      length: lines.length,
    };
  };

  return hunks.map((hunk, index) => {
    const [header, ...body] = hunk.lines;
    if (header?.type !== 'hunk-header') return hunk;
    const before = part(index);
    const lines = [...before.down];
    if (before.hidden > 0) lines.push({ ...header, gap: { index, hidden: before.hidden } });
    else if (!before.length) lines.push(header);
    lines.push(...before.up, ...body);

    const end = index + 1;
    if (end === hunks.length) {
      const after = part(end);
      lines.push(...after.down);
      if (after.hidden > 0 || (after.length === null && mayGoOn(hunks)))
        lines.push({
          type: 'hunk-header',
          content: '',
          gap: { index: end, hidden: after.hidden || null, last: true },
        });
    }
    return { ...hunk, lines };
  });
}
