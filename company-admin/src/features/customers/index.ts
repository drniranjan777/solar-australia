import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C32 Customers (`/customers`, also the customer picker of the job wizard with `?select=job`) and
 * UI-CA-03 Customer detail (`/customers/:customerId`). Reading needs customers.read; editing needs
 * customers.manage and contact values customers.contact_details (enforced again by the API).
 */
const customers: FeatureModule = {
  id: 'customers',
  nav: [NAV_ITEMS.customers],
  routes: [
    {
      path: '/customers',
      handle: { title: 'Customers', permission: 'customers.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CustomersPage')).default }),
    },
    {
      path: '/customers/:customerId',
      handle: { title: 'Customer', permission: 'customers.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CustomerDetailPage')).default }),
    },
  ],
};

export default customers;
