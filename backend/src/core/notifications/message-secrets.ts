import { decryptSecret, encryptSecret } from '../../common/utils/crypto';

/** Payload key of the encrypted secret variables of a "message.send" outbox event. */
export const SEALED_VARIABLES_KEY = 'sealedVariables';
/** Set on an event whose sealed variables were removed (after delivery, or by the retention job). */
export const SEALED_PURGED_KEY = 'sealedPurged';

type Variables = Record<string, unknown>;

/**
 * Variables that can carry a live credential: one-time codes, and links that embed a token
 * (invitation, password reset, recovery, verification, signing). They are never stored in clear
 * in outbox_events (auth contract: tokens and codes are hashed or encrypted at rest).
 */
export function isSecretVariable(name: string): boolean {
  // camelCase names (resetUrl, verificationCode) and dotted template names (signing.link, signing.code).
  return /^(code|otp|token)$/i.test(name) || /(Url|Link|Token|Code)$/.test(name) || /\.(url|link|token|code|otp)$/i.test(name);
}

/** Splits message variables into the clear part and an AES-256-GCM sealed blob of the secret part. */
export function sealVariables(variables: Variables | undefined): { variables: Variables; sealed: string | null } {
  const clear: Variables = {};
  const secret: Variables = {};
  for (const [name, value] of Object.entries(variables ?? {})) {
    if (value !== null && value !== undefined && isSecretVariable(name)) secret[name] = value;
    else clear[name] = value;
  }
  return { variables: clear, sealed: Object.keys(secret).length ? encryptSecret(JSON.stringify(secret)) : null };
}

/** Reverses {@link sealVariables}. Throws when the blob cannot be decrypted (wrong key or tampered). */
export function unsealVariables(variables: Variables | undefined, sealed: unknown): Variables {
  if (typeof sealed !== 'string' || !sealed) return { ...(variables ?? {}) };
  const secret = JSON.parse(decryptSecret(sealed)) as Variables;
  return { ...(variables ?? {}), ...secret };
}
