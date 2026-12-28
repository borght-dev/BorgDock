import { ArrowDownToLine, ArrowUpToLine, UnfoldVertical } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import { CONTEXT_STEP, type ContextStep } from '@/services/diff-context';
import type { DiffLine, HiddenLines } from '@/types';
import './hunk-header.css';

interface GapActions {
  open: (gap: number, step: ContextStep) => void;
  /** The file is being read. */
  reading: boolean;
}

/** Opens the lines a diff leaves out. Without a provider a header is only its text. */
export const GapActionsContext = createContext<GapActions | null>(null);

function lineCount(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'line' : 'lines'}`;
}

function allLabel({ hidden, last }: HiddenLines): string {
  if (hidden !== null)
    return hidden > CONTEXT_STEP ? `All ${lineCount(hidden)}` : `Show ${lineCount(hidden)}`;
  return last ? 'Rest of the file' : 'Show the lines between';
}

function GapButtons({ gap, actions }: { gap: HiddenLines; actions: GapActions }) {
  const long = gap.hidden === null || gap.hidden > CONTEXT_STEP;
  const button = (step: ContextStep, icon: ReactNode, text: string, title: string) => (
    <button
      type="button"
      className="bd-hunk__open"
      title={title}
      aria-label={step === 'all' ? undefined : title}
      data-context-step={step}
      disabled={actions.reading}
      onClick={(event) => {
        event.stopPropagation();
        actions.open(gap.index, step);
      }}
    >
      {icon}
      {text}
    </button>
  );
  return (
    <span className="bd-hunk__gap" role="group" aria-label="Hidden unchanged lines">
      {long &&
        gap.index > 0 &&
        button(
          'down',
          <ArrowDownToLine size={12} strokeWidth={2.25} aria-hidden="true" />,
          String(CONTEXT_STEP),
          `Show ${CONTEXT_STEP} lines after the code above`,
        )}
      {long &&
        !gap.last &&
        button(
          'up',
          <ArrowUpToLine size={12} strokeWidth={2.25} aria-hidden="true" />,
          String(CONTEXT_STEP),
          `Show ${CONTEXT_STEP} lines before the code below`,
        )}
      {button(
        'all',
        <UnfoldVertical size={12} strokeWidth={2.25} aria-hidden="true" />,
        allLabel(gap),
        'Show every unchanged line hidden here',
      )}
    </span>
  );
}

/** What a hunk's header row holds: the lines hidden there, and the `@@` text. */
export function HunkHeader({ line }: { line: DiffLine }) {
  const actions = useContext(GapActionsContext);
  return (
    <div className="bd-hunk">
      {line.gap && actions && <GapButtons gap={line.gap} actions={actions} />}
      {line.content && <span className="bd-hunk__text">{line.content}</span>}
    </div>
  );
}
