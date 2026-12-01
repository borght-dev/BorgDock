import type { ReactNode } from 'react';
import { Flyout } from './Flyout';

/** The pill's mark: a red or amber dot, or a neutral one. */
export type SignalTone = 'red' | 'amber' | 'neutral';

export interface SignalPillProps {
  /** What the pill says, as one sentence: its accessible name and the card's. */
  label: string;
  tone: SignalTone;
  /** Card width in px. */
  width?: number;
  card: (close: () => void) => ReactNode;
  /** The pill's text; a number in it goes in `<b>`. */
  children: ReactNode;
  /** Starts open, for stories and screenshots. */
  defaultOpen?: boolean;
}

/**
 * SignalPill — one line in Focus's toolbar for something outside the PR list
 * that wants you (a full disk, a shared failure, today's tasks). It opens a
 * card under itself with the details and the actions.
 */
export function SignalPill({
  label,
  tone,
  width = 400,
  card,
  children,
  defaultOpen,
}: SignalPillProps) {
  return (
    <Flyout
      label={label}
      placement="below"
      className="bd-signal"
      width={width}
      card={card}
      defaultOpen={defaultOpen}
      triggerData={{ 'data-tone': tone }}
    >
      <span className="bd-signal__dot" aria-hidden="true" />
      <span className="bd-signal__text">{children}</span>
    </Flyout>
  );
}
