import {
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  ClipboardList,
  Files,
  Image,
  MessageSquare,
  NotebookText,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { type CheckBarState, IconButton, Tabs } from '@/components/shared/primitives';

export type ContextTab = 'proof' | 'checks' | 'work' | 'comments' | 'files' | 'plan';
/** The walk's tabs, in order: keys 1–4 pick them. The walk shows the files in its tree. */
export const CONTEXT_TABS: readonly ContextTab[] = ['proof', 'checks', 'work', 'comments'];
/** The same with Plan, key 5, for a PR that links to one. */
export const PLAN_TABS: readonly ContextTab[] = [...CONTEXT_TABS, 'plan'];
/** The card's tabs, in order: keys 1–5 pick them. */
export const CARD_TABS: readonly ContextTab[] = [...CONTEXT_TABS, 'files'];

const LABEL: Record<ContextTab, string> = {
  proof: 'Proof',
  checks: 'Checks',
  work: 'Work item',
  comments: 'Comments',
  files: 'Files',
  plan: 'Plan',
};

const RAIL_ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

function ChecksIcon({ state }: { state: CheckBarState }) {
  if (state === 'ok') return <CircleCheck {...RAIL_ICON} />;
  if (state === 'fail') return <CircleX {...RAIL_ICON} />;
  return <CircleDashed {...RAIL_ICON} />;
}

const ICON: Record<ContextTab, (state: CheckBarState) => ReactNode> = {
  proof: () => <Image {...RAIL_ICON} />,
  checks: (state) => <ChecksIcon state={state} />,
  work: () => <ClipboardList {...RAIL_ICON} />,
  comments: () => <MessageSquare {...RAIL_ICON} />,
  files: () => <Files {...RAIL_ICON} />,
  plan: () => <NotebookText {...RAIL_ICON} />,
};

interface Props {
  open: boolean;
  tab: ContextTab;
  /** Opens the panel on `tab`. */
  onTab: (tab: ContextTab) => void;
  /** Folds the panel into its rail; without it the panel never folds (the card). */
  onToggle?: () => void;
  /** The tabs, in order; the walk's four by default. */
  tabs?: readonly ContextTab[];
  /** A number, or a word for what matters (`3 open`); the folded rail shows its number. */
  counts: Partial<Record<ContextTab, number | string>>;
  checks: CheckBarState;
  /** The open tab's content. */
  children: ReactNode;
}

/**
 * The file walk's right-hand panel: Proof, Checks, Work item and Comments
 * beside the diff. `]` folds it into a rail of icons that keeps the counts
 * in view; a rail icon opens the panel on its tab. A PR that links to a plan
 * has a Plan tab as well. The card shows the same panel with a Files tab, under its "Before you approve" list, and never folds.
 */
export function QuickReviewContext({
  open,
  tab,
  onTab,
  onToggle,
  tabs = CONTEXT_TABS,
  counts,
  checks,
  children,
}: Props) {
  if (!open && onToggle)
    return (
      <aside className="qr-rail" aria-label="Context">
        <IconButton
          icon={<ChevronsLeft {...RAIL_ICON} />}
          tooltip="Show context panel (])"
          aria-label="Show context panel"
          aria-keyshortcuts="]"
          onClick={onToggle}
        />
        <span className="qr-rail__sep" />
        {tabs.map((id) => {
          const count = counts[id];
          return (
            <button
              key={id}
              type="button"
              className="qr-rail__btn"
              data-tab={id}
              data-checks={id === 'checks' ? checks : undefined}
              aria-label={count ? `${LABEL[id]} · ${count}` : LABEL[id]}
              title={LABEL[id]}
              onClick={() => onTab(id)}
            >
              {ICON[id](checks)}
              {!!count && <b>{typeof count === 'string' ? Number.parseInt(count, 10) : count}</b>}
            </button>
          );
        })}
      </aside>
    );
  return (
    <aside className={onToggle ? 'qr-side' : 'qr-side qr-side--fixed'} aria-label="Context">
      <div className="qr-side__tabs">
        <Tabs
          dense
          value={tab}
          onChange={(id) => onTab(id as ContextTab)}
          tabs={tabs.map((id) => ({
            id,
            label: LABEL[id],
            count: counts[id] || undefined,
          }))}
        />
        {onToggle && (
          <IconButton
            icon={<ChevronsRight {...RAIL_ICON} />}
            tooltip="Hide context panel (])"
            aria-label="Hide context panel"
            aria-keyshortcuts="]"
            onClick={onToggle}
          />
        )}
      </div>
      <div className="qr-side__body" data-tab={tab} role="tabpanel" aria-label={LABEL[tab]}>
        {children}
      </div>
    </aside>
  );
}
