import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, exists, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { decryptSecret } from '../../common/utils/crypto';
import { config } from '../../config/env';
import { OutboxEvent } from '../../core/outbox/outbox.service';
import { SEALED_PURGED_KEY, SEALED_VARIABLES_KEY, unsealVariables } from '../../core/notifications/message-secrets';
import { backoffSeconds } from '../../core/outbox/outbox.processor';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import {
  companies,
  devices,
  type EmailProviderConfig,
  integrationSettings,
  MESSAGE_CHANNELS,
  MESSAGE_RECIPIENT_TYPES,
  messageDeliveries,
  messageTemplates,
  messageTemplateVersions,
  type MessageChannel,
  type MessageRecipientType,
  notificationRules,
  platformSettings,
  sessions,
  type SmsProviderConfig,
  users,
} from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import { DeliveryError, MAIL_TRANSPORT, type MailDriver, PUSH_TRANSPORT, type PushDriver, SMS_TRANSPORT, type SmsDriver, type SmtpOverride } from './drivers/driver.types';
import { renderSenderName } from './platform/labels';
import { hashRecipient, maskEmail, maskMobile, redactError } from './rendering/redaction';
import { LinkPolicy, redactPersonal, renderEmail, renderTemplate, type TemplateVariables, UnsafeLinkError } from './rendering/template-renderer';

/** Counter of the platform-wide MSG-### delivery references. */
export const MESSAGE_REFERENCE_COUNTER = 'message_delivery';
export const MESSAGE_REFERENCE_PREFIX = 'MSG';

/** Payload of the "message.send" outbox topic (see NotifierService.notify()/message()). */
export interface MessageSendPayload {
  channel: MessageChannel;
  to: { userId?: string | null; email?: string | null; mobile?: string | null; name?: string | null };
  templateKey: string;
  variables?: TemplateVariables;
  notificationType?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  /** Optional context the caller may add. */
  recipientType?: MessageRecipientType;
  triggerKey?: string | null;
  jobId?: string | null;
  notificationId?: string | null;
  signingTokenId?: string | null;
  isTest?: boolean;
  /** Deep link for push notifications (relative app path). */
  link?: string | null;
  requestId?: string;
  /** Encrypted secret variables (codes, token links); see core/notifications/message-secrets. */
  [SEALED_VARIABLES_KEY]?: string;
  /** True once the sealed variables were removed; the message can no longer be sent. */
  [SEALED_PURGED_KEY]?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null);

const FOOTER = 'This message was sent by Solara. Replies to this address are not monitored.';

type Delivery = typeof messageDeliveries.$inferSelect;
type Version = typeof messageTemplateVersions.$inferSelect;

interface Recipient {
  type: MessageRecipientType;
  userId: string | null;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  /** Channel address (email, E.164 mobile) or null when the person has none for this channel. */
  address: string | null;
  /** Active device push tokens (push only). */
  pushTokens: string[];
  hash: string;
  masked: string;
}

/** S17 sender identity and provider settings applied to one delivery. */
interface ChannelIdentity {
  from?: { name: string; address: string } | null;
  smtp?: SmtpOverride | null;
  smsFrom?: string | null;
  smsKey?: string | null;
}

/** A failure that ends the delivery without an automatic retry (status failed or cancelled). */
class FinalOutcome extends Error {
  constructor(
    readonly status: 'failed' | 'cancelled',
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Delivers "message.send" outbox events (BRD p12 notifications, p13 queued and retried; S17, UI-11):
 * renders the published template version with {{variables}}, sends it through the configured email,
 * SMS or push driver and keeps a redacted message_deliveries record (MSG-###). Temporary failures are
 * rethrown so the outbox retries with its back-off; permanent ones end the delivery as failed or
 * cancelled. A delivery already sent is never sent again for the same outbox event.
 */
@Injectable()
export class MessageDeliveryService {
  private readonly logger = new Logger(MessageDeliveryService.name);

  constructor(
    private readonly db: DbService,
    private readonly references: ReferenceService,
    @Inject(MAIL_TRANSPORT) private readonly mail: MailDriver,
    @Inject(SMS_TRANSPORT) private readonly sms: SmsDriver,
    @Inject(PUSH_TRANSPORT) private readonly push: PushDriver,
  ) {}

  /** Links in messages may only point at the configured apps (auth contract "Message templates"). */
  linkPolicy(): LinkPolicy {
    const cfg = config() as ReturnType<typeof config> & Record<string, unknown>;
    const extra = ['MOBILE_APP_LINK_BASE', 'APP_URL'].map((k) => (typeof cfg[k] === 'string' ? (cfg[k] as string) : null));
    return new LinkPolicy([cfg.COMPANY_ADMIN_URL, cfg.SUPER_ADMIN_URL, cfg.WEBSITE_URL, cfg.SIGNING_BASE_URL, cfg.PUBLIC_API_URL, cfg.APP_LINK_SCHEME, ...extra]);
  }

  /** Outbox handler for MESSAGE_SEND_TOPIC. */
  async handle(event: OutboxEvent<MessageSendPayload>): Promise<void> {
    const payload = event.payload;
    if (!payload || !MESSAGE_CHANNELS.includes(payload.channel) || typeof payload.templateKey !== 'string' || !payload.to) {
      // A malformed event can never succeed; keep it out of the retry loop and leave a trace.
      this.logger.error(`Outbox ${event.id}: message.send payload is invalid (channel/templateKey/to missing)`);
      return;
    }
    const dedupeKey = `outbox:${event.id}`;
    const existing = await this.db.systemTx(async (tx) => (await tx.select().from(messageDeliveries).where(eq(messageDeliveries.dedupeKey, dedupeKey)).limit(1))[0]);
    if (existing && ['sent', 'delivered', 'cancelled'].includes(existing.status)) return;

    const recipient = await this.db.systemTx((tx) => this.resolveRecipient(tx, payload, event.companyId));
    const delivery = await this.db.systemTx((tx) => this.startAttempt(tx, event, payload, recipient, dedupeKey, existing));

    try {
      const version = await this.db.systemTx((tx) => this.loadVersion(tx, payload.templateKey, delivery.templateVersionId));
      if (!version) throw new FinalOutcome('failed', 'TEMPLATE_UNAVAILABLE', `No published version of template "${payload.templateKey}".`);
      if (payload[SEALED_PURGED_KEY] === true && !payload[SEALED_VARIABLES_KEY]) {
        throw new FinalOutcome('failed', 'SECRET_EXPIRED', 'This message carried a one-time code or link that is no longer stored. Send a new one.');
      }
      if (!recipient.address && !(payload.channel === 'push' && recipient.pushTokens.length)) {
        const what = payload.channel === 'email' ? 'email address' : payload.channel === 'sms' ? 'mobile number' : 'registered device';
        throw new FinalOutcome('cancelled', 'NO_RECIPIENT_ADDRESS', `The recipient has no ${what} for this message.`);
      }
      const variables = this.variablesFor(payload, recipient);
      const subject = renderTemplate(version.title, variables, { transform: redactPersonal }).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
      await this.db.systemTx((tx) => tx.update(messageDeliveries).set({ templateVersionId: version.id, subject }).where(eq(messageDeliveries.id, delivery.id)));

      const identity = await this.db.systemTx((tx) => this.identityFor(tx, payload.channel, event.companyId));
      const providerMessageId = await this.send(payload, delivery, version, variables, recipient, identity);
      await this.db.systemTx((tx) =>
        tx
          .update(messageDeliveries)
          .set({ status: 'sent', sentAt: new Date(), providerMessageId, nextAttemptAt: null, lastError: null, lastErrorCode: null })
          .where(eq(messageDeliveries.id, delivery.id)),
      );
      if (payload.isTest) await this.recordTestOutcome(payload.channel, delivery.reference, true, `Test message ${delivery.reference} was accepted by the provider.`);
    } catch (err) {
      if (payload.isTest) {
        const final = err instanceof FinalOutcome || (err instanceof DeliveryError && err.permanent) || event.attempts >= event.maxAttempts;
        if (final) await this.recordTestOutcome(payload.channel, delivery.reference, false, `Test message ${delivery.reference} failed: ${redactError((err as Error)?.message ?? String(err))}`);
      }
      await this.recordFailure(err, event, delivery);
    }
  }

  /**
   * S17 sender identity: the active email settings give the from address and the sender name pattern
   * ("{company} via Solara"), the active SMS settings the sender ID; stored provider keys are decrypted
   * here, just before sending. Missing settings fall back to the deployment configuration.
   */
  private async identityFor(tx: Tx, channel: MessageChannel, companyId: string | null): Promise<ChannelIdentity> {
    if (channel === 'push') return {};
    const [row] = await tx
      .select()
      .from(integrationSettings)
      .where(and(eq(integrationSettings.kind, channel), eq(integrationSettings.isActive, true), eq(integrationSettings.enabled, true)))
      .limit(1);
    if (!row) return {};
    const key = this.secret(row.secretRefs?.apiKey);
    if (channel === 'sms') {
      const cfg = (row.config ?? {}) as SmsProviderConfig;
      return { smsFrom: cfg.senderId ?? null, smsKey: row.provider === 'sandbox' ? null : key };
    }
    const cfg = (row.config ?? {}) as EmailProviderConfig;
    if (!cfg.fromAddress) return {};
    const [company] = companyId ? await tx.select({ name: companies.tradingName }).from(companies).where(eq(companies.id, companyId)).limit(1) : [];
    const [nameRow] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.displayName')).limit(1);
    const platformName = typeof nameRow?.value === 'string' && nameRow.value ? nameRow.value : settingDefault<string>('platform.displayName');
    const name = renderSenderName(cfg.senderNamePattern ?? platformName, company?.name ?? null, platformName);
    // Only the live environment overrides the transport; sandbox keeps the deployment's MAIL_DRIVER /
    // SMTP_HOST (console, file or a local catcher), so illustrative settings never redirect real mail.
    const smtp: SmtpOverride | null =
      row.mode === 'live' && cfg.smtpHost && cfg.smtpPort ? { host: cfg.smtpHost, port: cfg.smtpPort, security: cfg.smtpSecurity === 'tls' ? 'tls' : 'starttls', password: key } : null;
    return { from: { name, address: cfg.fromAddress }, smtp };
  }

  private secret(ref: string | undefined): string | null {
    if (!ref || !ref.startsWith('enc:')) return null;
    try {
      return decryptSecret(ref.slice('enc:'.length));
    } catch {
      this.logger.warn('A stored provider key can no longer be decrypted with ENCRYPTION_KEY; using the deployment default.');
      return null;
    }
  }

  /** S17 "Send test": the outcome becomes the channel's connection status. */
  private async recordTestOutcome(channel: MessageChannel, reference: string, ok: boolean, message: string): Promise<void> {
    if (channel === 'push') return;
    const now = new Date();
    await this.db.systemTx((tx) =>
      tx
        .update(integrationSettings)
        .set({
          status: ok ? 'connected' : 'error',
          lastTestedAt: now,
          lastTestResult: { ok, message: message.slice(0, 500), messageReference: reference } as never,
          healthStatus: ok ? 'healthy' : 'degraded',
          lastCheckAt: now,
          consecutiveFailures: ok ? 0 : sql`${integrationSettings.consecutiveFailures} + 1`,
          lastErrorRedacted: ok ? null : message.slice(0, 500),
          updatedAt: now,
          rowVersion: sql`${integrationSettings.rowVersion} + 1`,
        })
        .where(and(eq(integrationSettings.kind, channel), eq(integrationSettings.isActive, true))),
    );
  }

  private async send(
    payload: MessageSendPayload,
    delivery: Delivery,
    version: Version,
    variables: TemplateVariables,
    recipient: Recipient,
    identity: ChannelIdentity = {},
  ): Promise<string | null> {
    const links = this.linkPolicy();
    try {
      if (payload.channel === 'email') {
        const content = renderEmail(version, variables, links, FOOTER);
        const result = await this.mail.send({ reference: delivery.reference, to: recipient.address!, toName: recipient.name, ...content, from: identity.from, smtp: identity.smtp });
        return result.providerMessageId ?? null;
      }
      if (payload.channel === 'sms') {
        if (!version.smsText) throw new FinalOutcome('failed', 'CHANNEL_NOT_SUPPORTED', `Template "${payload.templateKey}" has no SMS text.`);
        const body = renderTemplate(version.smsText, variables, { links }).trim();
        const result = await this.sms.send({ reference: delivery.reference, to: recipient.address!, body, from: identity.smsFrom, apiKey: identity.smsKey });
        return result.providerMessageId ?? null;
      }
      if (!version.pushText) throw new FinalOutcome('failed', 'CHANNEL_NOT_SUPPORTED', `Template "${payload.templateKey}" has no push text.`);
      const title = renderTemplate(version.title, variables, { links }).trim();
      const body = renderTemplate(version.pushText, variables, { links }).trim();
      const data: Record<string, string> = { templateKey: payload.templateKey };
      if (payload.link && payload.link.startsWith('/')) data.link = payload.link;
      if (payload.notificationType) data.type = payload.notificationType;
      if (payload.relatedEntityType) data.entityType = payload.relatedEntityType;
      if (payload.relatedEntityId) data.entityId = payload.relatedEntityId;
      const result = await this.push.send({ reference: delivery.reference, tokens: recipient.pushTokens, title, body, data });
      if (result.invalidTokens.length) await this.clearPushTokens(result.invalidTokens);
      return result.providerMessageId ?? null;
    } catch (err) {
      if (err instanceof UnsafeLinkError) throw new FinalOutcome('failed', 'LINK_NOT_ALLOWED', err.message);
      throw err;
    }
  }

  private async recordFailure(err: unknown, event: OutboxEvent<MessageSendPayload>, delivery: Delivery): Promise<void> {
    const now = new Date();
    if (err instanceof FinalOutcome || (err instanceof DeliveryError && err.permanent)) {
      const status = err instanceof FinalOutcome ? err.status : 'failed';
      const code = err instanceof FinalOutcome ? err.code : err.code;
      const message = redactError(err.message);
      this.logger.warn(`${delivery.reference} ${status}: ${code} ${message}`);
      await this.db.systemTx((tx) =>
        tx
          .update(messageDeliveries)
          .set(
            status === 'cancelled'
              ? { status, cancelledAt: now, cancelReason: message, lastErrorCode: code, lastError: message, nextAttemptAt: null }
              : { status, failedAt: now, lastErrorCode: code, lastError: message, nextAttemptAt: null },
          )
          .where(eq(messageDeliveries.id, delivery.id)),
      );
      return;
    }
    const code = err instanceof DeliveryError ? err.code : 'DELIVERY_ERROR';
    const message = redactError((err as Error)?.message ?? String(err));
    const final = event.attempts >= event.maxAttempts;
    await this.db.systemTx((tx) =>
      tx
        .update(messageDeliveries)
        .set(
          final
            ? { status: 'failed', failedAt: now, lastErrorCode: code, lastError: message, nextAttemptAt: null }
            : { status: 'retry', lastErrorCode: code, lastError: message, nextAttemptAt: new Date(now.getTime() + backoffSeconds(event.attempts) * 1000) },
        )
        .where(eq(messageDeliveries.id, delivery.id)),
    );
    // Rethrow so the outbox reschedules (or marks the event failed after its last attempt).
    throw new Error(`${delivery.reference}: ${code} ${message}`);
  }

  /** Creates the delivery record on the first attempt, or moves an existing one back to "sending". */
  private async startAttempt(
    tx: Tx,
    event: OutboxEvent<MessageSendPayload>,
    payload: MessageSendPayload,
    recipient: Recipient,
    dedupeKey: string,
    existing: Delivery | undefined,
  ): Promise<Delivery> {
    if (existing) {
      const ceiling = existing.maxAttempts + existing.manualRetryCount;
      const [row] = await tx
        .update(messageDeliveries)
        .set({ status: 'sending', attempts: Math.min(existing.attempts + 1, ceiling), nextAttemptAt: null, provider: this.providerFor(existing.channel) })
        .where(eq(messageDeliveries.id, existing.id))
        .returning();
      return row;
    }
    const triggerKey = payload.triggerKey ? await this.existingTrigger(tx, payload.triggerKey) : null;
    const reference = await this.references.next(MESSAGE_REFERENCE_COUNTER, MESSAGE_REFERENCE_PREFIX, { pad: 3 }, tx);
    const signingTokenId = recipient.type === 'customer' ? uuidOrNull(payload.signingTokenId) : null;
    const [row] = await tx
      .insert(messageDeliveries)
      .values({
        reference,
        companyId: event.companyId,
        channel: payload.channel,
        triggerKey,
        templateKey: payload.templateKey,
        recipientType: recipient.type,
        recipientUserId: recipient.userId,
        recipientHash: recipient.hash,
        recipientMasked: recipient.masked,
        notificationId: uuidOrNull(payload.notificationId),
        signingTokenId,
        provider: this.providerFor(payload.channel),
        status: 'sending',
        attempts: 1,
        maxAttempts: Math.max(1, event.maxAttempts),
        relatedEntityType: payload.relatedEntityType ?? null,
        relatedEntityId: uuidOrNull(payload.relatedEntityId),
        jobId: uuidOrNull(payload.jobId),
        isTest: payload.isTest === true,
        dedupeKey,
        correlationId: payload.requestId ?? null,
      })
      .returning();
    return row;
  }

  private providerFor(channel: MessageChannel): string {
    return channel === 'email' ? this.mail.name : channel === 'sms' ? this.sms.name : this.push.name;
  }

  private async existingTrigger(tx: Tx, key: string): Promise<string | null> {
    const [row] = await tx.select({ key: notificationRules.triggerKey }).from(notificationRules).where(eq(notificationRules.triggerKey, key)).limit(1);
    return row?.key ?? null;
  }

  /** The version a retry was first rendered from, otherwise the template's published version. */
  private async loadVersion(tx: Tx, templateKey: string, pinnedVersionId: string | null): Promise<Version | undefined> {
    if (pinnedVersionId) {
      const [pinned] = await tx.select().from(messageTemplateVersions).where(eq(messageTemplateVersions.id, pinnedVersionId)).limit(1);
      if (pinned) return pinned;
    }
    const [row] = await tx
      .select({ version: messageTemplateVersions })
      .from(messageTemplateVersions)
      .innerJoin(messageTemplates, eq(messageTemplates.id, messageTemplateVersions.templateId))
      .where(and(eq(messageTemplates.key, templateKey), eq(messageTemplateVersions.status, 'published')))
      .limit(1);
    return row?.version;
  }

  private async resolveRecipient(tx: Tx, payload: MessageSendPayload, companyId: string | null): Promise<Recipient> {
    const userId = uuidOrNull(payload.to.userId);
    const user = userId ? (await tx.select().from(users).where(eq(users.id, userId)).limit(1))[0] : undefined;
    const type: MessageRecipientType =
      payload.recipientType && MESSAGE_RECIPIENT_TYPES.includes(payload.recipientType)
        ? payload.recipientType
        : user
          ? companyId
            ? payload.channel === 'push'
              ? 'field_user'
              : 'company_user'
            : 'platform_user'
          : 'external';
    const firstName = user?.firstName ?? null;
    const lastName = user?.lastName ?? null;
    const name = payload.to.name ?? (user ? `${user.firstName} ${user.lastName}`.trim() : null);
    const base = { type, userId: user?.id ?? null, name, firstName, lastName, pushTokens: [] as string[] };

    if (payload.channel === 'email') {
      const address = (payload.to.email ?? user?.email ?? null)?.trim().toLowerCase() || null;
      return { ...base, address, hash: hashRecipient(address ?? `user:${userId ?? 'unknown'}`), masked: address ? maskEmail(address) : 'No email address' };
    }
    if (payload.channel === 'sms') {
      const address = (payload.to.mobile ?? user?.mobile ?? null)?.replace(/\s+/g, '') || null;
      return { ...base, address, hash: hashRecipient(address ?? `user:${userId ?? 'unknown'}`), masked: address ? maskMobile(address) : 'No mobile number' };
    }
    const tokens = user
      ? (
          await tx
            .select({ token: devices.pushToken })
            .from(devices)
            .where(
              and(
                eq(devices.userId, user.id),
                isNull(devices.revokedAt),
                isNotNull(devices.pushToken),
                // A phone where nobody is signed in any more must not show this person's messages.
                exists(
                  tx
                    .select({ one: sql`1` })
                    .from(sessions)
                    .where(and(eq(sessions.deviceId, devices.id), eq(sessions.userId, user.id), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()))),
                ),
                ...(companyId ? [eq(devices.companyId, companyId)] : []),
              ),
            )
        )
          .map((d) => d.token)
          .filter((t): t is string => !!t)
      : [];
    const unique = [...new Set(tokens)];
    return {
      ...base,
      type: payload.recipientType && MESSAGE_RECIPIENT_TYPES.includes(payload.recipientType) ? payload.recipientType : user ? 'field_user' : 'external',
      address: null,
      pushTokens: unique,
      hash: hashRecipient(`push:${user?.id ?? 'unknown'}`),
      masked: unique.length ? `${unique.length} ${unique.length === 1 ? 'device' : 'devices'}` : 'No registered device',
    };
  }

  /** Caller variables plus recipient defaults (firstName, recipient.firstName ...) when not supplied. */
  private variablesFor(payload: MessageSendPayload, recipient: Recipient): TemplateVariables {
    const variables = unsealVariables(payload.variables, payload[SEALED_VARIABLES_KEY]) as TemplateVariables;
    if (recipient.firstName && variables.firstName === undefined) variables.firstName = recipient.firstName;
    if (recipient.lastName && variables.lastName === undefined) variables.lastName = recipient.lastName;
    if (variables.recipient === undefined) {
      variables.recipient = { firstName: recipient.firstName ?? recipient.name ?? '', first_name: recipient.firstName ?? recipient.name ?? '', name: recipient.name ?? '' };
    }
    return variables;
  }

  private async clearPushTokens(tokens: string[]): Promise<void> {
    await this.db.systemTx((tx) => tx.update(devices).set({ pushToken: null, pushTokenUpdatedAt: new Date() }).where(inArray(devices.pushToken, tokens)));
  }
}
