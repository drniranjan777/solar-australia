import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { focusFirst, trapTabKey } from './focus';
import { computeFloatingPosition, type FloatingPosition, type Placement } from './position';
import { useIsomorphicLayoutEffect, useLatest } from './useLatest';

// ---------------------------------------------------------------------------------------------
// Layer stack: only the topmost modal/drawer/popover reacts to Escape and outside clicks.
// ---------------------------------------------------------------------------------------------

const layerStack: symbol[] = [];

/** Registers an open layer; `isTop()` is true while it is the most recently opened one. */
export function useLayer(active: boolean): () => boolean {
  const token = useRef<symbol>(Symbol('layer'));
  useEffect(() => {
    if (!active) return undefined;
    const id = token.current;
    layerStack.push(id);
    return () => {
      const index = layerStack.lastIndexOf(id);
      if (index >= 0) layerStack.splice(index, 1);
    };
  }, [active]);
  return useCallback(() => layerStack[layerStack.length - 1] === token.current, []);
}

// ---------------------------------------------------------------------------------------------
// Scroll lock (counted, so stacked modals restore correctly)
// ---------------------------------------------------------------------------------------------

let lockCount = 0;
let savedOverflow = '';
let savedPaddingRight = '';

export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return undefined;
    const body = document.body;
    if (lockCount === 0) {
      savedOverflow = body.style.overflow;
      savedPaddingRight = body.style.paddingRight;
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      body.style.overflow = 'hidden';
      if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    }
    lockCount += 1;
    return () => {
      lockCount -= 1;
      if (lockCount === 0) {
        body.style.overflow = savedOverflow;
        body.style.paddingRight = savedPaddingRight;
      }
    };
  }, [active]);
}

// ---------------------------------------------------------------------------------------------
// Focus management for modal surfaces
// ---------------------------------------------------------------------------------------------

export interface FocusTrapOptions {
  /** Element to focus first; otherwise [data-autofocus], the first tabbable element or the container. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Restore focus to the previously focused element on close. Default true. */
  restoreFocus?: boolean;
  /** Element to focus on close instead of the previously focused one. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/** Moves focus into the container when it opens, keeps Tab inside, and restores focus on close. */
export function useFocusTrap(containerRef: RefObject<HTMLElement | null>, active: boolean, options: FocusTrapOptions = {}): void {
  const optionsRef = useLatest(options);
  useIsomorphicLayoutEffect(() => {
    if (!active) return undefined;
    const container = containerRef.current;
    if (!container) return undefined;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    focusFirst(container, optionsRef.current.initialFocus?.current ?? null);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const active = document.activeElement as HTMLElement | null;
      // A nested layer (popover, menu) portalled outside the container handles its own Tab.
      if (active && !container.contains(active) && active.closest('[data-layer]')) return;
      trapTabKey(event, container);
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (!target || container.contains(target)) return;
      // Ignore focus moving into a nested layer (popover or menu portalled outside the container).
      if ((target as HTMLElement).closest?.('[data-layer]')) return;
      focusFirst(container);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn);
      const { restoreFocus = true, returnFocus } = optionsRef.current;
      if (!restoreFocus) return;
      const target = returnFocus?.current ?? previouslyFocused;
      if (target && typeof target.focus === 'function' && target.isConnected) target.focus({ preventScroll: true });
    };
  }, [active]);
}

// ---------------------------------------------------------------------------------------------
// Dismiss on Escape and outside pointer press (non-modal layers such as popovers and menus)
// ---------------------------------------------------------------------------------------------

export interface DismissOptions {
  active: boolean;
  onDismiss: (reason: 'escape' | 'outside') => void;
  /** Elements that count as "inside" (the floating element and its anchor). */
  refs: ReadonlyArray<RefObject<HTMLElement | null>>;
  escape?: boolean;
  outside?: boolean;
  isTop?: () => boolean;
}

export function useDismiss({ active, onDismiss, refs, escape = true, outside = true, isTop }: DismissOptions): void {
  const onDismissRef = useLatest(onDismiss);
  const refsRef = useLatest(refs);
  const isTopRef = useLatest(isTop);
  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!escape || event.key !== 'Escape' || event.defaultPrevented) return;
      if (isTopRef.current && !isTopRef.current()) return;
      event.preventDefault();
      event.stopPropagation();
      onDismissRef.current('escape');
    };
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      if (!outside) return;
      const target = event.target as Node | null;
      if (!target) return;
      const inside = refsRef.current.some((ref) => ref.current?.contains(target));
      if (inside) return;
      if ((target as HTMLElement).closest?.('[data-layer]') && isTopRef.current && !isTopRef.current()) return;
      onDismissRef.current('outside');
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown as unknown as EventListener);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown as unknown as EventListener);
    };
  }, [active, escape, outside, onDismissRef, refsRef, isTopRef]);
}

// ---------------------------------------------------------------------------------------------
// Floating position (fixed coordinates next to an anchor; follows scroll and resize)
// ---------------------------------------------------------------------------------------------

export function useFloatingPosition(
  anchorRef: RefObject<HTMLElement | null>,
  floatingRef: RefObject<HTMLElement | null>,
  active: boolean,
  placement: Placement,
  options: { offset?: number; matchWidth?: boolean } = {},
): FloatingPosition | null {
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const { offset = 6, matchWidth = false } = options;

  const update = useCallback(() => {
    const anchor = anchorRef.current;
    const floating = floatingRef.current;
    if (!anchor || !floating) return;
    const anchorRect = anchor.getBoundingClientRect();
    if (matchWidth) floating.style.minWidth = `${anchorRect.width}px`;
    const next = computeFloatingPosition(anchorRect, { width: floating.offsetWidth, height: floating.offsetHeight }, placement, offset);
    setPosition((previous) =>
      previous && previous.top === next.top && previous.left === next.left && previous.placement === next.placement && previous.maxHeight === next.maxHeight ? previous : next,
    );
  }, [anchorRef, floatingRef, placement, offset, matchWidth]);

  useIsomorphicLayoutEffect(() => {
    if (!active) {
      setPosition(null);
      return undefined;
    }
    update();
    const onChange = () => update();
    window.addEventListener('resize', onChange);
    window.addEventListener('scroll', onChange, true);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(onChange);
      if (anchorRef.current) observer.observe(anchorRef.current);
      if (floatingRef.current) observer.observe(floatingRef.current);
    }
    return () => {
      window.removeEventListener('resize', onChange);
      window.removeEventListener('scroll', onChange, true);
      observer?.disconnect();
    };
  }, [active, update]);

  return position;
}
