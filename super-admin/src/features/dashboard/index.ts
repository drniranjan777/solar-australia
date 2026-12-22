import { LayoutDashboard } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S02 Platform overview. */
const dashboard: FeatureModule = {
  id: 'dashboard',
  nav: [{ group: 'Overview', order: 10, label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard', permission: 'platform.dashboard.read' }],
  routes: [
    {
      path: '/dashboard',
      handle: { title: 'Platform overview', permission: 'platform.dashboard.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./DashboardPage')).default }),
    },
  ],
};

export default dashboard;
