import type { RouteObject } from 'react-router';
import type { RouteHandle } from '../../../app/types';
import { workspaceTab, type WorkspaceTabId } from './tabs';

/**
 * A job workspace tab as a route: the workspace layout (header, status, tabs) at `/jobs/:jobId` with
 * the tab as its child. Features register these in their FeatureModule routes, e.g.
 * `routes: [workspaceRoute('team', async () => ({ Component: (await import('./TeamTab')).default }))]`.
 */
export function workspaceRoute(id: WorkspaceTabId, lazy: NonNullable<RouteObject['lazy']>): RouteObject {
  const tab = workspaceTab(id);
  return {
    path: '/jobs/:jobId',
    lazy: async () => ({ Component: (await import('./WorkspaceLayout')).default }),
    children: [
      tab.path
        ? { path: tab.path, lazy, handle: { title: tab.label, permission: tab.permission } satisfies RouteHandle }
        : { index: true, lazy, handle: { title: tab.label, permission: tab.permission } satisfies RouteHandle },
    ],
  };
}
