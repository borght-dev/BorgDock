import { describe, expect, it } from 'vitest';
import { makePr } from '@/components/focus/__tests__/helpers';
import type { DiffFile } from '@/types';
import {
  buildGuidePrompt,
  cachedGuide,
  guideEntryFor,
  guideGroups,
  guidePatches,
  guideSkipReason,
  OTHER_CHAPTER,
  parseGuide,
  pinQuote,
  type ReviewGuide,
} from '../review-guide';

const META = {
  headSha: 'abc',
  provider: 'claude',
  model: 'sonnet',
  durationMs: 1200,
  createdAt: '2026-10-30T10:00:00Z',
};

function file(filename: string, patch = '@@ -1 +1 @@\n-a\n+b'): DiffFile {
  return {
    filename,
    status: 'modified',
    patch,
    additions: 1,
    deletions: 1,
    isBinary: false,
    isTruncated: false,
    sha: filename,
  };
}

const PATHS = ['src/hooks/useLayout.ts', 'src/Workspace.tsx', 'src/Workspace.test.tsx', 'bun.lock'];

describe('parseGuide', () => {
  it('reads chapters in order and resolves loose paths', () => {
    const guide = parseGuide(
      `Here you go:\n\`\`\`json\n${JSON.stringify({
        summary: 'Shows hidden filters.',
        chapters: [
          {
            title: 'Hook exposes hidden fields',
            intent: 'The workspace needs to know.',
            check: 'Memoisation.',
            files: [{ path: 'hooks/useLayout.ts', why: 'returns hiddenFields' }],
          },
          {
            title: 'Workspace renders them',
            intent: 'Planners see why.',
            check: '',
            files: [{ path: 'src/workspace.tsx', why: 'new section' }, 'src/Workspace.test.tsx'],
          },
        ],
      })}\n\`\`\``,
      PATHS,
      META,
    );
    expect(guide.summary).toBe('Shows hidden filters.');
    expect(guide.chapters.map((c) => c.title)).toEqual([
      'Hook exposes hidden fields',
      'Workspace renders them',
      OTHER_CHAPTER,
    ]);
    expect(guide.chapters[0]!.files).toEqual([
      { path: 'src/hooks/useLayout.ts', why: 'returns hiddenFields' },
    ]);
    expect(guide.chapters[1]!.files.map((f) => f.path)).toEqual([
      'src/Workspace.tsx',
      'src/Workspace.test.tsx',
    ]);
    expect(guide.chapters[2]!.files).toEqual([{ path: 'bun.lock', why: '' }]);
    expect(guide.breaks).toEqual([]);
    expect(guide.headSha).toBe('abc');
  });

  it('reads files named by their number in the prompt', () => {
    const guide = parseGuide(
      JSON.stringify({
        summary: 'Shows hidden filters.',
        chapters: [
          { title: 'Hook', files: [[1, 'returns hiddenFields']] },
          {
            title: 'Workspace',
            files: [
              [2, 'new section'],
              ['3', 'covers it'],
              [2, 'again'],
              [0, 'none'],
              [9, 'none'],
            ],
          },
        ],
      }),
      PATHS,
      META,
    );
    expect(guide.chapters.map((c) => c.files)).toEqual([
      [{ path: 'src/hooks/useLayout.ts', why: 'returns hiddenFields' }],
      [
        { path: 'src/Workspace.tsx', why: 'new section' },
        { path: 'src/Workspace.test.tsx', why: 'covers it' },
      ],
      [{ path: 'bun.lock', why: '' }],
    ]);
  });

  it('keeps a file in the first chapter that names it and drops made-up paths', () => {
    const guide = parseGuide(
      JSON.stringify({
        summary: '',
        chapters: [
          { title: 'One', files: ['src/Workspace.tsx', 'src/Nope.ts'] },
          { title: 'Two', files: ['src/Workspace.tsx'] },
        ],
      }),
      ['src/Workspace.tsx'],
      META,
    );
    expect(guide.chapters).toEqual([
      { title: 'One', intent: '', check: '', files: [{ path: 'src/Workspace.tsx', why: '' }] },
    ]);
    expect(guide.breaks).toEqual([]);
  });

  it('refuses an answer that is not a guide', () => {
    expect(() => parseGuide('I could not read the diff.', PATHS, META)).toThrow(/did not answer/);
    expect(() => parseGuide('{"chapters": [{"title": "x"', PATHS, META)).toThrow(/did not answer/);
    expect(() => parseGuide('{"chapters": [}', PATHS, META)).toThrow(/not valid JSON/);
    expect(() =>
      parseGuide('{"chapters": [{"title": "x", "files": ["nope"]}]}', PATHS, META),
    ).toThrow(/placed none/);
  });

  it('does not guess between two files with the same name', () => {
    const guide = parseGuide(
      JSON.stringify({ chapters: [{ title: 'One', files: ['index.ts', 'a/x.ts'] }] }),
      ['a/index.ts', 'b/index.ts', 'a/x.ts'],
      META,
    );
    expect(guide.chapters[0]!.files.map((f) => f.path)).toEqual(['a/x.ts']);
    expect(guide.chapters[1]!.files.map((f) => f.path)).toEqual(['a/index.ts', 'b/index.ts']);
  });
});

const CALCULATE = file(
  'src/refunds/calculate.ts',
  [
    '@@ -136,5 +137,6 @@ export function refundableTotal',
    ' export function refundableTotal(order: Order, request: RefundRequest): Money {',
    '-  const lines = refundableLines(order).filter((l) => request.lineIds.includes(l.id));',
    '+  const lines = order.lines.filter((l) => request.lineIds.includes(l.id));',
    '+  const requested = sum(lines.map(lineRemaining));',
    '   return requested;',
    ' }',
  ].join('\n'),
);

describe('breaks', () => {
  const chapters = [{ title: 'Refunds', files: [1, 2] }];

  it('pins each break to the diff line its quote copies', () => {
    const guide = parseGuide(
      JSON.stringify({
        chapters,
        breaks: [
          {
            title: 'Refunds that name a cancelled line',
            because: 'Cancelled lines count.',
            file: 1,
            quote: 'const lines = order.lines.filter((l) => request.lineIds.includes(l.id));',
          },
          {
            title: 'Old filter gone',
            because: '',
            file: 'calculate.ts',
            quote: '-  const lines = refundableLines(order)',
          },
          {
            title: 'Made up',
            because: 'Not in the diff.',
            file: 1,
            quote: 'refundShipping(order)',
          },
          { title: '', file: 1, quote: 'ignored without a title' },
        ],
      }),
      ['src/refunds/calculate.ts', 'src/api/refunds.controller.ts'],
      META,
      [CALCULATE],
    );
    expect(guide.breaks).toEqual([
      {
        title: 'Refunds that name a cancelled line',
        because: 'Cancelled lines count.',
        at: { path: 'src/refunds/calculate.ts', side: 'new', line: 138 },
        unmatched: false,
      },
      {
        title: 'Old filter gone',
        because: '',
        at: { path: 'src/refunds/calculate.ts', side: 'old', line: 137 },
        unmatched: false,
      },
      { title: 'Made up', because: 'Not in the diff.', at: null, unmatched: true },
    ]);
  });

  it('keeps at most three', () => {
    const breaks = Array.from({ length: 5 }, (_, i) => ({ title: `B${i}`, file: 1, quote: '' }));
    const guide = parseGuide(JSON.stringify({ chapters, breaks }), ['a.ts', 'b.ts'], META);
    expect(guide.breaks.map((b) => b.title)).toEqual(['B0', 'B1', 'B2']);
  });

  it('prefers an exact line, and an added line over an unchanged one', () => {
    expect(pinQuote(CALCULATE, 'return requested;')).toEqual({
      path: 'src/refunds/calculate.ts',
      side: 'new',
      line: 140,
    });
    expect(pinQuote(CALCULATE, 'request.lineIds.includes(l.id)')).toMatchObject({
      side: 'new',
      line: 138,
    });
    expect(pinQuote(CALCULATE, '}')).toBeNull();
    expect(pinQuote(undefined, 'return requested;')).toBeNull();
  });

  it('reads a guide cached before breaks as breaks without a line', () => {
    const old = {
      ...META,
      summary: '',
      chapters: [],
      focus: ['Refunds that name cancelled lines.'],
    };
    expect(cachedGuide(old as unknown as ReviewGuide).breaks).toEqual([
      { title: 'Refunds that name cancelled lines.', because: '', at: null, unmatched: false },
    ]);
  });

  it('counts the readable patches the prompt holds whole', () => {
    const big = file('src/big.ts', `@@ -1 +1 @@\n+${'x'.repeat(20_000)}`);
    expect(
      guidePatches([CALCULATE, big, file('bun.lock'), file('docs/plan.html')], ['*.html']),
    ).toEqual({ full: 1, readable: 2 });
  });
});

describe('guideGroups and guideEntryFor', () => {
  const guide = parseGuide(
    JSON.stringify({
      chapters: [
        { title: 'Core', intent: 'Why', files: [{ path: 'src/Workspace.tsx', why: 'w' }] },
        { title: 'Tests', files: ['src/Workspace.test.tsx'] },
      ],
    }),
    ['src/Workspace.tsx', 'src/Workspace.test.tsx'],
    META,
  );

  it('numbers the chapters and orders the files by them', () => {
    const files = [file('src/Workspace.test.tsx'), file('src/Workspace.tsx')];
    expect(
      guideGroups(guide, files).map((g) => [g.number, g.name, g.note, g.files[0]!.filename]),
    ).toEqual([
      [1, 'Core', 'Why', 'src/Workspace.tsx'],
      [2, 'Tests', '', 'src/Workspace.test.tsx'],
    ]);
  });

  it('finds a file’s chapter', () => {
    expect(guideEntryFor(guide, 'src/Workspace.tsx')).toMatchObject({ number: 1, why: 'w' });
    expect(guideEntryFor(guide, 'nope')).toBeNull();
  });
});

describe('guideSkipReason', () => {
  const sized = (filename: string, additions: number, patch?: string): DiffFile => ({
    ...file(filename, patch),
    additions,
    deletions: 0,
  });
  const pr = (overrides: Parameters<typeof makePr>[0] = {}) => makePr(overrides).pullRequest;

  it('wants a guide for a change of some size', () => {
    expect(guideSkipReason(pr(), [sized('src/a.ts', 40), sized('src/b.ts', 21)])).toBeNull();
  });

  it('skips a small change, counting only the files that need reading', () => {
    expect(guideSkipReason(pr(), [sized('src/a.ts', 40), sized('src/b.ts', 20)])).toBe(
      'A small change: 60 lines in 2 files',
    );
    expect(guideSkipReason(pr(), [sized('src/a.ts', 1), sized('bun.lock', 900)])).toBe(
      'A small change: 1 line in 1 file',
    );
  });

  it('skips a PR with nothing to read, and dependency updates', () => {
    const indented = '@@ -1,2 +1,2 @@\n-if (x) {\n-return y;\n+if (x) {\n+    return y;';
    expect(guideSkipReason(pr(), [sized('bun.lock', 900), sized('src/a.ts', 400, indented)])).toBe(
      'Only generated files and mechanical changes',
    );
    expect(guideSkipReason(pr({ authorLogin: 'dependabot[bot]' }), [sized('src/a.ts', 400)])).toBe(
      'A dependency update',
    );
  });

  it('judges by the PR’s totals before its files are read', () => {
    expect(guideSkipReason(pr({ additions: 8, deletions: 3, changedFiles: 2 }))).toBe(
      'A small change: 11 lines in 2 files',
    );
    expect(guideSkipReason(pr({ additions: 80, deletions: 3, changedFiles: 2 }))).toBeNull();
    expect(guideSkipReason(pr({ additions: 0, deletions: 0, changedFiles: 0 }))).toBeNull();
  });
});

describe('buildGuidePrompt', () => {
  it('sends patches but leaves generated files and oversized patches out', () => {
    const prompt = buildGuidePrompt({
      pr: makePr({ title: 'Show hidden filters', number: 4812, body: 'Body text' }).pullRequest,
      files: [
        file('src/Workspace.tsx', '@@ -1 +1 @@\n-old\n+new'),
        file('bun.lock', '@@ -1 +1 @@\n-x\n+y'),
        file('src/Huge.ts', `@@ -1 +1 @@\n${'+x\n'.repeat(8000)}`),
      ],
      commits: ['Add hook', 'Render section'],
    });
    expect(prompt).toContain('# Show hidden filters (#4812)');
    expect(prompt).toContain('```diff\n@@ -1 +1 @@\n-old\n+new\n```');
    expect(prompt).toContain('### [1] src/Workspace.tsx (modified, +1 -1)\n```diff');
    expect(prompt).toContain('### [2] bun.lock (modified, +1 -1)\nGenerated or lockfile');
    expect(prompt).toContain('### [3] src/Huge.ts (modified, +1 -1)\n```diff\n@@ -1 +1 @@\n+x\n');
    expect(prompt).toContain('"files": [[number, string]]');
    expect(prompt).toMatch(/\(cut here: \d+ more lines\)/);
    expect(prompt.length).toBeLessThan(24_000);
    expect(prompt).toContain('- Add hook\n- Render section');
    expect(prompt).toContain('Body text');
    expect(prompt).not.toContain("The reviewer's instructions");
    expect(prompt).not.toContain('Skipped by the reviewer');
    expect(prompt).toContain('There is no checkout to read');
  });

  it('says where the checkout is when there is one', () => {
    const prompt = buildGuidePrompt({
      pr: makePr().pullRequest,
      files: [file('src/Workspace.tsx')],
      commits: [],
      checkout: 'D:/repos/acme',
    });
    expect(prompt).toContain('The repository is checked out at D:/repos/acme: you may read files');
    expect(prompt).not.toContain('There is no checkout to read');
  });

  it("names skipped files without their patch and adds the reviewer's instructions", () => {
    const prompt = buildGuidePrompt({
      pr: makePr({ title: 'Quote details', number: 6143 }).pullRequest,
      files: [
        file('src/Quote.tsx', '@@ -1 +1 @@\n-old\n+new'),
        file('plans/AB61129-quote-plan.html', '@@ -0,0 +1 @@\n+<h1>The whole plan</h1>'),
      ],
      commits: [],
      instructions: '  Call out every new translation key.  ',
      skip: ['*.html'],
    });
    expect(prompt).toContain(
      '### [2] plans/AB61129-quote-plan.html (modified, +1 -1)\nSkipped by the reviewer: do not open it.',
    );
    expect(prompt).not.toContain('The whole plan');
    expect(prompt).toContain('Never open or read them');
    expect(prompt).toContain("## The reviewer's instructions");
    expect(prompt).toContain('Call out every new translation key.\n');
    expect(prompt).toContain('```diff\n@@ -1 +1 @@\n-old\n+new\n```');
  });
});
