import { useEffect } from 'react';
import { Outlet, useMatches } from 'react-router';
import { useAuth } from '@solara/api-client/react';
import type { RouteHandle } from '../types';
import { usePageTitleOverride } from './pageTitle';

export const APP_TITLE = 'Solara';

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

/** "{title} • {company} • Solara" (signed in) or "{title} • Solara" (public pages). */
export function documentTitle(title: string | undefined, company: string | null | undefined): string {
  return [title, company, APP_TITLE].filter(Boolean).join(' • ');
}

/** Root route element: keeps document.title in step with the matched route and the current company. */
export function DocumentTitleRoot() {
  const override = usePageTitleOverride();
  const routeTitle = useRouteTitle();
  const title = override ?? routeTitle;
  const matches = useMatches();
  const pageManaged = Boolean((matches[matches.length - 1]?.handle as RouteHandle | undefined)?.pageManagesTitle);
  const { status, me } = useAuth();
  const company = status === 'authenticated' ? me?.company?.tradingName : null;
  useEffect(() => {
    // Child effects run first: a page that manages its own title has already set it.
    if (pageManaged) return;
    document.title = documentTitle(title, company);
  }, [title, company, pageManaged]);
  return <Outlet />;
}
