import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { RequestContext } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE } from '../../common/utils/dates';
import { exportCsv } from '../../common/http/csv';
import { likePattern, offsetOf, paged, type Paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, companyCreditBalances, creditLedgerEntries, jobs } from '../../database/schema';
import { platformTimezone, platformToday, readSetting } from '../plans/plan-settings';
import type {
  CompanyCredits,
  CreditStatement,
  CreditStatementItem,
  LedgerCompanyOption,
  LedgerCompanyRef,
  LedgerEntryItem,
  LedgerSummary,
} from './dto/ledger.response';
import { LEDGER_EVENT_LABELS, entryTypeLabel, ledgerStatusLabel, type LedgerEventType } from './ledger-labels';
import { resolvePeriod, type Period } from './ledger-period';

export interface LedgerFilters {
  companyId?: string;
  from?: string;
  to?: string;
  eventType?: string;
  q?: string;
}

interface EntryRow {
  row_type: string;
  id: string;
  reference: string;
  occurred_at: Date | string;
  company_id: string;
  company_code: string;
  company_name: string;
  company_status: string;
  event_type: string;
  units: number;
  amount_cents: number | null;
  status: string;
  target_type: string | null;
  target_id: string | null;
  job_number: string | null;
  invoice_number: string | null;
  quote_number: string | null;
  plan_name: string | null;
  plan_version_no: number | null;
  rate_cents: number | null;
  provider_payment_id: string | null;
}

/** Fallback when billing.ledgerExportMaxRows is missing or invalid (the registry default). */
const EXPORT_MAX_ROWS_KEY = 'billing.ledgerExportMaxRows';

/**
 * Read side of the usage ledger: S14 KPIs, the S14 read model (payments, refunds, reservations, credit
 * adjustments and balance-only ledger entries in one list), the CSV export, the company picker, a
 * company's credit position (S25, BRD p5-25 estimated units) and the company credit statement.
 */
@Injectable()
export class LedgerReadService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async summary(filters: { companyId?: string; from?: string; to?: string }): Promise<LedgerSummary> {
    return this.db.tx(async (tx) => {
      const tz = await platformTimezone(tx);
      const period = resolvePeriod(filters.from, filters.to, await platformToday(tx));
      const company = filters.companyId ? await this.companyRef(tx, filters.companyId) : null;
      const cid = filters.companyId ?? null;
      const [lo, hi] = bounds(period, tz);
      const [row] = rowsOf<Record<string, number | string | null>>(
        await tx.execute(sql`select
          (select coalesce(sum(be.paid_units), 0)::bigint from billing_events be
            where be.paid_at >= ${lo} and be.paid_at < ${hi}
              and be.status in ('paid', 'covered', 'refunded', 'partially_refunded')
              and (${cid}::uuid is null or be.company_id = ${cid}::uuid)) as paid_units,
          (select coalesce(sum(cr.units), 0)::bigint from credit_reservations cr
            where cr.status = 'held' and (${cid}::uuid is null or cr.company_id = ${cid}::uuid)) as reserved_units,
          (select count(distinct be.job_id)::int from credit_reservations cr join billing_events be on be.id = cr.billing_event_id
            where cr.status = 'held' and (${cid}::uuid is null or cr.company_id = ${cid}::uuid)) as reserved_jobs,
          (select coalesce(sum(r.units_concerned), 0)::bigint from refunds r
            where r.status = 'succeeded' and r.confirmed_at >= ${lo} and r.confirmed_at < ${hi}
              and (${cid}::uuid is null or r.company_id = ${cid}::uuid)) as reversed_units,
          (select coalesce(sum(b.available_units), 0)::bigint from company_credit_balances b
            where (${cid}::uuid is null or b.company_id = ${cid}::uuid)) as available_units,
          (select coalesce(sum(e.total_stcs), 0)::bigint from stc_estimates e
            where e.kind = 'job' and e.status = 'current' and e.calculated_at >= ${lo} and e.calculated_at < ${hi}
              and (${cid}::uuid is null or e.company_id = ${cid}::uuid)) as estimated_units`),
      );
      return {
        paidUnits: Number(row.paid_units),
        reservedUnits: Number(row.reserved_units),
        reservedJobCount: Number(row.reserved_jobs),
        reversedUnits: Number(row.reversed_units),
        availableCredits: Number(row.available_units),
        estimatedUnits: Number(row.estimated_units),
        from: period.from,
        to: period.to,
        company,
      };
    });
  }

  async entries(filters: LedgerFilters & { page?: number; pageSize?: number }): Promise<Paged<LedgerEntryItem>> {
    return this.db.tx(async (tx) => {
      const tz = await platformTimezone(tx);
      const period = resolvePeriod(filters.from, filters.to, await platformToday(tx));
      const { limit, offset } = offsetOf(filters);
      const filtered = this.filteredEntries(period, tz, filters);
      const [{ total }] = rowsOf<{ total: number }>(await tx.execute(sql`${filtered} select count(*)::int as total from f`));
      const rows = rowsOf<EntryRow>(
        await tx.execute(sql`${filtered} select * from f order by f.occurred_at desc, f.reference desc limit ${limit} offset ${offset}`),
      );
      return paged(rows.map(toItem), Number(total), filters);
    });
  }

  /** S14 "Export CSV": same filters, every matching row up to billing.ledgerExportMaxRows. */
  async exportEntries(res: Response, filters: LedgerFilters): Promise<void> {
    const { rows, tz, period, maxRows } = await this.db.tx(async (tx) => {
      const tz = await platformTimezone(tx);
      const period = resolvePeriod(filters.from, filters.to, await platformToday(tx));
      const setting = await readSetting<number>(tx, EXPORT_MAX_ROWS_KEY);
      const maxRows = Number.isSafeInteger(setting) && setting > 0 ? setting : 100_000;
      const rows = rowsOf<EntryRow>(
        await tx.execute(sql`${this.filteredEntries(period, tz, filters)} select * from f order by f.occurred_at desc, f.reference desc limit ${maxRows + 1}`),
      );
      return { rows, tz, period, maxRows };
    });
    await exportCsv<EntryRow>(res, this.audit, {
      entity: 'ledger',
      entityType: 'ledger',
      filename: `solara-usage-ledger_${period.from}_${period.to}`,
      timeZone: tz,
      maxRows,
      companyId: null,
      filters: { ...filters, from: period.from, to: period.to },
      rows,
      columns: [
        { header: 'reference', value: (r) => r.reference },
        { header: 'occurred_at_local', value: (r) => new Date(r.occurred_at), format: 'datetime' },
        { header: 'occurred_at_utc', value: (r) => new Date(r.occurred_at).toISOString() },
        { header: 'company_code', value: (r) => r.company_code },
        { header: 'company_name', value: (r) => r.company_name },
        { header: 'event', value: (r) => LEDGER_EVENT_LABELS[r.event_type as LedgerEventType] ?? r.event_type },
        { header: 'status', value: (r) => ledgerStatusLabel(r.status) },
        { header: 'units', value: (r) => Number(r.units), format: 'integer' },
        { header: 'amount_aud', value: (r) => (r.amount_cents === null ? null : Number(r.amount_cents)), format: 'aud' },
        { header: 'currency', value: () => 'AUD' },
        { header: 'job_number', value: (r) => r.job_number },
        { header: 'invoice_number', value: (r) => r.invoice_number },
        { header: 'quote_reference', value: (r) => r.quote_number },
        { header: 'plan_version', value: (r) => (r.plan_name && r.plan_version_no ? `${r.plan_name} v${r.plan_version_no}` : null) },
        { header: 'rate_cents', value: (r) => (r.rate_cents === null ? null : Number(r.rate_cents)), format: 'integer' },
        { header: 'provider_payment_id', value: (r) => r.provider_payment_id },
      ],
    });
  }

  /** S14 Company filter and S25 picker: code + trading name (all statuses unless activeOnly). */
  async companyOptions(q: string | undefined, activeOnly: boolean): Promise<LedgerCompanyOption[]> {
    return this.db.tx(async (tx) => {
      const search = q?.trim();
      const pattern = search ? likePattern(search) : null;
      const rows = rowsOf<{ id: string; code: string; trading_name: string; status: string }>(
        await tx.execute(sql`select c.id, c.code, c.trading_name, c.status from companies c
          where (${pattern}::text is null or c.trading_name ilike ${pattern} or c.legal_name ilike ${pattern} or c.code ilike ${pattern})
            and (${activeOnly} = false or c.status <> 'archived')
          order by c.trading_name limit 20`),
      );
      return rows.map((r) => ({ id: r.id, code: r.code, tradingName: r.trading_name, status: r.status }));
    });
  }

  async companyCredits(companyId: string): Promise<CompanyCredits> {
    return this.db.tx(async (tx) => {
      const company = await this.companyRef(tx, companyId);
      const [balance] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId)).limit(1);
      const [est] = rowsOf<{ n: number }>(
        await tx.execute(sql`select coalesce(sum(total_stcs), 0)::bigint as n from stc_estimates where company_id = ${companyId} and kind = 'job' and status = 'current'`),
      );
      const pending = rowsOf<{ id: string; reference: string; units: number }>(
        await tx.execute(sql`select id, reference, units from credit_adjustments where company_id = ${companyId} and status = 'pending' order by requested_at`),
      );
      return {
        company,
        availableUnits: balance?.availableUnits ?? 0,
        reservedUnits: balance?.reservedUnits ?? 0,
        usedUnits: balance?.usedUnits ?? 0,
        estimatedUnits: Number(est.n),
        pendingAdjustments: pending.map((p) => ({ id: p.id, reference: p.reference, units: Number(p.units) })),
      };
    });
  }

  /** Company credit statement (tenant scope; RLS keeps it to the session company). */
  async statement(query: { page?: number; pageSize?: number; from?: string; to?: string }): Promise<CreditStatement> {
    const companyId = RequestContext.requireCompanyId();
    return this.db.tx(async (tx) => {
      const where = this.statementWhere(companyId, query);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(creditLedgerEntries).where(where);
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select({ e: creditLedgerEntries, jobNumber: jobs.jobNumber })
        .from(creditLedgerEntries)
        .leftJoin(jobs, eq(jobs.id, creditLedgerEntries.jobId))
        .where(where)
        .orderBy(desc(creditLedgerEntries.seq))
        .limit(limit)
        .offset(offset);
      const [balance] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId)).limit(1);
      return {
        ...paged(rows.map(({ e, jobNumber }) => statementItem(e, jobNumber)), Number(total), query),
        balance: { availableUnits: balance?.availableUnits ?? 0, reservedUnits: balance?.reservedUnits ?? 0, usedUnits: balance?.usedUnits ?? 0 },
        totals: await this.periodTotals(tx, companyId, query),
      };
    });
  }

  async exportStatement(res: Response, query: { from?: string; to?: string }): Promise<void> {
    const companyId = RequestContext.requireCompanyId();
    const tz = RequestContext.actor()?.companyTimezone;
    const rows = await this.db.tx((tx) =>
      tx
        .select({ e: creditLedgerEntries, jobNumber: jobs.jobNumber })
        .from(creditLedgerEntries)
        .leftJoin(jobs, eq(jobs.id, creditLedgerEntries.jobId))
        .where(this.statementWhere(companyId, query))
        .orderBy(desc(creditLedgerEntries.seq))
        .limit(50_001),
    );
    await exportCsv(res, this.audit, {
      entity: 'credit_statement',
      entityType: 'credit_ledger',
      filename: 'solara-credit-statement',
      timeZone: tz,
      companyId,
      filters: query,
      rows: rows.map(({ e, jobNumber }) => statementItem(e, jobNumber)),
      columns: [
        { header: 'reference', value: (r) => r.reference },
        { header: 'occurred_at', value: (r) => new Date(r.occurredAt), format: 'datetime' },
        { header: 'entry', value: (r) => r.label },
        { header: 'description', value: (r) => r.description },
        { header: 'job_number', value: (r) => r.jobNumber },
        { header: 'units', value: (r) => r.units, format: 'integer' },
        { header: 'available_change', value: (r) => r.availableDelta, format: 'integer' },
        { header: 'reserved_change', value: (r) => r.reservedDelta, format: 'integer' },
        { header: 'available_after', value: (r) => r.availableAfter, format: 'integer' },
        { header: 'reserved_after', value: (r) => r.reservedAfter, format: 'integer' },
        { header: 'amount_aud', value: (r) => r.amountCents, format: 'aud' },
      ],
    });
  }

  // ------------------------------------------------------------------ helpers

  /** C21 month grid: units per entry type in the range, with opening and closing availability. */
  private async periodTotals(tx: Tx, companyId: string, query: { from?: string; to?: string }): Promise<CreditStatement['totals']> {
    const tz = RequestContext.actor()?.companyTimezone ?? DEFAULT_TIMEZONE;
    const opening = query.from
      ? rowsOf<{ n: number }>(
          await tx.execute(sql`select coalesce(sum(available_delta), 0)::int as n from credit_ledger_entries
            where company_id = ${companyId} and created_at < ((${query.from}::date)::timestamp at time zone ${tz})`),
        )[0]
      : undefined;
    const [t] = rowsOf<Record<string, number>>(
      await tx.execute(sql`select
          coalesce(sum(units) filter (where entry_type = 'purchase'), 0)::int as purchases,
          coalesce(sum(units) filter (where entry_type in ('grant', 'allowance', 'opening')), 0)::int as grants,
          coalesce(sum(units) filter (where entry_type = 'hold'), 0)::int as holds,
          coalesce(sum(units) filter (where entry_type = 'release'), 0)::int as releases,
          coalesce(sum(units) filter (where entry_type = 'usage'), 0)::int as used,
          coalesce(sum(units) filter (where entry_type = 'reversal'), 0)::int as reversals,
          coalesce(sum(available_delta) filter (where entry_type = 'adjustment'), 0)::int as adjustments,
          coalesce(-sum(available_delta) filter (where entry_type = 'expiry'), 0)::int as expired,
          coalesce(sum(available_delta), 0)::int as moved
        from credit_ledger_entries where ${this.statementWhere(companyId, query)}`),
    );
    const openingAvailable = Number(opening?.n ?? 0);
    return {
      openingAvailable,
      purchases: Number(t?.purchases ?? 0),
      grants: Number(t?.grants ?? 0),
      holds: Number(t?.holds ?? 0),
      releases: Number(t?.releases ?? 0),
      usedUnits: Number(t?.used ?? 0),
      reversals: Number(t?.reversals ?? 0),
      adjustments: Number(t?.adjustments ?? 0),
      expired: Number(t?.expired ?? 0),
      closingAvailable: openingAvailable + Number(t?.moved ?? 0),
    };
  }

  private statementWhere(companyId: string, query: { from?: string; to?: string }): SQL {
    const tz = RequestContext.actor()?.companyTimezone ?? DEFAULT_TIMEZONE;
    const conditions: SQL[] = [eq(creditLedgerEntries.companyId, companyId)];
    if (query.from) conditions.push(sql`${creditLedgerEntries.createdAt} >= ((${query.from}::date)::timestamp at time zone ${tz})`);
    if (query.to) conditions.push(sql`${creditLedgerEntries.createdAt} < (((${query.to}::date) + 1)::timestamp at time zone ${tz})`);
    return and(...conditions)!;
  }

  private async companyRef(tx: Tx, companyId: string): Promise<LedgerCompanyRef> {
    const [c] = await tx
      .select({ id: companies.id, code: companies.code, tradingName: companies.tradingName, status: companies.status })
      .from(companies)
      .where(eq(companies.id, companyId))
      .limit(1);
    if (!c) throw new NotFoundError('Company', "We can't find this company.");
    return c;
  }

  /** CTE "f": the S14 read model, joined and filtered (period in the platform time zone). */
  private filteredEntries(period: Period, tz: string, filters: LedgerFilters): SQL {
    const [lo, hi] = bounds(period, tz);
    const cid = filters.companyId ?? null;
    const eventType = filters.eventType ?? null;
    const q = filters.q?.trim();
    const pattern = q && q.length >= 1 ? likePattern(q) : null;
    return sql`with u as (
        select 'payment'::text as row_type, p.id, p.reference, coalesce(p.confirmed_at, p.created_at) as occurred_at, p.company_id,
          case when p.purpose = 'credit_purchase' then 'credit_purchase'
               when p.status in ('succeeded', 'refunded', 'partially_refunded') then 'export_paid'
               else 'checkout' end as event_type,
          p.units, p.amount_cents::bigint as amount_cents,
          case when p.status in ('succeeded', 'partially_refunded') then 'paid' when p.status = 'refunded' then 'refunded'
               when p.status in ('failed', 'cancelled', 'expired') then p.status else 'pending' end as status,
          'payment'::text as target_type, p.id as target_id, p.job_id, p.quote_id, p.plan_version_id, p.provider_payment_id, p.id as payment_id
        from payments p
        union all
        select 'refund', r.id, coalesce(r.transaction_reference, r.reference),
          coalesce(r.confirmed_at, r.failed_at, r.processing_started_at, r.decided_at, r.created_at), r.company_id,
          'reversal', -r.units_concerned, -r.amount_cents::bigint,
          case when r.status = 'succeeded' then 'refunded' when r.status = 'failed' then 'failed' else 'pending' end,
          'payment', r.payment_id, rp.job_id, rp.quote_id, rp.plan_version_id, r.provider_refund_id, r.payment_id
        from refunds r join payments rp on rp.id = r.payment_id
        where r.status in ('approved', 'processing', 'succeeded', 'failed')
        union all
        select 'reservation', cr.id, cr.reference, cr.created_at, cr.company_id, 'reservation', cr.units, null::bigint,
          case when cr.status = 'consumed' then 'used' when cr.status = 'released' then 'released' else 'reserved' end,
          case when cr.payment_id is null then null else 'payment' end, cr.payment_id, be.job_id, cr.quote_id, be.plan_version_id, null, cr.payment_id
        from credit_reservations cr join billing_events be on be.id = cr.billing_event_id
        union all
        select 'adjustment', ca.id, ca.reference, ca.requested_at, ca.company_id, 'credit_adjustment', ca.units, null::bigint,
          case when ca.status = 'pending' then 'awaiting_approval' else ca.status end,
          'adjustment', ca.id, ca.related_job_id, null::uuid, null::uuid, null, ca.related_payment_id
        from credit_adjustments ca
        union all
        select 'ledger_entry', le.id, le.reference, le.created_at, le.company_id,
          case le.entry_type when 'opening' then 'opening_balance' when 'grant' then 'credit_grant'
            when 'allowance' then 'plan_allowance' else 'credit_expiry' end,
          le.units, le.amount_cents::bigint, case when le.entry_type = 'expiry' then 'expired' else 'posted' end,
          null, null::uuid, le.job_id, null::uuid, le.plan_version_id, null, le.payment_id
        from credit_ledger_entries le
        where le.entry_type in ('opening', 'grant', 'allowance', 'expiry') and le.adjustment_id is null
      ),
      f as (
        select u.row_type, u.id, u.reference, u.occurred_at, u.company_id, c.code as company_code, c.trading_name as company_name,
          c.status as company_status, u.event_type, u.units, u.amount_cents, u.status, u.target_type, u.target_id,
          j.job_number, inv.number as invoice_number, q.number as quote_number, pl.name as plan_name, pv.version_no as plan_version_no,
          q.pv_rate_cents as rate_cents, u.provider_payment_id
        from u
        join companies c on c.id = u.company_id
        left join jobs j on j.id = u.job_id
        left join fee_quotes q on q.id = u.quote_id
        left join plan_versions pv on pv.id = u.plan_version_id
        left join plans pl on pl.id = pv.plan_id
        left join lateral (select i.number from invoices i where u.payment_id is not null and i.payment_id = u.payment_id and i.refund_id is null
          order by i.number limit 1) inv on true
        where u.occurred_at >= ${lo} and u.occurred_at < ${hi}
          and (${cid}::uuid is null or u.company_id = ${cid}::uuid)
          and (${eventType}::text is null or u.event_type = ${eventType}::text)
          and (${pattern}::text is null
            or u.reference ilike ${pattern} or c.trading_name ilike ${pattern} or c.legal_name ilike ${pattern} or c.code ilike ${pattern}
            or j.job_number ilike ${pattern} or inv.number ilike ${pattern} or q.number ilike ${pattern} or u.provider_payment_id ilike ${pattern})
      )`;
  }
}

/** [start, end) instants of an inclusive local-date period. */
function bounds(period: Period, tz: string): [SQL, SQL] {
  return [sql`((${period.from}::date)::timestamp at time zone ${tz})`, sql`(((${period.to}::date) + 1)::timestamp at time zone ${tz})`];
}

function toItem(r: EntryRow): LedgerEntryItem {
  return {
    rowType: r.row_type,
    id: r.id,
    reference: r.reference,
    occurredAt: new Date(r.occurred_at).toISOString(),
    company: { id: r.company_id, code: r.company_code, tradingName: r.company_name, status: r.company_status },
    eventType: r.event_type,
    eventLabel: LEDGER_EVENT_LABELS[r.event_type as LedgerEventType] ?? r.event_type,
    units: Number(r.units),
    amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
    status: r.status,
    statusLabel: ledgerStatusLabel(r.status),
    target: r.target_type && r.target_id ? { type: r.target_type as 'payment' | 'adjustment', id: r.target_id } : null,
    jobNumber: r.job_number,
  };
}

function statementItem(e: typeof creditLedgerEntries.$inferSelect, jobNumber: string | null): CreditStatementItem {
  return {
    id: e.id,
    reference: e.reference,
    occurredAt: e.createdAt.toISOString(),
    entryType: e.entryType,
    label: entryTypeLabel(e.entryType),
    description: e.description,
    units: e.units,
    availableDelta: e.availableDelta,
    reservedDelta: e.reservedDelta,
    usedDelta: e.usedDelta,
    availableAfter: e.availableAfter,
    reservedAfter: e.reservedAfter,
    amountCents: e.amountCents,
    jobNumber,
  };
}
