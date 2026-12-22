import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from '../display/Icon';
import { Popover, type Placement } from './Popover';

export interface MenuActionItem {
  type?: 'item';
  id: string;
  label: ReactNode;
  /** Plain text used for type-ahead when the label is not a string. */
  textValue?: string;
  icon?: IconComponent;
  onSelect?: () => void;
  /** Router link target. */
  to?: string;
  /** External link or file URL (opens in a new tab). */
  href?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}

export interface MenuRadioItem {
  type: 'radio';
  id: string;
  label: ReactNode;
  textValue?: string;
  checked: boolean;
  onSelect: () => void;
  disabled?: boolean;
}

export interface MenuSeparator {
  type: 'separator';
  id: string;
}

export interface MenuLabel {
  type: 'label';
  id: string;
  label: ReactNode;
}

export type MenuEntry = MenuActionItem | MenuRadioItem | MenuSeparator | MenuLabel;

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  id: string;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface MenuProps {
  /** Renders the trigger; spread the props onto a <Button> or <IconButton>. */
  trigger: (props: MenuTriggerProps) => ReactNode;
  items: readonly MenuEntry[];
  /** Accessible name of the menu (defaults to the trigger's name). */
  label?: string;
  placement?: Placement;
  className?: string;
  onOpenChange?: (open: boolean) => void;
}

type FocusableEntry = MenuActionItem | MenuRadioItem;

function isFocusable(entry: MenuEntry): entry is FocusableEntry {
  return entry.type === undefined || entry.type === 'item' || entry.type === 'radio';
}

function textOf(entry: FocusableEntry): string {
  if (entry.textValue) return entry.textValue;
  return typeof entry.label === 'string' ? entry.label : '';
}

/**
 * Dropdown menu (role="menu"): Arrow keys, Home/End and type-ahead move between items, Enter or
 * Space activates, Esc closes and returns focus to the trigger, Tab closes.
 */
export function Menu({ trigger, items, label, placement = 'bottom-end', className, onOpenChange }: MenuProps) {
  const [open, setOpenState] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const typeahead = useRef({ text: '', timer: 0 });
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const menuId = `${baseId}-menu`;
  const focusable = items.filter(isFocusable);
  const enabledIndexes = focusable.map((entry, index) => (entry.disabled ? -1 : index)).filter((index) => index >= 0);

  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };

  const openWith = (target: 'first' | 'last') => {
    setOpen(true);
    setActiveIndex(target === 'first' ? (enabledIndexes[0] ?? -1) : (enabledIndexes[enabledIndexes.length - 1] ?? -1));
  };

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    setActiveIndex(-1);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (open && activeIndex >= 0) itemRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  useEffect(() => () => window.clearTimeout(typeahead.current.timer), []);

  const move = (delta: number) => {
    if (enabledIndexes.length === 0) return;
    const position = enabledIndexes.indexOf(activeIndex);
    const nextPosition = position < 0 ? 0 : (position + delta + enabledIndexes.length) % enabledIndexes.length;
    setActiveIndex(enabledIndexes[nextPosition] ?? -1);
  };

  const select = (entry: FocusableEntry) => {
    if (entry.disabled) return;
    entry.onSelect?.();
    close(!('to' in entry && entry.to) && !('href' in entry && entry.href));
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        return;
      case 'Home':
        event.preventDefault();
        setActiveIndex(enabledIndexes[0] ?? -1);
        return;
      case 'End':
        event.preventDefault();
        setActiveIndex(enabledIndexes[enabledIndexes.length - 1] ?? -1);
        return;
      case 'Tab':
        // Return focus to the trigger; the browser's default Tab then moves on from there.
        close(true);
        return;
      default:
        break;
    }
    if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const state = typeahead.current;
      window.clearTimeout(state.timer);
      state.text += event.key.toLocaleLowerCase('en-AU');
      state.timer = window.setTimeout(() => {
        state.text = '';
      }, 500);
      const start = Math.max(activeIndex, 0);
      const ordered = [...enabledIndexes.filter((index) => index > start), ...enabledIndexes.filter((index) => index <= start)];
      const match = ordered.find((index) => textOf(focusable[index] as FocusableEntry).toLocaleLowerCase('en-AU').startsWith(state.text));
      if (match !== undefined) setActiveIndex(match);
    }
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openWith('first');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openWith('last');
    }
  };

  let focusIndex = -1;
  return (
    <>
      {trigger({
        ref: triggerRef,
        id: triggerId,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? menuId : undefined,
        onClick: () => (open ? close(false) : openWith('first')),
        onKeyDown: onTriggerKeyDown,
      })}
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (!next) close(false);
        }}
        anchorRef={triggerRef}
        placement={placement}
        role="menu"
        id={menuId}
        aria-label={label}
        aria-labelledby={label ? undefined : triggerId}
        initialFocus="none"
        className={cn('menu', className)}
        onKeyDown={onMenuKeyDown}
      >
        {items.map((entry) => {
          if (entry.type === 'separator') return <div key={entry.id} role="separator" className="menu-separator" />;
          if (entry.type === 'label') {
            return (
              <div key={entry.id} role="presentation" className="menu-label">
                {entry.label}
              </div>
            );
          }
          focusIndex += 1;
          const index = focusIndex;
          const isActive = index === activeIndex;
          const common = {
            ref: (node: HTMLElement | null) => {
              itemRefs.current[index] = node;
            },
            tabIndex: isActive ? 0 : -1,
            'data-active': isActive || undefined,
            'aria-disabled': entry.disabled || undefined,
            onMouseEnter: () => !entry.disabled && setActiveIndex(index),
          };
          if (entry.type === 'radio') {
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitemradio"
                aria-checked={entry.checked}
                className="menu-item"
                {...common}
                onClick={() => select(entry)}
              >
                {entry.label}
                {entry.checked ? <Icon icon={Check} className="menu-check" /> : null}
              </button>
            );
          }
          const classes = cn('menu-item', entry.tone === 'danger' && 'danger');
          const content = (
            <>
              {entry.icon ? <Icon icon={entry.icon} /> : null}
              {entry.label}
            </>
          );
          if (entry.to && !entry.disabled) {
            return (
              <Link key={entry.id} to={entry.to} role="menuitem" className={classes} {...common} onClick={() => select(entry)}>
                {content}
              </Link>
            );
          }
          if (entry.href && !entry.disabled) {
            return (
              <a key={entry.id} href={entry.href} target="_blank" rel="noopener noreferrer" role="menuitem" className={classes} {...common} onClick={() => select(entry)}>
                {content}
              </a>
            );
          }
          return (
            <button key={entry.id} type="button" role="menuitem" className={classes} {...common} onClick={() => select(entry)}>
              {content}
            </button>
          );
        })}
      </Popover>
    </>
  );
}
