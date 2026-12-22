import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * Company billing (wave 3c; company-admin-3 C21, C22, C23, C35, C36, C46, C47, C49 and UI-11).
 * C23 / C36 / C47 / C49 share one route and are chosen by the payment's purpose and verified status.
 */
const billing: FeatureModule = {
  id: 'billing',
  nav: [NAV_ITEMS.billing],
  routes: [
    {
      path: '/billing',
      lazy: async () => ({ Component: (await import('./BillingPage')).default }),
      handle: { title: 'Billing and usage', permission: 'billing.read' } satisfies RouteHandle,
    },
    {
      path: '/billing/checkout/:billingEventId',
      lazy: async () => ({ Component: (await import('./CheckoutPage')).default }),
      handle: { title: 'Review payment', permission: 'billing.read' } satisfies RouteHandle,
    },
    {
      path: '/billing/payments/:paymentId',
      lazy: async () => ({ Component: (await import('./PaymentPage')).default }),
      handle: { title: 'Payment', permission: 'billing.read' } satisfies RouteHandle,
    },
    {
      path: '/billing/invoices/:invoiceId',
      lazy: async () => ({ Component: (await import('./InvoicePage')).default }),
      handle: { title: 'Invoice', permission: 'billing.read' } satisfies RouteHandle,
    },
    {
      path: '/billing/credits/buy',
      lazy: async () => ({ Component: (await import('./BuyCreditsPage')).default }),
      handle: { title: 'Buy STC credits', permission: 'billing.credits' } satisfies RouteHandle,
    },
  ],
};

export default billing;
