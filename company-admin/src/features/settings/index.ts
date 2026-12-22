import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C28 Company settings (UI-14 folded in): profile, defaults, branding, partners and retailers
 * (BRD p18-06), notification policies, subscription and integration status. `settings.read` views,
 * `settings.manage` edits. `/settings/security` (C37) is registered by the account feature; the
 * sidebar entry (order 180) comes from app/navItems.ts.
 */
const settings: FeatureModule = {
  id: 'settings',
  routes: [
    {
      path: '/settings',
      handle: { title: 'Company settings', permission: 'settings.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SettingsPage')).default }),
    },
  ],
};

export default settings;
