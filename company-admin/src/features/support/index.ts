import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C51 Support requests: the company's decision on temporary platform support access (BRD p4–5).
 * `support.approve` only. The Notifications nav entry is active on /support/* (app/navItems.ts).
 */
const support: FeatureModule = {
  id: 'support',
  routes: [
    {
      path: '/support',
      handle: { title: 'Support requests', permission: 'support.approve' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SupportListPage')).default }),
    },
    {
      path: '/support/:requestId',
      handle: { title: 'Support request', permission: 'support.approve' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SupportRequestPage')).default }),
    },
  ],
};

export default support;
