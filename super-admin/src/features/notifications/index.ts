import { Bell } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** UI-11 Notifications: the platform inbox and (for communications managers and auditors) the message log. */
const notifications: FeatureModule = {
  id: 'notifications',
  nav: [
    {
      group: 'Operations',
      order: 150,
      label: 'Notifications',
      icon: Bell,
      to: '/notifications',
    },
  ],
  routes: [
    {
      path: '/notifications',
      handle: { title: 'Notifications' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./NotificationsPage')).default }),
    },
  ],
};

export default notifications;
