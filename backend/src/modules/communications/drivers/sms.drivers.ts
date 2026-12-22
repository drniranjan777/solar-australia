import { Logger } from '@nestjs/common';
import type { AppConfig } from '../../../config/env';
import { maskMobile } from '../rendering/redaction';
import { DeliveryError, DriverResult, OutgoingSms, SmsDriver } from './driver.types';

/** Development/test: logs the SMS (text included outside production-like environments). */
export class ConsoleSmsDriver implements SmsDriver {
  readonly name = 'console';
  private readonly logger = new Logger('Sms');

  constructor(private readonly cfg: AppConfig) {}

  async send(message: OutgoingSms): Promise<DriverResult> {
    const head = `${message.reference} to ${maskMobile(message.to)}`;
    const prod = this.cfg.APP_ENV === 'production' || this.cfg.APP_ENV === 'staging';
    this.logger.log(prod ? head : `${head}: ${message.body}`);
    return { providerMessageId: `console-${message.reference}` };
  }
}

/**
 * Twilio Programmable Messaging over HTTPS (no SDK): POST /2010-04-01/Accounts/{sid}/Messages.json.
 * 4xx answers other than 429 are permanent (invalid number, unsubscribed); 429 and 5xx are retried.
 */
export class TwilioSmsDriver implements SmsDriver {
  readonly name = 'twilio';

  constructor(
    private readonly cfg: AppConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(message: OutgoingSms): Promise<DriverResult> {
    const sid = this.cfg.TWILIO_ACCOUNT_SID;
    // S17 settings (sender ID and provider key) take precedence over the deployment defaults.
    const token = message.apiKey || this.cfg.TWILIO_AUTH_TOKEN;
    const from = message.from || this.cfg.TWILIO_FROM;
    if (!sid || !token || !from) {
      throw new DeliveryError('PROVIDER_NOT_CONFIGURED', 'SMS delivery is not configured (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM).', true);
    }
    let res: Response;
    try {
      res = await this.fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: message.to, From: from, Body: message.body }).toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new DeliveryError('SMS_PROVIDER_UNAVAILABLE', (err as Error).message || 'The SMS provider could not be reached.');
    }
    const body = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
    if (res.ok) return { providerMessageId: body.sid ?? null };
    const code = body.code ? `TWILIO_${body.code}` : `TWILIO_HTTP_${res.status}`;
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw new DeliveryError(code, body.message ?? `The SMS provider answered ${res.status}.`, permanent);
  }
}

export function createSmsDriver(cfg: AppConfig): SmsDriver {
  return cfg.SMS_DRIVER === 'twilio' ? new TwilioSmsDriver(cfg) : new ConsoleSmsDriver(cfg);
}
