import type { FeatureModule } from '../../app/types';
import { workspaceRoute } from '../jobs/workspace/routes';

/**
 * Job crew and work (company-admin-1 C07/C08 through ./wizardSteps.ts; company-admin-2 C10
 * Installation team and C12 Evidence requirements as job workspace tabs).
 */
const jobTeam: FeatureModule = {
  id: 'job-team',
  routes: [
    workspaceRoute('team', async () => ({ Component: (await import('./TeamTab')).default })),
    workspaceRoute('requirements', async () => ({ Component: (await import('./RequirementsTab')).default })),
  ],
};

export default jobTeam;
