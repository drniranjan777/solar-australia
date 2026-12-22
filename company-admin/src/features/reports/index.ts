import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C27 Operations reports with the UI-12 installation list (company-admin-3). operations.read shows
 * the whole report; reports.download alone shows the installation list within the jobs.read scope.
 */
const feature: FeatureModule = {
  id: 'reports',
  nav: [NAV_ITEMS.reports],
  routes: [
    {
      path: '/reports',
      lazy: async () => ({
        Component: (await import('./ReportsPage')).default,
      }),
      handle: {
        title: 'Operations reports',
        permission: ['operations.read', 'reports.download'],
      } satisfies RouteHandle,
    },
  ],
};

export default feature;
