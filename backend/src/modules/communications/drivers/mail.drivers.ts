import { Logger } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import nodemailer from 'nodemailer';
import type { AppConfig } from '../../../config/env';
import { maskEmail } from '../rendering/redaction';
import { DeliveryError, DriverResult, MailDriver, OutgoingEmail, type SmtpOverride } from './driver.types';

function isProductionLike(cfg: AppConfig): boolean {
  return cfg.APP_ENV === 'production' || cfg.APP_ENV === 'staging';
}

/**
 * Development/test: writes the message to the log. Outside production-like environments the text
 * body is included so invitation codes and links can be used locally; otherwise only the subject.
 */
export class ConsoleMailDriver implements MailDriver {
  readonly name = 'console';
  private readonly logger = new Logger('Mail');

  constructor(private readonly cfg: AppConfig) {}

  async send(message: OutgoingEmail): Promise<DriverResult> {
    const head = `${message.reference} to ${maskEmail(message.to)}: ${message.subject}`;
    this.logger.log(isProductionLike(this.cfg) ? head : `${head}\n${message.text}`);
    return { providerMessageId: `console-${message.reference}` };
  }
}

function fromAddress(cfg: AppConfig): string {
  return cfg.MAIL_FROM;
}

function mailOptions(cfg: AppConfig, message: OutgoingEmail) {
  return {
    from: message.from ? { name: message.from.name, address: message.from.address } : fromAddress(cfg),
    to: message.toName ? { name: message.toName, address: message.to } : message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    headers: { 'X-Solara-Reference': message.reference },
  };
}

/** Development: writes <time>-<reference>.eml and .html under MAIL_FILE_DIR (default backend/.data/mail). */
export class FileMailDriver implements MailDriver {
  readonly name = 'file';
  private readonly composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

  constructor(private readonly cfg: AppConfig) {}

  /** Absolute directory the files are written to. */
  get directory(): string {
    return resolve(process.cwd(), this.cfg.MAIL_FILE_DIR);
  }

  async send(message: OutgoingEmail): Promise<DriverResult> {
    const dir = this.directory;
    await mkdir(dir, { recursive: true });
    const info = (await this.composer.sendMail(mailOptions(this.cfg, message))) as { message: Buffer; messageId?: string };
    const stem = `${new Date().toISOString().replace(/[:.]/g, '-')}-${message.reference}`;
    await writeFile(resolve(dir, `${stem}.eml`), info.message);
    await writeFile(resolve(dir, `${stem}.html`), message.html, 'utf8');
    return { providerMessageId: info.messageId ?? stem };
  }
}

/** Production: SMTP (e.g. Mailtrap or Amazon SES) through nodemailer. 5xx replies are permanent, others are retried. */
export class SmtpMailDriver implements MailDriver {
  readonly name = 'smtp';
  private transport?: nodemailer.Transporter;
  /** Transports for S17 mail server settings, keyed by host/port/security/key fingerprint. */
  private readonly overrides = new Map<string, nodemailer.Transporter>();

  constructor(private readonly cfg: AppConfig) {}

  private transporter(override?: SmtpOverride | null): nodemailer.Transporter {
    if (override) {
      const key = `${override.host}:${override.port}:${override.security}:${override.password ? override.password.length + override.password.slice(-4) : ''}`;
      let t = this.overrides.get(key);
      if (!t) {
        if (this.overrides.size > 8) this.overrides.clear();
        t = nodemailer.createTransport({
          host: override.host,
          port: override.port,
          // TLS = implicit TLS; STARTTLS upgrades and requires it (no unencrypted option, S17).
          secure: override.security === 'tls',
          requireTLS: override.security === 'starttls',
          auth: override.password ? { user: this.cfg.SMTP_USER ?? '', pass: override.password } : undefined,
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 20_000,
        });
        this.overrides.set(key, t);
      }
      return t;
    }
    if (!this.cfg.SMTP_HOST) throw new DeliveryError('PROVIDER_NOT_CONFIGURED', 'Email delivery is not configured (SMTP_HOST).', true);
    this.transport ??= nodemailer.createTransport({
      host: this.cfg.SMTP_HOST,
      port: this.cfg.SMTP_PORT,
      secure: this.cfg.SMTP_SECURE,
      // Never send the provider password over an unencrypted connection. A local catcher has no login.
      requireTLS: !this.cfg.SMTP_SECURE && !!this.cfg.SMTP_USER && isProductionLike(this.cfg),
      auth: this.cfg.SMTP_USER ? { user: this.cfg.SMTP_USER, pass: this.cfg.SMTP_PASS ?? '' } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    return this.transport;
  }

  async send(message: OutgoingEmail): Promise<DriverResult> {
    const transport = this.transporter(message.smtp);
    try {
      const info = (await transport.sendMail(mailOptions(this.cfg, message))) as { messageId?: string; rejected?: unknown[] };
      if (info.rejected?.length) throw new DeliveryError('RECIPIENT_REJECTED', 'The mail server rejected the recipient.', true);
      return { providerMessageId: info.messageId ?? null };
    } catch (err) {
      if (err instanceof DeliveryError) throw err;
      const e = err as { responseCode?: number; code?: string; message?: string };
      if (e.responseCode && e.responseCode >= 500) throw new DeliveryError(`SMTP_${e.responseCode}`, e.message ?? 'The mail server rejected the message.', true);
      throw new DeliveryError(e.code ? `SMTP_${e.code}` : 'SMTP_UNAVAILABLE', e.message ?? 'The mail server is unavailable.');
    }
  }
}

export function createMailDriver(cfg: AppConfig): MailDriver {
  switch (cfg.MAIL_DRIVER) {
    case 'smtp':
      return new SmtpMailDriver(cfg);
    case 'file':
      return new FileMailDriver(cfg);
    default:
      return new ConsoleMailDriver(cfg);
  }
}
