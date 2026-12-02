import { describe, expect, it } from 'vitest';
import { reviewSignals } from '../review-signals';

const kinds = (paths: string[], patterns = {}) =>
  reviewSignals(paths, patterns).map((signal) => signal.kind);

describe('reviewSignals', () => {
  it('flags a migration and a contract, and counts tests beside source', () => {
    const signals = reviewSignals([
      'db/migrations/0412_refund_lines.sql',
      'api/openapi.yaml',
      'src/refunds/calculate.ts',
      'src/refunds/__tests__/calculate.test.ts',
    ]);
    expect(signals.map((s) => s.kind)).toEqual(['database', 'contract', 'tests']);
    expect(signals[0]!.why).toBe('db/migrations/0412_refund_lines.sql');
    expect(signals[2]).toMatchObject({
      tone: 'ok',
      why: '1 test file changed beside 1 source file',
    });
  });

  it('warns when source changed and no test did', () => {
    expect(
      kinds(['src/webhooks/retry.ts', '.github/workflows/ci.yml', 'deploy/values.yaml']),
    ).toEqual(['ci', 'deploy', 'no-tests']);
  });

  it('asks no tests of a PR that only changes declarations', () => {
    expect(kinds(['db/migrations/0413_index.sql'])).toEqual(['database']);
    expect(kinds(['Dockerfile'])).toEqual(['deploy']);
  });

  it('says tests only or docs only when nothing else changed', () => {
    expect(kinds(['tests/e2e/checkout.spec.ts', 'tests/fixtures/cart.json'])).toEqual([
      'tests-only',
    ]);
    expect(kinds(['docs/refunds.md', 'README.md'])).toEqual(['docs-only']);
    expect(kinds(['docs/refunds.md', 'tests/refunds.test.ts'])).toEqual([]);
  });

  it("uses a repository's own patterns, and an empty list turns a kind off", () => {
    const own = { database: ['Database/Migrations'] };
    expect(kinds(['Database/Migrations/0001_init.sql', 'Database/Procs/find.sql'], own)).toEqual([
      'database',
      'no-tests',
    ]);
    expect(kinds(['db/migrations/0001.sql'], { database: [] })).toEqual(['no-tests']);
  });

  it('names at most three files in the tooltip', () => {
    const [signal] = reviewSignals(['a.sql', 'b.sql', 'c.sql', 'd.sql', 'e.sql']);
    expect(signal!.why).toBe('a.sql, b.sql, c.sql and 2 more');
  });
});
