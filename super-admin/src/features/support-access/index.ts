import { ShieldCheck } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S20 Support access and S20-A Support request (platform view). */
const supportAccess: FeatureModule = {
  id: 'support-access',
  nav: [
    {
      group: 'Operations',
      order: 160,
      label: 'Support access',
      icon: ShieldCheck,
      to: '/support-access',
      permission: 'platform.support.request',
      activePaths: ['/support-access/'],
    },
  ],
  routes: [
    {
      path: '/support-access',
      handle: { title: 'Support access', permission: 'platform.support.request' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SupportAccessPage')).default }),
    },
    {
      path: '/support-access/:requestId',
      handle: { title: 'Support request', permission: 'platform.support.request' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SupportRequestPage')).default }),
    },
  ],
};

export default supportAccess;
