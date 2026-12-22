import { Info } from 'lucide-react';
import { Alert } from '@solara/ui';
import { environmentTitle, isProduction, resolveEnvironment } from '../lib/environment';

export interface EnvironmentAlertProps {
  /** Environment name; defaults to VITE_SOLARA_ENVIRONMENT or the Vite mode. */
  environment?: string | null;
  className?: string;
}

/** Non-production notice (S01: replaces the prototype's "Design preview" alert). Renders nothing in production. */
export function EnvironmentAlert({ environment, className }: EnvironmentAlertProps) {
  const name = resolveEnvironment(environment);
  if (isProduction(name)) return null;
  return (
    <Alert tone="b" icon={Info} title={environmentTitle(name)} className={className} data-testid="environment-alert">
      Use test accounts only.
    </Alert>
  );
}
