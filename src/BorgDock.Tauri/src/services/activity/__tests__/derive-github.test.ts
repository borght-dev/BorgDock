import { describe, expect, it } from 'vitest';
import {
  deriveGitHub,
  type GitHubBaseline,
  type GitHubObservation,
  type PrFacts,
  prsNeedingFindings,
  prsToVerify,
} from '../derive/github';
import { context, seedContext } from './context';

const SOURCE = 'gh:github.com|koen|acme/app';

function pr(overrides: Partial<PrFacts> = {}): PrFacts {
  return {
    number: 412,
    title: 'Faster login',
    url: 'https://github.com/acme/app/pull/412',
    author: 'koen',
    createdAt: '2026-10-20T09:00:00.000Z',
    headSha: 'aaa',
    isDraft: false,
    mergeable: true,
    ready: false,
    reviews: [],
    requestedMe: false,
    requestedAt: null,
    changeRequest: null,
    changesPushed: null,
    claudeKey: null,
    checks: { known: true, overall: 'yellow', failing: [] },
    ...overrides,
  };
}

function observe(prs: PrFacts[], overrides: Partial<GitHubObservation> = {}): GitHubObservation {
  return {
    owner: 'acme',
    repo: 'app',
    login: 'koen',
    path: 'graphql',
    prs,
    verified: [],
    findings: [],
    ...overrides,
  };
}

const ctx = (overrides = {}) => context({ sourceId: SOURCE, ...overrides });

function seeded(prs: PrFacts[] = [pr()]): GitHubBaseline {
  return deriveGitHub(seedContext({ sourceId: SOURCE }), null, observe(prs)).baseline;
}

const failing = (headSha = 'aaa') =>
  pr({
    headSha,
    checks: {
      known: true,
      overall: 'red',
      failing: [
        {
          id: 7,
          name: 'build',
          completedAt: '2026-10-27T09:00:00Z',
          signal: 'TS2322 in a.ts',
          group: null,
        },
      ],
    },
  });

describe('deriveGitHub', () => {
  it('seeds quietly and repeats nothing', () => {
    const seed = deriveGitHub(seedContext({ sourceId: SOURCE }), null, observe([failing()]));
    expect(seed.entries).toEqual([]);
    const first = deriveGitHub(ctx(), seeded(), observe([failing()]));
    expect(first.entries.map((e) => e.category)).toEqual(['pr.checks-failed']);
    expect(first.entries[0]).toMatchObject({
      id: `${SOURCE}|#412:checks:aaa:failed`,
      needsYou: true,
      sourceAt: '2026-10-27T09:00:00.000Z',
      action: { kind: 'fix-checks', owner: 'acme', repo: 'app', number: 412, headSha: 'aaa' },
    });
    expect(first.entries[0]?.detail).toBe('build: TS2322 in a.ts');
    expect(deriveGitHub(ctx(), first.baseline, observe([failing()])).entries).toEqual([]);
  });

  it('fills in a failure on the same head once its evidence arrives', () => {
    const first = deriveGitHub(ctx(), seeded(), observe([failing()]));
    const later = pr({
      checks: {
        known: true,
        overall: 'red',
        failing: [
          {
            id: 7,
            name: 'build',
            completedAt: '2026-10-27T09:00:00Z',
            signal: 'TS2322 in a.ts',
            group: { scope: 'github.com||acme/app', id: 'g1', title: 'Type errors', owned: false },
          },
        ],
      },
    });
    const enriched = deriveGitHub(ctx(), first.baseline, observe([later]));
    expect(enriched.entries).toEqual([]);
    expect(enriched.enrichments).toEqual([
      expect.objectContaining({
        id: `${SOURCE}|#412:checks:aaa:failed`,
        detail: 'build: TS2322 in a.ts (shared failure: Type errors)',
        action: { kind: 'open-ci-group', scope: 'github.com||acme/app', groupId: 'g1' },
      }),
    ]);
    expect(deriveGitHub(ctx(), enriched.baseline, observe([later])).enrichments).toEqual([]);
  });

  it('reports passing only after a failure entry, and resolves the failure', () => {
    expect(
      deriveGitHub(
        ctx(),
        seeded(),
        observe([pr({ checks: { known: true, overall: 'green', failing: [] } })]),
      ).entries,
    ).toEqual([]);
    const failed = deriveGitHub(ctx(), seeded(), observe([failing()])).baseline;
    const passed = deriveGitHub(
      ctx(),
      failed,
      observe([pr({ headSha: 'bbb', checks: { known: true, overall: 'green', failing: [] } })]),
    );
    expect(passed.entries.map((e) => e.category)).toEqual(['pr.checks-passed']);
    expect(passed.resolutions).toContainEqual(
      expect.objectContaining({ categories: ['pr.checks-failed'], resolvedBy: 'checks passed' }),
    );
  });

  it('points a failure in a group someone owns at the group, and does not need me', () => {
    const grouped = pr({
      checks: {
        known: true,
        overall: 'red',
        failing: [
          {
            id: 7,
            name: 'e2e',
            completedAt: null,
            signal: null,
            group: {
              scope: 'github.com||acme/app',
              id: 'g1',
              title: 'Flaky login spec',
              owned: true,
            },
          },
        ],
      },
    });
    const [entry] = deriveGitHub(ctx(), seeded(), observe([grouped])).entries;
    expect(entry?.needsYou).toBe(false);
    expect(entry?.action).toEqual({
      kind: 'open-ci-group',
      scope: 'github.com||acme/app',
      groupId: 'g1',
    });
    expect(entry?.detail).toContain('shared failure: Flaky login spec');
  });

  it('adds review entries from GraphQL reads only, superseding the same reviewer', () => {
    const reviewed = pr({
      reviews: [
        {
          id: 1,
          author: 'ann',
          state: 'changesRequested',
          submittedAt: '2026-10-27T09:00:00Z',
          bot: false,
        },
        { id: 2, author: 'claude[bot]', state: 'commented', submittedAt: null, bot: true },
        { id: 3, author: 'koen', state: 'commented', submittedAt: null, bot: false },
      ],
    });
    expect(deriveGitHub(ctx(), seeded(), observe([reviewed], { path: 'rest' })).entries).toEqual(
      [],
    );
    const first = deriveGitHub(ctx(), seeded(), observe([reviewed]));
    expect(first.entries.map((e) => e.id)).toEqual([`${SOURCE}|#412:review:1`]);
    expect(first.entries[0]?.needsYou).toBe(true);
    const again = deriveGitHub(
      ctx(),
      first.baseline,
      observe([
        pr({
          reviews: [{ id: 4, author: 'ann', state: 'approved', submittedAt: null, bot: false }],
        }),
      ]),
    );
    expect(again.entries[0]?.needsYou).toBe(false);
    expect(again.resolutions).toContainEqual(
      expect.objectContaining({ ids: [`${SOURCE}|#412:review:1`], status: 'superseded' }),
    );
  });

  it('a REST read does not forget the reviews it cannot see', () => {
    const reviewed = pr({
      reviews: [{ id: 1, author: 'ann', state: 'approved', submittedAt: null, bot: false }],
    });
    const base = deriveGitHub(ctx(), seeded(), observe([reviewed])).baseline;
    const rest = deriveGitHub(ctx(), base, observe([pr({ reviews: null })], { path: 'rest' }));
    const back = deriveGitHub(ctx(), rest.baseline, observe([reviewed]));
    expect(back.entries).toEqual([]);
  });

  it('asks for my review on anyone else’s PR and resolves it when it goes away', () => {
    const theirs = pr({ author: 'ann', requestedMe: true, requestedAt: '2026-10-27T09:00:00Z' });
    const asked = deriveGitHub(ctx(), seeded([pr({ author: 'ann' })]), observe([theirs]));
    expect(asked.entries[0]).toMatchObject({
      category: 'pr.review-request',
      id: `${SOURCE}|review-request:acme/app#412:2026-10-27T09:00:00.000Z`,
      action: { kind: 'review-pr', owner: 'acme', repo: 'app', number: 412 },
    });
    const done = deriveGitHub(ctx(), asked.baseline, observe([pr({ author: 'ann' })]));
    expect(done.resolutions).toContainEqual(
      expect.objectContaining({ categories: ['pr.review-request'] }),
    );
  });

  it('reports ready and conflicts on my PRs', () => {
    const ready = deriveGitHub(ctx(), seeded(), observe([pr({ ready: true })]));
    expect(ready.entries[0]).toMatchObject({
      category: 'pr.ready',
      action: { kind: 'merge', headSha: 'aaa' },
    });
    const conflict = deriveGitHub(ctx(), seeded(), observe([pr({ mergeable: false })]));
    expect(conflict.entries.map((e) => e.category)).toEqual(['pr.conflict']);
    const fixed = deriveGitHub(ctx(), conflict.baseline, observe([pr({ mergeable: true })]));
    expect(fixed.resolutions).toContainEqual(
      expect.objectContaining({ categories: ['pr.conflict'] }),
    );
  });

  it('treats a disappearance as nothing until a verification read says merged', () => {
    const base = seeded();
    const gone = deriveGitHub(ctx(), base, observe([]));
    expect(gone.entries).toEqual([]);
    expect(prsToVerify(gone.baseline, observe([]))).toEqual([412]);
    const merged = deriveGitHub(
      ctx(),
      gone.baseline,
      observe([], {
        verified: [
          {
            number: 412,
            title: 'Faster login',
            url: 'https://github.com/acme/app/pull/412',
            author: 'koen',
            state: 'merged',
            mergedAt: '2026-10-27T09:45:00Z',
            mergedBy: 'ann',
            closedAt: '2026-10-27T09:45:00Z',
          },
        ],
      }),
    );
    expect(merged.entries[0]).toMatchObject({
      category: 'pr.merged',
      id: `${SOURCE}|#412:merged`,
      sourceAt: '2026-10-27T09:45:00.000Z',
      summary: 'ann merged #412 Faster login',
    });
    expect(prsToVerify(merged.baseline, observe([]))).toEqual([]);
  });

  it("reports someone else's merge under its own category, once, and not their close", () => {
    const theirs = pr({ number: 77, title: 'Cheaper shipping', author: 'mira' });
    const verified = (state: 'merged' | 'closed') => ({
      number: 77,
      title: 'Cheaper shipping',
      url: 'https://github.com/acme/app/pull/77',
      author: 'mira',
      state,
      mergedAt: state === 'merged' ? '2026-10-27T09:45:00Z' : null,
      mergedBy: state === 'merged' ? 'ann' : null,
      closedAt: '2026-10-27T09:45:00Z',
    });
    const gone = deriveGitHub(ctx(), seeded([theirs]), observe([]));
    expect(prsToVerify(gone.baseline, observe([]))).toEqual([77]);

    const merged = deriveGitHub(
      ctx(),
      gone.baseline,
      observe([], { verified: [verified('merged')] }),
    );
    expect(merged.entries).toHaveLength(1);
    expect(merged.entries[0]).toMatchObject({
      category: 'pr.merged-other',
      id: `${SOURCE}|#77:merged`,
      needsYou: false,
      summary: 'ann merged #77 Cheaper shipping',
    });
    // The same read again finds the merge already known.
    const again = deriveGitHub(
      ctx(),
      merged.baseline,
      observe([], { verified: [verified('merged')] }),
    );
    expect(again.entries).toEqual([]);

    const closed = deriveGitHub(
      ctx(),
      gone.baseline,
      observe([], { verified: [verified('closed')] }),
    );
    expect(closed.entries).toEqual([]);
  });

  it('reports each close of a PR that was closed, reopened and closed again', () => {
    const closed = (closedAt: string) => ({
      number: 412,
      title: 'Faster login',
      url: 'u',
      author: 'koen',
      state: 'closed' as const,
      mergedAt: null,
      mergedBy: null,
      closedAt,
    });
    const first = deriveGitHub(
      ctx(),
      seeded(),
      observe([], { verified: [closed('2026-10-27T09:00:00Z')] }),
    );
    const reopened = deriveGitHub(ctx(), first.baseline, observe([pr()]));
    expect(reopened.entries).toEqual([]);
    const second = deriveGitHub(
      ctx(),
      reopened.baseline,
      observe([], { verified: [closed('2026-10-27T09:50:00Z')] }),
    );
    expect(first.entries[0]?.id).not.toBe(second.entries[0]?.id);
    expect(second.entries[0]?.category).toBe('pr.closed');
  });

  it('keeps the same PR number in two repositories apart', () => {
    const one = deriveGitHub(ctx(), seeded(), observe([failing()]));
    const other = deriveGitHub(
      ctx({ sourceId: 'gh:github.com|koen|acme/api' }),
      seeded(),
      observe([failing()], { repo: 'api' }),
    );
    expect(one.entries[0]?.id).not.toBe(other.entries[0]?.id);
    expect(one.entries[0]?.entity.key).toBe('gh:acme/app#412');
    expect(other.entries[0]?.entity.key).toBe('gh:acme/api#412');
  });

  it('counts mine by the login that reads the repository', () => {
    const theirsByLogin = deriveGitHub(
      ctx(),
      seeded(),
      observe([failing()], { login: 'someone-else' }),
    );
    expect(theirsByLogin.entries).toEqual([]);
  });

  it('fetches findings only for reviews the baseline has not seen, and reports one per review', () => {
    const base = seeded([pr({ claudeKey: 'r1' })]);
    expect(prsNeedingFindings(base, observe([pr({ claudeKey: 'r1' })]))).toEqual([]);
    expect(prsNeedingFindings(base, observe([pr({ claudeKey: 'r2' })]))).toEqual([
      { number: 412, since: null },
    ]);
    const result = deriveGitHub(
      ctx(),
      base,
      observe([pr({ claudeKey: 'r2' })], {
        findings: [
          {
            number: 412,
            key: 'r2',
            at: '2026-10-27T09:20:00Z',
            items: [
              { severity: 'suggestion', title: 'Name the flag' },
              { severity: 'critical', title: 'SQL injection' },
              { severity: 'praise', title: 'Nice tests' },
              { severity: 'suggestion', title: 'Extract helper' },
            ],
          },
        ],
      }),
    );
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ category: 'pr.findings', needsYou: true });
    expect(result.entries[0]?.detail?.split('\n')).toEqual([
      'critical: SQL injection',
      'suggestion: Name the flag',
      'suggestion: Extract helper',
    ]);
    expect(prsNeedingFindings(result.baseline, observe([pr({ claudeKey: 'r2' })]))).toEqual([]);
  });

  it('caps the findings fetch per poll', () => {
    const prs = [1, 2, 3, 4, 5].map((number) => pr({ number, claudeKey: null }));
    const base = seeded(prs);
    const later = prs.map((p) => ({ ...p, claudeKey: `k${p.number}` }));
    expect(prsNeedingFindings(base, observe(later))).toHaveLength(3);
  });

  it('stays quiet about an old PR it sees for the first time', () => {
    const old = failing();
    expect(deriveGitHub(ctx(), { prs: {} }, observe([old])).entries).toEqual([]);
    const fresh = { ...failing(), number: 500, createdAt: '2026-10-27T09:00:00.000Z' };
    expect(deriveGitHub(ctx(), { prs: {} }, observe([fresh])).entries).toHaveLength(1);
  });
});

describe('deriveGitHub: changes pushed after my request', () => {
  const theirs = (overrides: Partial<PrFacts> = {}) =>
    pr({ author: 'ann', changeRequest: '501', ...overrides });
  const pushed = (overrides: Partial<PrFacts> = {}) =>
    theirs({
      changesPushed: {
        commits: 2,
        latestMessage: 'Cover the empty cart',
        at: '2026-10-27T09:00:00Z',
      },
      ...overrides,
    });

  it('adds one entry per request, however many pushes follow', () => {
    const first = deriveGitHub(ctx(), seeded([theirs()]), observe([pushed()]));
    expect(first.entries).toHaveLength(1);
    expect(first.entries[0]).toMatchObject({
      id: `${SOURCE}|#412:changes-pushed:501`,
      category: 'pr.changes-pushed',
      needsYou: true,
      summary: 'ann pushed 2 commits to #412 Faster login after you requested changes',
      detail: 'Cover the empty cart',
      action: { kind: 'review-pr', owner: 'acme', repo: 'app', number: 412 },
    });
    const again = deriveGitHub(
      ctx(),
      first.baseline,
      observe([
        pushed({ headSha: 'bbb', changesPushed: { commits: 3, latestMessage: '', at: null } }),
      ]),
    );
    expect(again.entries).toEqual([]);
  });

  it('keeps the entry while a newer push waits for its check', () => {
    const first = deriveGitHub(ctx(), seeded([theirs()]), observe([pushed()]));
    const waiting = deriveGitHub(ctx(), first.baseline, observe([theirs({ headSha: 'bbb' })]));
    expect(waiting.resolutions).toEqual([]);
    const back = deriveGitHub(ctx(), waiting.baseline, observe([pushed({ headSha: 'bbb' })]));
    expect(back.entries).toEqual([]);
  });

  it('resolves it once I review again, and reports the next request on its own', () => {
    const first = deriveGitHub(ctx(), seeded([theirs()]), observe([pushed()]));
    const reviewed = deriveGitHub(
      ctx(),
      first.baseline,
      observe([theirs({ changeRequest: null })]),
    );
    expect(reviewed.resolutions).toContainEqual(
      expect.objectContaining({ categories: ['pr.changes-pushed'] }),
    );
    const next = deriveGitHub(
      ctx(),
      reviewed.baseline,
      observe([pushed({ changeRequest: '502' })]),
    );
    expect(next.entries[0]?.id).toBe(`${SOURCE}|#412:changes-pushed:502`);
  });

  it('says force-pushed when the branch was rewritten', () => {
    const forced = deriveGitHub(
      ctx(),
      seeded([theirs()]),
      observe([pushed({ changesPushed: { commits: null, latestMessage: '', at: null } })]),
    );
    expect(forced.entries[0]?.summary).toBe(
      'ann force-pushed changes to #412 Faster login after you requested changes',
    );
    expect(forced.entries[0]?.detail).toBeNull();
  });

  it('stays quiet on the seed and for requests a baseline from before this rule already had', () => {
    expect(
      deriveGitHub(seedContext({ sourceId: SOURCE }), null, observe([pushed()])).entries,
    ).toEqual([]);
    const old = seeded([theirs()]);
    delete old.prs['412']!.changesPushed;
    const upgraded = deriveGitHub(ctx(), old, observe([pushed()]));
    expect(upgraded.entries).toEqual([]);
    expect(upgraded.baseline.prs['412']?.changesPushed).toBe('501');
  });

  it('adds nothing from a REST read, which cannot see reviews', () => {
    const rest = deriveGitHub(ctx(), seeded([theirs()]), observe([pushed()], { path: 'rest' }));
    expect(rest.entries).toEqual([]);
  });

  it('resolves it when the PR is merged', () => {
    const first = deriveGitHub(ctx(), seeded([theirs()]), observe([pushed()]));
    const gone = deriveGitHub(ctx(), first.baseline, observe([]));
    const merged = deriveGitHub(
      ctx(),
      gone.baseline,
      observe([], {
        verified: [
          {
            number: 412,
            title: 'Faster login',
            url: 'https://github.com/acme/app/pull/412',
            author: 'ann',
            state: 'merged',
            mergedAt: '2026-10-27T09:45:00Z',
            mergedBy: 'ann',
            closedAt: '2026-10-27T09:45:00Z',
          },
        ],
      }),
    );
    expect(merged.entries.map((e) => e.category)).toEqual(['pr.merged-other']);
    expect(merged.resolutions).toContainEqual(
      expect.objectContaining({
        categories: expect.arrayContaining(['pr.changes-pushed']),
        resolvedBy: 'merged',
      }),
    );
  });
});
