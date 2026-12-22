import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C24 Team members (`/team`), C25 Invite a team member (`/team/invite`) and its edit mode
 * (`/team/:memberId`). The API enforces team.read / team.invite / team.manage again.
 */
const team: FeatureModule = {
  id: 'team',
  nav: [NAV_ITEMS.team],
  routes: [
    {
      path: '/team',
      handle: { title: 'Team members', permission: 'team.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TeamPage')).default }),
    },
    {
      path: '/team/invite',
      handle: { title: 'Invite a team member', permission: 'team.invite' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./MemberFormPage')).default }),
    },
    {
      path: '/team/:memberId',
      handle: { title: 'Team member', permission: 'team.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./MemberFormPage')).default }),
    },
  ],
};

export default team;
