import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { can } from '../../../common/auth/decorators';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../common/errors/app-errors';
import { exportCsv } from '../../../common/http/csv';
import { likePattern, offsetOf, paged } from '../../../common/http/pagination';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../../../common/utils/dates';
import { AuditService } from '../../../core/audit/audit.service';
import { SEALED_PURGED_KEY, SEALED_VARIABLES_KEY } from '../../../core/notifications/message-secrets';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { companies, type MessageDeliveryStatus, messageDeliveries, notificationRules, outboxEvents, platformSettings, signingTokens } from '../../../database/schema';
import type { MessageLogQueryDto } from './dto/communications.dto';
import type { MessageLogItem, MessageLogOptions, MessageLogPage, MessageRetryQueued } from './dto/communications.response';
import { COMMUNICATIONS_MANAGE } from './communication-settings.service';

type DeliveryRow = typeof messageDeliveries.$inferSelect;

/** Statuses a manual retry may restart (UI-11 "Retry" after the pill). */
const RETRYABLE: MessageDeliveryStatus[] = ['failed', 'bounced', 'cancelled'];
const IN_PROGRESS: MessageDeliveryStatus[] = ['queued', 'sending', 'retry'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** Stored status → UI-11 pill value ("Pending" is the stored "queued"; bounced shows as failed). */
export function displayStatus(status: MessageDeliveryStatus): string {
  if (status === 'queued') return 'pending';
  if (status === 'bounced') return 'failed';
  return status;
}

interface LogRow {
  delivery: DeliveryRow;
  companyName: string | null;
  triggerName: string | null;
}

/**
 * UI-11 "Message log" (BRD p5 "show redacted logs and retry failed notifications safely", p12, p13):
 * the redacted delivery records of every company and the platform, CSV export and safe manual retry.
 * A retry re-renders from the template version first used, never re-sends a delivered message, and
 * refuses messages whose customer signing link is used, revoked or expired (SIGNING_LINK_EXPIRED) or
 * whose one-time code was already removed (SECRET_EXPIRED).
 */
@Injectable()
export class MessageLogService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  list(query: MessageLogQueryDto, actor: Actor = RequestContext.requireActor()): Promise<MessageLogPage> {
    return this.db.tx(async (tx) => {
      const where = await this.where(tx, query);
      const { limit, offset } = offsetOf(query);
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(messageDeliveries)
        .leftJoin(companies, eq(companies.id, messageDeliveries.companyId))
        .where(where);
      const rows = await this.rows(tx, where, limit, offset);
      const manage = can(actor, COMMUNICATIONS_MANAGE);
      return paged(
        rows.map((r) => this.item(r, manage)),
        Number(total),
        query,
      );
    });
  }

  options(): Promise<MessageLogOptions> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .selectDistinct({ id: companies.id, name: companies.tradingName })
        .from(messageDeliveries)
        .innerJoin(companies, eq(companies.id, messageDeliveries.companyId))
        .orderBy(companies.tradingName);
      return { companies: [{ value: 'platform', label: 'Platform messages' }, ...rows.map((r) => ({ value: r.id, label: r.name }))] };
    });
  }

  async export(query: MessageLogQueryDto, res: Response, actor: Actor = RequestContext.requireActor()): Promise<void> {
    const { rows, timeZone } = await this.db.tx(async (tx) => {
      const where = await this.where(tx, query);
      const [tzRow] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.timezone')).limit(1);
      const tz = typeof tzRow?.value === 'string' && isValidTimeZone(tzRow.value) ? tzRow.value : DEFAULT_TIMEZONE;
      return { rows: await this.rows(tx, where, 50_001, 0), timeZone: tz };
    });
    const manage = can(actor, COMMUNICATIONS_MANAGE);
    const items = rows.map((r) => this.item(r, manage));
    await exportCsv(res, this.audit, {
      entity: 'notification_messages',
      entityType: 'message_delivery',
      companyId: null,
      filename: 'message-log',
      timeZone,
      rows: items,
      filters: { q: query.q, status: query.status, channel: query.channel, companyId: query.companyId, period: query.period, ref: query.ref },
      columns: [
        { header: 'Message', value: (m) => m.reference },
        { header: 'Queued', value: (m) => m.queuedAt, format: 'datetime' },
        { header: 'Subject', value: (m) => m.subject ?? '' },
        { header: 'Trigger', value: (m) => m.triggerName ?? m.templateKey },
        { header: 'Company', value: (m) => m.companyName ?? 'Platform' },
        { header: 'Channel', value: (m) => (m.channel === 'sms' ? 'SMS' : m.channel === 'push' ? 'Push' : 'Email') },
        { header: 'Recipient', value: (m) => m.recipientMasked },
        { header: 'Attempts', value: (m) => m.attempts, format: 'integer' },
        { header: 'Status', value: (m) => m.status },
        { header: 'Last error', value: (m) => m.lastError ?? '' },
        { header: 'Test', value: (m) => m.isTest, format: 'boolean' },
      ],
    });
  }

  /** Manual retry (UI-11): requires the confirmed recipient channel; idempotent while the retry is queued. */
  async retry(messageId: string, actor: Actor = RequestContext.requireActor()): Promise<MessageRetryQueued> {
    if (!UUID.test(messageId)) throw new NotFoundError('Message');
    const current = await this.db.tx(async (tx) => (await tx.select().from(messageDeliveries).where(eq(messageDeliveries.id, messageId)).limit(1))[0]);
    if (!current) throw new NotFoundError('Message');
    if (current.status === 'sent' || current.status === 'delivered') {
      throw new BusinessRuleError('MESSAGE_ALREADY_DELIVERED', `${current.reference} was already delivered and is never sent twice.`);
    }
    if (IN_PROGRESS.includes(current.status)) {
      // A repeat of a retry that is already queued returns the same answer (idempotent per message).
      if (current.lastManualRetryAt && current.status === 'queued') return this.retryView(current);
      throw new ConflictError('MESSAGE_IN_PROGRESS', `${current.reference} is still being delivered. Wait for the automatic retries to finish.`);
    }
    if (current.signingTokenId) {
      // signing_tokens is customer data outside platform scope (RLS); only its validity is read, in system scope.
      const [token] = await this.db.systemTx((tx) =>
        tx
          .select({ usedAt: signingTokens.usedAt, revokedAt: signingTokens.revokedAt, expiresAt: signingTokens.expiresAt })
          .from(signingTokens)
          .where(eq(signingTokens.id, current.signingTokenId!))
          .limit(1),
      );
      if (!token || token.usedAt || token.revokedAt || token.expiresAt.getTime() <= Date.now()) {
        throw new BusinessRuleError('SIGNING_LINK_EXPIRED', 'This signing link is no longer valid. The company must send a new request.');
      }
    }

    return this.db.tx(async (tx) => {
      const [delivery] = await tx.select().from(messageDeliveries).where(eq(messageDeliveries.id, messageId)).limit(1).for('update');
      if (!delivery || !RETRYABLE.includes(delivery.status)) throw new ConflictError('MESSAGE_IN_PROGRESS', 'This message changed while you were looking at it. Reload and try again.');
      const eventId = delivery.dedupeKey?.startsWith('outbox:') ? delivery.dedupeKey.slice('outbox:'.length) : null;
      const [event] = eventId && UUID.test(eventId) ? await tx.select().from(outboxEvents).where(eq(outboxEvents.id, eventId)).limit(1).for('update') : [];
      if (!event) throw new BusinessRuleError('MESSAGE_NOT_RETRYABLE', `${delivery.reference} can no longer be retried. Ask the company to repeat the action that sent it.`);
      const payload = event.payload as Record<string, unknown>;
      if (payload[SEALED_PURGED_KEY] === true && !payload[SEALED_VARIABLES_KEY]) {
        throw new BusinessRuleError('SECRET_EXPIRED', `${delivery.reference} carried a one-time code or link that is no longer stored. Send a new one.`);
      }
      const now = new Date();
      // One more attempt for this event: the outbox claims it straight away and the handler reuses the record.
      await tx
        .update(outboxEvents)
        .set({ status: 'pending', availableAt: now, maxAttempts: event.attempts + 1, lockedAt: null, lockedBy: null, lastError: null })
        .where(eq(outboxEvents.id, event.id));
      const [updated] = await tx
        .update(messageDeliveries)
        .set({
          status: 'queued',
          manualRetryCount: delivery.manualRetryCount + 1,
          lastManualRetryBy: actor.userId,
          lastManualRetryAt: now,
          nextAttemptAt: null,
          updatedAt: now,
        })
        .where(eq(messageDeliveries.id, delivery.id))
        .returning();
      await this.audit.record(
        {
          action: 'notifications.retry_requested',
          entityType: 'message_delivery',
          entityId: delivery.id,
          companyId: delivery.companyId,
          summary: `Retried ${delivery.channel === 'sms' ? 'SMS' : delivery.channel} ${delivery.reference} after confirming the recipient channel`,
          before: { status: delivery.status, attempts: delivery.attempts, lastErrorCode: delivery.lastErrorCode },
          after: { status: 'queued', manualRetryCount: updated!.manualRetryCount, channelConfirmed: true },
        },
        tx,
      );
      return this.retryView(updated!);
    });
  }

  // ---------------------------------------------------------------- helpers

  private retryView(d: DeliveryRow): MessageRetryQueued {
    return { id: d.id, reference: d.reference, status: displayStatus(d.status), manualRetryCount: d.manualRetryCount };
  }

  private async where(tx: Tx, query: MessageLogQueryDto): Promise<SQL | undefined> {
    const conditions: Array<SQL | undefined> = [];
    if (!query.includeTests && !query.ref) conditions.push(eq(messageDeliveries.isTest, false));
    if (query.status) {
      const map: Record<string, MessageDeliveryStatus[]> = { pending: ['queued'], failed: ['failed', 'bounced'] };
      conditions.push(inArray(messageDeliveries.status, map[query.status] ?? [query.status as MessageDeliveryStatus]));
    }
    if (query.channel) conditions.push(eq(messageDeliveries.channel, query.channel));
    if (query.companyId === 'platform') conditions.push(isNull(messageDeliveries.companyId));
    else if (query.companyId) conditions.push(eq(messageDeliveries.companyId, query.companyId));
    if (query.ref) conditions.push(eq(messageDeliveries.reference, query.ref.toUpperCase()));
    if (query.period && query.period !== 'all') {
      const [tzRow] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.timezone')).limit(1);
      const tz = typeof tzRow?.value === 'string' && isValidTimeZone(tzRow.value) ? tzRow.value : DEFAULT_TIMEZONE;
      if (query.period === 'today') {
        // Start of today in the platform time zone.
        conditions.push(sql`${messageDeliveries.queuedAt} >= (date_trunc('day', now() at time zone ${tz}) at time zone ${tz})`);
      } else {
        const days = query.period === '7d' ? 7 : 30;
        conditions.push(gte(messageDeliveries.queuedAt, new Date(Date.now() - days * 86_400_000)));
      }
    }
    if (query.q?.trim()) {
      const pattern = likePattern(query.q);
      conditions.push(
        or(
          ilike(messageDeliveries.reference, pattern),
          ilike(messageDeliveries.subject, pattern),
          ilike(messageDeliveries.templateKey, pattern),
          ilike(companies.tradingName, pattern),
        ),
      );
    }
    const list = conditions.filter((c): c is SQL => !!c);
    return list.length ? and(...list) : undefined;
  }

  private async rows(tx: Tx, where: SQL | undefined, limit: number, offset: number): Promise<LogRow[]> {
    return tx
      .select({ delivery: messageDeliveries, companyName: companies.tradingName, triggerName: notificationRules.name })
      .from(messageDeliveries)
      .leftJoin(companies, eq(companies.id, messageDeliveries.companyId))
      .leftJoin(notificationRules, eq(notificationRules.triggerKey, messageDeliveries.triggerKey))
      .where(where)
      .orderBy(desc(messageDeliveries.queuedAt), desc(messageDeliveries.reference))
      .limit(limit)
      .offset(offset);
  }

  private item({ delivery: d, companyName, triggerName }: LogRow, manage: boolean): MessageLogItem {
    return {
      id: d.id,
      reference: d.reference,
      queuedAt: d.queuedAt.toISOString(),
      subject: d.subject,
      templateKey: d.templateKey,
      triggerName,
      companyId: d.companyId,
      companyName,
      channel: d.channel,
      recipientType: d.recipientType,
      recipientMasked: d.recipientMasked,
      attempts: d.attempts,
      maxAttempts: d.maxAttempts,
      status: displayStatus(d.status),
      lastErrorCode: d.lastErrorCode,
      lastError: d.lastError,
      nextAttemptAt: iso(d.nextAttemptAt),
      sentAt: iso(d.sentAt),
      failedAt: iso(d.failedAt),
      isTest: d.isTest,
      carriesSigningLink: !!d.signingTokenId,
      manualRetryCount: d.manualRetryCount,
      canRetry: manage && RETRYABLE.includes(d.status),
    };
  }
}
