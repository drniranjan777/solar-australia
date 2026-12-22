import { ChartNoAxesCombined } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S19 Platform reports (UI-09), including pilot measure baselines. */
const reports: FeatureModule = {
  id: 'reports',
  nav: [{ group: 'Operations', order: 130, label: 'Reports', icon: ChartNoAxesCombined, to: '/reports', permission: 'platform.reports.read' }],
  routes: [
    {
      path: '/reports',
      handle: { title: 'Platform reports', permission: 'platform.reports.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ReportsPage')).default }),
    },
  ],
};

export default reports;
