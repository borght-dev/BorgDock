import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Space between the trigger (or the rail) and the card, and the least distance to the window edge. */
const GAP = 8;

/**
 * Where the card opens: `beside-rail` level with the trigger, right of the
 * rail; `below` under the trigger, its left edge on the trigger's.
 */
export type FlyoutPlacement = 'beside-rail' | 'below';

export interface FlyoutProps {
  /** Accessible name of the trigger and of the card it opens. */
  label: string;
  placement: FlyoutPlacement;
  /** Class on the trigger button. */
  className?: string;
  /** Card width in px. */
  width?: number;
  /** The card. `close` closes the flyout, for actions that leave the window or change what opened it. */
  card: (close: () => void) => ReactNode;
  /** Trigger content. A button holds it, so it takes no interactive elements. */
  children: ReactNode;
  /** Starts open, for stories and screenshots. */
  defaultOpen?: boolean;
  /**
   * A click with Ctrl or Cmd held runs this instead of opening the card;
   * without it such a click opens the card like any other.
   */
  onModifiedClick?: () => void;
  /** Extra attributes for the trigger, for tests and styling hooks. */
  triggerData?: Record<`data-${string}`, string | undefined>;
}

interface Position {
  left: number;
  top: number;
}

function place(placement: FlyoutPlacement, trigger: HTMLElement, card: HTMLElement): Position {
  const rect = trigger.getBoundingClientRect();
  const lowest = window.innerHeight - card.offsetHeight - GAP;
  if (placement === 'beside-rail') {
    const rail = trigger.closest('.bd-rail') ?? trigger;
    return {
      left: rail.getBoundingClientRect().right + GAP,
      top: Math.max(GAP, Math.min(rect.top, lowest)),
    };
  }
  const rightmost = window.innerWidth - card.offsetWidth - GAP;
  return {
    left: Math.max(GAP, Math.min(rect.left, rightmost)),
    top: Math.max(GAP, Math.min(rect.bottom + 6, lowest)),
  };
}

/**
 * Flyout — a button that opens a card: the card is a dialog in a portal,
 * placed by `placement` and kept inside the window. Outside clicks, Escape,
 * a resize and the window losing focus close it.
 */
export function Flyout({
  label,
  placement,
  className,
  width = 340,
  card,
  children,
  defaultOpen = false,
  onModifiedClick,
  triggerData,
}: FlyoutProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [position, setPosition] = useState<Position | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const trigger = triggerRef.current;
    const element = cardRef.current;
    if (!trigger || !element) return;
    const update = () => setPosition(place(placement, trigger, element));
    update();
    // A card that fills in after it opened (a journal read, a disk check)
    // grows: place it again, or it runs past the bottom of the window.
    const resized = new ResizeObserver(update);
    resized.observe(element);
    return () => resized.disconnect();
  }, [open, placement]);

  // A hidden element takes no focus: move it once the card is placed and shown.
  const placed = position !== null;
  useEffect(() => {
    if (placed) cardRef.current?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (cardRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        {...triggerData}
        onClick={(event) => {
          if (onModifiedClick && (event.ctrlKey || event.metaKey)) {
            onModifiedClick();
            return;
          }
          setOpen((value) => !value);
        }}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={cardRef}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            className="bd-railcard-layer"
            data-flyout={label}
            style={{
              width,
              left: position?.left ?? 0,
              top: position?.top ?? 0,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            {card(close)}
          </div>,
          document.body,
        )}
    </>
  );
}
