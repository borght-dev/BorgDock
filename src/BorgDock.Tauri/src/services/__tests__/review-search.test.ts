import { describe, expect, it } from 'vitest';
import type { DiffFile } from '@/types';
import {
  excerpt,
  hasMoreToSearch,
  hunkOfHit,
  type SearchHit,
  searchFiles,
  searchPattern,
  splitByMatch,
  stepHit,
} from '../review-search';

const NOTHING_READ = new Map<string, string | null>();

function makeFile(filename: string, patch: string | undefined, more: Partial<DiffFile> = {}) {
  return {
    filename,
    sha: filename,
    status: 'modified',
    additions: 1,
    deletions: 1,
    isBinary: false,
    isTruncated: false,
    patch,
    ...more,
  } satisfies DiffFile;
}

/** Line 5 of 9 changes; the diff leaves out lines 1 and 9. */
const orderPatch = [
  '@@ -2,7 +2,7 @@',
  ' two',
  ' three',
  ' four',
  '-  oldTotal(order);',
  '+  newTotal(order);',
  ' six',
  ' seven',
  ' eight',
].join('\n');
const orderText =
  'using Orders;\ntwo\nthree\nfour\n  newTotal(order);\nsix\nseven\neight\n// Orders end\n';
const order = () => makeFile('src/orders/Total.cs', orderPatch);

function places(hits: readonly SearchHit[]) {
  return hits.map(({ path, line }) =>
    line
      ? `${path}:${line.type === 'delete' ? `old ${line.oldLineNumber}` : line.newLineNumber}`
      : path,
  );
}

describe('searchFiles', () => {
  it('finds files by any part of their path, in any case', () => {
    const files = [order(), makeFile('docs/Invoices.md', undefined)];
    expect(places(searchFiles(files, NOTHING_READ, 'invo').hits)).toEqual(['docs/Invoices.md']);
    expect(places(searchFiles(files, NOTHING_READ, 'SRC/ORD').hits)).toEqual([
      'src/orders/Total.cs',
    ]);
  });

  it('finds added, removed and unchanged lines of the diff', () => {
    expect(places(searchFiles([order()], NOTHING_READ, 'total(').hits)).toEqual([
      'src/orders/Total.cs:old 5',
      'src/orders/Total.cs:5',
    ]);
    expect(places(searchFiles([order()], NOTHING_READ, 'seven').hits)).toEqual([
      'src/orders/Total.cs:7',
    ]);
  });

  it('finds lines outside the diff once the file was read, in the order of the file', () => {
    const file = makeFile('a.cs', orderPatch);
    const before = searchFiles([file], NOTHING_READ, 'order');
    expect(places(before.hits)).toEqual(['a.cs:old 5', 'a.cs:5']);
    expect(before.diffOnly).toEqual(['a.cs']);

    const after = searchFiles([file], new Map([['a.cs', orderText]]), 'order');
    expect(places(after.hits)).toEqual(['a.cs:1', 'a.cs:old 5', 'a.cs:5', 'a.cs:9']);
    expect(after.files.get('a.cs')?.lines.map((line) => !!line.revealed)).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(after.diffOnly).toEqual([]);
  });

  it('says which files were searched in their diff only', () => {
    const long = `${orderText}${'x\n'.repeat(6000)}`;
    const files = [
      makeFile('unreadable.cs', orderPatch),
      makeFile('long.cs', orderPatch),
      makeFile('other-version.cs', orderPatch),
      makeFile('too-large-for-a-diff.cs', undefined, { isTruncated: true }),
      makeFile('new.cs', '@@ -0,0 +1 @@\n+order();', { status: 'added' }),
    ];
    const texts = new Map([
      ['unreadable.cs', null],
      ['long.cs', long],
      ['other-version.cs', 'something else\n'],
    ]);
    expect(searchFiles(files, texts, 'order').diffOnly).toEqual([
      'unreadable.cs',
      'long.cs',
      'other-version.cs',
      'too-large-for-a-diff.cs',
    ]);
  });

  it('only looks at names for one letter, and at nothing for spaces', () => {
    expect(places(searchFiles([order()], NOTHING_READ, 's').hits)).toEqual(['src/orders/Total.cs']);
    expect(searchFiles([order()], NOTHING_READ, '  ').hits).toEqual([]);
  });

  it('takes the query literally', () => {
    expect(searchFiles([order()], NOTHING_READ, '.*').hits).toEqual([]);
    expect(searchFiles([order()], NOTHING_READ, 'newTotal(order);').hits).toHaveLength(1);
  });
});

describe('hasMoreToSearch', () => {
  it('reads files the diff leaves lines out of, and no generated ones', () => {
    expect(hasMoreToSearch(order())).toBe(true);
    expect(hasMoreToSearch(makeFile('bun.lock', orderPatch))).toBe(false);
    expect(hasMoreToSearch(makeFile('new.cs', '@@ -0,0 +1 @@\n+a'))).toBe(false);
  });
});

describe('stepHit', () => {
  const { hits } = searchFiles(
    [makeFile('a.cs', orderPatch), makeFile('b.cs', orderPatch)],
    NOTHING_READ,
    'total',
  );
  const step = (from: SearchHit | null, open: string | null, delta: 1 | -1) =>
    places([stepHit(hits, from, open, delta)!])[0];

  it('starts in the open file, else at the first hit', () => {
    expect(step(null, 'b.cs', 1)).toBe('b.cs:old 5');
    expect(step(null, 'other.cs', 1)).toBe('a.cs:old 5');
    expect(step(hits[0]!, 'b.cs', 1)).toBe('b.cs:old 5');
  });

  it('goes on into the next file and round at both ends', () => {
    expect(step(hits[1]!, 'a.cs', 1)).toBe('b.cs:old 5');
    expect(step(hits[3]!, 'b.cs', 1)).toBe('a.cs:old 5');
    expect(step(hits[0]!, 'a.cs', -1)).toBe('b.cs:5');
  });

  it('has nowhere to go without hits', () => {
    expect(stepHit([], null, 'a.cs', 1)).toBeNull();
  });
});

describe('showing a match', () => {
  it('cuts a text at its matches', () => {
    expect(splitByMatch('Save and save', searchPattern('save')!)).toEqual([
      { text: 'Save', hit: true },
      { text: ' and ', hit: false },
      { text: 'save', hit: true },
    ]);
  });

  it('keeps a match far along a line in view', () => {
    expect(excerpt('    return save(order);', searchPattern('save')!)).toBe('return save(order);');
    const long = `var total = ${'a + '.repeat(20)}discount;`;
    expect(excerpt(long, searchPattern('discount')!)).toMatch(/^….{8}discount;$/);
  });

  it('names the hunk a line is in, so its fold can open', () => {
    const file = makeFile('a.cs', '@@ -1,1 +1,1 @@\n-a\n+b\n@@ -9,1 +9,2 @@\n nine\n+ten');
    const hit = searchFiles([file], NOTHING_READ, 'ten').hits[0]!;
    expect(hunkOfHit(file, hit)).toBe(1);
  });
});
