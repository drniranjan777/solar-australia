import { useContext, useMemo } from 'react';
import { matchRoutes, UNSAFE_DataRouterContext } from 'react-router';

/**
 * True when the app router has a route (other than the catch-all 404) for the path. Links into screens
 * that a later wave registers (photos, audit) are hidden until their route exists, so no link leads to 404.
 */
export function useRouteExists(): (path: string) => boolean {
  const ctx = useContext(UNSAFE_DataRouterContext);
  const routes = ctx?.router.routes;
  return useMemo(
    () => (path: string) => {
      if (!routes) return false;
      const pathname = path.split(/[?#]/)[0]!;
      const matches = matchRoutes(routes, pathname);
      const leaf = matches?.at(-1)?.route;
      return Boolean(leaf && leaf.path !== '*');
    },
    [routes],
  );
}
