import { useCallback, useSyncExternalStore } from 'react';

/** Subscribes to a CSS media query, e.g. useMediaQuery('(min-width: 1024px)'). */
export function useMediaQuery(query: string, serverFallback = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  const getSnapshot = useCallback(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : serverFallback), [query, serverFallback]);
  return useSyncExternalStore(subscribe, getSnapshot, () => serverFallback);
}

/** Matches the desk layout breakpoint: a persistent sidebar from 1024 px, an off-canvas drawer below. */
export const DESK_MEDIA_QUERY = '(min-width: 1024px)';

/** True when the user asked the system to minimise motion. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
