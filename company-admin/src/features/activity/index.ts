import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C30 company Activity (`/activity`): immutable event history with filters and CSV export, and the
 * location data access log (BRD p14). The sidebar entry (order 170) comes from app/navItems.ts.
 */
const activity: FeatureModule = {
  id: 'activity',
  routes: [
    {
      path: '/activity',
      handle: { title: 'Activity', permission: 'activity.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ActivityPage')).default }),
    },
  ],
};

export default activity;
