import { WalletCards } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S05 Plans & pricing and S06 Set the STC fee (platform.plans.manage). */
const plans: FeatureModule = {
  id: 'plans',
  nav: [{ group: 'Overview', order: 40, label: 'Plans & pricing', icon: WalletCards, to: '/plans', permission: 'platform.plans.manage' }],
  routes: [
    {
      path: '/plans',
      handle: { title: 'Plans & pricing', permission: 'platform.plans.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./PlansPage')).default }),
    },
    {
      path: '/plans/new',
      handle: { title: 'Set the STC fee', permission: 'platform.plans.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./PlanFeePage')).default }),
    },
    {
      path: '/plans/:planId/fee',
      handle: { title: 'Set the STC fee', permission: 'platform.plans.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./PlanFeePage')).default }),
    },
  ],
};

export default plans;
