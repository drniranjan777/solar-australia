import { createElement } from 'react';
import { AccountSecurityPage } from '@solara/web-auth';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** The signed-in administrator's own security page (C37 layout), linked from the sidebar user block. */
const account: FeatureModule = {
  id: 'account',
  routes: [
    {
      path: '/account/security',
      handle: { title: 'Account security' } satisfies RouteHandle,
      element: createElement(AccountSecurityPage),
    },
  ],
};

export default account;
