import type { FeatureModule, RouteHandle } from '../../app/types';

/**
 * C29 Notifications (UI-13 folded in): the member's own feed, any signed-in member. The sidebar entry
 * ("Notifications", order 100, also active on /support/*) comes from app/navItems.ts.
 */
const notifications: FeatureModule = {
  id: 'notifications',
  routes: [
    {
      path: '/notifications',
      handle: { title: 'Notifications' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./NotificationsPage')).default }),
    },
  ],
};

export default notifications;
