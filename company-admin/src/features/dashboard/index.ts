import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** C01 Installation dashboard (company-admin-1; UI-CA-01). Requires dashboard.read; counts follow the jobs.read scope. */
const feature: FeatureModule = {
  id: 'dashboard',
  nav: [NAV_ITEMS.dashboard],
  routes: [
    {
      path: '/dashboard',
      lazy: async () => ({
        Component: (await import('./DashboardPage')).default,
      }),
      handle: {
        title: 'Installation dashboard',
        permission: 'dashboard.read',
      } satisfies RouteHandle,
    },
  ],
};

export default feature;
