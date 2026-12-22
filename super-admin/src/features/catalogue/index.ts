import { Boxes } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * Equipment catalogue (S08 list, S09 product details, S10 import, S24 confirm import). Reading needs
 * platform.catalogue.read; adding, importing, verifying and retiring need platform.catalogue.manage
 * (enforced by the API; the pages hide those controls without it).
 */
const catalogue: FeatureModule = {
  id: 'catalogue',
  nav: [{ group: 'Configuration', order: 60, label: 'Equipment', icon: Boxes, to: '/catalogue', permission: 'platform.catalogue.read', activePaths: ['/catalogue'] }],
  routes: [
    {
      path: '/catalogue',
      handle: { title: 'Equipment catalogue', permission: 'platform.catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CataloguePage')).default }),
    },
    {
      path: '/catalogue/new',
      handle: { title: 'Add product', permission: 'platform.catalogue.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ProductPage')).default }),
    },
    {
      path: '/catalogue/import',
      handle: { title: 'Import equipment', permission: 'platform.catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ImportPage')).default }),
    },
    {
      path: '/catalogue/import/:importId',
      handle: { title: 'Import equipment', permission: 'platform.catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ImportPage')).default }),
    },
    {
      path: '/catalogue/import/:importId/confirm',
      handle: { title: 'Confirm import', permission: 'platform.catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ConfirmImportPage')).default }),
    },
    {
      path: '/catalogue/:productId',
      handle: { title: 'Product details', permission: 'platform.catalogue.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ProductPage')).default }),
    },
  ],
};

export default catalogue;
