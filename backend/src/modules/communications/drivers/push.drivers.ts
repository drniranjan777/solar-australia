import { Logger } from '@nestjs/common';
import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { AppConfig } from '../../../config/env';
import { DeliveryError, OutgoingPush, PushDriver, PushResult } from './driver.types';

/** Development/test: logs the push message. */
export class LogPushDriver implements PushDriver {
  readonly name = 'log';
  private readonly logger = new Logger('Push');

  async send(message: OutgoingPush): Promise<PushResult> {
    this.logger.log(`${message.reference} to ${message.tokens.length} device(s): ${message.title}`);
    return { providerMessageId: `log-${message.reference}`, invalidTokens: [], delivered: message.tokens.length };
  }
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const base64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/**
 * Firebase Cloud Messaging HTTP v1. FCM_SERVICE_ACCOUNT_JSON holds the service account JSON (or a
 * path to the file). The OAuth access token is obtained with a signed JWT assertion and cached until
 * shortly before it expires. Tokens answered UNREGISTERED/INVALID_ARGUMENT are reported back so the
 * device registration is cleared.
 */
export class FcmPushDriver implements PushDriver {
  readonly name = 'fcm';
  private account?: ServiceAccount;
  private accessToken?: { value: string; expiresAt: number };

  constructor(
    private readonly cfg: AppConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private serviceAccount(): ServiceAccount {
    if (this.account) return this.account;
    const raw = this.cfg.FCM_SERVICE_ACCOUNT_JSON?.trim();
    if (!raw) throw new DeliveryError('PROVIDER_NOT_CONFIGURED', 'Push delivery is not configured (FCM_SERVICE_ACCOUNT_JSON).', true);
    let parsed: Partial<ServiceAccount>;
    try {
      parsed = JSON.parse(raw.startsWith('{') ? raw : existsSync(raw) ? readFileSync(raw, 'utf8') : raw) as Partial<ServiceAccount>;
    } catch {
      throw new DeliveryError('PROVIDER_NOT_CONFIGURED', 'FCM_SERVICE_ACCOUNT_JSON is not valid JSON or a readable file.', true);
    }
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      throw new DeliveryError('PROVIDER_NOT_CONFIGURED', 'The FCM service account needs project_id, client_email and private_key.', true);
    }
    this.account = parsed as ServiceAccount;
    return this.account;
  }

  private async token(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) return this.accessToken.value;
    const account = this.serviceAccount();
    const tokenUri = account.token_uri ?? 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(JSON.stringify({ iss: account.client_email, scope: FCM_SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }));
    const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key);
    const assertion = `${header}.${claims}.${base64url(signature)}`;
    let res: Response;
    try {
      res = await this.fetchFn(tokenUri, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
        signal: AbortSignal.timeout(this.cfg.PROVIDER_TIMEOUT_MS),
      });
    } catch (err) {
      throw new DeliveryError('PUSH_PROVIDER_UNAVAILABLE', (err as Error).message || 'The push provider could not be reached.');
    }
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!res.ok || !body.access_token) {
      throw new DeliveryError('PUSH_AUTH_FAILED', `The push provider refused the service account (${body.error ?? res.status}).`, res.status === 400 || res.status === 401);
    }
    this.accessToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return this.accessToken.value;
  }

  async send(message: OutgoingPush): Promise<PushResult> {
    const account = this.serviceAccount();
    const accessToken = await this.token();
    const url = `${this.cfg.FCM_API_BASE_URL.replace(/\/+$/, '')}/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`;
    const invalidTokens: string[] = [];
    let delivered = 0;
    let lastId: string | null = null;
    let transient: DeliveryError | undefined;
    for (const token of message.tokens) {
      let res: Response;
      try {
        res = await this.fetchFn(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, body: message.body },
              data: { ...message.data, reference: message.reference },
              // Shown at once, also on a phone that is asleep.
              android: { priority: 'HIGH' },
              apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
            },
          }),
          signal: AbortSignal.timeout(this.cfg.PROVIDER_TIMEOUT_MS),
        });
      } catch (err) {
        transient = new DeliveryError('PUSH_PROVIDER_UNAVAILABLE', (err as Error).message || 'The push provider could not be reached.');
        continue;
      }
      const body = (await res.json().catch(() => ({}))) as { name?: string; error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> } };
      if (res.ok) {
        delivered++;
        lastId = body.name ?? lastId;
        continue;
      }
      const errorCode = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status ?? `HTTP_${res.status}`;
      if (res.status === 404 || errorCode === 'UNREGISTERED' || errorCode === 'INVALID_ARGUMENT') {
        invalidTokens.push(token);
      } else if (res.status === 429 || res.status >= 500) {
        transient = new DeliveryError(`FCM_${errorCode}`, body.error?.message ?? `The push provider answered ${res.status}.`);
      } else {
        transient ??= new DeliveryError(`FCM_${errorCode}`, body.error?.message ?? `The push provider answered ${res.status}.`, true);
      }
    }
    if (delivered > 0) return { providerMessageId: lastId, invalidTokens, delivered };
    if (transient) throw transient;
    throw new DeliveryError('NO_VALID_DEVICE', 'None of the recipient’s devices accepted the notification.', true);
  }
}

export function createPushDriver(cfg: AppConfig): PushDriver {
  return cfg.PUSH_DRIVER === 'fcm' ? new FcmPushDriver(cfg) : new LogPushDriver();
}
