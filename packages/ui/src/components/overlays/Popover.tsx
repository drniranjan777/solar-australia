import { forwardRef, useEffect, useRef, type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject } from 'react';
import { cn } from '../../cn';
import { focusFirst } from '../../internal/focus';
import { Portal } from '../../internal/Portal';
import { useDismiss, useFloatingPosition, useLayer } from '../../internal/overlay';
import type { Placement } from '../../internal/position';
import { useMergedRefs } from '../../internal/refs';

export type { Placement };

export interface PopoverProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  open: boolean;
  /** Called with false on Esc or an outside press. */
  onOpenChange: (open: boolean) => void;
  /** Element the popover is positioned against (and that does not count as "outside"). */
  anchorRef: RefObject<HTMLElement | null>;
  placement?: Placement;
  offset?: number;
  /** Make the popover at least as wide as the anchor (comboboxes, selects). */
  matchWidth?: boolean;
  role?: 'dialog' | 'menu' | 'listbox' | 'tooltip' | 'region';
  /** Focus handling when opened: first focusable element, the popover itself, or leave focus where it is. */
  initialFocus?: 'first' | 'container' | 'none';
  /** Return focus to the anchor after Esc. Default true. */
  returnFocusOnEscape?: boolean;
  closeOnOutsidePress?: boolean;
  closeOnEscape?: boolean;
  /** Adds 15 px padding. */
  padded?: boolean;
  children: ReactNode;
}

/** Floating white panel (radius 11, shadow) positioned next to an anchor; flips and shifts to stay on screen. */
export const Popover = forwardRef<HTMLDivElement, PopoverProps>(function Popover(
  {
    open,
    onOpenChange,
    anchorRef,
    placement = 'bottom-start',
    offset = 6,
    matchWidth = false,
    role = 'dialog',
    initialFocus = 'first',
    returnFocusOnEscape = true,
    closeOnOutsidePress = true,
    closeOnEscape = true,
    padded = false,
    className,
    style,
    children,
    ...rest
  },
  ref,
) {
  const floatingRef = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRefs(ref, floatingRef);
  const isTop = useLayer(open);
  const position = useFloatingPosition(anchorRef, floatingRef, open, placement, { offset, matchWidth });

  useDismiss({
    active: open,
    refs: [floatingRef, anchorRef],
    escape: closeOnEscape,
    outside: closeOnOutsidePress,
    isTop,
    onDismiss: (reason) => {
      onOpenChange(false);
      if (reason === 'escape' && returnFocusOnEscape) anchorRef.current?.focus();
    },
  });

  useEffect(() => {
    if (!open || initialFocus === 'none') return;
    const node = floatingRef.current;
    if (!node) return;
    if (initialFocus === 'container') node.focus();
    else focusFirst(node);
  }, [open, initialFocus]);

  if (!open) return null;

  const floatingStyle: CSSProperties = {
    top: position?.top ?? 0,
    left: position?.left ?? 0,
    maxHeight: position?.maxHeight,
    // Measured first, then shown; opacity (not visibility) keeps it focusable during the first frame.
    opacity: position ? 1 : 0,
    ...style,
  };

  return (
    <Portal>
      <div
        ref={mergedRef}
        role={role}
        tabIndex={-1}
        data-layer=""
        data-placement={position?.placement}
        className={cn('popover', padded && 'padded', className)}
        style={floatingStyle}
        {...rest}
      >
        {children}
      </div>
    </Portal>
  );
});
