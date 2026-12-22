import { config } from '../../config/env';
import { NotFoundError } from '../../common/errors/app-errors';
import { hmacSha256Hex, safeEqual } from '../../common/utils/crypto';

/**
 * HMAC-signed tokens behind the local driver's signed URLs (development and single-server deployments):
 * `base64url(json payload).hex(hmac)`. Download and upload tokens use different keys, so one can never
 * be replayed as the other. Tokens carry no tenant data beyond the tenant-prefixed key.
 */

/** Download link: key, expiry (epoch seconds), disposition, file name, content type. */
export interface LocalLinkPayload {
  k: string;
  e: number;
  d: 'inline' | 'attachment';
  f?: string;
  t?: string;
}

/** Upload link: key, expiry, maximum bytes, content type, optional whole-object SHA-256 (hex), multipart upload id and part. */
export interface LocalUploadPayload {
  k: string;
  e: number;
  m: number;
  t?: string;
  s?: string;
  u?: string;
  p?: number;
}

type Purpose = 'files' | 'uploads';

const secret = (purpose: Purpose): string => `${config().JWT_ACCESS_SECRET}:${purpose}`;

export function signLocalToken(purpose: Purpose, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmacSha256Hex(secret(purpose), body)}`;
}

export function verifyLocalToken<T extends { e: number }>(purpose: Purpose, token: string): T {
  const invalid = purpose === 'files' ? 'This download link is not valid.' : 'This upload link is not valid.';
  const [body, mac, extra] = token.split('.');
  if (!body || !mac || extra !== undefined || !safeEqual(mac, hmacSha256Hex(secret(purpose), body))) throw new NotFoundError('Link', invalid);
  let payload: T;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    throw new NotFoundError('Link', invalid);
  }
  if (typeof payload.e !== 'number' || payload.e < Math.floor(Date.now() / 1000)) {
    throw new NotFoundError('Link', purpose === 'files' ? 'This download link has expired.' : 'This upload link has expired.');
  }
  return payload;
}

/** Public URL of the API (local driver links point back at it). */
export function apiBaseUrl(): string {
  const cfg = config();
  return `${cfg.PUBLIC_API_URL.replace(/\/$/, '')}/${cfg.API_PREFIX}`;
}
