import { lazy } from 'react';
import { ListChecks } from 'lucide-react';
import type { FeatureModule } from '../../app/types';
import { TEMPLATE_READ } from './vocabulary';

const TaskLibraryPage = lazy(() => import('./pages/TaskLibraryPage'));
const TaskDefinitionPage = lazy(() => import('./pages/TaskDefinitionPage'));
const ChecklistPreviewPage = lazy(() => import('./pages/ChecklistPreviewPage'));
const ChecklistTemplatesPage = lazy(() => import('./pages/ChecklistTemplatesPage'));
const ChecklistTemplateVersionsPage = lazy(() => import('./pages/ChecklistTemplateVersionsPage'));

/**
 * Task library and checklist templates (S11, S12, S13, UI-08, UI-08-A). `:templateId` under /tasks is a
 * checklist template version id; under /checklist-templates it is the template id.
 */
const tasks: FeatureModule = {
  id: 'tasks',
  nav: [
    {
      group: 'Configuration',
      order: 70,
      label: 'Task library',
      icon: ListChecks,
      to: '/tasks',
      permission: TEMPLATE_READ,
      activePaths: ['/tasks', '/checklist-templates'],
    },
  ],
  routes: [
    { path: 'tasks', handle: { title: 'Task library', permission: TEMPLATE_READ }, element: <TaskLibraryPage /> },
    { path: 'tasks/:templateId/definitions/new', handle: { title: 'New task', permission: TEMPLATE_READ }, element: <TaskDefinitionPage /> },
    { path: 'tasks/:templateId/definitions/:definitionId', handle: { title: 'Task definition', permission: TEMPLATE_READ }, element: <TaskDefinitionPage /> },
    { path: 'tasks/:templateId/preview', handle: { title: 'Preview checklist', permission: TEMPLATE_READ }, element: <ChecklistPreviewPage /> },
    { path: 'checklist-templates', handle: { title: 'Checklist templates', permission: TEMPLATE_READ }, element: <ChecklistTemplatesPage /> },
    { path: 'checklist-templates/:templateId', handle: { title: 'Checklist template', permission: TEMPLATE_READ }, element: <ChecklistTemplateVersionsPage /> },
  ],
};

export default tasks;
