import { useEffect, useState } from 'react';
import type { PlanFormat, PlanProblem } from '@/generated/commands';
import type { PlanLink } from '@/services/plans/links';
import { planProblem, readPlan } from '@/services/plans/read';

export type PlanReading =
  | { status: 'loading' }
  | { status: 'ready'; text: string }
  | { status: 'problem'; problem: PlanProblem };

const LOADING: PlanReading = { status: 'loading' };
/** A plan read longer ago than this is shown at once and read again behind it. */
const STALE_SECONDS = 60;

/**
 * A plan's text. One read earlier this session is there at once; when it is
 * over a minute old the hub is asked again, and a plan that changed since
 * takes its place. `retry` starts over after a problem.
 */
export function usePlanText(
  plan: PlanLink['plan'],
  format: PlanFormat,
): { reading: PlanReading; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const { origin, slug, version } = plan;
  const key = `${origin} ${slug} ${version} ${format} ${attempt}`;
  const [state, setState] = useState<{ key: string; reading: PlanReading } | null>(null);

  useEffect(() => {
    let active = true;
    const wanted = { origin, slug, version };
    const settle = (reading: PlanReading) => {
      if (active) setState({ key, reading });
    };
    void (async () => {
      try {
        const kept = await readPlan(wanted, format, false);
        settle({ status: 'ready', text: kept.text });
        if (!active || kept.ageSeconds <= STALE_SECONDS) return;
        // The plan on screen stays when the hub cannot be asked again.
        const current = await readPlan(wanted, format, true).catch(() => null);
        if (current && current.text !== kept.text) settle({ status: 'ready', text: current.text });
      } catch (error) {
        settle({ status: 'problem', problem: planProblem(error) });
      }
    })();
    return () => {
      active = false;
    };
  }, [key, origin, slug, version, format]);

  return {
    reading: state?.key === key ? state.reading : LOADING,
    retry: () => setAttempt((n) => n + 1),
  };
}
