import { useEffect } from 'react';
import { Outlet, useMatches } from 'react-router';
import type { RouteHandle } from '../types';

export const APP_TITLE = 'Solara Super Admin';

/** Title of the deepest matched route that declares `handle.title`. */
export function useRouteTitle(): string | undefined {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const match = matches[index]!;
    const handle = match.handle as RouteHandle | undefined;
    const title = typeof handle?.title === 'function' ? handle.title(match.data) : handle?.title;
    if (title) return title;
  }
  return undefined;
}

/** Root route element: keeps document.title as "{title} • Solara Super Admin". */
export function DocumentTitleRoot() {
  const title = useRouteTitle();
  useEffect(() => {
    document.title = title ? `${title} • ${APP_TITLE}` : APP_TITLE;
  }, [title]);
  return <Outlet />;
}
