/** Injection tokens for the channel drivers (selected by MAIL_DRIVER, SMS_DRIVER and PUSH_DRIVER). */
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');
export const SMS_TRANSPORT = Symbol('SMS_TRANSPORT');
export const PUSH_TRANSPORT = Symbol('PUSH_TRANSPORT');

/**
 * A delivery attempt failed. permanent = retrying cannot help (rejected address, missing
 * configuration, unsupported channel); otherwise the outbox retries with back-off.
 */
export class DeliveryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly permanent = false,
  ) {
    super(message);
    this.name = 'DeliveryError';
  }
}

export interface DriverResult {
  providerMessageId?: string | null;
}

export interface OutgoingEmail {
  /** MSG-### reference, used as a header and in file names. */
  reference: string;
  to: string;
  toName?: string | null;
  subject: string;
  text: string;
  html: string;
  /** Sender identity from the S17 settings ("Bayline Solar via Solara" <jobs@example.test>); MAIL_FROM otherwise. */
  from?: { name: string; address: string } | null;
  /** S17 mail server settings; the SMTP driver uses them instead of SMTP_HOST/SMTP_PORT/SMTP_PASS when present. */
  smtp?: SmtpOverride | null;
}

/** Mail server chosen in S17 (the key is decrypted just before sending and never logged). */
export interface SmtpOverride {
  host: string;
  port: number;
  security: 'starttls' | 'tls';
  password?: string | null;
}

export interface MailDriver {
  /** Provider key stored on the delivery (console, file, smtp). */
  readonly name: string;
  send(message: OutgoingEmail): Promise<DriverResult>;
}

export interface OutgoingSms {
  reference: string;
  /** E.164 mobile number. */
  to: string;
  body: string;
  /** S17 "SMS sender" (alphanumeric sender ID or number); the driver default otherwise. */
  from?: string | null;
  /** S17 SMS provider key (decrypted just before sending); the driver's configured credential otherwise. */
  apiKey?: string | null;
}

export interface SmsDriver {
  readonly name: string;
  send(message: OutgoingSms): Promise<DriverResult>;
}

export interface OutgoingPush {
  reference: string;
  /** Device push tokens of the recipient. */
  tokens: string[];
  title: string;
  body: string;
  /** Deep-link data for the app (string values only, FCM rule). */
  data: Record<string, string>;
}

export interface PushResult extends DriverResult {
  /** Tokens the provider reported as no longer registered; the caller clears them from devices. */
  invalidTokens: string[];
  delivered: number;
}

export interface PushDriver {
  readonly name: string;
  send(message: OutgoingPush): Promise<PushResult>;
}
