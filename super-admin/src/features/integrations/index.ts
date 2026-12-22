import { Plug } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

const VIEW = ['platform.integrations.manage', 'platform.payments.read', 'platform.communications.manage'] as const;

/** UI-12 Integrations and UI-12-A Integration detail (maps, push, file storage, approved equipment data). */
const integrations: FeatureModule = {
  id: 'integrations',
  nav: [
    {
      group: 'Configuration',
      order: 110,
      label: 'Integrations',
      icon: Plug,
      to: '/integrations',
      permission: 'platform.integrations.manage',
      activePaths: ['/integrations/'],
    },
  ],
  routes: [
    {
      path: '/integrations',
      handle: { title: 'Integrations', permission: [...VIEW] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./IntegrationsPage')).default }),
    },
    {
      path: '/integrations/:integrationKey',
      handle: { title: 'Integration', permission: [...VIEW] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./IntegrationDetailPage')).default }),
    },
  ],
};

export default integrations;
