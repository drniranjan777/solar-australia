import { Globe } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** What arrives from the public website: demo and contact requests, and company sign-ups. */
const website: FeatureModule = {
  id: 'website',
  nav: [
    {
      group: 'Operations',
      order: 155,
      label: 'Website',
      icon: Globe,
      to: '/website',
      permission: 'platform.companies.read',
    },
  ],
  routes: [
    {
      path: '/website',
      handle: { title: 'Website', permission: 'platform.companies.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./WebsitePage')).default }),
    },
  ],
};

export default website;
