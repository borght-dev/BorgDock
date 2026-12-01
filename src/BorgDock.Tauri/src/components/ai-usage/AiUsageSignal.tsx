import { RailCard } from '@/components/layout/rail-blocks';
import { Button } from '@/components/shared/primitives';
import { SignalPill } from '@/components/shared/SignalPill';
import { openManageUsage } from '@/services/ai-usage/actions';
import {
  type AccountView,
  accountName,
  accountsRunOut,
  bestAlternative,
  resetMoment,
} from '@/services/ai-usage/model';
import { threadsStoppedOn } from '@/services/ai-usage/threads';
import { showSection } from '@/services/navigation';
import { useDispatchStore } from '@/stores/dispatch-store';
import { AccountMark } from './AccountMark';
import { useAccountViews } from './useAccountViews';

function alternativeSentence(alternative: AccountView | null): string {
  if (!alternative || alternative.left === null || !alternative.headline) return '';
  const window = alternative.headline.kind === 'session' ? 'session' : 'week';
  return `${accountName(alternative)} has ${alternative.left}% of its ${window} left.`;
}

function stoppedSentence(count: number): string {
  if (count === 0) return '';
  return `${count} ${count === 1 ? 'thread' : 'threads'} stopped on its limit.`;
}

/**
 * AiUsageSignal — Focus's pill while an AI account has nothing left. Its card
 * says when each such account resets, the threads that stopped on it, and the
 * account of the same provider that still has room. Renders nothing while
 * every account has some.
 */
export function AiUsageSignal() {
  const { views, settings, now } = useAccountViews();
  const threads = useDispatchStore((s) => s.threads);
  if (!settings?.introduced) return null;
  const out = accountsRunOut(views);
  if (out.length === 0) return null;

  const only = out.length === 1 ? out[0] : undefined;
  const label = only
    ? `${accountName(only)} is out until ${resetMoment(only.outUntil!, now)}`
    : `${out.length} AI accounts are out of usage`;

  return (
    <SignalPill
      label={label}
      tone="red"
      card={(close) => (
        <RailCard title={out.length === 1 ? 'Out of usage' : label}>
          {out.map((view) => {
            const stopped = threadsStoppedOn(view.account, threads);
            const text = [
              stoppedSentence(stopped.length),
              alternativeSentence(bestAlternative(view, views)),
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <section
                key={view.account.id}
                className="bd-ai-signal"
                aria-label={`${accountName(view)} is out of usage`}
              >
                <div className="bd-ai-signal__head">
                  <AccountMark
                    provider={view.account.provider}
                    label={view.label}
                    color={view.color}
                  />
                  <b>Out until {resetMoment(view.outUntil!, now)}</b>
                </div>
                {text && <span className="bd-ai-signal__text">{text}</span>}
                <div className="bd-machines__actions">
                  {stopped.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        close();
                        void showSection('dispatch');
                      }}
                    >
                      Open the threads
                    </Button>
                  )}
                  <Button
                    variant={stopped.length > 0 ? 'ghost' : 'secondary'}
                    size="sm"
                    onClick={() => openManageUsage(view.account.provider)}
                  >
                    Manage usage
                  </Button>
                </div>
              </section>
            );
          })}
        </RailCard>
      )}
    >
      {label}
    </SignalPill>
  );
}
