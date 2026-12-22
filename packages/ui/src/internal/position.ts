export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'bottom' | 'top';

export interface FloatingPosition {
  top: number;
  left: number;
  placement: Placement;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 8;

/**
 * Positions a floating element (fixed coordinates) next to its anchor, flipping to the other side
 * when there is not enough room and shifting to stay inside the viewport.
 */
export function computeFloatingPosition(
  anchor: DOMRect,
  floating: { width: number; height: number },
  placement: Placement,
  offset = 6,
  viewport: { width: number; height: number } = { width: window.innerWidth, height: window.innerHeight },
): FloatingPosition {
  const wantsTop = placement.startsWith('top');
  const spaceBelow = viewport.height - anchor.bottom - offset - VIEWPORT_MARGIN;
  const spaceAbove = anchor.top - offset - VIEWPORT_MARGIN;
  let side: 'top' | 'bottom' = wantsTop ? 'top' : 'bottom';
  if (side === 'bottom' && floating.height > spaceBelow && spaceAbove > spaceBelow) side = 'top';
  else if (side === 'top' && floating.height > spaceAbove && spaceBelow > spaceAbove) side = 'bottom';

  const align = placement.endsWith('-end') ? 'end' : placement.endsWith('-start') ? 'start' : 'center';
  let left =
    align === 'start' ? anchor.left : align === 'end' ? anchor.right - floating.width : anchor.left + anchor.width / 2 - floating.width / 2;
  left = Math.min(Math.max(left, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, viewport.width - floating.width - VIEWPORT_MARGIN));

  const top = side === 'bottom' ? anchor.bottom + offset : Math.max(VIEWPORT_MARGIN, anchor.top - offset - floating.height);
  const maxHeight = Math.max(120, side === 'bottom' ? spaceBelow : spaceAbove);
  const resolved = (align === 'center' ? side : `${side}-${align}`) as Placement;
  return { top, left, placement: resolved, maxHeight };
}
