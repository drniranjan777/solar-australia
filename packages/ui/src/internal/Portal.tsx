import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders children into document.body (or a given container). Rendering synchronously keeps the
 * portal content mounted in the same commit as its owner, so focus effects can find it.
 */
export function Portal({ children, container }: { children: ReactNode; container?: HTMLElement | null }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, container ?? document.body);
}
