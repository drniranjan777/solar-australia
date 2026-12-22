import type { RouteObject } from 'react-router';
import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { workspaceRoute } from '../jobs/workspace/routes';

/**
 * Review (company-admin-2 C15 Request a correction / UI-JW-09 Audit tab, C40 issue detail, C44 Review
 * resubmission, C45 Verify and approve, C18 Review queue; company-admin-1 UI-CA-09 Audit issues).
 */
// compliance.assess also reads issues (compliance holds) server-side.
const READERS: RouteHandle['permission'] = ['evidence.review', 'evidence.return', 'jobs.approve', 'compliance.assess'];

const audit: RouteObject = workspaceRoute('audit', async () => ({ Component: (await import('./AuditTab')).default }));
audit.children = [
  ...(audit.children ?? []),
  {
    path: 'audit/:issueId',
    lazy: async () => ({ Component: (await import('./IssueDetailPage')).default }),
    handle: { title: 'Issue', permission: READERS } satisfies RouteHandle,
  },
  {
    path: 'audit/:issueId/review',
    lazy: async () => ({ Component: (await import('./ReviewResubmissionPage')).default }),
    handle: { title: 'Review resubmission', permission: ['evidence.review', 'evidence.return', 'jobs.approve'] } satisfies RouteHandle,
  },
  {
    path: 'audit/:issueId/verify',
    lazy: async () => ({ Component: (await import('./VerifyPage')).default }),
    handle: { title: 'Verify and approve', permission: ['evidence.review', 'jobs.approve'] } satisfies RouteHandle,
  },
];

const review: FeatureModule = {
  id: 'review',
  nav: [NAV_ITEMS.reviewQueue, NAV_ITEMS.auditIssues],
  routes: [
    audit,
    {
      path: '/review-queue',
      lazy: async () => ({ Component: (await import('./ReviewQueuePage')).default }),
      handle: { title: 'Review queue', permission: ['evidence.review', 'evidence.return', 'jobs.approve'] } satisfies RouteHandle,
    },
    {
      path: '/audit-issues',
      lazy: async () => ({ Component: (await import('./AuditIssuesPage')).default }),
      handle: { title: 'Audit issues', permission: READERS } satisfies RouteHandle,
    },
  ],
};

export default review;
