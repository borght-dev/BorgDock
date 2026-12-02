import { describe, expect, it } from 'vitest';
import { type GateFacts, gateRows, gateSummary, gateTab, stackedOnOf } from '../quick-review-gate';

function facts(over: Partial<GateFacts> = {}): GateFacts {
  return {
    checks: { failed: [], pending: [], passed: 12, total: 12 },
    notItsDoing: null,
    required: [],
    headSha: 'a1b2c3d4e5f6',
    prUrl: 'https://github.com/acme/shop/pull/4532',
    conflicts: false,
    stackedOn: null,
    openThreads: [],
    proof: { images: 2, recordings: 0, freshness: 'current' },
    workItems: [],
    ...over,
  };
}

const titles = (f: GateFacts) => gateRows(f).map((row) => row.title);

describe('gateRows', () => {
  it('says checks passed and shows the proof when nothing needs a look', () => {
    const rows = gateRows(facts());
    expect(rows.map((r) => [r.tone, r.title])).toEqual([
      ['ok', 'Checks passed'],
      ['ok', 'Proof: 2 screenshots'],
    ]);
    expect(gateSummary(rows)).toBe('Nothing to look at');
    expect(gateTab(rows)).toBe('proof');
  });

  it('names a required check that never ran on the head, first', () => {
    const rows = gateRows(
      facts({
        required: [
          { name: 'API tests', state: 'success' },
          { name: 'Backend build / test', state: 'missing' },
        ],
        openThreads: [{ author: 'sander', filePath: 'src/orders/Guard.cs', line: 88 }],
      }),
    );
    expect(rows[0]).toMatchObject({
      tone: 'bad',
      title: 'Backend build / test has not reported',
      detail: 'Required · never ran on a1b2c3d',
      tab: 'checks',
    });
    expect(rows[1]).toMatchObject({
      tone: 'open',
      title: '1 open thread',
      detail: 'sander on Guard.cs:88',
      tab: 'comments',
    });
    expect(titles(facts({ required: [{ name: 'x', state: 'missing' }] }))).not.toContain(
      'Checks passed',
    );
    expect(gateSummary(rows)).toBe('2 to look at · 1 fine');
    expect(gateTab(rows)).toBe('checks');
  });

  it('folds required checks past the second into one row', () => {
    const required = ['a', 'b', 'c', 'd'].map((name) => ({ name, state: 'failure' }));
    expect(titles(facts({ required }))).toEqual([
      'a failure',
      'b failure',
      '2 more required checks not passed',
      'Proof: 2 screenshots',
    ]);
  });

  it('names failures before running required checks, and folds only what is left', () => {
    const required = [
      { name: 'a', state: 'pending' },
      { name: 'b', state: 'pending' },
      { name: 'c', state: 'failure' },
      { name: 'd', state: 'pending' },
    ];
    expect(gateRows(facts({ required })).map((r) => [r.tone, r.title])).toEqual([
      ['bad', 'c failure'],
      ['warn', 'a is still running'],
      ['warn', '2 more required checks still running'],
      ['ok', 'Proof: 2 screenshots'],
    ]);
  });

  it('keeps known required results when coverage is partial', () => {
    const rows = gateRows(
      facts({
        required: [
          { name: 'build', state: 'missing' },
          { name: 'lint', state: 'unverified' },
        ],
      }),
    );
    expect(rows[0]?.title).toBe('build has not reported');
    expect(rows.map((r) => r.title)).not.toContain('lint has not reported');
  });

  it('does not call skipped checks passed', () => {
    const rows = gateRows(facts({ checks: { failed: [], pending: [], passed: 0, total: 2 } }));
    expect(rows[0]).toMatchObject({
      tone: 'open',
      title: 'No check passed',
      detail: '0 of 2, the rest skipped',
    });
    expect(
      gateRows(facts({ checks: { failed: [], pending: [], passed: 3, total: 4 } }))[0]?.detail,
    ).toBe('3 of 4, the rest skipped');
  });

  it('ignores unverified required checks', () => {
    expect(titles(facts({ required: [{ name: 'a', state: 'unverified' }] }))).toContain(
      'Checks passed',
    );
  });

  it('says when the required checks are unknown', () => {
    expect(gateRows(facts({ required: null }))[0]?.detail).toBe(
      '12 of 12 · required checks unverified',
    );
  });

  it('lists failing checks, or calls them not the PR’s doing when the run fit says so', () => {
    const checks = { failed: ['lint', 'e2e', 'unit', 'build'], pending: [], passed: 8, total: 12 };
    expect(gateRows(facts({ checks }))[0]).toMatchObject({
      tone: 'bad',
      title: '4 checks failing',
      detail: 'lint, e2e and 2 more',
    });
    expect(gateRows(facts({ checks, notItsDoing: 'Shared failure on main' }))[0]).toMatchObject({
      tone: 'warn',
      title: "4 checks failing, not this PR's doing",
      detail: 'Shared failure on main',
    });
  });

  it('does not count a failing required check twice', () => {
    const rows = gateRows(
      facts({
        checks: { failed: ['build'], pending: [], passed: 3, total: 4 },
        required: [{ name: 'build', state: 'failure' }],
      }),
    );
    expect(rows.filter((r) => r.tab === 'checks').map((r) => r.title)).toEqual(['build failure']);
  });

  it('shows running checks as something to read', () => {
    const rows = gateRows(facts({ checks: { failed: [], pending: ['e2e'], passed: 3, total: 4 } }));
    expect(rows[0]).toMatchObject({ tone: 'open', title: '1 check still running', detail: 'e2e' });
  });

  it('links a stacked PR to its parent and a conflict to GitHub', () => {
    expect(gateRows(facts({ stackedOn: 4525, conflicts: true }))[0]).toMatchObject({
      tone: 'bad',
      title: 'Conflicts, stacked on #4525',
      url: 'https://github.com/acme/shop/pull/4525',
      action: 'Open #4525',
    });
    expect(gateRows(facts({ stackedOn: 4525 }))[0]).toMatchObject({
      tone: 'warn',
      title: 'Stacked on #4525',
    });
    const conflict = gateRows(facts({ conflicts: true }))[0];
    expect(conflict).toMatchObject({ title: 'Merge conflicts', url: facts().prUrl });
    expect(gateTab([conflict!])).toBe('proof');
  });

  it('asks for proof when there is none, and flags proof from before the latest push', () => {
    expect(gateRows(facts({ proof: null })).find((r) => r.id === 'proof')).toMatchObject({
      tone: 'warn',
      title: 'No proof yet',
    });
    expect(
      gateRows(facts({ proof: { images: 1, recordings: 1, freshness: 'outdated' } })).find(
        (r) => r.id === 'proof',
      ),
    ).toMatchObject({
      tone: 'warn',
      title: 'Proof: 1 screenshot, 1 recording',
      detail: 'From before the latest push',
    });
  });

  it('names two work items and counts the rest', () => {
    const workItems = [{ id: 1, title: 'One', type: 'Bug', state: 'Active' }, { id: 2 }, { id: 3 }];
    const rows = gateRows(facts({ workItems })).filter((r) => r.tab === 'work');
    expect(rows.map((r) => [r.title, r.detail])).toEqual([
      ['AB#1 Bug · Active', 'One'],
      ['AB#2', undefined],
      ['1 more work item', undefined],
    ]);
  });
});

describe('stackedOnOf', () => {
  it('reads "Stacked on #12" in any form', () => {
    expect(stackedOnOf('Stacked on #12')).toBe(12);
    expect(stackedOnOf('stacked on [#4525](https://x)')).toBe(4525);
    expect(stackedOnOf('No parent')).toBeNull();
  });
});
