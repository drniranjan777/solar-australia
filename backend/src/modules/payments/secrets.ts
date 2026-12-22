import { config } from '../../config/env';
import { decryptSecret, encryptSecret } from '../../common/utils/crypto';

/**
 * Gateway secret references (integration_settings.secretRefs; S15 "Secrets go to the secret manager; the DB
 * keeps only *_secret_ref + *_last4"). Two reference forms are supported:
 *
 * - `env:NAME`  the secret is held by the deployment's secret manager and injected as an environment
 *               variable (production: AWS Secrets Manager → ECS task environment). Only the variables in
 *               ENV_SECRETS can be referenced.
 * - `sealed:v1.<iv>.<tag>.<data>`  a key typed into S15, sealed with AES-256-GCM under ENCRYPTION_KEY
 *               (the same at-rest encryption as MFA secrets). The plain value is never stored, returned
 *               or logged; only its last four characters are kept for the masked display.
 */
export const ENV_SECRETS = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'PAYMENTS_SANDBOX_WEBHOOK_SECRET'] as const;
export type EnvSecretName = (typeof ENV_SECRETS)[number];

export function sealSecret(plain: string): string {
  return `sealed:${encryptSecret(plain)}`;
}

export function envSecretRef(name: EnvSecretName): string {
  return `env:${name}`;
}

/** Plain value of a reference, or null when it cannot be resolved (missing variable, wrong key). */
export function resolveSecret(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (ref.startsWith('env:')) {
    const name = ref.slice(4) as EnvSecretName;
    if (!(ENV_SECRETS as readonly string[]).includes(name)) return null;
    const value = (config() as unknown as Record<string, string | undefined>)[name];
    return value && value.length ? value : null;
  }
  if (ref.startsWith('sealed:')) {
    try {
      return decryptSecret(ref.slice('sealed:'.length));
    } catch {
      return null;
    }
  }
  return null;
}

/** Last four characters for "•••••••••• 5321". */
export function last4(plain: string): string {
  return plain.slice(-4);
}
