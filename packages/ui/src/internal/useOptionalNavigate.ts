import { useInRouterContext, useLocation, useNavigate, type Location, type NavigateFunction } from 'react-router';

/**
 * Returns react-router's navigate function when rendered inside a router, otherwise null, so
 * components with optional links (tables, menus) also work outside a router (tests, gallery).
 * Router presence never changes for a mounted tree, so the conditional hook call is stable.
 */
export function useOptionalNavigate(): NavigateFunction | null {
  const inRouter = useInRouterContext();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- see above
  return inRouter ? useNavigate() : null;
}

/** The router location when rendered inside a router, otherwise null (see useOptionalNavigate). */
export function useOptionalLocation(): Location | null {
  const inRouter = useInRouterContext();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- router presence is fixed for a mounted tree
  return inRouter ? useLocation() : null;
}

/** Follows an in-app href: router navigation when available, otherwise a full page load. */
export function followHref(navigate: NavigateFunction | null, href: string, newTab = false): void {
  if (newTab) {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (navigate) {
    void navigate(href);
    return;
  }
  window.location.assign(href);
}
