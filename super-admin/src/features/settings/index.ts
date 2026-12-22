import { Settings } from 'lucide-react';
import type { PermissionCode } from '@solara/api-client';
import type { FeatureModule, RouteHandle } from '../../app/types';

const READINESS: readonly PermissionCode[] = ['platform.readiness.manage', 'platform.readiness.approve'];
const DECLARATIONS = ['platform.declarations.manage', 'platform.declarations.publish'] as const;

/**
 * S21 Platform settings (UI-13 folded in): settings registry and job types (any platform user reads them;
 * changes need platform.settings.manage), the release readiness register, terms of use versions and
 * declaration wording on settings sub-routes.
 */
const settings: FeatureModule = {
  id: 'settings',
  nav: [
    {
      group: 'Operations',
      order: 170,
      label: 'Settings',
      icon: Settings,
      to: '/settings',
      // Readiness and declaration approvers reach their sub-pages from here; every platform user can read S21.
      permission: ['platform.settings.manage', ...READINESS, ...DECLARATIONS],
      activePaths: ['/settings/'],
    },
  ],
  routes: [
    {
      path: '/settings',
      handle: { title: 'Platform settings' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SettingsPage')).default }),
    },
    {
      path: '/settings/readiness',
      handle: { title: 'Release readiness', permission: [...READINESS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ReadinessPage')).default }),
    },
    {
      path: '/settings/readiness/:itemId',
      handle: { title: 'Readiness item', permission: [...READINESS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./ReadinessItemPage')).default }),
    },
    {
      path: '/settings/terms',
      handle: { title: 'Terms of use', permission: [...READINESS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TermsPage')).default }),
    },
    {
      path: '/settings/terms/:termsId',
      handle: { title: 'Terms version', permission: [...READINESS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TermsDetailPage')).default }),
    },
    {
      path: '/settings/declarations',
      handle: { title: 'Declaration wording', permission: [...DECLARATIONS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./DeclarationsPage')).default }),
    },
    {
      path: '/settings/declarations/:declarationId',
      handle: { title: 'Declaration wording', permission: [...DECLARATIONS] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./DeclarationDetailPage')).default }),
    },
  ],
};

export default settings;
