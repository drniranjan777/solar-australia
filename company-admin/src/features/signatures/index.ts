import type { RouteObject } from 'react-router';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { NAV_ITEMS } from '../../app/navItems';
import { workspaceRoute } from '../jobs/workspace/routes';

/** C43 lives inside the job workspace (header and tabs) as a child of `/jobs/:jobId`. */
const sendLinkRoute: RouteObject = {
  path: '/jobs/:jobId',
  lazy: async () => ({ Component: (await import('../jobs/workspace/WorkspaceLayout')).default }),
  children: [
    {
      path: 'signatures/customer/send',
      lazy: async () => ({ Component: (await import('./SendLinkPage')).default }),
      handle: { title: 'Send a signing link', permission: 'signatures.request' } satisfies RouteHandle,
    },
  ],
};

/**
 * Signatures and declarations (company-admin-2 C16, C43, UI-CA-07) and the public customer signing
 * page `/sign/:token` (field-app M19–M21, M39–M41, M54 on the web; no shell, no staff session).
 */
const signatures: FeatureModule = {
  id: 'signatures',
  nav: [NAV_ITEMS.signatures],
  routes: [
    workspaceRoute('signatures', async () => ({ Component: (await import('./SignaturesTab')).default })),
    sendLinkRoute,
    {
      path: '/signatures',
      lazy: async () => ({ Component: (await import('./SignaturesListPage')).default }),
      handle: { title: 'Signatures', permission: 'signatures.read' } satisfies RouteHandle,
    },
  ],
  publicRoutes: [
    {
      path: '/sign/closed',
      lazy: async () => ({ Component: (await import('./signing/SigningPage')).ClosedScreen }),
      handle: { title: 'Session closed' } satisfies RouteHandle,
    },
    {
      path: '/sign/:token',
      lazy: async () => ({ Component: (await import('./signing/SigningPage')).default }),
      handle: { title: 'Secure signing', pageManagesTitle: true } satisfies RouteHandle,
    },
  ],
};

export default signatures;
