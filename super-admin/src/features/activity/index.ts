import { History } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S18 Activity log, S18-A Activity event and UI-10 (same route), plus the location access log (BRD p14). */
const activity: FeatureModule = {
  id: 'activity',
  nav: [{ group: 'Operations', order: 140, label: 'Activity', icon: History, to: '/activity', permission: 'platform.audit.read' }],
  routes: [
    {
      path: '/activity',
      handle: { title: 'Activity log', permission: 'platform.audit.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ActivityLogPage')).default }),
    },
    {
      path: '/activity/:eventId',
      handle: { title: 'Activity event', permission: 'platform.audit.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ActivityEventPage')).default }),
    },
  ],
};

export default activity;
