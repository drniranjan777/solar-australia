import { CreditCard, Receipt } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** UI-05 Transactions, S16 Transaction review and S15 Payment settings. */
const payments: FeatureModule = {
  id: 'payments',
  nav: [
    { group: 'Configuration', order: 90, label: 'Transactions', icon: Receipt, to: '/transactions', permission: 'platform.payments.read' },
    { group: 'Configuration', order: 100, label: 'Payments', icon: CreditCard, to: '/payments/settings', permission: ['platform.payments.read', 'platform.payments.manage'], activePaths: ['/payments'] },
  ],
  routes: [
    {
      path: '/transactions',
      handle: { title: 'Transactions', permission: 'platform.payments.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TransactionsPage')).default }),
    },
    {
      path: '/transactions/:transactionId',
      handle: { title: 'Transaction review', permission: 'platform.payments.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TransactionReviewPage')).default }),
    },
    {
      path: '/payments/settings',
      handle: { title: 'Payment settings', permission: ['platform.payments.read', 'platform.payments.manage'] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./PaymentSettingsPage')).default }),
    },
  ],
};

export default payments;
