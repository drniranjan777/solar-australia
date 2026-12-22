import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * UI-CA-05 Equipment catalogue: the platform catalogue, read-only for companies (BRD p4, p6), with model
 * and correction requests (catalogue.request). The sidebar entry (order 130) comes from app/navItems.ts.
 */
const catalogue: FeatureModule = {
  id: 'catalogue',
  routes: [
    {
      path: '/catalogue',
      handle: { title: 'Equipment catalogue', permission: 'catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CataloguePage')).default }),
    },
    {
      path: '/catalogue/:productId',
      handle: { title: 'Product details', permission: 'catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ProductPage')).default }),
    },
  ],
};

export default catalogue;
