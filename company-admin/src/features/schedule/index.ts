import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** Crew schedule (company-admin-1 C31): `/schedule?view=day|week&date=&roles=&memberIds=`. */
const schedule: FeatureModule = {
  id: 'schedule',
  nav: [NAV_ITEMS.schedule],
  routes: [
    {
      path: '/schedule',
      handle: { title: 'Crew schedule', permission: 'schedule.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SchedulePage')).default }),
    },
  ],
};

export default schedule;
