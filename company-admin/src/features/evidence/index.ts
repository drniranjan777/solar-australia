import type { RouteObject } from 'react-router';
import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { workspaceRoute } from '../jobs/workspace/routes';

/**
 * Evidence (company-admin-2 C13 Photos & serials tab, C14/C39/C41/C42 evidence viewer inside the job
 * workspace, UI-CA-06 Evidence review). C11 serial data is served by GET /jobs/:jobId/evidence/serial-register
 * for the Equipment tab; components here are exported for the review and audit pages.
 */
const photos: RouteObject = workspaceRoute('photos', async () => ({ Component: (await import('./GalleryTab')).default }));
photos.children = [
  ...(photos.children ?? []),
  {
    path: 'photos/:assetId',
    lazy: async () => ({ Component: (await import('./EvidenceViewer')).default }),
    handle: { title: 'Evidence', permission: ['evidence.review', 'evidence.return', 'evidence.view_original'] } satisfies RouteHandle,
  },
];

const evidence: FeatureModule = {
  id: 'evidence',
  nav: [NAV_ITEMS.evidence],
  routes: [
    photos,
    {
      path: '/evidence',
      lazy: async () => ({ Component: (await import('./EvidenceReviewPage')).default }),
      handle: { title: 'Evidence review', permission: ['evidence.review', 'evidence.return'] } satisfies RouteHandle,
    },
  ],
};

export default evidence;
