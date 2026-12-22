import type { RouteObject } from 'react-router';
import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * STC estimates (company-admin-2 C20 inside the job workspace, UI-CA-10 STC calculator).
 * C20 has no tab of its own; the workspace should highlight Equipment for it (see sharedChangesNeeded).
 */
const jobEstimate: RouteObject = {
  path: '/jobs/:jobId',
  lazy: async () => ({ Component: (await import('../jobs/workspace/WorkspaceLayout')).default }),
  children: [
    {
      path: 'estimate',
      lazy: async () => ({ Component: (await import('./EstimatePage')).default }),
      handle: { title: 'Estimate', permission: 'estimates.read' } satisfies RouteHandle,
    },
  ],
};

const estimates: FeatureModule = {
  id: 'estimates',
  nav: [NAV_ITEMS.calculator],
  routes: [
    jobEstimate,
    {
      path: '/calculator',
      lazy: async () => ({ Component: (await import('./CalculatorPage')).default }),
      handle: { title: 'STC calculator', permission: 'estimates.calculate' } satisfies RouteHandle,
    },
  ],
};

export default estimates;
