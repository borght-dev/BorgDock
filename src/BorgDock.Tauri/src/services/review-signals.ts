import { reviewFileCategory } from '@/services/quick-review';
import type { RepoReviewSignals } from '@/types/settings';
import { matchesAnyGlob } from '@/utils/glob';

/**
 * What a PR touches that deserves a second look, from its paths alone: the
 * chips in Quick Review's header. Rules, never an agent, so they show the
 * moment the files are in. Design: `design/risk-in-guide/mockups.html`.
 */
export type ReviewSignalKind =
  | 'database'
  | 'contract'
  | 'ci'
  | 'deploy'
  | 'no-tests'
  | 'tests'
  | 'tests-only'
  | 'docs-only';

export interface ReviewSignal {
  kind: ReviewSignalKind;
  /** `warn`: worth a second look. `ok`: something that keeps the risk down. */
  tone: 'warn' | 'ok';
  label: string;
  /** Why the chip shows, for its tooltip. */
  why: string;
}

/** Patterns a repository without its own (Settings → Repositories → Review signals) gets. */
export const DEFAULT_REVIEW_SIGNALS: Required<RepoReviewSignals> = {
  database: ['migrations', 'migration', '*.sql'],
  contracts: [
    'openapi*.yaml',
    'openapi*.yml',
    'openapi*.json',
    'swagger*.json',
    '*.proto',
    '*.graphql',
  ],
};

const CI = ['.github/workflows', '.gitlab-ci.yml', 'azure-pipelines*.yml', '.circleci'];
const DEPLOY = [
  'Dockerfile',
  '*.dockerfile',
  'docker-compose*.yml',
  'deploy',
  'helm',
  'charts',
  'k8s',
  '*.tf',
  '*.bicep',
];

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function named(paths: readonly string[]): string {
  const shown = paths.slice(0, 3).join(', ');
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

/**
 * The chips for a PR's changed `paths`, warnings first. A repository's own
 * patterns replace the defaults of that kind; an empty list turns it off.
 */
export function reviewSignals(
  paths: readonly string[],
  patterns: RepoReviewSignals = {},
): ReviewSignal[] {
  const database = patterns.database ?? DEFAULT_REVIEW_SIGNALS.database;
  const contracts = patterns.contracts ?? DEFAULT_REVIEW_SIGNALS.contracts;
  const matching = (globs: readonly string[]) =>
    paths.filter((path) => matchesAnyGlob(path, globs));
  const signals: ReviewSignal[] = [];

  const db = matching(database);
  if (db.length)
    signals.push({ kind: 'database', tone: 'warn', label: 'Database change', why: named(db) });
  const contract = matching(contracts);
  if (contract.length)
    signals.push({ kind: 'contract', tone: 'warn', label: 'API contract', why: named(contract) });
  const ci = matching(CI);
  if (ci.length) signals.push({ kind: 'ci', tone: 'warn', label: 'CI workflow', why: named(ci) });
  const deploy = matching(DEPLOY);
  if (deploy.length)
    signals.push({ kind: 'deploy', tone: 'warn', label: 'Deploy config', why: named(deploy) });

  // Schemas, contracts, workflows and deploy files are declarations nobody
  // unit-tests: they have their own chip and don't ask for tests.
  const flagged = new Set([...db, ...contract, ...ci, ...deploy]);
  const category = (path: string) => reviewFileCategory(path);
  const code = paths.filter((path) => category(path) === 'source' && !flagged.has(path));
  const tests = paths.filter((path) => category(path) === 'tests');
  const docs = paths.filter((path) => category(path) === 'docs');
  if (code.length && !tests.length)
    signals.push({
      kind: 'no-tests',
      tone: 'warn',
      label: 'No tests changed',
      why: `${plural(code.length, 'source file')} changed, no test file did`,
    });
  else if (code.length)
    signals.push({
      kind: 'tests',
      tone: 'ok',
      label: 'Tests changed',
      why: `${plural(tests.length, 'test file')} changed beside ${plural(code.length, 'source file')}`,
    });
  else if (!flagged.size && tests.length && !docs.length)
    signals.push({
      kind: 'tests-only',
      tone: 'ok',
      label: 'Tests only',
      why: 'Every changed file is a test, fixture or generated file',
    });
  else if (!flagged.size && docs.length && !tests.length)
    signals.push({
      kind: 'docs-only',
      tone: 'ok',
      label: 'Docs only',
      why: 'Every changed file is documentation or generated',
    });
  return signals;
}
