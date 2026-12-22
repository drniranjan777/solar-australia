import type { RouteObject } from 'react-router';
import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { workspaceRoute } from '../jobs/workspace/routes';

/**
 * Job documents (company-admin-2 C17 tab, C34 review and upload mode, UI-CA-08 company documents).
 * C34 renders inside the job workspace under the Documents tab.
 */
const jobDocuments: RouteObject = workspaceRoute('documents', async () => ({ Component: (await import('./JobDocumentsTab')).default }));
const review = async () => ({ Component: (await import('./DocumentReviewPage')).default });
jobDocuments.children = [
  ...(jobDocuments.children ?? []),
  { path: 'documents/new', lazy: review, handle: { title: 'Upload document', permission: 'documents.upload' } satisfies RouteHandle },
  { path: 'documents/:documentId', lazy: review, handle: { title: 'Document', permission: 'documents.read' } satisfies RouteHandle },
];

const documents: FeatureModule = {
  id: 'documents',
  nav: [NAV_ITEMS.documents],
  routes: [
    jobDocuments,
    {
      path: '/documents',
      lazy: async () => ({ Component: (await import('./DocumentsPage')).default }),
      handle: { title: 'Documents', permission: 'documents.read' } satisfies RouteHandle,
    },
  ],
};

export default documents;
