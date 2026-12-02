import {
  BookOpenText,
  Check,
  Cog,
  Database,
  FlaskConical,
  type LucideIcon,
  Plug,
  Workflow,
} from 'lucide-react';
import { Pill } from '@/components/shared/primitives';
import type { ReviewSignal, ReviewSignalKind } from '@/services/review-signals';

const ICONS: Record<ReviewSignalKind, LucideIcon> = {
  database: Database,
  contract: Plug,
  ci: Workflow,
  deploy: Cog,
  'no-tests': FlaskConical,
  tests: FlaskConical,
  'tests-only': Check,
  'docs-only': BookOpenText,
};

/**
 * The header's chips for what a PR touches (`services/review-signals.ts`):
 * warnings first, then what keeps the risk down. The tooltip says why.
 */
export function ReviewSignalChips({ signals }: { signals: readonly ReviewSignal[] }) {
  return signals.map((signal) => {
    const Icon = ICONS[signal.kind];
    return (
      <Pill
        key={signal.kind}
        tone={signal.tone === 'warn' ? 'warning' : 'success'}
        icon={<Icon size={11} strokeWidth={2.25} aria-hidden="true" />}
        title={signal.why}
        data-review-signal={signal.kind}
      >
        {signal.label}
      </Pill>
    );
  });
}
