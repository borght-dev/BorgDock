import { describe, expect, it } from 'vitest';
import { parsePatch } from '@/services/diff-parser';
import type { ReviewThread } from '@/types';
import {
  countsByFile,
  countThreads,
  openThreadOrder,
  placeThreads,
  shownAnchors,
  stepThread,
  threadAnchor,
  threadStatus,
} from '../review-threads';

let seq = 0;
function thread(change: Partial<ReviewThread> = {}): ReviewThread {
  seq++;
  return {
    id: `T${seq}`,
    filePath: 'src/a.ts',
    line: 10,
    side: 'RIGHT',
    isResolved: false,
    snippet: [],
    comments: [
      {
        id: `C${seq}`,
        databaseId: seq,
        author: 'mbrown',
        authorIsBot: false,
        body: 'Why?',
        createdAt: `2026-11-30T10:${String(seq).padStart(2, '0')}:00Z`,
      },
    ],
    ...change,
  };
}

// Old 10–11 become new 10–12: `-old()` is LEFT:10, `+first()` RIGHT:10, `context()` RIGHT:12 and LEFT:11.
const lines = parsePatch('@@ -10,2 +10,3 @@\n-old();\n+first();\n+second();\n context();').flatMap(
  (h) => h.lines,
);

describe('threadStatus', () => {
  it('is resolved, else outdated, else open', () => {
    expect(threadStatus(thread())).toBe('open');
    expect(threadStatus(thread({ isOutdated: true }))).toBe('outdated');
    expect(threadStatus(thread({ isOutdated: true, isResolved: true }))).toBe('resolved');
  });
});

describe('placing threads in a diff', () => {
  it('keys a thread by its side and line, and gives an outdated one no line', () => {
    expect(threadAnchor(thread({ line: 12 }))).toBe('RIGHT:12');
    expect(threadAnchor(thread({ side: 'LEFT', line: 10 }))).toBe('LEFT:10');
    expect(threadAnchor(thread({ line: 0, isOutdated: true, originalLine: 4 }))).toBeNull();
  });

  it('knows every line the diff shows, a context line on both sides', () => {
    expect([...shownAnchors(lines)].sort()).toEqual(
      ['LEFT:10', 'LEFT:11', 'RIGHT:10', 'RIGHT:11', 'RIGHT:12'].sort(),
    );
  });

  it('puts threads under their lines and the rest above the diff', () => {
    const onAdded = thread({ line: 10 });
    const onRemoved = thread({ side: 'LEFT', line: 10 });
    const outdated = thread({ line: 0, isOutdated: true, originalLine: 3 });
    const offView = thread({ line: 80 });
    const placed = placeThreads([offView, outdated, onRemoved, onAdded], shownAnchors(lines));
    expect(placed.byLine.get('RIGHT:10')).toEqual([onAdded]);
    expect(placed.byLine.get('LEFT:10')).toEqual([onRemoved]);
    expect(placed.elsewhere).toEqual([outdated, offView]);
  });

  it('keeps every thread above a file shown as a page, and LEFT threads above an interdiff', () => {
    const left = thread({ side: 'LEFT', line: 10 });
    const right = thread({ line: 10 });
    expect(placeThreads([left, right], null).elsewhere).toEqual([left, right]);
    const interdiff = placeThreads([left, right], shownAnchors(lines), true);
    expect(interdiff.elsewhere).toEqual([left]);
    expect(interdiff.byLine.get('RIGHT:10')).toEqual([right]);
  });
});

describe('counting threads', () => {
  it('counts each status per file', () => {
    const counts = countsByFile([
      thread(),
      thread({ isResolved: true }),
      thread({ filePath: 'src/b.ts', isOutdated: true }),
    ]);
    expect(counts.get('src/a.ts')).toEqual({ open: 1, resolved: 1, outdated: 0, total: 2 });
    expect(counts.get('src/b.ts')).toEqual({ open: 0, resolved: 0, outdated: 1, total: 1 });
    expect(countThreads([])).toEqual({ open: 0, resolved: 0, outdated: 0, total: 0 });
  });
});

describe('T: the next open thread', () => {
  const fileOrder = ['src/b.ts', 'src/a.ts'];
  const a20 = thread({ line: 20 });
  const a5 = thread({ line: 5 });
  const b7 = thread({ filePath: 'src/b.ts', line: 7 });
  const resolved = thread({ filePath: 'src/b.ts', line: 1, isResolved: true });
  const outdated = thread({ filePath: 'src/b.ts', line: 0, isOutdated: true });
  const other = thread({ filePath: 'README.md', line: 1 });
  const order = openThreadOrder([a20, resolved, other, a5, outdated, b7], fileOrder);

  it('goes through open threads by the walk’s file order, top to bottom', () => {
    expect(order.map((t) => t.id)).toEqual([b7.id, a5.id, a20.id, other.id]);
  });

  it('steps on from the thread last jumped to, and stops at either end', () => {
    expect(stepThread(order, { threadId: a5.id, path: 'src/a.ts', fileOrder }, 1)).toBe(a20);
    expect(stepThread(order, { threadId: a5.id, path: 'src/a.ts', fileOrder }, -1)).toBe(b7);
    expect(stepThread(order, { threadId: other.id, path: 'README.md', fileOrder }, 1)).toBeNull();
    expect(stepThread(order, { threadId: b7.id, path: 'src/b.ts', fileOrder }, -1)).toBeNull();
  });

  it('starts from the file on screen when no thread was jumped to', () => {
    expect(stepThread(order, { threadId: null, path: 'src/a.ts', fileOrder }, 1)).toBe(a5);
    expect(stepThread(order, { threadId: null, path: 'src/a.ts', fileOrder }, -1)).toBe(b7);
    expect(stepThread(order, { threadId: null, path: null, fileOrder }, 1)).toBe(b7);
    expect(stepThread([], { threadId: null, path: 'src/a.ts', fileOrder }, 1)).toBeNull();
  });
});
