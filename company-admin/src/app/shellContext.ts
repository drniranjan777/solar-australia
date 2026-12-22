import { createContext, useContext } from 'react';
import type { VisibleNavGroup } from './navigation';

export interface ShellContextValue {
  /** Sidebar groups visible to the signed-in user. */
  groups: VisibleNavGroup[];
  /** Permission codes held by the signed-in user. */
  granted: ReadonlySet<string>;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

/** Navigation and permissions of the protected shell (inside the protected layout only). */
export function useShell(): ShellContextValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error('useShell() must be used inside the protected Company Admin layout.');
  return value;
}
