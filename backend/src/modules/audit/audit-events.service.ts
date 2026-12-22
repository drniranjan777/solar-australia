import { Injectable } from '@nestjs/common';
import { eq, sql, type SQL } from 'drizzle-orm';
import { NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, paged } from '../../common/http/pagination';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../../common/utils/dates';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { platformSettings } from '../../database/schema';
import {
  COMPANY_EVENT_TYPES,
  type CompanyEventType,
  humaniseAction,
  moduleSqlText,
  periodBounds,
  platformVisibleSqlText,
  resultSqlText,
  sourceSqlText,
} from './audit-classification';
import type { ActivityQueryDto, AuditEventQueryDto, LocationAccessQueryDto } from './dto/audit-query.dto';
import type {
  ActivityItem,
  ActivityPage,
  AuditChainIntegrity,
  AuditChange,
  AuditEventDetail,
  AuditEventItem,
  AuditEventPage,
  AuditMessage,
  AuditProviderEvent,
  FailedDeliveryItem,
  LocationAccessItem,
  LocationAccessPage,
} from './dto/audit.response';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_MARKERS = new Set(['[redacted]', '[changed]']);

/** Platform (S18) or company (C30) list filters; every field is optional. */
export type ActivityFilters = Partial<AuditEventQueryDto> & Partial<ActivityQueryDto>;

/** Who reads the log: the platform (S18, every tenant, platform-concern rows only) or one company (C30). */
export type AuditReader = { kind: 'platform' } | { kind: 'company'; companyId: string; timezone?: string };

interface EventRow {
  id: string;
  seq: number | string;
  created_at: string | Date;
  actor_type: string;
  actor_kind: string;
  actor_user_id: string | null;
  actor_name: string | null;
  company_id: string | null;
  company_code: string | null;
  company_name: string | null;
  job_id: string | null;
  job_number?: string | null;
  module: string | null;
  action: string;
  summary: string | null;
  entity_type: string;
  entity_id: string | null;
  reference_display: string | null;
  result: string;
  reason: string | null;
  source: string | null;
  correlation_id: string | null;
  has_changes: boolean;
}

interface ExportRow extends EventRow {
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Row shape used by the CSV exports. */
export interface AuditExportRow extends AuditEventItem {
  jobNumber: string | null;
  changesJson: string | null;
}

const ACTOR_FALLBACK = sql.raw(
  `case a.actor_type when 'system' then 'System' when 'provider' then 'Payment provider' when 'signer' then 'Customer signer' when 'support' then 'Solara support' else 'Unknown user' end`,
);

const iso = (v: string | Date | null | undefined): string | null => (v == null ? null : (v instanceof Date ? v : new Date(v)).toISOString());

/**
 * Read side of the append-only audit trail (S18, S18-A, UI-10, C30) and of the location access log
 * (BRD p14). Every query runs in the session's scope: a platform session reads every tenant's rows
 * that concern the platform; a company session reads only its own rows (RLS and an explicit filter).
 */
@Injectable()
export class AuditEventsService {
  constructor(private readonly db: DbService) {}

  /** platform.timezone setting (seeded Australia/Melbourne). */
  async platformTimezone(tx: Tx): Promise<string> {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.timezone')).limit(1);
    const value = row?.value;
    return typeof value === 'string' && isValidTimeZone(value) ? value : DEFAULT_TIMEZONE;
  }

  /** Time zone of a reader's periods and CSV times. */
  async readerTimezone(reader: AuditReader): Promise<string> {
    return this.db.tx((tx) => this.timezoneOf(tx, reader));
  }

  private async timezoneOf(tx: Tx, reader: AuditReader): Promise<string> {
    if (reader.kind === 'company') return reader.timezone && isValidTimeZone(reader.timezone) ? reader.timezone : DEFAULT_TIMEZONE;
    return this.platformTimezone(tx);
  }

  // ------------------------------------------------------------------ filters

  private conditions(reader: AuditReader, query: ActivityFilters, timezone: string): SQL[] {
    if (query.from && query.to && query.from > query.to) throw ValidationFailedError.field('to', 'The end date must be on or after the start date.');
    const where: SQL[] = [];
    if (reader.kind === 'platform') where.push(sql.raw(platformVisibleSqlText('a')));
    else where.push(sql`a.company_id = ${reader.companyId}::uuid`);

    const { start, end } = periodBounds(query.from, query.to, timezone);
    if (start) where.push(sql`a.created_at >= ${start.toISOString()}::timestamptz`);
    if (end) where.push(sql`a.created_at < ${end.toISOString()}::timestamptz`);
    if (query.module) where.push(sql`${sql.raw(moduleSqlText('a'))} = ${query.module}`);
    if (query.result) where.push(sql`${sql.raw(resultSqlText('a'))} = ${query.result}`);
    if (query.ref?.trim()) where.push(sql`lower(a.reference_display) = lower(${query.ref.trim()})`);
    if (query.correlationId?.trim()) where.push(sql`a.correlation_id = ${query.correlationId.trim()}`);
    if (query.entityType) where.push(sql`a.entity_type = ${query.entityType}`);
    if (query.entityId) where.push(sql`a.entity_id = ${query.entityId}`);
    if (query.actorType) {
      if (query.actorType === 'platform_user') where.push(sql`a.actor_type = 'user' and user_has_platform_membership(a.actor_user_id)`);
      else if (query.actorType === 'company_user') where.push(sql`a.actor_type = 'user' and not user_has_platform_membership(a.actor_user_id)`);
      else where.push(sql`a.actor_type = ${query.actorType}`);
    }
    if (reader.kind === 'platform' && query.companyId) where.push(sql`a.company_id = ${query.companyId}::uuid`);
    const actorId = query.actorUserId ?? query.actorId;
    if (actorId) where.push(sql`a.actor_user_id = ${actorId}::uuid`);
    if (reader.kind === 'company') {
      if (query.jobId) where.push(sql`a.job_id = ${query.jobId}::uuid`);
      if (query.eventType) {
        const modules = COMPANY_EVENT_TYPES[query.eventType as CompanyEventType] as readonly string[];
        where.push(sql`${sql.raw(moduleSqlText('a'))} in (${sql.join(modules.map((m) => sql`${m}`), sql`, `)})`);
      }
      const deepLink = query.assetId ?? query.issueId ?? query.attemptId ?? query.taskId;
      if (deepLink) where.push(sql`a.entity_id = ${deepLink}`);
    }
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      const parts: SQL[] = [
        sql`a.summary ilike ${p}`,
        sql`a.action ilike ${p}`,
        sql`a.reference_display ilike ${p}`,
        sql`a.actor_label ilike ${p}`,
        sql`(u.first_name || ' ' || u.last_name) ilike ${p}`,
      ];
      // A company searches its own log: its name would match every row.
      if (reader.kind === 'company') parts.push(sql`j.job_number ilike ${p}`);
      else parts.push(sql`c.trading_name ilike ${p}`, sql`c.code ilike ${p}`);
      where.push(sql`(${sql.join(parts, sql` or `)})`);
    }
    return where;
  }

  private selectSql(reader: AuditReader, extra: SQL = sql``): SQL {
    return sql`
      select a.id, a.seq, a.created_at, a.actor_type, a.actor_user_id, a.company_id, a.job_id, a.action, a.summary,
        a.entity_type, a.entity_id, a.reference_display, a.reason, a.correlation_id,
        (a.before is not null or a.after is not null) as has_changes,
        ${sql.raw(moduleSqlText('a'))} as module,
        ${sql.raw(resultSqlText('a'))} as result,
        ${sql.raw(sourceSqlText('a'))} as source,
        case when a.actor_type = 'user' then (case when user_has_platform_membership(a.actor_user_id) then 'platform_user' else 'company_user' end) else a.actor_type end as actor_kind,
        coalesce(a.actor_label, nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''), ${ACTOR_FALLBACK}) as actor_name,
        c.code as company_code, c.trading_name as company_name
        ${reader.kind === 'company' ? sql`, j.job_number` : sql``}
        ${extra}
      from audit_logs a
      left join users u on u.id = a.actor_user_id
      left join companies c on c.id = a.company_id
      ${reader.kind === 'company' ? sql`left join jobs j on j.id = a.job_id` : sql``}`;
  }

  private fromSql(reader: AuditReader): SQL {
    return sql`
      from audit_logs a
      left join users u on u.id = a.actor_user_id
      left join companies c on c.id = a.company_id
      ${reader.kind === 'company' ? sql`left join jobs j on j.id = a.job_id` : sql``}`;
  }

  private orderSql(sort: string | undefined): SQL {
    if (!sort) return sql`a.created_at desc, a.seq desc`;
    const [field, dir] = sort.split(':');
    if (field !== 'occurredAt') throw ValidationFailedError.field('sort', `Sorting by "${field}" is not supported.`);
    return dir === 'asc' ? sql`a.created_at asc, a.seq asc` : sql`a.created_at desc, a.seq desc`;
  }

  private toItem(r: EventRow): AuditEventItem {
    return {
      id: r.id,
      seq: Number(r.seq),
      occurredAt: iso(r.created_at)!,
      actorKind: r.actor_kind,
      actorDisplay: r.actor_name ?? 'Unknown user',
      actorUserId: r.actor_user_id,
      companyId: r.company_id,
      companyCode: r.company_code,
      companyName: r.company_name,
      module: r.module,
      action: r.action,
      actionLabel: r.summary?.trim() || humaniseAction(r.action),
      entityType: r.entity_type,
      entityId: r.entity_id,
      reference: r.reference_display,
      result: r.result,
      reason: r.reason,
      source: r.source,
      correlationId: r.correlation_id,
      hasChanges: Boolean(r.has_changes),
    };
  }

  // ------------------------------------------------------------------ lists

  /** S18 list (platform scope). */
  async listPlatform(query: AuditEventQueryDto): Promise<AuditEventPage> {
    const reader: AuditReader = { kind: 'platform' };
    return this.db.tx(async (tx) => {
      const timezone = await this.timezoneOf(tx, reader);
      const where = sql.join(this.conditions(reader, query, timezone), sql` and `);
      const { limit, offset } = offsetOf(query);
      const rows = rowsOf<EventRow>(await tx.execute(sql`${this.selectSql(reader)} where ${where} order by ${this.orderSql(query.sort)} limit ${limit} offset ${offset}`));
      const [count] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n ${this.fromSql(reader)} where ${where}`));
      const deliveries = await this.failedDeliveries(tx, query, timezone);
      return { ...paged(rows.map((r) => this.toItem(r)), Number(count?.n ?? 0), query), timezone, ...deliveries };
    });
  }

  /** C30 list (company scope). */
  async listCompany(companyId: string, timezone: string | undefined, query: ActivityQueryDto): Promise<ActivityPage> {
    const reader: AuditReader = { kind: 'company', companyId, timezone };
    return this.db.tx(async (tx) => {
      const tz = await this.timezoneOf(tx, reader);
      const where = sql.join(this.conditions(reader, query, tz), sql` and `);
      const { limit, offset } = offsetOf(query);
      const rows = rowsOf<EventRow>(await tx.execute(sql`${this.selectSql(reader)} where ${where} order by ${this.orderSql(query.sort)} limit ${limit} offset ${offset}`));
      const [count] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n ${this.fromSql(reader)} where ${where}`));
      const items: ActivityItem[] = rows.map((r) => ({ ...this.toItem(r), jobId: r.job_id, jobNumber: r.job_number ?? null }));
      return { ...paged(items, Number(count?.n ?? 0), query), timezone: tz };
    });
  }

  /** Rows for a CSV export (newest first), with redacted before/after values. */
  async exportRows(reader: AuditReader, query: ActivityFilters, limit: number): Promise<{ rows: AuditExportRow[]; timezone: string }> {
    return this.db.tx(async (tx) => {
      const timezone = await this.timezoneOf(tx, reader);
      const where = sql.join(this.conditions(reader, query, timezone), sql` and `);
      const rows = rowsOf<ExportRow>(
        await tx.execute(sql`${this.selectSql(reader, sql`, a.before, a.after`)} where ${where} order by ${this.orderSql(query.sort)} limit ${limit}`),
      );
      return {
        timezone,
        rows: rows.map((r) => {
          const withheld = reader.kind === 'platform' && !!r.company_id && !!r.job_id;
          const changes = !withheld && (r.before || r.after) ? JSON.stringify({ before: r.before ?? {}, after: r.after ?? {} }) : null;
          return { ...this.toItem(r), jobNumber: r.job_number ?? null, changesJson: changes };
        }),
      };
    });
  }

  private async failedDeliveries(tx: Tx, query: AuditEventQueryDto, timezone: string): Promise<{ failedDeliveries: FailedDeliveryItem[]; failedDeliveriesTotal: number }> {
    const { start, end } = periodBounds(query.from, query.to, timezone);
    const where: SQL[] = [sql`m.status in ('failed', 'bounced')`, sql`m.is_test = false`];
    if (start) where.push(sql`coalesce(m.failed_at, m.queued_at) >= ${start.toISOString()}::timestamptz`);
    if (end) where.push(sql`coalesce(m.failed_at, m.queued_at) < ${end.toISOString()}::timestamptz`);
    if (query.companyId) where.push(sql`m.company_id = ${query.companyId}::uuid`);
    const filter = sql.join(where, sql` and `);
    const rows = rowsOf<{ id: string; reference: string; channel: string; failed_at: string | Date | null; company_name: string | null }>(
      await tx.execute(sql`
        select m.id, m.reference, m.channel, m.failed_at, c.trading_name as company_name
        from message_deliveries m left join companies c on c.id = m.company_id
        where ${filter}
        order by coalesce(m.failed_at, m.queued_at) desc
        limit 2`),
    );
    const [count] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from message_deliveries m where ${filter}`));
    return {
      failedDeliveries: rows.map((r) => ({ id: r.id, reference: r.reference, channel: r.channel, failedAt: iso(r.failed_at), companyName: r.company_name })),
      failedDeliveriesTotal: Number(count?.n ?? 0),
    };
  }

  // ------------------------------------------------------------------ detail and integrity

  /** S18-A: one platform-visible event with its changes, tamper evidence and provider/message context. */
  async detailPlatform(eventId: string): Promise<AuditEventDetail> {
    if (!UUID.test(eventId)) throw new NotFoundError('Activity event', 'This event does not exist or is outside your access.');
    const reader: AuditReader = { kind: 'platform' };
    return this.db.tx(async (tx) => {
      const timezone = await this.timezoneOf(tx, reader);
      const extra = sql`, a.before, a.after, a.request_id, a.ip, a.support_grant_id, a.prev_hash, a.hash,
        (audit_log_hash(a.prev_hash, a) = a.hash) as hash_matches,
        (a.prev_hash is not distinct from (select b.hash from audit_logs b where b.seq < a.seq order by b.seq desc limit 1)) as link_matches,
        (case when a.correlation_id is null then 1 else (select count(*)::int from audit_logs r where r.correlation_id = a.correlation_id) end) as related_count`;
      const [row] = rowsOf<
        ExportRow & {
          request_id: string | null;
          ip: string | null;
          support_grant_id: string | null;
          prev_hash: string | null;
          hash: string | null;
          hash_matches: boolean | null;
          link_matches: boolean;
          related_count: number;
        }
      >(await tx.execute(sql`${this.selectSql(reader, extra)} where a.id = ${eventId}::uuid and ${sql.raw(platformVisibleSqlText('a'))}`));
      if (!row) throw new NotFoundError('Activity event', 'This event does not exist or is outside your access.');

      const item = this.toItem(row);
      const withheld = !!row.company_id && !!row.job_id;
      const providerEvent = row.entity_type === 'payment_webhook_event' && row.entity_id && UUID.test(row.entity_id) ? await this.providerEvent(tx, row.entity_id) : null;
      const message = await this.message(tx, row.entity_type, row.entity_id, row.reference_display);
      const hashMatches = row.hash_matches === true;
      const linkMatches = row.link_matches === true;
      return {
        ...item,
        summary: row.summary,
        changes: withheld ? [] : changesOf(row.before, row.after),
        changesWithheld: withheld && !!(row.before || row.after),
        requestId: row.request_id,
        ip: item.actorKind === 'platform_user' ? row.ip : null,
        supportGrantId: row.support_grant_id,
        relatedCount: Number(row.related_count ?? 1),
        integrity: { status: hashMatches && linkMatches ? 'verified' : 'broken', hashMatches, linkMatches, hash: row.hash, prevHash: row.prev_hash },
        providerEvent,
        message,
        timezone,
      };
    });
  }

  /** Whole-chain verification (audit_logs_first_broken_seq, platform scope). */
  async verifyChain(): Promise<AuditChainIntegrity> {
    return this.db.tx(async (tx) => {
      const [stats] = rowsOf<{ n: number; last_seq: number | string | null }>(await tx.execute(sql`select count(*)::int as n, max(seq) as last_seq from audit_logs`));
      const [broken] = rowsOf<{ seq: number | string | null }>(await tx.execute(sql`select audit_logs_first_broken_seq() as seq`));
      const brokenSeq = broken?.seq == null ? null : Number(broken.seq);
      let brokenId: string | null = null;
      if (brokenSeq != null) {
        const [r] = rowsOf<{ id: string }>(await tx.execute(sql`select id from audit_logs where seq = ${brokenSeq}`));
        brokenId = r?.id ?? null;
      }
      const entries = Number(stats?.n ?? 0);
      return {
        status: entries === 0 ? 'empty' : brokenSeq == null ? 'verified' : 'broken',
        entries,
        lastSeq: stats?.last_seq == null ? null : Number(stats.last_seq),
        firstBrokenSeq: brokenSeq,
        firstBrokenEventId: brokenId,
        checkedAt: new Date().toISOString(),
      };
    });
  }

  private async providerEvent(tx: Tx, id: string): Promise<AuditProviderEvent | null> {
    const [r] = rowsOf<{
      id: string;
      provider: string;
      provider_event_id: string;
      event_type: string;
      amount_cents: number | null;
      currency: string | null;
      merchant_id: string | null;
      signature_valid: boolean;
      status: string;
      payment_id: string | null;
      payment_reference: string | null;
    }>(
      await tx.execute(sql`
        select w.id, w.provider, w.provider_event_id, w.event_type, w.amount_cents, w.currency, w.merchant_id, w.signature_valid, w.status,
          w.payment_id, p.reference as payment_reference
        from payment_webhook_events w left join payments p on p.id = w.payment_id
        where w.id = ${id}::uuid`),
    );
    if (!r) return null;
    return {
      id: r.id,
      provider: r.provider,
      providerEventId: r.provider_event_id,
      eventType: r.event_type,
      amountCents: r.amount_cents == null ? null : Number(r.amount_cents),
      currency: r.currency,
      merchantId: r.merchant_id,
      signatureValid: Boolean(r.signature_valid),
      status: r.status,
      paymentId: r.payment_id,
      paymentReference: r.payment_reference,
    };
  }

  private async message(tx: Tx, entityType: string, entityId: string | null, reference: string | null): Promise<AuditMessage | null> {
    const byId = entityId && UUID.test(entityId) && /message/.test(entityType) ? entityId : null;
    const byRef = reference && /^MSG-/i.test(reference) ? reference : null;
    if (!byId && !byRef) return null;
    const [r] = rowsOf<{
      id: string;
      reference: string;
      channel: string;
      status: string;
      recipient_masked: string;
      failed_at: string | Date | null;
      last_error_code: string | null;
    }>(
      await tx.execute(sql`
        select id, reference, channel, status, recipient_masked, failed_at, last_error_code
        from message_deliveries
        where ${byId ? sql`id = ${byId}::uuid` : sql`upper(reference) = upper(${byRef})`}
        limit 1`),
    );
    if (!r) return null;
    return {
      id: r.id,
      reference: r.reference,
      channel: r.channel,
      status: r.status,
      recipientMasked: r.recipient_masked,
      failedAt: iso(r.failed_at),
      lastErrorCode: r.last_error_code,
      retryable: r.status === 'failed' || r.status === 'bounced',
    };
  }

  // ------------------------------------------------------------------ location access log (BRD p14)

  private locationConditions(reader: AuditReader, query: LocationAccessQueryDto, timezone: string): SQL[] {
    if (query.from && query.to && query.from > query.to) throw ValidationFailedError.field('to', 'The end date must be on or after the start date.');
    const where: SQL[] = [];
    if (reader.kind === 'company') where.push(sql`l.company_id = ${reader.companyId}::uuid`);
    else if (query.companyId) where.push(sql`l.company_id = ${query.companyId}::uuid`);
    const { start, end } = periodBounds(query.from, query.to, timezone);
    if (start) where.push(sql`l.created_at >= ${start.toISOString()}::timestamptz`);
    if (end) where.push(sql`l.created_at < ${end.toISOString()}::timestamptz`);
    if (query.jobId) where.push(sql`l.job_id = ${query.jobId}::uuid`);
    if (query.actorUserId) where.push(sql`l.user_id = ${query.actorUserId}::uuid`);
    if (query.dataKind) where.push(sql`${query.dataKind} = any(l.data_kinds)`);
    if (query.subjectType) where.push(sql`l.subject_type = ${query.subjectType}`);
    if (query.actorType) where.push(sql`l.actor_type = ${query.actorType}`);
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      const company = reader.kind === 'platform' ? sql` or c.trading_name ilike ${p} or c.code ilike ${p}` : sql``;
      where.push(sql`(l.purpose ilike ${p} or l.endpoint ilike ${p} or (u.first_name || ' ' || u.last_name) ilike ${p} or j.job_number ilike ${p}${company})`);
    }
    if (!where.length) where.push(sql`true`);
    return where;
  }

  private locationFrom(): SQL {
    return sql`
      from location_access_log l
      left join users u on u.id = l.user_id
      left join companies c on c.id = l.company_id
      left join jobs j on j.id = l.job_id`;
  }

  async locationAccess(reader: AuditReader, query: LocationAccessQueryDto, limitOverride?: number): Promise<LocationAccessPage> {
    return this.db.tx(async (tx) => {
      const timezone = await this.timezoneOf(tx, reader);
      const where = sql.join(this.locationConditions(reader, query, timezone), sql` and `);
      const { limit, offset } = limitOverride ? { limit: limitOverride, offset: 0 } : offsetOf(query);
      const order = query.sort === 'occurredAt:asc' ? sql`l.created_at asc, l.id asc` : sql`l.created_at desc, l.id desc`;
      if (query.sort && !['occurredAt:asc', 'occurredAt:desc'].includes(query.sort)) throw ValidationFailedError.field('sort', 'Sorting is only supported by occurredAt.');
      const rows = rowsOf<{
        id: string;
        created_at: string | Date;
        company_id: string;
        company_code: string | null;
        company_name: string | null;
        actor_type: string;
        user_id: string | null;
        actor_name: string | null;
        subject_type: string;
        subject_id: string | null;
        item_count: number;
        data_kinds: string[] | string;
        purpose: string;
        source: string | null;
        endpoint: string | null;
        job_id: string | null;
        job_number: string | null;
        support_grant_id: string | null;
        correlation_id: string | null;
      }>(
        await tx.execute(sql`
          select l.id, l.created_at, l.company_id, c.code as company_code, c.trading_name as company_name, l.actor_type, l.user_id,
            coalesce(nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''),
              case l.actor_type when 'system' then 'System' when 'signer' then 'Customer signer' when 'support' then 'Solara support' else 'Unknown user' end) as actor_name,
            l.subject_type, l.subject_id, l.item_count, l.data_kinds, l.purpose, l.source, l.endpoint, l.job_id, j.job_number,
            l.support_grant_id, l.correlation_id
          ${this.locationFrom()}
          where ${where}
          order by ${order}
          limit ${limit} offset ${offset}`),
      );
      const [count] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n ${this.locationFrom()} where ${where}`));
      const items: LocationAccessItem[] = rows.map((r) => ({
        id: r.id,
        occurredAt: iso(r.created_at)!,
        companyId: r.company_id,
        companyCode: r.company_code,
        companyName: r.company_name,
        actorType: r.actor_type,
        actorDisplay: r.actor_name ?? 'Unknown user',
        actorUserId: r.user_id,
        subjectType: r.subject_type,
        subjectId: r.subject_id,
        itemCount: Number(r.item_count),
        dataKinds: parsePgArray(r.data_kinds),
        purpose: r.purpose,
        source: r.source,
        endpoint: r.endpoint,
        jobId: r.job_id,
        jobNumber: r.job_number,
        supportGrantId: r.support_grant_id,
        correlationId: r.correlation_id,
      }));
      return { ...paged(items, Number(count?.n ?? 0), limitOverride ? { page: 1, pageSize: limitOverride } : query), timezone };
    });
  }
}

/** text[] arrives as an array (node-postgres, PGlite) or, rarely, as a literal "{a,b}". */
function parsePgArray(value: string[] | string | null): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return value
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((s) => s.replace(/^"|"$/g, ''))
    .filter(Boolean);
}

function display(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** S18-A "Changes": one row per field in before ∪ after; secrets are hidden ("Changed (hidden)"). */
export function changesOf(before: Record<string, unknown> | null, after: Record<string, unknown> | null): AuditChange[] {
  const b = before ?? {};
  const a = after ?? {};
  const fields = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return fields.map((field) => {
    const prev = b[field];
    const next = a[field];
    const hidden = (typeof prev === 'string' && SECRET_MARKERS.has(prev)) || (typeof next === 'string' && SECRET_MARKERS.has(next));
    return { field, previous: hidden ? null : display(prev), new: hidden ? null : display(next), hidden };
  });
}
