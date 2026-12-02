import { Check, CircleAlert, GitBranch, Image, Loader, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/shared/primitives';
import { type GateRow, type GateTone, gateSummary } from '@/services/quick-review-gate';

const ICON = { size: 12, strokeWidth: 2.5, 'aria-hidden': true } as const;

function iconFor(row: GateRow): ReactNode {
  if (row.tone === 'ok') return <Check {...ICON} strokeWidth={3} />;
  if (row.id === 'conflicts' || row.id === 'stacked') return <GitBranch {...ICON} />;
  if (row.id === 'threads') return <MessageSquare {...ICON} />;
  if (row.id === 'proof') return <Image {...ICON} />;
  if (row.id === 'checks:pending') return <Loader {...ICON} />;
  return <CircleAlert {...ICON} />;
}

const TONE_LABEL: Record<GateTone, string> = {
  bad: 'Needs attention',
  warn: 'Worth a look',
  open: 'To read',
  ok: 'Fine',
};

/**
 * "Before you approve": what to look at first, worst first, each row with
 * the button that shows it. On a walk-through it is "At a glance".
 */
export function QuickReviewGate({
  rows,
  heading,
  onRow,
}: {
  rows: readonly GateRow[];
  heading: string;
  onRow: (row: GateRow) => void;
}) {
  return (
    <section className="qr-gate" aria-label={heading}>
      <header className="qr-gate__head">
        <h3>{heading}</h3>
        <span>{gateSummary(rows)}</span>
      </header>
      <ul>
        {rows.map((row) => (
          <li key={row.id} className="qr-gate__row" data-tone={row.tone} data-gate-row={row.id}>
            <span className="qr-gate__dot" role="img" aria-label={TONE_LABEL[row.tone]}>
              {iconFor(row)}
            </span>
            <div className="qr-gate__text">
              <b>{row.title}</b>
              {row.detail && <span>{row.detail}</span>}
            </div>
            <Button
              variant={row.tone === 'ok' ? 'ghost' : 'secondary'}
              size="sm"
              onClick={() => onRow(row)}
            >
              {row.action}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
