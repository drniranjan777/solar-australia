import { wizardSteps as teamSteps } from '../../job-team/wizardSteps';
import type { WizardStepDefinition } from './types';

/** Core steps of the job wizard (C03–C06, C38). */
export const CORE_WIZARD_STEPS: readonly WizardStepDefinition[] = [
  { id: 'customer', label: 'Customer', order: 10, path: 'customer', statusKey: 'customer', lazy: async () => ({ Component: (await import('./CustomerStep')).default }) },
  { id: 'site', label: 'Site', order: 20, path: 'site', statusKey: 'site', lazy: async () => ({ Component: (await import('./SiteStep')).default }) },
  { id: 'equipment', label: 'Equipment', order: 30, path: 'equipment', statusKey: 'equipment', lazy: async () => ({ Component: (await import('./EquipmentStep')).default }) },
  { id: 'details', label: 'Job details', order: 40, path: 'details', statusKey: 'details', lazy: async () => ({ Component: (await import('./DetailsStep')).default }) },
  { id: 'validation', label: 'Validation', order: 90, path: 'validation', statusKey: 'review', lazy: async () => ({ Component: (await import('./ValidationStep')).default }) },
];

/** Every wizard step in order: core steps plus those registered by job-team. */
export function wizardSteps(extra: readonly WizardStepDefinition[] = teamSteps): WizardStepDefinition[] {
  const ids = new Set(CORE_WIZARD_STEPS.map((s) => s.id));
  return [...CORE_WIZARD_STEPS, ...extra.filter((s) => !ids.has(s.id))].sort((a, b) => a.order - b.order);
}

/**
 * Steps shown in the stepper. C38 Validation is reached from links (C02 drafts, C08, the stepper's red
 * steps) and has no step bar of its own (company-admin-1 C38), so it is a route but not a stepper step.
 */
export function stepperSteps(all: readonly WizardStepDefinition[] = wizardSteps()): WizardStepDefinition[] {
  return all.filter((s) => s.id !== 'validation');
}

/** Steps C03–C06 and C38 need jobs.create or jobs.edit to change anything; C07/C08 need jobs.assign. */
export const CORE_EDIT_STEP_IDS: ReadonlySet<string> = new Set(CORE_WIZARD_STEPS.map((s) => s.id));

/** Backend wizard step (jobs.wizard_step) → route segment. */
export function stepSegmentFor(step: string, steps: readonly WizardStepDefinition[] = wizardSteps()): string {
  if (step === 'review') return 'validation';
  return steps.find((s) => s.id === step)?.path ?? 'customer';
}
