import type { RouteObject } from 'react-router';
import { NAV_ITEMS } from '../../app/navItems';
import type { FeatureModule, RouteHandle } from '../../app/types';
import { wizardSteps } from './wizard/steps';
import { workspaceTab } from './workspace/tabs';

/**
 * Anyone who can read jobs may open the wizard: C03–C06 and C38 are read-only without jobs.create /
 * jobs.edit (the frame disables them) and C07/C08 act with jobs.assign (company-admin-1 C07/C08).
 */
const WIZARD_PERMISSION: RouteHandle['permission'] = ['jobs.read', 'jobs.create', 'jobs.edit', 'jobs.assign'];

/** `/jobs/:jobId/edit/*`: the wizard frame with every registered step (core and job-team). */
function wizardRoute(): RouteObject {
  return {
    path: '/jobs/:jobId/edit',
    lazy: async () => ({ Component: (await import('./wizard/WizardLayout')).default }),
    handle: { title: 'Edit job', permission: WIZARD_PERMISSION } satisfies RouteHandle,
    children: [
      // The frame redirects the bare `/edit` URL to the job's current step.
      { index: true, element: null },
      ...wizardSteps().map((s) => ({ path: s.path, lazy: s.lazy, handle: { title: s.label, permission: s.permission ?? WIZARD_PERMISSION } satisfies RouteHandle })),
    ],
  };
}

const tabHandle = (id: 'overview' | 'equipment' | 'activity') => {
  const tab = workspaceTab(id);
  return { title: tab.label, permission: tab.permission } satisfies RouteHandle;
};

/**
 * STC jobs (company-admin-1/2): C02 list (`/jobs`), C33 filters (`/jobs/filters`), the job wizard
 * (`/jobs/new`, `/jobs/:jobId/edit/<step>`: C03–C06, C38, plus job-team's C07/C08) and the job
 * workspace (`/jobs/:jobId`: C09 overview, C11 equipment, C30 activity; other tabs are registered by
 * their features with `workspaceRoute()` from ./workspace/routes).
 */
const jobs: FeatureModule = {
  id: 'jobs',
  nav: [NAV_ITEMS.jobs],
  routes: [
    {
      path: '/jobs',
      handle: { title: 'STC jobs', permission: 'jobs.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./JobsListPage')).default }),
    },
    {
      path: '/jobs/filters',
      handle: { title: 'Job filters', permission: 'jobs.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./JobFiltersPage')).default }),
    },
    {
      path: '/jobs/new',
      handle: { title: 'New job', permission: 'jobs.create' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./wizard/WizardLayout')).default }),
      children: [{ index: true, lazy: async () => ({ Component: (await import('./wizard/CustomerStep')).default }) }],
    },
    wizardRoute(),
    {
      path: '/jobs/:jobId',
      lazy: async () => ({ Component: (await import('./workspace/WorkspaceLayout')).default }),
      handle: { title: 'Job', permission: 'jobs.read' } satisfies RouteHandle,
      children: [
        { index: true, handle: tabHandle('overview'), lazy: async () => ({ Component: (await import('./workspace/OverviewTab')).default }) },
        { path: 'equipment', handle: tabHandle('equipment'), lazy: async () => ({ Component: (await import('./workspace/EquipmentTab')).default }) },
        { path: 'activity', handle: tabHandle('activity'), lazy: async () => ({ Component: (await import('./workspace/ActivityTab')).default }) },
      ],
    },
  ],
};

export default jobs;
export { workspaceRoute } from './workspace/routes';
export { WORKSPACE_TABS, type WorkspaceTab, type WorkspaceTabId } from './workspace/tabs';
export { useWizard } from './wizard/context';
export { useRouteExists } from './workspace/useRouteExists';
export type { WizardStepDefinition, WizardContextValue } from './wizard/types';
