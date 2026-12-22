import { NAV_ITEMS } from '../../app/navItems';
import type { PermissionCode } from '@solara/api-client';
import type { FeatureModule, RouteHandle } from '../../app/types';

const ROLE_VIEWERS: PermissionCode[] = ['roles.read', 'roles.manage'];

/**
 * C26 Roles & permissions (`/roles`, `/roles/:roleId`) and C50 Create a custom role (`/roles/new`).
 * Viewing needs roles.read or roles.manage; creating and editing need roles.manage (enforced again by
 * the API, with step-up).
 */
const roles: FeatureModule = {
  id: 'roles',
  // NAV_ITEMS.roles lists roles.read and roles.manage: readers see the page, only managers edit.
  nav: [NAV_ITEMS.roles],
  routes: [
    {
      path: '/roles',
      handle: { title: 'Roles & permissions', permission: ROLE_VIEWERS } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./RolesPage')).default }),
    },
    {
      path: '/roles/new',
      handle: { title: 'Create a custom role', permission: 'roles.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CreateRolePage')).default }),
    },
    {
      path: '/roles/:roleId',
      handle: { title: 'Roles & permissions', permission: ROLE_VIEWERS } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./RolesPage')).default }),
    },
  ],
};

export default roles;
