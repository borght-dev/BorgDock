import type { LucideIcon } from 'lucide-react';

interface Props {
  icon: LucideIcon;
  /** The button's word; a narrow panel shows the icon alone. */
  label: string;
  /** What it does, in the tooltip. */
  hint: string;
  onClick: () => void;
  pressed?: boolean;
}

/** A button in the plan reader's bar. */
export function PlanAction({ icon: Icon, label, hint, onClick, pressed }: Props) {
  return (
    <button
      type="button"
      className="bd-plan__action"
      aria-label={label}
      aria-pressed={pressed}
      title={hint}
      onClick={onClick}
    >
      <Icon size={13} strokeWidth={2} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
