import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Flyout } from '@/components/shared/Flyout';

export interface RailFlyoutProps {
  /** Accessible name of the trigger and of the card it opens. */
  label: string;
  /** Class on the trigger button. */
  className?: string;
  /** Card width in px. */
  width?: number;
  /** The card. `close` closes the flyout, for actions that leave the main window. */
  card: (close: () => void) => ReactNode;
  /** Trigger content. A button holds it, so it takes no interactive elements. */
  children: ReactNode;
  /** Starts open, for stories and screenshots. */
  defaultOpen?: boolean;
}

/**
 * RailFlyout — a rail block that opens a card beside the rail, level with
 * the trigger (`Flyout` does the placing and closing).
 */
export function RailFlyout({ className, ...props }: RailFlyoutProps) {
  return (
    <Flyout {...props} placement="beside-rail" className={clsx('bd-rail__flyout', className)} />
  );
}

export interface RailCardProps {
  title: ReactNode;
  /** Right of the title: "checked 40 s ago", "since 09:12". */
  meta?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** The card a rail block opens: a title row, a body that scrolls, and a footer. */
export function RailCard({ title, meta, footer, children }: RailCardProps) {
  return (
    <section className="bd-railcard">
      <header className="bd-railcard__head">
        <h2 className="bd-railcard__title">{title}</h2>
        {meta && <span className="bd-railcard__meta">{meta}</span>}
      </header>
      <div className="bd-railcard__body">{children}</div>
      {footer && <footer className="bd-railcard__foot">{footer}</footer>}
    </section>
  );
}
