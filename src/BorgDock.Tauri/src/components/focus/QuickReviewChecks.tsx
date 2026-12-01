import { openUrl } from '@tauri-apps/plugin-opener';
import {
  ChevronRight,
  CircleCheck,
  CircleMinus,
  CircleX,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { FailureActions, FailureDetail } from '@/components/pr/ChecksHoverCard';
import { checksCardData, type FailingCheck } from '@/components/pr/checks-card-data';
import { IconButton, ProgressButton } from '@/components/shared/primitives';
import { usePrCiFailures } from '@/hooks/usePrCiFailures';
import { useProgressAction } from '@/hooks/useProgressAction';
import type { useReviewReadiness } from '@/hooks/useReviewReadiness';
import { useRunFit } from '@/hooks/useRunFit';
import { useWalkChecks } from '@/hooks/useWalkChecks';
import { jobIndexOf } from '@/services/ci-failures/lens';
import { ciFailureSettings } from '@/services/ci-failures/settings';
import type { CiGroupSummary } from '@/services/ci-failures/types';
import { rerunJob } from '@/services/github/actions';
import { getClientForRepo } from '@/services/github/singleton';
import { useCiFailuresStore } from '@/stores/ci-failures-store';
import { useSettingsStore } from '@/stores/settings-store';
import type { PullRequestWithChecks } from '@/types';
import { formatAgo } from '@/utils/relative-time';
import { QuickReviewE2e } from './QuickReviewE2e';
import {
  buildChecksTimeline,
  type ChecksTimeline,
  type JobRow,
  type JobState,
  prFileFor,
  type Span,
  type WorkflowRow,
} from './quick-review-checks-model';
import './quick-review-checks.css';

const ICON = { size: 14, strokeWidth: 2, 'aria-hidden': true } as const;

function StateIcon({ state }: { state: JobState }) {
  if (state === 'running') return <span className="qr-ci-spin" role="img" aria-label="Running" />;
  if (state === 'failed') return <CircleX {...ICON} className="qr-ci-state" data-state={state} />;
  if (state === 'queued') return <Clock {...ICON} className="qr-ci-state" data-state={state} />;
  if (state === 'skipped')
    return <CircleMinus {...ICON} className="qr-ci-state" data-state={state} />;
  return <CircleCheck {...ICON} className="qr-ci-state" data-state={state} />;
}

function open(url: string | null | undefined) {
  if (url && /^https?:\/\//i.test(url)) void openUrl(url).catch(() => undefined);
}

function Track({ spans, live }: { spans: { span: Span | null; kind: string }[]; live: boolean }) {
  return (
    <span className="qr-ci-track" data-live={live || undefined} aria-hidden="true">
      {spans.map(({ span, kind }) =>
        span ? (
          <i
            key={kind}
            data-bar={kind}
            style={{ left: `${span.from * 100}%`, width: `${(span.to - span.from) * 100}%` }}
          />
        ) : null,
      )}
    </span>
  );
}

function headline({ counts }: ChecksTimeline): string {
  const pending = counts.running + counts.queued;
  if (counts.failed > 0)
    return `${counts.failed} failing${pending ? `, ${pending} still running` : ''}`;
  if (pending > 0) return `${pending} still running, ${counts.passed} passed`;
  if (counts.passed > 0) return `All ${counts.passed} checks passed`;
  return 'No checks on this commit';
}

function RerunJob({ pr, job }: { pr: PullRequestWithChecks; job: JobRow }) {
  const { repoOwner, repoName } = pr.pullRequest;
  const rerun = useProgressAction(async () => {
    const client = getClientForRepo(repoOwner, repoName);
    if (!client) throw new Error('No GitHub account is connected for this repository.');
    await rerunJob(client, repoOwner, repoName, job.id);
  }, `Failed to rerun ${job.name}`);
  return (
    <ProgressButton
      variant="secondary"
      size="sm"
      leading={<RotateCcw size={11} strokeWidth={2.25} aria-hidden />}
      state={rerun.state}
      onTrigger={() => void rerun.trigger()}
      label="Rerun job"
      busyLabel="Rerunning"
      doneLabel="Rerun started"
    />
  );
}

interface JobProps {
  pr: PullRequestWithChecks;
  job: JobRow;
  live: boolean;
  failing: FailingCheck | undefined;
  shared: readonly CiGroupSummary[];
  files: readonly string[];
  onOpenFile?: (path: string) => void;
}

function Job({ pr, job, live, failing, shared, files, onOpenFile }: JobProps) {
  const openable = onOpenFile && failing?.first?.path ? prFileFor(failing.first.path, files) : null;
  return (
    <li className="qr-ci-job" data-state={job.state}>
      <div className="qr-ci-row">
        <span />
        <StateIcon state={job.state} />
        <span className="qr-ci-name">
          <span title={job.name}>{job.name}</span>
          {job.required && <b className="qr-ci-req">Required</b>}
        </span>
        <Track
          live={live}
          spans={[
            { span: job.waiting, kind: 'waiting' },
            { span: job.running, kind: job.state },
          ]}
        />
        <span className="qr-ci-dur" data-live={job.state === 'running' || undefined}>
          {job.state === 'queued' ? 'queued' : job.duration}
        </span>
      </div>
      {job.state === 'failed' && (
        <div className="qr-ci-detail">
          {failing && (
            <FailureDetail
              check={failing}
              shared={shared[0]}
              baseRef={pr.pullRequest.baseRef || 'the base branch'}
              onOpenFile={openable ? () => onOpenFile?.(openable) : undefined}
            />
          )}
          <div className="qr-ci-actions">
            {job.url && (
              <button type="button" className="qr-ci-link" onClick={() => open(job.url)}>
                <FileText size={12} strokeWidth={2} aria-hidden />
                Log
              </button>
            )}
            {job.id > 0 && job.url?.includes('/actions/runs/') && <RerunJob pr={pr} job={job} />}
          </div>
        </div>
      )}
      {job.state === 'running' && (job.step || job.waited) && (
        <div className="qr-ci-detail">
          <p className="qr-ci-step">
            {job.step && (
              <>
                Step {job.step.number} of {job.step.total} <b>{job.step.name}</b>
              </>
            )}
            {job.step && job.waited && ', '}
            {job.waited && `started after ${job.waited} waiting for a runner`}
          </p>
          {job.step && (
            <span className="qr-ci-steps" aria-hidden="true">
              {Array.from({ length: job.step.total }, (_, i) => (
                <i
                  // biome-ignore lint/suspicious/noArrayIndexKey: one tick per step, in order
                  key={i}
                  data-step={
                    i + 1 < job.step!.number ? 'done' : i + 1 === job.step!.number ? 'now' : 'todo'
                  }
                />
              ))}
            </span>
          )}
        </div>
      )}
      {job.state === 'queued' && job.duration && (
        <div className="qr-ci-detail">
          <p className="qr-ci-step">Waiting for a runner for {job.duration}</p>
        </div>
      )}
    </li>
  );
}

function Workflow({
  workflow,
  open: isOpen,
  onToggle,
  live,
  children,
}: {
  workflow: WorkflowRow;
  open: boolean;
  onToggle: () => void;
  live: boolean;
  children: React.ReactNode;
}) {
  const { counts } = workflow;
  const summary = [
    counts.failed && `${counts.failed} failing`,
    counts.running && `${counts.running} running`,
    counts.queued && `${counts.queued} queued`,
    counts.passed && `${counts.passed} passed`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li className="qr-ci-workflow">
      <button
        type="button"
        className="qr-ci-row qr-ci-wf"
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        <ChevronRight size={14} strokeWidth={2} aria-hidden className="qr-ci-chev" />
        <StateIcon state={workflow.state} />
        <span className="qr-ci-name">
          <b title={workflow.name}>{workflow.name}</b>
          <span>{summary}</span>
        </span>
        <Track live={live} spans={[{ span: workflow.span, kind: `span-${workflow.state}` }]} />
        <span className="qr-ci-dur" data-live={workflow.state === 'running' || undefined}>
          {workflow.duration}
        </span>
      </button>
      {isOpen && <ul className="qr-ci-jobs">{children}</ul>}
    </li>
  );
}

const PASSING = new Set(['success', 'passed', 'skipped', 'neutral']);
const RUNNING = new Set(['running', 'queued', 'pending', 'in_progress', 'expected']);
const NOT_REPORTED = new Set(['missing', 'unverified']);

/** What keeps a required check from letting the merge through; null when nothing does. */
function problemText(state: string): string | null {
  if (PASSING.has(state)) return null;
  if (RUNNING.has(state)) return 'is still running';
  if (NOT_REPORTED.has(state)) return "hasn't reported on this commit";
  return 'failed';
}

/** What the branch protection asks for, against what reported on this commit. */
function MergeGate({
  readiness,
  timeline,
}: {
  readiness: ReturnType<typeof useReviewReadiness>;
  /** Null until the commit's checks are read: the readiness read speaks alone. */
  timeline: ChecksTimeline | null;
}) {
  const { result, loading } = readiness;
  if (loading)
    return (
      <p className="qr-muted" role="status">
        Checking required status checks…
      </p>
    );
  if (!result?.complete)
    return (
      <p className="qr-check-unknown" title={result?.warnings.join(' · ')}>
        Required check coverage unverified.
      </p>
    );
  if (!result.checks.length) return <p className="qr-muted">No required status checks.</p>;
  // The commit's checks are newer than the readiness read once they are in.
  const live = new Map(
    (timeline?.workflows ?? [])
      .flatMap((w) => w.jobs)
      .map((job) => [job.name.toLowerCase(), job.state as string]),
  );
  for (const name of timeline?.expected ?? []) live.set(name.toLowerCase(), 'missing');
  const problems = result.checks.flatMap((check) => {
    const text = problemText(live.get(check.name.toLowerCase()) ?? check.state);
    return text ? [{ name: check.name, text }] : [];
  });
  if (!problems.length)
    return (
      <p className="qr-ci-gate" data-ok="">
        <CircleCheck {...ICON} />
        {result.checks.length === 1
          ? 'The required check passed.'
          : `All ${result.checks.length} required checks passed.`}
      </p>
    );
  const others = result.checks.length - problems.length;
  return (
    <div className="qr-ci-gate" role="note">
      <Lock {...ICON} />
      <div>
        <b>Merge blocked</b>
        <p>
          {problems.map((problem, index) => (
            <span key={problem.name}>
              {index > 0 && (index === problems.length - 1 ? ' and ' : ', ')}
              <b>{problem.name}</b> {problem.text}
            </span>
          ))}
          .
          {others > 0 &&
            ` The other ${others === 1 ? 'required check' : `${others} required checks`} passed.`}
        </p>
      </div>
    </div>
  );
}

/**
 * The Checks tab of the walk's context panel: every check on the head
 * commit by workflow, each job a bar on one clock, failing jobs with why,
 * running jobs with their step, and what the merge waits for.
 */
export function QuickReviewChecks({
  pr,
  readiness,
  files = [],
  onOpenFile,
}: {
  pr: PullRequestWithChecks;
  readiness: ReturnType<typeof useReviewReadiness>;
  /** The PR's files, to open one a failure names. */
  files?: readonly string[];
  onOpenFile?: (path: string) => void;
}) {
  const p = pr.pullRequest;
  const checks = useWalkChecks(pr);
  const failures = usePrCiFailures(p.repoOwner, p.repoName, p.number);
  const collecting = useSettingsStore((s) => ciFailureSettings(s.settings).enabled);
  const groups = useCiFailuresStore((s) => s.groups);
  const fit = useRunFit(pr);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const card = checksCardData(pr, failures.data, collecting);
  const sharedIndex = jobIndexOf(groups);
  const required = readiness.result?.checks.map((check) => check.name) ?? [];
  const timeline = buildChecksTimeline(checks.runs, checks.jobs, required, checks.now);
  const failingOf = (job: JobRow) =>
    card.failing.find((check) =>
      check.jobId > 0 ? check.jobId === job.id : check.name === job.name,
    );
  const toggle = (key: string) => {
    const next = new Set(toggled);
    if (!next.delete(key)) next.add(key);
    setToggled(next);
  };
  const isOpen = (key: string, byDefault: boolean) => byDefault !== toggled.has(key);
  const { counts } = timeline;
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const outside = fit.kind === 'ready' && fit.bypass;
  const skippedCount = timeline.skipped.reduce((sum, group) => sum + group.names.length, 0);
  const sha = p.headSha?.slice(0, 7);

  return (
    <section className="qr-ci" aria-label="Checks">
      <div className="qr-ci-summary">
        <div className="qr-ci-head">
          <StateIcon
            state={
              counts.failed
                ? 'failed'
                : counts.running + counts.queued
                  ? 'running'
                  : counts.passed
                    ? 'passed'
                    : 'skipped'
            }
          />
          <h3>{checks.loading ? 'Reading checks…' : headline(timeline)}</h3>
          <span className="qr-ci-head__actions">
            {counts.failed > 0 && <FailureActions pr={pr} />}
            <IconButton
              icon={<ExternalLink size={14} strokeWidth={2} aria-hidden />}
              tooltip="Open checks on GitHub"
              aria-label="Open checks on GitHub"
              onClick={() => open(`${p.htmlUrl}/checks`)}
            />
          </span>
        </div>
        <p className="qr-ci-meta">
          {sha && (
            <span>
              on <code>{sha}</code>
            </span>
          )}
          {timeline.live && timeline.firstAt && <span>started {formatAgo(timeline.firstAt)}</span>}
          {timeline.lastAt && <span>finished {formatAgo(timeline.lastAt)}</span>}
          {total > 0 && <span>{total} checks</span>}
        </p>
        {outside && <p className="qr-ci-meta">Failing, but not this PR's doing.</p>}
        {total > 0 && (
          <>
            <div className="qr-ci-bar" aria-hidden="true">
              {(
                [
                  ['failed', counts.failed],
                  ['running', counts.running + counts.queued],
                  ['passed', counts.passed],
                  ['skipped', counts.skipped],
                ] as const
              ).map(([state, n]) =>
                n > 0 ? <i key={state} data-seg={state} style={{ flex: n }} /> : null,
              )}
            </div>
            <p className="qr-ci-legend">
              {counts.failed > 0 && <span data-seg="failed">{counts.failed} failing</span>}
              {counts.running > 0 && <span data-seg="running">{counts.running} running</span>}
              {counts.queued > 0 && <span data-seg="running">{counts.queued} queued</span>}
              {counts.passed > 0 && <span data-seg="passed">{counts.passed} passed</span>}
              {counts.skipped > 0 && <span data-seg="skipped">{counts.skipped} skipped</span>}
            </p>
          </>
        )}
      </div>

      <MergeGate readiness={readiness} timeline={checks.loading ? null : timeline} />
      <QuickReviewE2e pr={pr} />
      {checks.error && (
        <p className="qr-warning" role="alert">
          Could not read the checks: {checks.error}
        </p>
      )}

      {(timeline.workflows.length > 0 || timeline.expected.length > 0 || skippedCount > 0) && (
        <div
          className="qr-ci-runs"
          data-live={timeline.live || undefined}
          style={
            timeline.every
              ? ({ '--qr-ci-tick': `${timeline.every * 100}%` } as CSSProperties)
              : undefined
          }
        >
          <div className="qr-ci-row qr-ci-axis" aria-hidden="true">
            <span className="qr-ci-axis__label">Workflows</span>
            <span className="qr-ci-scale">
              {timeline.ticks.map((tick) => (
                <span key={tick.label} style={{ left: `${tick.at * 100}%` }}>
                  {tick.label}
                </span>
              ))}
              <span data-end={timeline.live ? 'now' : 'done'}>{timeline.endLabel}</span>
            </span>
            <span className="qr-ci-dur">time</span>
          </div>
          <ul className="qr-ci-workflows">
            {timeline.workflows.map((workflow) => (
              <Workflow
                key={workflow.key}
                workflow={workflow}
                live={timeline.live}
                open={isOpen(workflow.key, workflow.state !== 'passed')}
                onToggle={() => toggle(workflow.key)}
              >
                {workflow.jobs.map((job) => (
                  <Job
                    key={job.id}
                    pr={pr}
                    job={job}
                    live={timeline.live}
                    failing={job.state === 'failed' ? failingOf(job) : undefined}
                    shared={sharedIndex.get(job.id) ?? []}
                    files={files}
                    onOpenFile={onOpenFile}
                  />
                ))}
              </Workflow>
            ))}
            {timeline.expected.map((name) => (
              <li key={`expected:${name}`} className="qr-ci-workflow">
                <div className="qr-ci-row qr-ci-wf" data-static="">
                  <span />
                  <StateIcon state="queued" />
                  <span className="qr-ci-name">
                    <b>{name}</b>
                    <b className="qr-ci-req">Required</b>
                    <span>expected, not reported</span>
                  </span>
                  <span className="qr-ci-track" />
                  <span className="qr-ci-dur">–</span>
                </div>
              </li>
            ))}
            {skippedCount > 0 && (
              <li className="qr-ci-workflow">
                <button
                  type="button"
                  className="qr-ci-row qr-ci-wf"
                  aria-expanded={isOpen('skipped', false)}
                  onClick={() => toggle('skipped')}
                >
                  <ChevronRight size={14} strokeWidth={2} aria-hidden className="qr-ci-chev" />
                  <StateIcon state="skipped" />
                  <span className="qr-ci-name">
                    <b>{skippedCount} skipped</b>
                    <span>
                      in {timeline.skipped.length}{' '}
                      {timeline.skipped.length === 1 ? 'workflow' : 'workflows'}
                    </span>
                  </span>
                  <span className="qr-ci-track" />
                  <span className="qr-ci-dur" />
                </button>
                {isOpen('skipped', false) && (
                  <div className="qr-ci-skipped">
                    {timeline.skipped.map((group) => (
                      <div key={group.workflow}>
                        <b>{group.workflow}</b>
                        <ul>
                          {group.names.map((name, index) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: a matrix can repeat a job name
                            <li key={`${name}:${index}`}>{name}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
