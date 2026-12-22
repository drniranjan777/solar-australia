import { Injectable } from '@nestjs/common';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { encryptSecret } from '../../../common/utils/crypto';
import { config } from '../../../config/env';
import { AuditService } from '../../../core/audit/audit.service';
import { MESSAGE_SEND_TOPIC } from '../../../core/notifications/notifier.service';
import { ReferenceService } from '../../../core/references/reference.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import {
  devices,
  type EmailProviderConfig,
  integrationSettings,
  messageDeliveries,
  messageTemplates,
  messageTemplateVersions,
  notificationRules,
  outboxEvents,
  platformSettings,
  type SmsProviderConfig,
  users,
} from '../../../database/schema';
import { settingDefault } from '../../../database/seed/reference/platform-settings';
import { MESSAGE_REFERENCE_COUNTER, MESSAGE_REFERENCE_PREFIX } from '../message-delivery.service';
import { hashRecipient, maskEmail, maskMobile } from '../rendering/redaction';
import { SMS_PROVIDER_OPTIONS, SMTP_SECURITY_OPTIONS, type SendTestMessageDto, type UpdateCommunicationSettingsDto } from './dto/communications.dto';
import type { CommunicationSettingsView, EmailSettingsView, SmsSettingsView, TestMessageQueued, TestRecipientView } from './dto/communications.response';
import { renderSenderName } from './labels';

export const COMMUNICATIONS_MANAGE = 'platform.communications.manage';
export const AUDIT_READ = 'platform.audit.read';

type IntegrationRow = typeof integrationSettings.$inferSelect;

const SMS_PROVIDER_LABELS: Record<(typeof SMS_PROVIDER_OPTIONS)[number], string> = { sandbox: 'Sandbox', twilio: 'Twilio' };
const SMTP_SECURITY_LABELS: Record<(typeof SMTP_SECURITY_OPTIONS)[number], string> = { starttls: 'STARTTLS', tls: 'TLS' };

/** Local secret references written by this service (same format as platform-settings integrations). */
const LOCAL_SECRET_PREFIX = 'enc:';

function sealSecret(value: string): { ref: string; last4: string } {
  const trimmed = value.trim();
  return { ref: `${LOCAL_SECRET_PREFIX}${encryptSecret(trimmed)}`, last4: trimmed.slice(-4) };
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** Email runs in the sandbox environment outside production (MAIL_DRIVER console/file deliver to a test inbox). */
export function emailEnvironment(): 'sandbox' | 'live' {
  return config().APP_ENV === 'production' ? 'live' : 'sandbox';
}

/**
 * S17 "Provider settings" and "Send test" (BRD p5 communication, p13 integration boundaries). The mail
 * and SMS settings are integration_settings rows (kinds email and sms, one active environment each).
 * Provider keys are write-only: sealed with ENCRYPTION_KEY, only the last four characters are shown,
 * and audit entries record "[changed]". Saving resets the channel to "untested" until a test message
 * is delivered (MessageDeliveryService records the outcome on the row).
 */
@Injectable()
export class CommunicationSettingsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
    private readonly references: ReferenceService,
  ) {}

  get(actor: Actor = RequestContext.requireActor()): Promise<CommunicationSettingsView> {
    return this.db.tx((tx) => this.view(tx, actor));
  }

  async update(dto: UpdateCommunicationSettingsDto, actor: Actor = RequestContext.requireActor()): Promise<CommunicationSettingsView> {
    const emailKey = dto.email.apiKey?.trim() ?? '';
    const smsKey = dto.sms.apiKey?.trim() ?? '';
    for (const [field, value] of [
      ['email.apiKey', emailKey],
      ['sms.apiKey', smsKey],
    ] as const) {
      if (value && (value.length < 8 || value.length > 2000)) throw ValidationFailedError.field(field, 'This key looks too short or too long.');
    }
    const keyChanged = !!emailKey || !!smsKey;
    // Changing a provider key is sensitive (S17 [step-up]). So is changing where a stored key is sent (mail
    // server, SMS provider): that is checked inside the transaction against the saved row.
    if (keyChanged) await this.stepUp.assert(actor);

    await this.db.tx(async (tx) => {
      const now = new Date();
      // ---- email (one row per environment; the deployment decides sandbox or live)
      const emailMode = emailEnvironment();
      const emailRows = await tx.select().from(integrationSettings).where(eq(integrationSettings.kind, 'email')).for('update');
      const emailRow = emailRows.find((r) => r.mode === emailMode);
      if ((emailRow?.rowVersion ?? 0) !== dto.email.rowVersion) throw ConflictError.stale('email settings');
      const emailRefs = { ...(emailRow?.secretRefs ?? {}) };
      const emailLast4 = { ...(emailRow?.secretLast4 ?? {}) };
      if (emailKey) {
        const sealed = sealSecret(emailKey);
        emailRefs.apiKey = sealed.ref;
        emailLast4.apiKey = sealed.last4;
      }
      if (emailMode === 'live' && !emailRefs.apiKey) throw ValidationFailedError.field('email.apiKey', 'Enter the provider key.');
      const previousEmail = (emailRow?.config ?? {}) as EmailProviderConfig;
      const emailDestinationChanged =
        !!emailRow &&
        (previousEmail.smtpHost !== dto.email.smtpHost || previousEmail.smtpPort !== dto.email.smtpPort || previousEmail.smtpSecurity !== dto.email.smtpSecurity);
      if (emailDestinationChanged && emailRow.secretRefs?.apiKey) {
        // The stored key (SMTP password) and every later message would go to the new server: enter the key again.
        if (!emailKey) throw ValidationFailedError.field('email.apiKey', 'Enter the provider key again: the mail server changed.');
      }
      if (emailDestinationChanged && !keyChanged) await this.stepUp.assert(actor);
      const domainChanged = previousEmail.fromAddress?.split('@')[1] !== dto.email.fromAddress.split('@')[1];
      const emailConfig: EmailProviderConfig = {
        smtpHost: dto.email.smtpHost,
        smtpPort: dto.email.smtpPort,
        smtpSecurity: dto.email.smtpSecurity,
        senderNamePattern: dto.email.senderNamePattern,
        fromAddress: dto.email.fromAddress,
        // SPF/DKIM verification is recorded by the operator per domain; a new sending domain starts pending.
        domainStatus: domainChanged ? 'pending' : (previousEmail.domainStatus ?? 'pending'),
      };
      const emailChanged =
        !emailRow || !!emailKey || JSON.stringify(previousEmail) !== JSON.stringify(emailConfig) || !emailRow.isActive || !emailRow.enabled;
      const emailId = await this.saveRow(tx, 'email', emailMode, emailMode === 'live' ? 'smtp' : 'sandbox', emailRow, emailRows, {
        config: emailConfig,
        secretRefs: emailRefs,
        secretLast4: emailLast4,
        changed: emailChanged,
        actor,
        now,
        rowVersion: dto.email.rowVersion,
      });

      // ---- SMS (Sandbox or a real adapter; switching provider switches the active environment)
      const smsMode = dto.sms.provider === 'sandbox' ? 'sandbox' : 'live';
      const smsRows = await tx.select().from(integrationSettings).where(eq(integrationSettings.kind, 'sms')).for('update');
      const activeSms = smsRows.find((r) => r.isActive) ?? smsRows.find((r) => r.mode === smsMode);
      if ((activeSms?.rowVersion ?? 0) !== dto.sms.rowVersion) throw ConflictError.stale('SMS settings');
      const smsRow = smsRows.find((r) => r.mode === smsMode);
      const smsDestinationChanged = !!smsRow && smsRow.provider !== dto.sms.provider;
      if (smsDestinationChanged && smsRow.secretRefs?.apiKey && !smsKey) {
        throw ValidationFailedError.field('sms.apiKey', 'Enter the SMS provider key again: the provider changed.');
      }
      if (smsDestinationChanged && !keyChanged && !emailDestinationChanged) await this.stepUp.assert(actor);
      const smsRefs = { ...(smsRow?.secretRefs ?? {}) };
      const smsLast4 = { ...(smsRow?.secretLast4 ?? {}) };
      if (smsKey) {
        const sealed = sealSecret(smsKey);
        smsRefs.apiKey = sealed.ref;
        smsLast4.apiKey = sealed.last4;
      }
      if (dto.sms.provider !== 'sandbox' && !smsRefs.apiKey) throw ValidationFailedError.field('sms.apiKey', 'Enter the SMS provider key.');
      const smsConfig: SmsProviderConfig = dto.sms.senderId ? { senderId: dto.sms.senderId } : {};
      // SMS left alone (never set up, Sandbox, no sender ID or key): save the email half only, SMS stays "Not configured".
      const smsUnused = !smsRows.length && dto.sms.provider === 'sandbox' && !smsConfig.senderId && !smsKey;
      const smsChanged =
        !smsUnused &&
        (!smsRow || !!smsKey || smsRow.provider !== dto.sms.provider || JSON.stringify(smsRow.config ?? {}) !== JSON.stringify(smsConfig) || !smsRow.isActive || !smsRow.enabled);
      const smsId = smsUnused ? emailId : await this.saveRow(tx, 'sms', smsMode, dto.sms.provider, smsRow, smsRows, {
        config: smsConfig,
        secretRefs: smsRefs,
        secretLast4: smsLast4,
        changed: smsChanged,
        actor,
        now,
        // The version the client loaded is the active row's; a different target row keeps its own.
        rowVersion: smsRow?.rowVersion ?? 0,
      });

      if (emailChanged || smsChanged) {
        const changedSecrets: Record<string, string> = {};
        if (emailKey) changedSecrets['email.apiKey'] = '[changed]';
        if (smsKey) changedSecrets['sms.apiKey'] = '[changed]';
        await this.audit.record(
          {
            action: 'communications.settings_updated',
            entityType: 'integration_setting',
            entityId: emailChanged ? emailId : smsId,
            companyId: null,
            summary: `Saved email and SMS settings${keyChanged ? ' including a new provider key' : ''}`,
            before: {
              email: emailRow ? { ...(emailRow.config as Record<string, unknown>), environment: emailRow.mode } : null,
              sms: activeSms ? { provider: activeSms.provider, ...(activeSms.config as Record<string, unknown>) } : null,
            },
            after: {
              email: { ...emailConfig, environment: emailMode },
              sms: smsUnused ? null : { provider: dto.sms.provider, ...smsConfig },
              ...(keyChanged ? { secrets: changedSecrets } : {}),
            },
          },
          tx,
        );
      }
    });
    return this.get(actor);
  }

  /**
   * Queues a test message to the signed-in administrator's own verified contact, rendered from a
   * template with its sample values. Returns the MSG reference immediately (202); the delivery
   * handler records the outcome on the message and on the channel's integration row.
   */
  async sendTest(dto: SendTestMessageDto, actor: Actor = RequestContext.requireActor()): Promise<TestMessageQueued> {
    return this.db.tx(async (tx) => {
      const channel = dto.channel;
      if (channel !== 'push') {
        const [row] = await tx
          .select()
          .from(integrationSettings)
          .where(and(eq(integrationSettings.kind, channel), eq(integrationSettings.isActive, true)))
          .limit(1);
        if (!row || !row.enabled || row.status === 'not_configured' || row.status === 'disabled') {
          throw new BusinessRuleError('CHANNEL_NOT_CONFIGURED', `Save the ${channel === 'email' ? 'email' : 'SMS'} settings before sending a test.`);
        }
      }
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw new NotFoundError('User');
      const pushTokens =
        channel === 'push'
          ? (await tx.select({ token: devices.pushToken }).from(devices).where(and(eq(devices.userId, user.id), isNull(devices.revokedAt), isNotNull(devices.pushToken)))).length
          : 0;
      const address = channel === 'email' ? user.email : channel === 'sms' ? user.mobile : null;
      if (channel === 'email' && !address) throw new BusinessRuleError('NO_RECIPIENT_ADDRESS', 'Your account has no email address.');
      if (channel === 'sms' && !address) throw new BusinessRuleError('NO_RECIPIENT_ADDRESS', 'Add a mobile number to your account before sending a test SMS.');
      if (channel === 'push' && !pushTokens) throw new BusinessRuleError('NO_RECIPIENT_ADDRESS', 'You have no registered device for push notifications.');

      const template = await this.testTemplate(tx, dto.templateKey);
      if (channel === 'sms' && !template.version.smsText) throw new BusinessRuleError('CHANNEL_NOT_SUPPORTED', `"${template.name}" has no SMS text. Choose another template or edit it first.`);
      if (channel === 'push' && !template.version.pushText) throw new BusinessRuleError('CHANNEL_NOT_SUPPORTED', `"${template.name}" has no push text. Choose another template or edit it first.`);

      const eventId = randomUUID();
      const messageId = randomUUID();
      const reference = await this.references.next(MESSAGE_REFERENCE_COUNTER, MESSAGE_REFERENCE_PREFIX, { pad: 3 }, tx);
      const masked = channel === 'email' ? maskEmail(address!) : channel === 'sms' ? maskMobile(address!) : `${pushTokens} ${pushTokens === 1 ? 'device' : 'devices'}`;
      // Sample values only: personal sample variables (recipient.*) are left to the recipient's own name.
      const variables = Object.fromEntries(Object.entries(template.sampleValues).filter(([name]) => !name.startsWith('recipient.')));
      const requestId = RequestContext.current()?.requestId;
      await tx.insert(outboxEvents).values({
        id: eventId,
        topic: MESSAGE_SEND_TOPIC,
        payload: {
          channel,
          to: { userId: user.id },
          templateKey: template.key,
          variables,
          isTest: true,
          recipientType: 'platform_user',
          relatedEntityType: 'message_template',
          relatedEntityId: template.id,
          requestId,
        },
        companyId: null,
        dedupeKey: `communications-test:${messageId}`,
        // A test is one attempt: its outcome is the answer to "does this channel work?".
        maxAttempts: 1,
      });
      await tx.insert(messageDeliveries).values({
        id: messageId,
        reference,
        companyId: null,
        channel,
        templateKey: template.key,
        templateVersionId: template.version.id,
        recipientType: 'platform_user',
        recipientUserId: user.id,
        recipientHash: hashRecipient(address ?? `push:${user.id}`),
        recipientMasked: masked,
        provider: 'pending',
        status: 'queued',
        attempts: 0,
        maxAttempts: 1,
        relatedEntityType: 'message_template',
        relatedEntityId: template.id,
        isTest: true,
        // The delivery handler finds this record by the outbox event id (message-delivery.service).
        dedupeKey: `outbox:${eventId}`,
        correlationId: requestId ?? null,
      });
      await this.audit.record(
        {
          action: 'communications.test_sent',
          entityType: 'message_delivery',
          entityId: messageId,
          companyId: null,
          summary: `Queued a test ${channel === 'sms' ? 'SMS' : channel === 'push' ? 'push notification' : 'email'} ${reference} from "${template.name}"`,
          after: { reference, channel, templateKey: template.key, recipient: masked },
        },
        tx,
      );
      return { messageReference: reference, messageId, channel, recipient: masked };
    });
  }

  // ---------------------------------------------------------------- helpers

  private async saveRow(
    tx: Tx,
    kind: 'email' | 'sms',
    mode: 'sandbox' | 'live',
    provider: string,
    existing: IntegrationRow | undefined,
    all: IntegrationRow[],
    input: { config: object; secretRefs: Record<string, string>; secretLast4: Record<string, string>; changed: boolean; actor: Actor; now: Date; rowVersion: number },
  ): Promise<string> {
    if (existing && !input.changed) return existing.id;
    // One active environment per channel.
    for (const other of all.filter((r) => r.isActive && r.mode !== mode)) {
      await tx.update(integrationSettings).set({ isActive: false, updatedAt: input.now, rowVersion: other.rowVersion + 1 }).where(eq(integrationSettings.id, other.id));
    }
    const values = {
      provider,
      enabled: true,
      isActive: true,
      config: input.config as never,
      secretRefs: input.secretRefs,
      secretLast4: input.secretLast4,
      status: 'untested' as const,
      updatedBy: input.actor.userId,
      updatedAt: input.now,
    };
    if (existing) {
      const updated = await tx
        .update(integrationSettings)
        .set({ ...values, rowVersion: existing.rowVersion + 1 })
        .where(and(eq(integrationSettings.id, existing.id), eq(integrationSettings.rowVersion, input.rowVersion)))
        .returning({ id: integrationSettings.id });
      if (!updated.length) throw ConflictError.stale(`${kind} settings`);
      return existing.id;
    }
    const id = randomUUID();
    await tx.insert(integrationSettings).values({ id, kind, mode, ...values });
    return id;
  }

  private async testTemplate(tx: Tx, key: string | undefined) {
    let templateKey = key;
    if (!templateKey) {
      const [first] = await tx.select({ key: notificationRules.templateKey }).from(notificationRules).orderBy(asc(notificationRules.name)).limit(1);
      templateKey = first?.key;
    }
    if (!templateKey) throw new NotFoundError('Template');
    const [row] = await tx
      .select({ template: messageTemplates, version: messageTemplateVersions })
      .from(messageTemplates)
      .innerJoin(messageTemplateVersions, and(eq(messageTemplateVersions.templateId, messageTemplates.id), eq(messageTemplateVersions.status, 'published')))
      .where(eq(messageTemplates.key, templateKey))
      .limit(1);
    if (!row) {
      const [exists] = await tx.select({ id: messageTemplates.id }).from(messageTemplates).where(eq(messageTemplates.key, templateKey)).limit(1);
      if (!exists) throw new NotFoundError('Template');
      throw new BusinessRuleError('TEMPLATE_NOT_PUBLISHED', 'Publish this template before sending a test.');
    }
    // Customer signing templates would carry a sample link that is not a real signing link.
    if (row.template.allowsSigningLink) throw new BusinessRuleError('TEST_NOT_ALLOWED', 'Customer signing messages cannot be sent as a test. Choose a staff template.');
    return { id: row.template.id, key: row.template.key, name: row.template.name, sampleValues: row.template.sampleValues ?? {}, version: row.version };
  }

  private async view(tx: Tx, actor: Actor): Promise<CommunicationSettingsView> {
    const rows = await tx.select().from(integrationSettings).where(sql`${integrationSettings.kind} in ('email', 'sms')`);
    const emailMode = emailEnvironment();
    const email = rows.find((r) => r.kind === 'email' && r.isActive) ?? rows.find((r) => r.kind === 'email' && r.mode === emailMode);
    const sms = rows.find((r) => r.kind === 'sms' && r.isActive) ?? rows.find((r) => r.kind === 'sms');
    const [nameRow] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.displayName')).limit(1);
    const platformName = typeof nameRow?.value === 'string' && nameRow.value ? nameRow.value : settingDefault<string>('platform.displayName');
    const [user] = await tx.select({ email: users.email, mobile: users.mobile }).from(users).where(eq(users.id, actor.userId)).limit(1);
    const pushDevices = (await tx.select({ id: devices.id }).from(devices).where(and(eq(devices.userId, actor.userId), isNull(devices.revokedAt), isNotNull(devices.pushToken)))).length;
    const testRecipient: TestRecipientView = {
      email: user?.email ? maskEmail(user.email) : null,
      mobile: user?.mobile ? maskMobile(user.mobile) : null,
      pushDevices,
    };
    return {
      email: this.emailView(email, platformName),
      sms: this.smsView(sms),
      smsProviders: SMS_PROVIDER_OPTIONS.map((value) => ({ value, label: SMS_PROVIDER_LABELS[value] })),
      smtpSecurityOptions: SMTP_SECURITY_OPTIONS.map((value) => ({ value, label: SMTP_SECURITY_LABELS[value] })),
      testRecipient,
      canManage: can(actor, COMMUNICATIONS_MANAGE),
    };
  }

  private channelState(row: IntegrationRow | undefined) {
    const result = row?.lastTestResult as (IntegrationRow['lastTestResult'] & { messageReference?: string }) | null | undefined;
    return {
      environment: row?.mode ?? null,
      configStatus: row?.status ?? 'not_configured',
      healthStatus: row?.healthStatus ?? 'unknown',
      lastTestedAt: iso(row?.lastTestedAt),
      lastTestResult: result ? { ok: result.ok, message: result.message, messageReference: result.messageReference ?? null } : null,
      apiKey: { configured: !!row?.secretRefs?.apiKey, last4: row?.secretLast4?.apiKey ?? null },
      rowVersion: row?.rowVersion ?? 0,
    };
  }

  private emailView(row: IntegrationRow | undefined, platformName: string): EmailSettingsView {
    const cfg = (row?.config ?? {}) as EmailProviderConfig;
    const configured = !!row && row.enabled && !!cfg.smtpHost && !!cfg.smtpPort && !!cfg.fromAddress && !!cfg.senderNamePattern && (row.mode !== 'live' || !!row.secretRefs?.apiKey);
    return {
      ...this.channelState(row),
      smtpHost: cfg.smtpHost ?? null,
      smtpPort: cfg.smtpPort ?? null,
      smtpSecurity: cfg.smtpSecurity ?? null,
      senderNamePattern: cfg.senderNamePattern ?? null,
      senderNameExample: cfg.senderNamePattern ? renderSenderName(cfg.senderNamePattern, 'Bayline Solar', platformName) : null,
      fromAddress: cfg.fromAddress ?? null,
      domainStatus: cfg.domainStatus ?? 'pending',
      configured,
    };
  }

  private smsView(row: IntegrationRow | undefined): SmsSettingsView {
    const cfg = (row?.config ?? {}) as SmsProviderConfig;
    const provider = (row?.provider ?? 'sandbox') as (typeof SMS_PROVIDER_OPTIONS)[number];
    return {
      ...this.channelState(row),
      provider,
      providerLabel: SMS_PROVIDER_LABELS[provider] ?? provider,
      senderId: cfg.senderId ?? null,
      configured: !!row && row.enabled && !!cfg.senderId && (provider === 'sandbox' || !!row.secretRefs?.apiKey),
    };
  }
}
