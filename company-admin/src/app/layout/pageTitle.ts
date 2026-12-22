import { useEffect, useSyncExternalStore } from 'react';

/**
 * Page-state titles (company-admin-3 C23/C35/C36/C47/C49): one route serves several screens, so the page
 * names the current screen ("Payment confirmed", "Invoice INV-881") once its data has loaded. The header
 * breadcrumb and document.title use this in place of the route's static `handle.title`; it is cleared when
 * the page unmounts.
 */
let current: string | undefined;
const listeners = new Set<() => void>();

function set(title: string | undefined): void {
  if (current === title) return;
  current = title;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current page-state title, if a page set one. */
export function usePageTitleOverride(): string | undefined {
  return useSyncExternalStore(subscribe, () => current, () => undefined);
}

/** Names the current screen; pass undefined while loading to keep the route title. */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    set(title);
  }, [title]);
  useEffect(() => () => set(undefined), []);
}
