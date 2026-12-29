import { describe, expect, it } from 'vitest';
import type { DiffHunk } from '@/types';
import {
  CONTEXT_STEP,
  hasHiddenLines,
  type OpenedGaps,
  openGap,
  readGaps,
  withContext,
} from '../diff-context';
import { parsePatch } from '../diff-parser';

const NONE: OpenedGaps = new Map();

/** 60 lines; line 11 is replaced by two, line 50 (51 on the new side) goes. */
const after = [
  ...Array.from({ length: 10 }, (_, i) => `line ${i + 1}`),
  'eleven a',
  'eleven b',
  ...Array.from({ length: 38 }, (_, i) => `line ${i + 12}`),
  ...Array.from({ length: 10 }, (_, i) => `line ${i + 51}`),
];
const text = `${after.join('\n')}\n`;
const patch = [
  '@@ -8,7 +8,8 @@ first',
  ' line 8',
  ' line 9',
  ' line 10',
  '-line 11',
  '+eleven a',
  '+eleven b',
  ' line 12',
  ' line 13',
  ' line 14',
  '@@ -47,7 +48,6 @@ second',
  ' line 47',
  ' line 48',
  ' line 49',
  '-line 50',
  ' line 51',
  ' line 52',
  ' line 53',
].join('\n');
const hunks = parsePatch(patch);

/** What a reader sees: the lines on the new side, and `…n` where n are hidden. */
function newSide(shown: DiffHunk[]): string[] {
  return shown.flatMap((hunk) =>
    hunk.lines.flatMap((line) => {
      if (line.type === 'hunk-header') return line.gap ? [`…${line.gap.hidden ?? '?'}`] : [];
      return line.type === 'delete' ? [] : [line.content];
    }),
  );
}

describe('withContext before the file is read', () => {
  it('counts what is hidden from the hunks and leaves the end of the file open', () => {
    const headers = withContext(hunks, null, NONE)
      .flatMap((hunk) => hunk.lines)
      .filter((line) => line.type === 'hunk-header');
    expect(headers.map((line) => line.gap)).toEqual([
      { index: 0, hidden: 7 },
      { index: 1, hidden: 32 },
      { index: 2, hidden: null, last: true },
    ]);
    expect(headers[1]?.content).toBe('@@ -47,7 +48,6 @@ second');
  });

  it('leaves a new file as it is: the diff holds all of it', () => {
    const added = parsePatch('@@ -0,0 +1,4 @@\n+a\n+b\n+c\n+d');
    expect(hasHiddenLines(added)).toBe(false);
    expect(withContext(added, null, NONE)).toEqual(added);
  });

  it('knows the file ends where a hunk has fewer unchanged lines after it, or no last newline', () => {
    expect(hasHiddenLines(parsePatch('@@ -1,3 +1,4 @@\n a\n+b\n c\n d'))).toBe(false);
    expect(
      hasHiddenLines(parsePatch('@@ -1,3 +1,4 @@\n+a\n b\n c\n d\n\\ No newline at end of file')),
    ).toBe(false);
    expect(hasHiddenLines(parsePatch('@@ -1,3 +1,4 @@\n+a\n b\n c\n d'))).toBe(true);
    expect(hasHiddenLines(hunks)).toBe(true);
    expect(hasHiddenLines([])).toBe(false);
  });
});

describe('readGaps', () => {
  it('numbers the lines on both sides', () => {
    const gaps = readGaps(hunks, text);
    expect(gaps?.map((gap) => gap.length)).toEqual([7, 32, 7]);
    expect(gaps?.[0]?.[0]).toMatchObject({ oldLineNumber: 1, newLineNumber: 1, revealed: true });
    // One line more on the new side after the first hunk, none after the second.
    expect(gaps?.[1]?.[0]).toMatchObject({
      content: 'line 15',
      oldLineNumber: 15,
      newLineNumber: 16,
    });
    expect(gaps?.[2]?.at(-1)).toMatchObject({
      content: 'line 60',
      oldLineNumber: 60,
      newLineNumber: 60,
    });
  });

  it('refuses another version of the file', () => {
    expect(readGaps(hunks, text.replace('line 9', 'line nine'))).toBeNull();
  });

  it('reads a file whose patch starts with a byte order mark', () => {
    const marked = parsePatch('@@ -1,2 +1,3 @@\n \ufeffusing A;\n+using B;\n class C;');
    expect(readGaps(marked, 'using A;\nusing B;\nclass C;\nend\n')?.at(-1)).toMatchObject([
      { content: 'end', newLineNumber: 4 },
    ]);
    expect(readGaps(marked, '\ufeffusing A;\nusing B;\nclass C;\nend\n')).not.toBeNull();
  });

  it('reads a file with Windows line endings', () => {
    const crlf = parsePatch('@@ -3,3 +3,4 @@\n c\r\n+new\r\n d\r\n e\r');
    expect(readGaps(crlf, 'a\r\nb\r\nc\r\nnew\r\nd\r\ne\r\nf\r\n')?.map((g) => g.length)).toEqual([
      2, 1,
    ]);
  });

  it('counts from the line before a side that has no lines', () => {
    // Two lines added after line 2, without context.
    const added = parsePatch('@@ -2,0 +3,2 @@\n+x\n+y');
    const gaps = readGaps(added, 'a\nb\nx\ny\nc\n');
    expect(gaps?.[0]?.map((l) => [l.oldLineNumber, l.newLineNumber])).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(gaps?.[1]?.map((l) => [l.oldLineNumber, l.newLineNumber])).toEqual([[3, 5]]);
  });
});

describe('withContext on a read file', () => {
  const gaps = readGaps(hunks, text);

  it('shows the whole file with every line once and no header left', () => {
    const whole = withContext(hunks, gaps, 'all');
    expect(newSide(whole)).toEqual(after);
    expect(whole.flatMap((h) => h.lines).filter((l) => l.type === 'hunk-header')).toEqual([]);
  });

  it('keeps the hunks in number and order, so folds keep their hunk', () => {
    const whole = withContext(hunks, gaps, 'all');
    expect(whole.map((hunk) => hunk.header)).toEqual(hunks.map((hunk) => hunk.header));
  });

  it('opens a gap a step at a time from either end', () => {
    const down = openGap(NONE, 1, 'down');
    const shown = newSide(withContext(hunks, gaps, down));
    const at = shown.indexOf(`…${32 - CONTEXT_STEP}`);
    expect(shown[at - 1]).toBe('line 34');
    expect(shown[at + 1]).toBe('line 47');

    const both = newSide(withContext(hunks, gaps, openGap(NONE, 1, 'up')));
    const up = both.indexOf('…12');
    expect(both[up - 1]).toBe('line 14');
    expect(both[up + 1]).toBe('line 27');
  });

  it('meets in the middle without showing a line twice', () => {
    const met = openGap(openGap(NONE, 1, 'down'), 1, 'up');
    const shown = newSide(withContext(hunks, gaps, met));
    expect(shown.filter((line) => line.startsWith('…'))).toEqual(['…7', '…7']);
    expect(new Set(shown.filter((l) => !l.startsWith('…'))).size).toBe(after.length - 14);
  });

  it('drops the end of file row when the last hunk already reaches it', () => {
    const last = parsePatch('@@ -1,3 +1,4 @@\n+a\n b\n c\n d');
    expect(newSide(withContext(last, null, NONE))).toEqual(['a', 'b', 'c', 'd', '…?']);
    expect(newSide(withContext(last, readGaps(last, 'a\nb\nc\nd\n'), NONE))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });
});
