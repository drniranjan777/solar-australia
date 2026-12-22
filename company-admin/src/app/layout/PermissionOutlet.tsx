import { Outlet, useMatches } from 'react-router';
import type { RouteHandle } from '../types';
import { holdsAny } from '../navigation';
import { useShell } from '../shellContext';
import { ForbiddenPage } from './PageStates';

/** Renders the matched page, or the 403 state when a matched route's `handle.permission` is not held. */
export function PermissionOutlet() {
  const matches = useMatches();
  const { granted } = useShell();
  const denied = matches.some((match) => {
    const handle = match.handle as RouteHandle | undefined;
    return handle?.permission !== undefined && !holdsAny(granted, handle.permission);
  });
  return denied ? <ForbiddenPage /> : <Outlet />;
}
