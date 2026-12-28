import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useState } from 'react';
import { Button } from '@/components/shared/primitives';
import type { PlanProblem, PlanProblemKind } from '@/generated/commands';

const SIGN_IN = 'vera login';

const TITLE: Record<PlanProblemKind, string> = {
  signedOut: 'Sign in to read this plan',
  notInstalled: 'Vera is not on this computer',
  otherHub: 'This plan is on another server',
  notFound: 'This plan is not there',
  failed: 'The plan could not be read',
};

/** What to say under the title; without an entry it is the problem's own message. */
const EXPLANATION: Partial<Record<PlanProblemKind, string>> = {
  signedOut:
    'BorgDock reads plans with your Vera sign-in, and there is none or it has expired. Run this once in a terminal:',
  notInstalled:
    'BorgDock reads plans with the vera command. Install it, or read this one in the browser.',
  notFound: 'The server has no plan with this name, version and format.',
};

interface Props {
  problem: PlanProblem;
  onRetry: () => void;
  onOpen: () => void;
}

/** Why a plan is not on screen, and what gets it there. */
export function PlanProblemView({ problem, onRetry, onOpen }: Props) {
  const [copied, setCopied] = useState(false);
  const signedOut = problem.kind === 'signedOut';
  const canRetry = problem.kind !== 'otherHub';

  async function copyCommand() {
    try {
      await writeText(SIGN_IN);
      setCopied(true);
    } catch (error) {
      console.error('Could not copy the command', error);
    }
  }

  return (
    <div className="bd-plan__message" role="alert">
      <strong>{TITLE[problem.kind]}</strong>
      <p>{EXPLANATION[problem.kind] ?? problem.message}</p>
      {signedOut && <code>{SIGN_IN}</code>}
      <div className="bd-plan__message-actions">
        {canRetry && (
          <Button variant="primary" size="md" onClick={onRetry}>
            Try again
          </Button>
        )}
        {signedOut && (
          <Button variant="secondary" size="md" onClick={() => void copyCommand()}>
            {copied ? 'Copied' : 'Copy command'}
          </Button>
        )}
        <Button variant={canRetry ? 'secondary' : 'primary'} size="md" onClick={onOpen}>
          Open in browser
        </Button>
      </div>
    </div>
  );
}
