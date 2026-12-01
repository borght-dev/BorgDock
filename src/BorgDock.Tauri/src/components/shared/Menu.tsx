import { Check } from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  id: string;
  label: string;
  /** A quieter second line, or why it is disabled. */
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  /** One of a set of choices: drawn with a check when it is the current one. */
  checked?: boolean;
  onSelect: () => void;
}

export interface MenuGroup {
  label?: string;
  items: MenuItem[];
}

const MENU_GAP = 4;
const MENU_MAX_HEIGHT = 360;
const MENU_WIDTH = 260;
const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)';

function menuPosition(button: HTMLElement): CSSProperties {
  const rect = button.getBoundingClientRect();
  const right = window.innerWidth - rect.right;
  const below = window.innerHeight - rect.bottom;
  return below >= MENU_MAX_HEIGHT || below >= rect.top
    ? { top: rect.bottom + MENU_GAP, right, maxHeight: Math.min(MENU_MAX_HEIGHT, below - 12) }
    : {
        bottom: window.innerHeight - rect.top + MENU_GAP,
        right,
        maxHeight: Math.min(MENU_MAX_HEIGHT, rect.top - 12),
      };
}

/** Opens at the pointer, flipping left or up where the window runs out. */
function pointPosition({ x, y }: { x: number; y: number }): CSSProperties {
  const below = window.innerHeight - y;
  const vertical =
    below >= MENU_MAX_HEIGHT || below >= y
      ? { top: y, maxHeight: Math.min(MENU_MAX_HEIGHT, below - 12) }
      : { bottom: below, maxHeight: Math.min(MENU_MAX_HEIGHT, y - 12) };
  const horizontal =
    x + MENU_WIDTH + 8 <= window.innerWidth ? { left: x } : { right: window.innerWidth - x };
  return { ...vertical, ...horizontal };
}

interface MenuPanelProps {
  label: string;
  groups: MenuGroup[];
  position: CSSProperties;
  onClose: () => void;
  /** Where focus goes back to when the menu closes from the keyboard or a pick. */
  returnFocusTo?: RefObject<HTMLElement | null>;
}

/**
 * The floating list both menus share: arrow keys move, Enter picks, Esc
 * closes, a click elsewhere, a scroll or a resize dismisses it.
 */
function MenuPanel({ label, groups, position, onClose, returnFocusTo }: MenuPanelProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const dismiss = () => close.current();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !returnFocusTo?.current?.contains(target))
        dismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>(ITEMS) ?? [])];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
        returnFocusTo?.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        items[(index + step + items.length) % items.length]?.focus();
      } else if (e.key === 'Tab') {
        dismiss();
      }
    };
    const onScroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) dismiss();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', dismiss);
    menuRef.current?.querySelector<HTMLButtonElement>(ITEMS)?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [returnFocusTo]);

  return createPortal(
    <div
      ref={menuRef}
      className="bd-menu"
      role="menu"
      aria-label={label}
      style={position}
      onClick={(e) => e.stopPropagation()}
    >
      {groups
        .filter((group) => group.items.length > 0)
        .map((group, i) => (
          <div
            key={group.label ?? i}
            role="group"
            aria-label={group.label}
            className="bd-menu__group"
          >
            {group.label && <div className="bd-menu__label">{group.label}</div>}
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={item.checked}
                className="bd-menu__item"
                data-danger={item.danger || undefined}
                disabled={item.disabled}
                title={item.disabled ? item.hint : undefined}
                onClick={() => {
                  onClose();
                  returnFocusTo?.current?.focus();
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
                {item.hint && <span className="bd-menu__hint">{item.hint}</span>}
                {item.checked && (
                  <Check className="bd-menu__check" size={13} strokeWidth={2.25} aria-hidden />
                )}
              </button>
            ))}
          </div>
        ))}
    </div>,
    document.body,
  );
}

interface MenuProps {
  /** The button that opens the menu; it gets the click and the ARIA wiring. */
  trigger: (props: {
    ref: React.Ref<HTMLButtonElement>;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  }) => ReactNode;
  label: string;
  groups: MenuGroup[];
}

/**
 * Menu — a list of actions that floats over the page from a button, so a
 * scrolling table can't clip it. Arrow keys move, Enter picks, Esc closes and
 * gives focus back to the button. Uses the opaque menu surface in both themes.
 */
export function Menu({ trigger, label, groups }: MenuProps) {
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const open = position !== null;
  return (
    <>
      {trigger({
        ref: buttonRef,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        onClick: (e) => {
          e.stopPropagation();
          setPosition(open ? null : menuPosition(e.currentTarget));
        },
      })}
      {position && (
        <MenuPanel
          label={label}
          groups={groups}
          position={position}
          onClose={() => setPosition(null)}
          returnFocusTo={buttonRef}
        />
      )}
    </>
  );
}

interface ContextMenuProps {
  /** The pointer position of the right-click (`clientX`, `clientY`). */
  at: { x: number; y: number };
  label: string;
  groups: MenuGroup[];
  onClose: () => void;
}

/** The same menu, opened where a right-click happened. */
export function ContextMenu({ at, label, groups, onClose }: ContextMenuProps) {
  return <MenuPanel label={label} groups={groups} position={pointPosition(at)} onClose={onClose} />;
}
