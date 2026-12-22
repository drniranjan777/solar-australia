import type { WizardStepDefinition } from '../jobs/wizard/types';

/**
 * Job wizard steps contributed by the job-team feature: C07 Team and assignments (order 50) and C08
 * Review and assign (order 60). The jobs wizard frame merges these with its core steps by `order`.
 * Viewing needs jobs.read; the steps disable their actions without jobs.assign.
 */
export const wizardSteps: WizardStepDefinition[] = [
  {
    id: 'team',
    label: 'Team and assignments',
    order: 50,
    path: 'team',
    statusKey: 'team',
    permission: ['jobs.assign', 'jobs.read'],
    lazy: async () => ({ Component: (await import('./TeamStep')).default }),
  },
  {
    id: 'dispatch',
    label: 'Review and assign',
    order: 60,
    path: 'review',
    statusKey: 'review',
    permission: ['jobs.assign', 'jobs.read'],
    lazy: async () => ({ Component: (await import('./DispatchStep')).default }),
  },
];
