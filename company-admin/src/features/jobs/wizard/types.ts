import type { RouteObject } from 'react-router';
import type { PermissionCode } from '@solara/api-client';
import type { JobValidation, JobView, ValidationSteps } from '../api';

/**
 * One step of the job wizard frame (company-admin-1 §0.8). Core steps live in ./steps.ts; the job-team
 * feature contributes its steps (C07 Team, C08 Dispatch check) through
 * `src/features/job-team/wizardSteps.ts`, which exports `wizardSteps: WizardStepDefinition[]`.
 */
export interface WizardStepDefinition {
  /** Stable id, e.g. "team". */
  id: string;
  /** Stepper label. */
  label: string;
  /** Position: customer 10, site 20, equipment 30, details 40, (team 50, dispatch 60), validation 90. */
  order: number;
  /** Route segment under `/jobs/:jobId/edit/`. */
  path: string;
  /** Key of `JobValidation.steps` that marks the step complete in the stepper. */
  statusKey?: keyof ValidationSteps;
  /** Lazy route module; its Component reads the wizard state with `useWizard()`. */
  lazy: NonNullable<RouteObject['lazy']>;
  /** Any-of permission needed to open the step (the API enforces it again). */
  permission?: PermissionCode | PermissionCode[];
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** What every wizard step receives from the frame through `useWizard()`. */
export interface WizardContextValue {
  /** Null on `/jobs/new` before the first save. */
  job: JobView | null;
  validation: JobValidation | null;
  steps: readonly WizardStepDefinition[];
  /** Id of the step being shown. */
  currentStepId: string;
  /** Route of the next / previous step (null at the ends). */
  nextPath: string | null;
  previousPath: string | null;
  /** After assignment every change needs a reason (C03–C06 rule); steps send `reason` with their save. */
  reasonRequired: boolean;
  reason: string;
  setReason: (reason: string) => void;
  /** Autosave pill state shown in the frame header. */
  saveState: SaveState;
  setSaveState: (state: SaveState) => void;
  /** Reloads the job after a 409 so the user sees the other person's changes. */
  reload: () => Promise<void>;
  /**
   * True when the user can view but not change the current step (C03–C06 and C38 without jobs.create /
   * jobs.edit). C07/C08 decide their own actions from jobs.assign.
   */
  readOnly: boolean;
}
