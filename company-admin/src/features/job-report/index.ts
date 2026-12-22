import type { RouteObject } from 'react-router';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { workspaceRoute } from '../jobs/workspace/routes';

/**
 * Report and export (company-admin-2 C19 + UI-JW-10 draft state; company-admin-3 C48 final pack preview).
 * Both render inside the job workspace under the Report tab.
 */
const report: RouteObject = workspaceRoute('report', async () => ({ Component: (await import('./ReportTab')).default }));
report.children = [
  ...(report.children ?? []),
  {
    path: 'report/:packVersion',
    lazy: async () => ({ Component: (await import('./PackPreviewPage')).default }),
    handle: { title: 'Final pack preview', permission: 'reports.download' } satisfies RouteHandle,
  },
];

const feature: FeatureModule = { id: 'job-report', routes: [report] };

export default feature;
