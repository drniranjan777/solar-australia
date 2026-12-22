import { createElement } from 'react';
import { AccountSecurityPage } from '@solara/web-auth';
import type { FeatureModule, RouteHandle } from '../../app/types';

export const ACCOUNT_SECURITY_ROUTE = '/settings/security';

/**
 * The signed-in member's own security page (C37, any member), linked from the sidebar user block.
 * It sits under /settings, so the Settings nav entry is highlighted when the user can see it.
 */
const account: FeatureModule = {
  id: 'account',
  routes: [
    {
      path: ACCOUNT_SECURITY_ROUTE,
      handle: { title: 'Account security' } satisfies RouteHandle,
      element: createElement(AccountSecurityPage),
    },
  ],
};

export default account;
