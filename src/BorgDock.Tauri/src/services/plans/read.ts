import { commands, type PlanFormat, type PlanProblem, type PlanText } from '@/generated/commands';
import { commandData } from '@/services/native-command';
import type { PlanLink } from './links';

/** What Rust hands a plan window when it builds it. */
interface PlanWindowGlobal {
  __BORGDOCK_PLAN__?: PlanLink & { context: string };
}

/** The plan's text through the `vera` command; one read earlier comes back at once unless `fresh`. */
export function readPlan(
  plan: PlanLink['plan'],
  format: PlanFormat,
  fresh: boolean,
): Promise<PlanText> {
  return commandData(commands.planRead(plan, format, fresh));
}

/** Why a read failed, as something the reader can explain. */
export function planProblem(error: unknown): PlanProblem {
  if (typeof error === 'object' && error !== null && 'kind' in error && 'message' in error)
    return error as PlanProblem;
  return {
    kind: 'failed',
    message:
      error instanceof Error && error.message ? error.message : 'The plan could not be read.',
  };
}

/** Opens `link` in a window of its own, or brings that plan's window to the front. */
export async function openPlanWindow(link: PlanLink, context: string): Promise<void> {
  await commandData(commands.openPlanWindow({ ...link, context }));
}

/** The plan this window was opened for. */
export function planOfThisWindow(): (PlanLink & { context: string }) | null {
  return (window as unknown as PlanWindowGlobal).__BORGDOCK_PLAN__ ?? null;
}
