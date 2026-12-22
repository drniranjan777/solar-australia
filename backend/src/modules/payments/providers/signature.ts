import { hmacSha256Hex, safeEqual } from '../../../common/utils/crypto';
import { WebhookSignatureError } from './payment-provider';

/** Default tolerance between the signed timestamp and now (replay protection). */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Timestamped HMAC-SHA256 signature in the "t=<unix>,v1=<hex>" format used by Stripe and by the sandbox
 * simulator: the signed payload is `${t}.${rawBody}`.
 */
export function signPayload(rawBody: string | Buffer, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  return `t=${timestamp},v1=${hmacSha256Hex(secret, `${timestamp}.${body}`)}`;
}

/** Verifies a "t=…,v1=…" header; throws WebhookSignatureError when missing, malformed, wrong or stale. */
export function verifySignedPayload(rawBody: Buffer, header: string | null, secret: string, now = new Date(), toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS): void {
  if (!secret) throw new WebhookSignatureError('No webhook signing key is configured.');
  if (!header) throw new WebhookSignatureError('The signature header is missing.');
  const parts = header.split(',').map((p) => p.trim());
  const timestamp = Number(parts.find((p) => p.startsWith('t='))?.slice(2));
  const signatures = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || !signatures.length) throw new WebhookSignatureError('The signature header is malformed.');
  if (Math.abs(now.getTime() / 1000 - timestamp) > toleranceSeconds) throw new WebhookSignatureError('The signature timestamp is outside the allowed window.');
  const expected = hmacSha256Hex(secret, `${timestamp}.${rawBody.toString('utf8')}`);
  if (!signatures.some((s) => safeEqual(s, expected))) throw new WebhookSignatureError('The signature does not match.');
}
