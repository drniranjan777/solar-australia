import { Send } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S17 Email & SMS and S17-A Edit notification template. The message log lives on /notifications (UI-11). */
const communications: FeatureModule = {
  id: 'communications',
  nav: [
    {
      group: 'Configuration',
      order: 120,
      label: 'Email & SMS',
      icon: Send,
      to: '/communications',
      // Auditors read S17 and the message log.
      permission: ['platform.communications.manage', 'platform.audit.read'],
      activePaths: ['/communications/'],
    },
  ],
  routes: [
    {
      path: '/communications',
      handle: { title: 'Email & SMS', permission: ['platform.communications.manage', 'platform.audit.read'] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CommunicationsPage')).default }),
    },
    {
      path: '/communications/templates/:templateKey',
      handle: { title: 'Edit notification template', permission: ['platform.communications.manage', 'platform.audit.read'] } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./TemplatePage')).default }),
    },
  ],
};

export default communications;
