import { describe, expect, it } from 'vitest';
import type { ActionsJob } from '@/services/github/actions';
import type { CheckRun } from '@/types';
import { buildChecksTimeline, prFileFor } from '../quick-review-checks-model';

const T0 = Date.parse('2026-12-01T10:00:00Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const NOW = T0 + 18 * 60_000;

function run(
  id: number,
  name: string,
  workflowName: string | undefined,
  patch: Partial<CheckRun>,
): CheckRun {
  return {
    id,
    name,
    workflowName,
    status: 'completed',
    conclusion: 'success',
    htmlUrl:
      id > 0 ? `https://github.com/o/r/actions/runs/9/job/${id}` : 'https://status.example.com',
    checkSuiteId: 1,
    ...patch,
  };
}

const runs: CheckRun[] = [
  run(1, 'build test app', 'E2E', { startedAt: at(0.5), completedAt: at(3) }),
  run(2, 'e2e (2/4)', 'E2E', { conclusion: 'failure', startedAt: at(3), completedAt: at(15) }),
  run(3, 'e2e (3/4)', 'E2E', { status: 'in_progress', conclusion: undefined, startedAt: at(11) }),
  run(4, 'e2e (4/4)', 'E2E', { status: 'queued', conclusion: undefined, startedAt: at(16.8) }),
  run(5, 'build-api', 'Backend', { startedAt: at(0), completedAt: at(4.8) }),
  run(6, 'ios-build', 'Mobile', { conclusion: 'skipped', startedAt: at(0), completedAt: at(0) }),
  run(-7, 'vercel', undefined, { startedAt: at(1), completedAt: at(2) }),
];

const shard3: ActionsJob = {
  id: 3,
  runId: 9,
  runAttempt: 1,
  headSha: 'abc',
  headBranch: 'feat',
  name: 'e2e (3/4)',
  status: 'in_progress',
  conclusion: null,
  createdAt: at(3),
  startedAt: at(11),
  completedAt: null,
  htmlUrl: null,
  workflowName: 'E2E',
  runnerName: null,
  runnerGroup: null,
  labels: [],
  failedStep: null,
  steps: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => ({
    name: number === 6 ? 'Run Playwright' : `Step ${number}`,
    number,
    status: number < 6 ? 'completed' : number === 6 ? 'in_progress' : 'queued',
    conclusion: number < 6 ? 'success' : null,
  })),
};

describe('buildChecksTimeline', () => {
  const timeline = buildChecksTimeline(runs, new Map([[3, shard3]]), ['CI gate', 'build-api'], NOW);

  it('counts every check and knows something still runs', () => {
    expect(timeline.counts).toEqual({ failed: 1, running: 1, queued: 1, passed: 3, skipped: 1 });
    expect(timeline.live).toBe(true);
    expect(timeline.firstAt).toBe(at(0));
    expect(timeline.lastAt).toBeNull();
    expect(timeline.endLabel).toBe('now');
  });

  it('puts failing workflows first and the rest in the order they started', () => {
    expect(timeline.workflows.map((w) => [w.name, w.state])).toEqual([
      ['E2E', 'failed'],
      ['Backend', 'passed'],
      ['Commit statuses', 'passed'],
    ]);
    expect(timeline.workflows[0]!.jobs.map((job) => job.name)).toEqual([
      'build test app',
      'e2e (2/4)',
      'e2e (3/4)',
      'e2e (4/4)',
    ]);
  });

  it('draws a running job with the time it waited for a runner and its step', () => {
    const job = timeline.workflows[0]!.jobs[2]!;
    expect(job.waiting).toEqual({ from: 3 / 18, to: 11 / 18 });
    expect(job.running).toEqual({ from: 11 / 18, to: 1 });
    expect(job.step).toEqual({ number: 6, total: 9, name: 'Run Playwright' });
    expect(job.waited).toBe('8m 00s');
    expect(job.duration).toBe('7m 00s');
  });

  it('draws a queued job as waiting until now', () => {
    const job = timeline.workflows[0]!.jobs[3]!;
    expect(job.state).toBe('queued');
    expect(job.running).toBeNull();
    expect(job.waiting!.to).toBe(1);
    expect(job.duration).toBe('1m 12s');
  });

  it('marks required checks and names the ones nothing reported', () => {
    expect(timeline.workflows[1]!.jobs[0]!.required).toBe(true);
    expect(timeline.expected).toEqual(['CI gate']);
  });

  it('keeps skipped jobs out of the clock, by workflow', () => {
    expect(timeline.skipped).toEqual([{ workflow: 'Mobile', names: ['ios-build'] }]);
  });

  it('puts a gridline every five minutes of an 18-minute run, labels clear of now', () => {
    expect(timeline.every).toBeCloseTo(5 / 18);
    expect(timeline.ticks.map((tick) => tick.label)).toEqual(['5m', '10m']);
  });

  it('ends a finished run at its last job, labelled with how long it took', () => {
    const done = buildChecksTimeline(
      [runs[0]!, runs[1]!, runs[4]!],
      new Map(),
      [],
      T0 + 60 * 60_000,
    );
    expect(done.live).toBe(false);
    expect(done.lastAt).toBe(at(15));
    expect(done.endLabel).toBe('15m');
    expect(done.workflows[0]!.jobs[1]!.running).toEqual({ from: 3 / 15, to: 1 });
  });

  it('has no clock without checks', () => {
    const empty = buildChecksTimeline([], new Map(), ['CI gate'], NOW);
    expect(empty.workflows).toEqual([]);
    expect(empty.ticks).toEqual([]);
    expect(empty.expected).toEqual(['CI gate']);
  });
});

describe('prFileFor', () => {
  const files = ['web/e2e/cart.spec.ts', 'api/e2e/cart.spec.ts', 'web/src/order.ts'];

  it('matches a path exactly or by a unique suffix', () => {
    expect(prFileFor('web/src/order.ts', files)).toBe('web/src/order.ts');
    expect(prFileFor('./src/order.ts', files)).toBe('web/src/order.ts');
  });

  it('gives up on an ambiguous or unknown path', () => {
    expect(prFileFor('e2e/cart.spec.ts', files)).toBeNull();
    expect(prFileFor('src/missing.ts', files)).toBeNull();
  });
});
