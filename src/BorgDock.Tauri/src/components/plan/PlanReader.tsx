import { openUrl } from '@tauri-apps/plugin-opener';
import { AppWindow, ExternalLink } from 'lucide-react';
import { forwardRef, type ReactNode, useImperativeHandle, useRef, useState } from 'react';
import { Seg2, Select } from '@/components/shared/primitives';
import type { PlanFormat } from '@/generated/commands';
import { usePlanText } from '@/hooks/usePlanText';
import type { PlanLink } from '@/services/plans/links';
import { PlanAction } from './PlanAction';
import { PlanMarkdown } from './PlanMarkdown';
import { PlanPage } from './PlanPage';
import { PlanProblemView } from './PlanProblemView';
import type { PlanScroller } from './plan-place';
import './plan-reader.css';

const FORMAT_KEY = 'borgdock-plan-format';
const FORMATS = [
  { value: 'md', label: 'Markdown' },
  { value: 'html', label: 'HTML' },
] as const;

function readFormat(): PlanFormat {
  try {
    return localStorage.getItem(FORMAT_KEY) === 'html' ? 'html' : 'md';
  } catch {
    return 'md';
  }
}

interface Props {
  /** The plans to read, at least one; with more than one a list picks between them. */
  plans: readonly PlanLink[];
  /** Buttons of the place the reader is in, before its own. */
  actions?: ReactNode;
  /** Opens the plan in a window of its own; without it there is no such button (that window). */
  onPopOut?: (plan: PlanLink) => void;
}

/**
 * A plan a pull request links to, as Markdown or as its own HTML page. The
 * same reader sits in Quick Review's context panel and in a plan window
 * (design/plan-reader/mockups.html).
 */
export const PlanReader = forwardRef<PlanScroller, Props>(function PlanReader(
  { plans, actions, onPopOut },
  ref,
) {
  const [format, setFormat] = useState<PlanFormat>(readFormat);
  const [chosen, setChosen] = useState(0);
  const link = plans[chosen] ?? plans[0]!;
  const { reading, retry } = usePlanText(link.plan, format);
  const scroller = useRef<PlanScroller>(null);
  useImperativeHandle(ref, () => ({ scrollBy: (y) => scroller.current?.scrollBy(y) }));

  function chooseFormat(next: PlanFormat) {
    setFormat(next);
    try {
      localStorage.setItem(FORMAT_KEY, next);
    } catch {
      // The format still changes here.
    }
  }
  function openInBrowser() {
    void openUrl(link.url).catch((error) => console.error('Could not open the plan', error));
  }

  const place = `${link.plan.origin} ${link.plan.slug} ${link.plan.version} ${format}`;
  return (
    <section className="bd-plan" aria-label={`Plan: ${link.title}`}>
      {plans.length > 1 && (
        <div className="bd-plan__pick">
          <Select
            ariaLabel="Plan"
            value={String(plans.indexOf(link))}
            options={plans.map((plan, index) => ({
              value: String(index),
              label: plan.plan.version
                ? `${plan.title} (version ${plan.plan.version})`
                : plan.title,
            }))}
            onChange={(index) => setChosen(Number(index))}
          />
        </div>
      )}
      <div className="bd-plan__bar">
        <Seg2
          size="sm"
          ariaLabel="Plan format"
          value={format}
          options={FORMATS}
          onChange={chooseFormat}
        />
        <span className="bd-plan__space" />
        {actions}
        {onPopOut && (
          <PlanAction
            icon={AppWindow}
            label="Pop out"
            hint="Open this plan in a window of its own"
            onClick={() => onPopOut(link)}
          />
        )}
        <PlanAction
          icon={ExternalLink}
          label="Open in browser"
          hint="Open this plan in your browser"
          onClick={openInBrowser}
        />
      </div>
      {reading.status === 'loading' && (
        <div className="bd-plan__message bd-plan__message--late" role="status">
          <span className="bd-plan__spinner" aria-hidden="true" />
          <strong>Getting the plan</strong>
          <p>The first one takes a few seconds. After that it opens at once.</p>
        </div>
      )}
      {reading.status === 'problem' && (
        <PlanProblemView problem={reading.problem} onRetry={retry} onOpen={openInBrowser} />
      )}
      {reading.status === 'ready' &&
        (format === 'md' ? (
          <PlanMarkdown
            key={place}
            ref={scroller}
            text={reading.text}
            address={link.url}
            place={place}
          />
        ) : (
          <PlanPage
            key={place}
            ref={scroller}
            html={reading.text}
            title={link.title}
            place={place}
          />
        ))}
    </section>
  );
});
