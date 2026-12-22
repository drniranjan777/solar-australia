import { BookOpen } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S14 STC usage ledger, S14-A credit adjustment review and S25 adjust company credits. */
const ledger: FeatureModule = {
  id: 'ledger',
  nav: [
    {
      group: 'Configuration',
      order: 80,
      label: 'Usage ledger',
      icon: BookOpen,
      to: '/ledger',
      permission: 'platform.ledger.read',
      activePaths: ['/ledger', '/companies/:companyId/credits/adjust'],
    },
  ],
  routes: [
    {
      path: '/ledger',
      handle: { title: 'STC usage ledger', permission: 'platform.ledger.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./LedgerPage')).default }),
    },
    {
      path: '/ledger/adjustments/:adjustmentId',
      handle: { title: 'Credit adjustment', permission: ['platform.ledger.read', 'platform.ledger.adjust', 'platform.ledger.approve'] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./AdjustmentReviewPage')).default }),
    },
    {
      path: '/ledger/adjust',
      handle: { title: 'Adjust company credits', permission: 'platform.ledger.adjust' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./AdjustCreditsPage')).default }),
    },
    {
      path: '/companies/:companyId/credits/adjust',
      handle: { title: 'Adjust company credits', permission: 'platform.ledger.adjust' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./AdjustCreditsPage')).default }),
    },
  ],
};

export default ledger;
