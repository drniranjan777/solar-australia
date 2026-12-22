/**
 * Environment name for the non-production alert. Order: explicit value (prop / authRoutes option / me.environment),
 * VITE_SOLARA_ENVIRONMENT (set for staging builds, whose Vite mode is "production"), then the Vite mode.
 */
export function resolveEnvironment(explicit?: string | null): string {
  if (explicit) return explicit;
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  const configured = env.VITE_SOLARA_ENVIRONMENT;
  if (typeof configured === 'string' && configured) return configured;
  return typeof env.MODE === 'string' ? env.MODE : 'production';
}

export function isProduction(environment: string): boolean {
  return environment.toLowerCase() === 'production';
}

/** "staging" → "Staging environment". */
export function environmentTitle(environment: string): string {
  const name = environment.trim();
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} environment`;
}
