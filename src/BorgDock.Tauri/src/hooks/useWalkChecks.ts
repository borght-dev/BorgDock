import { useEffect, useState } from 'react';
import { type ActionsJob, getRunJobs } from '@/services/github/actions';
import { workflowRunIdOf } from '@/services/github/check-runs';
import { getCheckSummaryForRef } from '@/services/github/checks';
import { getClientForRepo } from '@/services/github/singleton';
import type { CheckRun, PullRequestWithChecks } from '@/types';
import { parseError } from '@/utils/parse-error';

/** While a job runs, its steps are read again this often. */
const LIVE_REFRESH_MS = 20_000;

interface Loaded {
  ref: string;
  runs: CheckRun[];
  jobs: Map<number, ActionsJob>;
  error: string | null;
}

/**
 * Every check on a PR's head commit, for Quick Review's Checks tab, plus the
 * steps of jobs that are still running (one jobs read per running workflow
 * run). Read when the tab opens and whenever the poll's counts move; while
 * something runs, again every 20 s, with a clock that ticks each second.
 */
export function useWalkChecks(pr: PullRequestWithChecks) {
  const { repoOwner, repoName, headSha, headRef } = pr.pullRequest;
  const client = getClientForRepo(repoOwner, repoName);
  const ref = headSha || headRef;
  const pollSignal = [
    pr.failedCheckNames.length,
    pr.pendingCheckNames.length,
    pr.passedCount,
    pr.skippedCount,
  ].join(':');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const current = loaded?.ref === ref ? loaded : null;
  const live = current?.runs.some((run) => run.status !== 'completed') ?? false;

  useEffect(() => {
    if (!client || !ref) return;
    void pollSignal;
    void revision;
    let cancelled = false;
    async function load() {
      try {
        const runs = await getCheckSummaryForRef(client!, repoOwner, repoName, ref);
        const runIds = [
          ...new Set(
            runs
              .filter((run) => run.status !== 'completed')
              .map(workflowRunIdOf)
              .filter((id) => id !== null),
          ),
        ];
        const jobs = (
          await Promise.all(
            runIds.map((id) => getRunJobs(client!, repoOwner, repoName, id).catch(() => [])),
          )
        ).flat();
        if (cancelled) return;
        setLoaded({ ref, runs, jobs: new Map(jobs.map((job) => [job.id, job])), error: null });
        setNow(Date.now());
      } catch (error) {
        if (cancelled) return;
        setLoaded((previous) => ({
          ref,
          runs: previous?.ref === ref ? previous.runs : [],
          jobs: previous?.ref === ref ? previous.jobs : new Map(),
          error: parseError(error).message,
        }));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [client, repoOwner, repoName, ref, pollSignal, revision]);

  useEffect(() => {
    if (!live) return;
    const refresh = setInterval(() => setRevision((n) => n + 1), LIVE_REFRESH_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(refresh);
      clearInterval(clock);
    };
  }, [live]);

  return {
    runs: current?.runs ?? [],
    jobs: current?.jobs ?? new Map<number, ActionsJob>(),
    loading: !!client && !!ref && !current,
    error: client
      ? (current?.error ?? null)
      : 'No GitHub account is connected for this repository.',
    now,
    reload: () => setRevision((n) => n + 1),
  };
}
