import { createContext, useContext } from 'react';
import type { WizardContextValue } from './types';

export const WizardContext = createContext<WizardContextValue | null>(null);

/** Wizard state for a step rendered inside the job wizard frame. */
export function useWizard(): WizardContextValue {
  const value = useContext(WizardContext);
  if (!value) throw new Error('useWizard() must be used inside the job wizard frame.');
  return value;
}
