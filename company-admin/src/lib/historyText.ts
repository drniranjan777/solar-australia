import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router';

/**
 * Free-text list search (customer names, emails, mobiles, addresses, NMIs) is personal information, so it
 * is kept in the browser history entry's state and never written to the address bar, bookmarks or server
 * logs (company-admin-1 §0.7, C32; BRD p14). Tab, filters, sort and page stay in the URL.
 */
export interface HistoryTextState {
  q?: string;
}

/** The search text carried by a location's history state. */
export function historyText(location: Pick<Location, 'state'>): string {
  const state = location.state as HistoryTextState | null | undefined;
  return typeof state?.q === 'string' ? state.q : '';
}

/** State to pass with a link or navigate() so the next page keeps the search text. */
export function withHistoryText(q: string): HistoryTextState | undefined {
  return q ? { q } : undefined;
}

/**
 * `[q, setQ]` for a list page. A `?q=` found in the URL (old bookmark or link) is moved into the history
 * state and removed from the address bar. setQ replaces the current entry and resets the page.
 */
export function useHistoryText(): [string, (value: string) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const fromUrl = new URLSearchParams(location.search).get('q');

  useEffect(() => {
    if (fromUrl === null) return;
    const next = new URLSearchParams(location.search);
    next.delete('q');
    const search = next.toString();
    void navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true, state: { ...((location.state as object | null) ?? {}), q: fromUrl.trim() || undefined } });
  }, [fromUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = fromUrl ?? historyText(location);
  const set = useCallback(
    (q: string) => {
      const next = new URLSearchParams(location.search);
      next.delete('q');
      next.delete('page');
      const search = next.toString();
      void navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true, state: { ...((location.state as object | null) ?? {}), q: q.trim() || undefined } });
    },
    [location, navigate],
  );
  return [value, set];
}
