import { Users } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** UI-03 Users & access: platform team and company administrators (platform.users.manage). */
const users: FeatureModule = {
  id: 'users',
  nav: [{ group: 'Overview', order: 30, label: 'Users & access', icon: Users, to: '/users', permission: 'platform.users.manage' }],
  routes: [
    {
      path: '/users',
      handle: { title: 'Users & access', permission: 'platform.users.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./UsersPage')).default }),
    },
  ],
};

export default users;
