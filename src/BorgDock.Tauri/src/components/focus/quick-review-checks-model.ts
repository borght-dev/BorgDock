import type { ActionsJob } from '@/services/github/actions';
import { isActionsJob } from '@/services/github/check-runs';
import type { CheckRun } from '@/types';
import { formatDuration } from '@/utils/relative-time';

/**
 * Quick Review's Checks tab: the head commit's checks grouped by workflow,
 * every job a bar on one clock from the first job to now (or to the last
 * finish). Pure.
 */
export type JobState = 'failed' | 'running' | 'queued' | 'passed' | 'skipped';

/** A fraction of the axis, 0 at its start and 1 at its end. */
export interface Span {
  from: number;
  to: number;
}

export interface JobRow {
  /** The check run id; for an Actions job, its job id. */
  id: number;
  name: string;
  state: JobState;
  url: string | null;
  required: boolean;
  /** Queued, waiting for a runner. */
  waiting: Span | null;
  running: Span | null;
  /** How long it ran, or for a queued job how long it has waited. */
  duration: string;
  /** A running job's step, when the jobs read has it. */
  step: { number: number; total: number; name: string } | null;
  /** How long a running job waited for a runner, when that was a minute or more. */
  waited: string | null;
}

export interface WorkflowRow {
  key: string;
  name: string;
  state: Exclude<JobState, 'skipped'>;
  jobs: JobRow[];
  counts: Record<JobState, number>;
  span: Span | null;
  duration: string;
}

export interface ChecksTimeline {
  counts: Record<JobState, number>;
  /** Something is still queued or running. */
  live: boolean;
  /** When the first job was queued or started. */
  firstAt: string | null;
  /** When the last job finished; null while live. */
  lastAt: string | null;
  /** Gridlines, every `every` of the axis, and their labels. */
  ticks: { at: number; label: string }[];
  every: number | null;
  /** The axis's right end: `now`, or how long everything took. */
  endLabel: string;
  workflows: WorkflowRow[];
  skipped: { workflow: string; names: string[] }[];
  /** Required checks that nothing on the commit reports. */
  expected: string[];
}

const QUEUED = new Set(['queued', 'waiting', 'pending', 'requested']);
const FAILED = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);
const SKIPPED = new Set(['cancelled', 'skipped', 'neutral', 'stale']);
const RANK: Record<JobState, number> = { failed: 0, running: 1, queued: 2, passed: 3, skipped: 4 };
const MINUTE = 60_000;
const TICK_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 240];
const MAX_TICKS = 4;
/** Ticks stop short of the axis's end, where `now` or the total is written. */
const TICK_CLEARANCE = 0.8;

function emptyCounts(): Record<JobState, number> {
  return { failed: 0, running: 0, queued: 0, passed: 0, skipped: 0 };
}

export function jobStateOf(run: CheckRun, job?: ActionsJob): JobState {
  const status = job?.status ?? run.status;
  if (QUEUED.has(status)) return 'queued';
  if (status === 'in_progress') return 'running';
  const conclusion = job?.conclusion ?? run.conclusion;
  if (conclusion === 'success') return 'passed';
  if (conclusion && FAILED.has(conclusion)) return 'failed';
  if (conclusion && SKIPPED.has(conclusion)) return 'skipped';
  return 'running';
}

function workflowOf(run: CheckRun): string {
  if (run.workflowName) return run.workflowName;
  if (isActionsJob(run)) return 'Other workflows';
  return run.id < 0 ? 'Commit statuses' : 'Other checks';
}

function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : null;
}

function iso(at: number): string {
  return new Date(at).toISOString();
}

function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

interface Timed {
  run: CheckRun;
  state: JobState;
  queuedAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  job: ActionsJob | undefined;
}

function timed(run: CheckRun, job: ActionsJob | undefined): Timed {
  const state = jobStateOf(run, job);
  const started = ms(job?.startedAt ?? run.startedAt);
  const created = ms(job?.createdAt);
  return {
    run,
    state,
    // A queued check run's start is when it was queued.
    queuedAt: created ?? (state === 'queued' ? started : null),
    startedAt: state === 'queued' ? null : started,
    endedAt:
      state === 'running' || state === 'queued' ? null : ms(job?.completedAt ?? run.completedAt),
    job,
  };
}

function currentStep(job: ActionsJob | undefined): JobRow['step'] {
  const steps = [...(job?.steps ?? [])].sort((a, b) => a.number - b.number);
  const current =
    steps.find((step) => step.status === 'in_progress') ??
    steps.find((step) => step.status !== 'completed');
  if (!current) return null;
  return { number: steps.indexOf(current) + 1, total: steps.length, name: current.name };
}

/**
 * The PR file a log names: test runners print paths from their own root
 * (`e2e/cart.spec.ts` for `web/e2e/cart.spec.ts`), so a unique suffix match counts.
 */
export function prFileFor(path: string, files: readonly string[]): string | null {
  const wanted = path.replace(/\\/g, '/').replace(/^\.?\//, '');
  if (files.includes(wanted)) return wanted;
  const matches = files.filter((file) => file.endsWith(`/${wanted}`));
  return matches.length === 1 ? matches[0]! : null;
}

export function buildChecksTimeline(
  runs: readonly CheckRun[],
  jobs: ReadonlyMap<number, ActionsJob>,
  required: readonly string[],
  now: number,
): ChecksTimeline {
  const all = runs.map((run) => timed(run, jobs.get(run.id)));
  const counts = emptyCounts();
  for (const item of all) counts[item.state]++;
  const live = counts.running + counts.queued > 0;
  const shown = all.filter((item) => item.state !== 'skipped');

  const starts = shown.flatMap((item) => [item.queuedAt, item.startedAt]).filter((t) => t !== null);
  const ends = shown.map((item) => item.endedAt).filter((t) => t !== null);
  const origin = starts.length ? Math.min(...starts) : null;
  const lastEnd = ends.length ? Math.max(...ends) : null;
  const end = live ? now : lastEnd;
  const length = origin !== null && end !== null ? Math.max(end - origin, 1) : null;
  const at = (t: number) =>
    origin === null || length === null ? 0 : Math.min(1, Math.max(0, (t - origin) / length));
  const span = (from: number | null, to: number | null): Span | null =>
    from === null ? null : { from: at(from), to: at(to ?? now) };

  const requiredNames = new Set(required.map((name) => name.toLowerCase()));
  const rowOf = (item: Timed): JobRow => {
    const { run, state, queuedAt, startedAt, endedAt, job } = item;
    const waitedMs = queuedAt !== null && startedAt !== null ? startedAt - queuedAt : 0;
    return {
      id: run.id,
      name: run.name,
      state,
      url: job?.htmlUrl ?? (run.htmlUrl || null),
      required: requiredNames.has(run.name.toLowerCase()),
      waiting:
        queuedAt !== null && (startedAt === null || waitedMs >= MINUTE / 6)
          ? span(queuedAt, startedAt)
          : null,
      running: span(startedAt, endedAt),
      duration:
        state === 'queued'
          ? formatDuration(queuedAt !== null ? iso(queuedAt) : null, iso(now))
          : formatDuration(startedAt !== null ? iso(startedAt) : null, iso(endedAt ?? now)),
      step: state === 'running' ? currentStep(job) : null,
      waited:
        state === 'running' && waitedMs >= MINUTE
          ? formatDuration(iso(queuedAt!), iso(startedAt!))
          : null,
    };
  };

  const groups = new Map<string, Timed[]>();
  for (const item of shown) {
    const key = workflowOf(item.run);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const firstOf = (items: Timed[]) =>
    Math.min(...items.map((item) => item.queuedAt ?? item.startedAt ?? Number.MAX_SAFE_INTEGER));
  const workflows: WorkflowRow[] = [...groups].map(([name, items]) => {
    const sorted = [...items].sort(
      (a, b) => firstOf([a]) - firstOf([b]) || a.run.name.localeCompare(b.run.name),
    );
    const groupCounts = emptyCounts();
    for (const item of items) groupCounts[item.state]++;
    const state = (['failed', 'running', 'queued', 'passed'] as const).find(
      (s) => groupCounts[s] > 0,
    )!;
    const first = firstOf(items);
    const groupLive = groupCounts.running + groupCounts.queued > 0;
    const last = groupLive
      ? now
      : Math.max(...items.map((item) => item.endedAt ?? item.startedAt ?? first));
    const hasStart = first !== Number.MAX_SAFE_INTEGER;
    return {
      key: name,
      name,
      state,
      jobs: sorted.map(rowOf),
      counts: groupCounts,
      span: hasStart ? span(first, last) : null,
      duration: hasStart ? formatDuration(iso(first), iso(last)) : '',
    };
  });
  workflows.sort(
    (a, b) =>
      RANK[a.state] - RANK[b.state] ||
      (a.span?.from ?? 1) - (b.span?.from ?? 1) ||
      a.name.localeCompare(b.name),
  );

  const skippedGroups = new Map<string, string[]>();
  for (const item of all) {
    if (item.state !== 'skipped') continue;
    const key = workflowOf(item.run);
    skippedGroups.set(key, [...(skippedGroups.get(key) ?? []), item.run.name]);
  }

  const reported = new Set(runs.map((run) => run.name.toLowerCase()));
  const expected = required.filter(
    (name, index) =>
      !reported.has(name.toLowerCase()) &&
      required.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === index,
  );

  const ticks: ChecksTimeline['ticks'] = [];
  let every: number | null = null;
  if (length !== null) {
    const minutes = TICK_MINUTES.find((step) => length / (step * MINUTE) <= MAX_TICKS) ?? 480;
    every = (minutes * MINUTE) / length;
    // The last tick keeps clear of the end label.
    for (let k = 1; k * every < TICK_CLEARANCE; k++) {
      ticks.push({ at: k * every, label: minutesLabel(k * minutes) });
    }
  }

  return {
    counts,
    live,
    firstAt: origin !== null ? iso(origin) : null,
    lastAt: !live && lastEnd !== null ? iso(lastEnd) : null,
    ticks,
    every,
    endLabel: live
      ? 'now'
      : length !== null
        ? minutesLabel(Math.max(1, Math.round(length / MINUTE)))
        : '',
    workflows,
    skipped: [...skippedGroups].map(([workflow, names]) => ({ workflow, names })),
    expected,
  };
}
