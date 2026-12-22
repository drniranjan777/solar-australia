import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { exportCsv } from '../../common/http/csv';
import { paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companySettings } from '../platform-companies/company-status';
import { platformTimezone, platformToday, readSetting } from '../plans/plan-settings';
import type { CompanyReportQueryDto, PlatformReportFiltersDto, ReportExportQueryDto, ReportFiltersDto } from './dto/platform-reports.dto';
import type {
  CompaniesByPlan,
  CompanyActivityRow,
  CompanyReportPage,
  DashboardSummary,
  JobsByStatus,
  PaidUnitsPoint,
  PaidUnitsSeries,
  RateVersionList,
  RateVersionRow,
  ReportSummary,
} from './dto/platform-reports.response';
import { intervalFor, resolveReportPeriod, type Interval, type ReportPeriod } from './report-period';

/** S02 accepts 24 months; S19 three years (super-admin-1 §S02, super-admin-2 §S19). */
export const DASHBOARD_MAX_MONTHS = 24;
export const REPORTS_MAX_MONTHS = 36;

type Basis = 'transaction' | 'installation';

interface Scope {
  period: ReportPeriod;
  tz: string;
  lo: SQL;
  hi: SQL;
  planId: string | null;
  jobType: string | null;
  companyId: string | null;
  basis: Basis;
}

/** Job states shown on S02 "Jobs by status" (counts only, no job list; BRD p4). */
const JOB_STATE_TILES: Array<{ state: string; label: string; statuses: string[] }> = [
  { state: 'assigned', label: 'Assigned', statuses: ['assigned'] },
  { state: 'in_progress', label: 'In progress', statuses: ['in_progress'] },
  { state: 'in_review', label: 'In review', statuses: ['field_submitted', 'in_review'] },
  { state: 'rework', label: 'Rework', statuses: ['correction'] },
  { state: 'approved', label: 'Approved', statuses: ['approved'] },
  { state: 'exported', label: 'Exported', statuses: ['exported'] },
];

const CAPTURED = sql`('succeeded', 'refunded', 'partially_refunded')`;
const EVENT_CLOSED = sql`('paid', 'covered', 'refunded', 'partially_refunded', 'cancelled', 'superseded')`;

interface CompanyRow {
  id: string;
  code: string;
  trading_name: string;
  state: string | null;
  ends_on: string | Date | null;
  display_status: string;
  plan_name: string | null;
  paid_units: number | string;
  captured: number | string;
  refunded: number | string;
  estimated: number | string;
  last_activity: Date | string | null;
  total?: number | string;
}

/**
 * Read models of S02 (platform overview) and S19 (platform reports). Figures follow BRD p5 "What the
 * reports count": paid units are billing events settled in range (gross); money is captured less
 * refunds, each by its own transaction date (cash basis), pending and failed attempts excluded;
 * certificate estimates are a separate series and never added to paid totals. The optional operational
 * basis dates units by job installation date while money stays on the cash basis.
 */
@Injectable()
export class PlatformReportsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ S02

  async dashboardSummary(f: ReportFiltersDto): Promise<DashboardSummary> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, DASHBOARD_MAX_MONTHS);
      return this.summaryOf(tx, s);
    });
  }

  async paidUnitsSeries(f: ReportFiltersDto & { interval?: Interval; basis?: Basis }, maxMonths = DASHBOARD_MAX_MONTHS, weekLimitDays = 183): Promise<PaidUnitsSeries> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, maxMonths);
      const interval = intervalFor(s.period, f.interval, weekLimitDays);
      return { range: this.range(s), interval, points: await this.series(tx, s, interval) };
    });
  }

  async companiesByPlan(f: ReportFiltersDto): Promise<CompaniesByPlan> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, DASHBOARD_MAX_MONTHS);
      const rows = rowsOf<{ plan_id: string | null; plan_name: string | null; companies: number }>(
        await tx.execute(sql`select cur.plan_id, p.name as plan_name, count(*)::int as companies
          from companies c
          ${this.currentPlanJoin()}
          left join plans p on p.id = cur.plan_id
          where c.status not in ('archived', 'invited')
            and (${s.planId}::uuid is null or cur.plan_id = ${s.planId}::uuid)
            and (${s.companyId}::uuid is null or c.id = ${s.companyId}::uuid)
          group by cur.plan_id, p.name
          order by companies desc, p.name nulls last`),
      );
      const items = rows.map((r) => ({ planId: r.plan_id, planName: r.plan_name ?? 'No plan', companies: Number(r.companies) }));
      return { total: items.reduce((n, i) => n + i.companies, 0), items };
    });
  }

  async jobsByStatus(f: ReportFiltersDto): Promise<JobsByStatus> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, DASHBOARD_MAX_MONTHS);
      const rows = rowsOf<{ status: string; n: number }>(
        await tx.execute(sql`select j.status, count(*)::int as n
          from jobs j
          join companies c on c.id = j.company_id
          ${this.currentPlanJoin()}
          where c.status <> 'archived'
            and j.status in ('assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported')
            and (${s.jobType}::text is null or j.job_type = ${s.jobType}::text)
            and (${s.planId}::uuid is null or cur.plan_id = ${s.planId}::uuid)
            and (${s.companyId}::uuid is null or j.company_id = ${s.companyId}::uuid)
          group by j.status`),
      );
      return {
        items: JOB_STATE_TILES.map((tile) => ({
          state: tile.state,
          label: tile.label,
          count: rows.filter((r) => tile.statuses.includes(r.status)).reduce((n, r) => n + Number(r.n), 0),
        })),
      };
    });
  }

  /** Companies with the most recent billable activity in range (S02 "Company activity"). */
  async companyActivity(f: ReportFiltersDto & { limit?: number }): Promise<CompanyActivityRow[]> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, DASHBOARD_MAX_MONTHS);
      const today = await platformToday(tx);
      const settings = await companySettings(tx);
      const rows = rowsOf<CompanyRow>(
        await tx.execute(sql`select * from (${this.companyRowsSql(s, today, settings.expiringStatusDays)}) x
          where x.last_activity is not null
          order by x.last_activity desc, x.code desc
          limit ${f.limit ?? 5}`),
      );
      return rows.map(toCompanyRow);
    });
  }

  // ------------------------------------------------------------------ S19

  async reportSummary(f: PlatformReportFiltersDto): Promise<ReportSummary> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, REPORTS_MAX_MONTHS);
      const base = await this.summaryOf(tx, s);
      const [open] = rowsOf<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from reconciliation_items
          where status = 'open' and (${s.companyId}::uuid is null or company_id = ${s.companyId}::uuid)`),
      );
      const policy = String((await readSetting<string>(tx, 'billing.taxPolicy')) ?? 'to_be_confirmed');
      let taxCents: number | null = null;
      if (policy !== 'to_be_confirmed') {
        const [tax] = rowsOf<{ cents: number | string }>(
          await tx.execute(sql`select coalesce(sum(coalesce(q.tax_cents, cp.tax_cents, 0)), 0)::bigint as cents
            from payments p
            left join fee_quotes q on q.id = p.quote_id
            left join credit_purchases cp on cp.id = p.credit_purchase_id
            ${this.paymentFilterJoins()}
            where p.status in ${CAPTURED} and p.confirmed_at >= ${s.lo} and p.confirmed_at < ${s.hi} and ${this.paymentFilters(s)}`),
        );
        taxCents = Number(tax.cents);
      }
      return { ...base, basis: s.basis, openDiscrepancies: Number(open.n), taxCents, taxPolicy: policy };
    });
  }

  async companyReport(q: CompanyReportQueryDto): Promise<CompanyReportPage> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, q, REPORTS_MAX_MONTHS);
      const today = await platformToday(tx);
      const settings = await companySettings(tx);
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 10;
      const rows = rowsOf<CompanyRow>(
        await tx.execute(sql`select x.*, count(*) over () as total from (${this.companyRowsSql(s, today, settings.expiringStatusDays)}) x
          order by ${companyOrder(q.sort)}, x.id
          limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      const total = rows.length ? Number(rows[0].total) : 0;
      return paged(rows.map(toCompanyRow), total, { page, pageSize });
    });
  }

  async rateVersions(f: PlatformReportFiltersDto): Promise<RateVersionList> {
    return this.db.tx(async (tx) => {
      const s = await this.scope(tx, f, REPORTS_MAX_MONTHS);
      return { range: this.range(s), items: await this.rateVersionRows(tx, s) };
    });
  }

  /** S19 "Export CSV" menu (audited as reports.exported). */
  async export(res: Response, q: ReportExportQueryDto): Promise<void> {
    const data = await this.db.tx(async (tx) => {
      const s = await this.scope(tx, q, REPORTS_MAX_MONTHS);
      const today = await platformToday(tx);
      const settings = await companySettings(tx);
      switch (q.section) {
        case 'companies':
          return {
            s,
            rows: rowsOf<CompanyRow>(
              await tx.execute(sql`select * from (${this.companyRowsSql(s, today, settings.expiringStatusDays)}) x order by x.code desc limit 50001`),
            ).map(toCompanyRow) as unknown[],
          };
        case 'daily':
          return { s, rows: (await this.series(tx, s, 'day')) as unknown[] };
        case 'rate-versions':
          return { s, rows: (await this.rateVersionRows(tx, s)) as unknown[] };
        default:
          return { s, rows: (await this.reconciliationDaily(tx, s)) as unknown[] };
      }
    });
    const { s } = data;
    const common = {
      audit: this.audit,
      filename: `solara-report-${q.section}_${s.period.from}_${s.period.to}`,
      timeZone: s.tz,
      companyId: null,
      filters: { section: q.section, from: s.period.from, to: s.period.to, planId: s.planId, jobType: s.jobType, companyId: s.companyId, basis: s.basis },
    };
    const run = <T>(rows: T[], columns: Array<{ header: string; value: (row: T) => unknown; format?: 'aud' | 'integer' | 'date' | 'text' }>) =>
      exportCsv<T>(res, common.audit, { entity: 'reports', entityType: 'platform_report', filename: common.filename, timeZone: common.timeZone, companyId: null, filters: common.filters, rows, columns });
    switch (q.section) {
      case 'companies':
        await run(data.rows as CompanyActivityRow[], [
          { header: 'company_code', value: (r) => r.code },
          { header: 'company', value: (r) => r.tradingName },
          { header: 'state', value: (r) => r.state },
          { header: 'plan', value: (r) => r.planName },
          { header: 'valid_until', value: (r) => r.validUntil, format: 'date' },
          { header: 'paid_stcs', value: (r) => r.paidStcs, format: 'integer' },
          { header: 'estimated_stcs_not_billed', value: (r) => r.estimatedStcs, format: 'integer' },
          { header: 'service_fees_aud', value: (r) => r.serviceFeesCents, format: 'aud' },
          { header: 'status', value: (r) => r.displayStatus },
        ]);
        return;
      case 'daily':
        await run(data.rows as PaidUnitsPoint[], [
          { header: 'date', value: (r) => r.date, format: 'date' },
          { header: 'paid_stcs', value: (r) => r.paidUnits, format: 'integer' },
          { header: 'pv_stcs', value: (r) => r.pvUnits, format: 'integer' },
          { header: 'battery_stcs', value: (r) => r.batteryUnits, format: 'integer' },
          { header: 'estimated_stcs_not_billed', value: (r) => r.estimatedUnits, format: 'integer' },
        ]);
        return;
      case 'rate-versions':
        await run(data.rows as RateVersionRow[], [
          { header: 'rate_version', value: (r) => r.label },
          { header: 'pv_rate_aud', value: (r) => r.pvRateCents, format: 'aud' },
          { header: 'battery_rate_aud', value: (r) => r.batteryRateCents, format: 'aud' },
          { header: 'paid_stcs', value: (r) => r.paidUnits, format: 'integer' },
          { header: 'captured_aud', value: (r) => r.capturedCents, format: 'aud' },
          { header: 'refunds_aud', value: (r) => -r.refundsCents, format: 'aud' },
          { header: 'net_receipts_aud', value: (r) => r.netCents, format: 'aud' },
        ]);
        return;
      default:
        await run(data.rows as ReconciliationDay[], [
          { header: 'date', value: (r) => r.date, format: 'date' },
          { header: 'captured_aud', value: (r) => r.capturedCents, format: 'aud' },
          { header: 'payments', value: (r) => r.payments, format: 'integer' },
          { header: 'refunds_aud', value: (r) => -r.refundsCents, format: 'aud' },
          { header: 'refund_count', value: (r) => r.refunds, format: 'integer' },
          { header: 'net_receipts_aud', value: (r) => r.capturedCents - r.refundsCents, format: 'aud' },
          { header: 'failed_checkouts', value: (r) => r.failed, format: 'integer' },
          { header: 'reconciliation_status', value: (r) => r.runStatus ?? 'not_run' },
          { header: 'differences', value: (r) => r.differences, format: 'integer' },
        ]);
    }
  }

  // ------------------------------------------------------------------ building blocks

  private async scope(tx: Tx, f: ReportFiltersDto & { basis?: Basis }, maxMonths: number): Promise<Scope> {
    const tz = await platformTimezone(tx);
    const period = resolveReportPeriod(f.from, f.to, await platformToday(tx), maxMonths);
    return {
      period,
      tz,
      lo: sql`((${period.from}::date)::timestamp at time zone ${tz})`,
      hi: sql`(((${period.to}::date) + 1)::timestamp at time zone ${tz})`,
      planId: f.planId ?? null,
      jobType: f.jobType ?? null,
      companyId: f.companyId ?? null,
      basis: f.basis ?? 'transaction',
    };
  }

  private range(s: Scope) {
    return { from: s.period.from, to: s.period.to, timeZone: s.tz };
  }

  /** `cur.plan_id`: the company's current subscription plan (as S03). Requires alias `c` for companies. */
  private currentPlanJoin(): SQL {
    return sql`left join lateral (
        select cs.plan_id from company_subscriptions cs
        where cs.company_id = c.id and cs.status in ('active', 'scheduled', 'expired')
        order by (cs.status = 'active') desc, cs.ends_on desc limit 1
      ) cur on true`;
  }

  /** Billing events settled in range (alias be, with pv = plan version, j = job). */
  private paidEventsWhere(s: Scope): SQL {
    const dated =
      s.basis === 'installation'
        ? sql`j.installation_date between ${s.period.from}::date and ${s.period.to}::date`
        : sql`be.paid_at >= ${s.lo} and be.paid_at < ${s.hi}`;
    return sql`be.paid_at is not null and be.paid_units > 0 and ${dated}
      and (${s.planId}::uuid is null or pv.plan_id = ${s.planId}::uuid)
      and (${s.jobType}::text is null or be.job_type = ${s.jobType}::text)
      and (${s.companyId}::uuid is null or be.company_id = ${s.companyId}::uuid)`;
  }

  private paidEventsFrom(): SQL {
    return sql`from billing_events be
      left join plan_versions pv on pv.id = be.plan_version_id
      left join jobs j on j.id = be.job_id`;
  }

  private paymentFilterJoins(): SQL {
    return sql`left join plan_versions ppv on ppv.id = p.plan_version_id
      left join billing_events pbe on pbe.id = p.billing_event_id`;
  }

  /** Plan, job type and company filters on payments (alias p with paymentFilterJoins). */
  private paymentFilters(s: Scope): SQL {
    return sql`(${s.planId}::uuid is null or ppv.plan_id = ${s.planId}::uuid)
      and (${s.jobType}::text is null or pbe.job_type = ${s.jobType}::text)
      and (${s.companyId}::uuid is null or p.company_id = ${s.companyId}::uuid)`;
  }

  /** Current job estimates of jobs not yet billed (alias e, j, c). */
  private estimatesWhere(s: Scope): SQL {
    return sql`e.kind = 'job' and e.status = 'current' and e.total_stcs is not null
      and e.calculated_at >= ${s.lo} and e.calculated_at < ${s.hi}
      and not exists (select 1 from billing_events pb where pb.job_id = e.job_id and pb.paid_at is not null)
      and (${s.jobType}::text is null or j.job_type = ${s.jobType}::text)
      and (${s.companyId}::uuid is null or e.company_id = ${s.companyId}::uuid)
      and (${s.planId}::uuid is null or cur.plan_id = ${s.planId}::uuid)`;
  }

  private async summaryOf(tx: Tx, s: Scope): Promise<DashboardSummary> {
    const [companiesRow] = rowsOf<{ active: number; regions: number }>(
      await tx.execute(sql`select count(*)::int as active, count(distinct c.state)::int as regions
        from companies c
        ${this.currentPlanJoin()}
        where c.status = 'active'
          and (c.ends_on is null or c.ends_on >= ${s.period.to}::date)
          and (${s.planId}::uuid is null or cur.plan_id = ${s.planId}::uuid)
          and (${s.companyId}::uuid is null or c.id = ${s.companyId}::uuid)`),
    );
    const [units] = rowsOf<{ paid: number | string; pv: number | string }>(
      await tx.execute(sql`select coalesce(sum(be.paid_units), 0)::bigint as paid, coalesce(sum(least(be.pv_units, be.paid_units)), 0)::bigint as pv
        ${this.paidEventsFrom()} where ${this.paidEventsWhere(s)}`),
    );
    const [estimated] = rowsOf<{ n: number | string }>(
      await tx.execute(sql`select coalesce(sum(e.total_stcs), 0)::bigint as n
        from stc_estimates e join jobs j on j.id = e.job_id join companies c on c.id = e.company_id
        ${this.currentPlanJoin()}
        where ${this.estimatesWhere(s)}`),
    );
    const [money] = rowsOf<{ captured: number | string; refunds: number | string }>(
      await tx.execute(sql`select
          (select coalesce(sum(p.amount_cents), 0)::bigint from payments p ${this.paymentFilterJoins()}
            where p.status in ${CAPTURED} and p.confirmed_at >= ${s.lo} and p.confirmed_at < ${s.hi} and ${this.paymentFilters(s)}) as captured,
          (select coalesce(sum(r.amount_cents), 0)::bigint from refunds r join payments p on p.id = r.payment_id ${this.paymentFilterJoins()}
            where r.status = 'succeeded' and r.confirmed_at >= ${s.lo} and r.confirmed_at < ${s.hi} and ${this.paymentFilters(s)}) as refunds`),
    );
    const [failed] = rowsOf<{ failed: number; investigate: number }>(
      await tx.execute(sql`select count(*)::int as failed,
          count(*) filter (where exists (select 1 from reconciliation_items ri where ri.payment_id = p.id and ri.status = 'open')
            or (pbe.id is not null and pbe.status not in ${EVENT_CLOSED})
            or (cp.id is not null and cp.status not in ('paid', 'cancelled')))::int as investigate
        from payments p ${this.paymentFilterJoins()}
        left join credit_purchases cp on cp.id = p.credit_purchase_id
        where p.status = 'failed' and coalesce(p.failed_at, p.updated_at) >= ${s.lo} and coalesce(p.failed_at, p.updated_at) < ${s.hi}
          and ${this.paymentFilters(s)}`),
    );
    const paid = Number(units.paid);
    const pv = Number(units.pv);
    const captured = Number(money.captured);
    const refunds = Number(money.refunds);
    return {
      range: this.range(s),
      activeCompanies: Number(companiesRow.active),
      regions: Number(companiesRow.regions),
      paidStcs: paid,
      pvStcs: pv,
      batteryStcs: paid - pv,
      estimatedStcs: Number(estimated.n),
      capturedCents: captured,
      refundsCents: refunds,
      netReceiptsCents: captured - refunds,
      failedPayments: Number(failed.failed),
      needInvestigation: Number(failed.investigate),
    };
  }

  private async series(tx: Tx, s: Scope, interval: Interval): Promise<PaidUnitsPoint[]> {
    const step = sql.raw(`'1 ${interval}'::interval`);
    const unit = sql.raw(`'${interval}'`);
    const paidDate = s.basis === 'installation' ? sql`j.installation_date` : sql`(be.paid_at at time zone ${s.tz})::date`;
    const rows = rowsOf<{ bucket: string | Date; paid: number | string; pv: number | string; estimated: number | string }>(
      await tx.execute(sql`with buckets as (
          select generate_series(date_trunc(${unit}, ${s.period.from}::date::timestamp), ${s.period.to}::date::timestamp, ${step})::date as bucket
        ),
        paid as (
          select date_trunc(${unit}, ${paidDate}::timestamp)::date as bucket, sum(be.paid_units)::bigint as paid, sum(least(be.pv_units, be.paid_units))::bigint as pv
          ${this.paidEventsFrom()} where ${this.paidEventsWhere(s)} group by 1
        ),
        est as (
          select date_trunc(${unit}, (e.calculated_at at time zone ${s.tz})::date::timestamp)::date as bucket, sum(e.total_stcs)::bigint as estimated
          from stc_estimates e join jobs j on j.id = e.job_id join companies c on c.id = e.company_id
          ${this.currentPlanJoin()}
          where ${this.estimatesWhere(s)} group by 1
        )
        select to_char(b.bucket, 'YYYY-MM-DD') as bucket, coalesce(p.paid, 0) as paid, coalesce(p.pv, 0) as pv, coalesce(e.estimated, 0) as estimated
        from buckets b left join paid p on p.bucket = b.bucket left join est e on e.bucket = b.bucket
        order by b.bucket`),
    );
    return rows.map((r) => {
      const paid = Number(r.paid);
      const pv = Number(r.pv);
      return { date: String(r.bucket).slice(0, 10), paidUnits: paid, pvUnits: pv, batteryUnits: paid - pv, estimatedUnits: Number(r.estimated) };
    });
  }

  /** One row per company (alias x): plan, validity, display status, paid units, fees and estimates in range. */
  private companyRowsSql(s: Scope, today: string, expiringDays: number): SQL {
    const paidDate = s.basis === 'installation' ? sql`j.installation_date between ${s.period.from}::date and ${s.period.to}::date` : sql`be.paid_at >= ${s.lo} and be.paid_at < ${s.hi}`;
    return sql`select c.id, c.code, c.trading_name, c.state, c.ends_on,
        case
          when c.status = 'archived' then 'archived'
          when c.status = 'suspended' then 'suspended'
          when c.status = 'expired' or (c.ends_on is not null and c.ends_on < ${today}::date) then 'expired'
          when c.status = 'invited' then 'invited'
          when c.ends_on is not null and c.ends_on - ${today}::date <= ${expiringDays}::int then 'expiring'
          else 'active' end as display_status,
        pl.name as plan_name,
        coalesce(u.paid_units, 0) as paid_units, coalesce(m.captured, 0) as captured, coalesce(rf.refunded, 0) as refunded,
        coalesce(es.estimated, 0) as estimated,
        greatest(u.last_paid, m.last_captured, rf.last_refund) as last_activity
      from companies c
      ${this.currentPlanJoin()}
      left join plans pl on pl.id = cur.plan_id
      left join lateral (
        select sum(be.paid_units)::bigint as paid_units, max(be.paid_at) as last_paid
        from billing_events be left join plan_versions pv on pv.id = be.plan_version_id left join jobs j on j.id = be.job_id
        where be.company_id = c.id and be.paid_at is not null and be.paid_units > 0 and ${paidDate}
          and (${s.planId}::uuid is null or pv.plan_id = ${s.planId}::uuid)
          and (${s.jobType}::text is null or be.job_type = ${s.jobType}::text)
      ) u on true
      left join lateral (
        select sum(p.amount_cents)::bigint as captured, max(p.confirmed_at) as last_captured
        from payments p ${this.paymentFilterJoins()}
        where p.company_id = c.id and p.status in ${CAPTURED} and p.amount_cents > 0 and p.confirmed_at >= ${s.lo} and p.confirmed_at < ${s.hi}
          and (${s.planId}::uuid is null or ppv.plan_id = ${s.planId}::uuid)
          and (${s.jobType}::text is null or pbe.job_type = ${s.jobType}::text)
      ) m on true
      left join lateral (
        select sum(r.amount_cents)::bigint as refunded, max(r.confirmed_at) as last_refund
        from refunds r join payments p on p.id = r.payment_id ${this.paymentFilterJoins()}
        where r.company_id = c.id and r.status = 'succeeded' and r.confirmed_at >= ${s.lo} and r.confirmed_at < ${s.hi}
          and (${s.planId}::uuid is null or ppv.plan_id = ${s.planId}::uuid)
          and (${s.jobType}::text is null or pbe.job_type = ${s.jobType}::text)
      ) rf on true
      left join lateral (
        select sum(e.total_stcs)::bigint as estimated
        from stc_estimates e join jobs j on j.id = e.job_id
        where e.company_id = c.id and e.kind = 'job' and e.status = 'current' and e.total_stcs is not null
          and not exists (select 1 from billing_events pb where pb.job_id = e.job_id and pb.paid_at is not null)
          and (${s.jobType}::text is null or j.job_type = ${s.jobType}::text)
      ) es on true
      where c.status <> 'archived'
        and (${s.planId}::uuid is null or cur.plan_id = ${s.planId}::uuid or u.paid_units is not null or m.captured is not null)
        and (${s.companyId}::uuid is null or c.id = ${s.companyId}::uuid)`;
  }

  private async rateVersionRows(tx: Tx, s: Scope): Promise<RateVersionRow[]> {
    const rows = rowsOf<{
      plan_version_id: string;
      plan_id: string;
      plan_name: string;
      version_no: number;
      pv_rate_cents: number | null;
      battery_rate_cents: number | null;
      credit_unit_price_cents: number | null;
      paid_units: number | string;
      captured: number | string;
      refunds: number | string;
    }>(
      await tx.execute(sql`with units as (
          select be.plan_version_id as id, sum(be.paid_units)::bigint as paid_units
          ${this.paidEventsFrom()} where ${this.paidEventsWhere(s)} and be.plan_version_id is not null group by 1
        ),
        cap as (
          select p.plan_version_id as id, sum(p.amount_cents)::bigint as captured
          from payments p ${this.paymentFilterJoins()}
          where p.status in ${CAPTURED} and p.confirmed_at >= ${s.lo} and p.confirmed_at < ${s.hi} and p.plan_version_id is not null and ${this.paymentFilters(s)}
          group by 1
        ),
        ref as (
          select p.plan_version_id as id, sum(r.amount_cents)::bigint as refunds
          from refunds r join payments p on p.id = r.payment_id ${this.paymentFilterJoins()}
          where r.status = 'succeeded' and r.confirmed_at >= ${s.lo} and r.confirmed_at < ${s.hi} and p.plan_version_id is not null and ${this.paymentFilters(s)}
          group by 1
        ),
        ids as (select id from units union select id from cap union select id from ref)
        select v.id as plan_version_id, v.plan_id, pl.name as plan_name, v.version_no, v.pv_rate_cents, v.battery_rate_cents, v.credit_unit_price_cents,
          coalesce(units.paid_units, 0) as paid_units, coalesce(cap.captured, 0) as captured, coalesce(ref.refunds, 0) as refunds
        from ids
        join plan_versions v on v.id = ids.id
        join plans pl on pl.id = v.plan_id
        left join units on units.id = ids.id
        left join cap on cap.id = ids.id
        left join ref on ref.id = ids.id
        order by pl.name, v.version_no desc`),
    );
    return rows.map((r) => {
      const captured = Number(r.captured);
      const refunds = Number(r.refunds);
      return {
        planVersionId: r.plan_version_id,
        planId: r.plan_id,
        label: `${r.plan_name} • v${r.version_no}`,
        pvRateCents: r.pv_rate_cents === null ? null : Number(r.pv_rate_cents),
        batteryRateCents: r.battery_rate_cents === null ? null : Number(r.battery_rate_cents),
        creditUnitPriceCents: r.credit_unit_price_cents === null ? null : Number(r.credit_unit_price_cents),
        paidUnits: Number(r.paid_units),
        capturedCents: captured,
        refundsCents: refunds,
        netCents: captured - refunds,
      };
    });
  }

  /** Reconciliation summary export: one row per day with captured, refunded, failed and the daily run. */
  private async reconciliationDaily(tx: Tx, s: Scope): Promise<ReconciliationDay[]> {
    const rows = rowsOf<{ day: string; captured: number | string; payments: number; refunds_cents: number | string; refunds: number; failed: number; run_status: string | null; differences: number | null }>(
      await tx.execute(sql`with days as (select generate_series(${s.period.from}::date, ${s.period.to}::date, '1 day'::interval)::date as day),
        cap as (
          select (p.confirmed_at at time zone ${s.tz})::date as day, sum(p.amount_cents)::bigint as captured, count(*)::int as payments
          from payments p ${this.paymentFilterJoins()}
          where p.status in ${CAPTURED} and p.amount_cents > 0 and p.confirmed_at >= ${s.lo} and p.confirmed_at < ${s.hi} and ${this.paymentFilters(s)} group by 1
        ),
        ref as (
          select (r.confirmed_at at time zone ${s.tz})::date as day, sum(r.amount_cents)::bigint as refunds_cents, count(*)::int as refunds
          from refunds r join payments p on p.id = r.payment_id ${this.paymentFilterJoins()}
          where r.status = 'succeeded' and r.confirmed_at >= ${s.lo} and r.confirmed_at < ${s.hi} and ${this.paymentFilters(s)} group by 1
        ),
        fail as (
          select (coalesce(p.failed_at, p.updated_at) at time zone ${s.tz})::date as day, count(*)::int as failed
          from payments p ${this.paymentFilterJoins()}
          where p.status = 'failed' and coalesce(p.failed_at, p.updated_at) >= ${s.lo} and coalesce(p.failed_at, p.updated_at) < ${s.hi} and ${this.paymentFilters(s)} group by 1
        ),
        runs as (
          select run_date as day,
            case when bool_or(status = 'failed') then 'failed' when bool_or(status = 'differences_found') then 'differences_found'
                 when bool_or(status = 'running') then 'running' else 'matched' end as run_status,
            sum(difference_count)::int as differences
          from reconciliation_runs where run_date between ${s.period.from}::date and ${s.period.to}::date group by 1
        )
        select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(cap.captured, 0) as captured, coalesce(cap.payments, 0) as payments,
          coalesce(ref.refunds_cents, 0) as refunds_cents, coalesce(ref.refunds, 0) as refunds, coalesce(fail.failed, 0) as failed,
          runs.run_status, runs.differences
        from days d left join cap on cap.day = d.day left join ref on ref.day = d.day left join fail on fail.day = d.day left join runs on runs.day = d.day
        order by d.day`),
    );
    return rows.map((r) => ({
      date: r.day,
      capturedCents: Number(r.captured),
      payments: Number(r.payments),
      refundsCents: Number(r.refunds_cents),
      refunds: Number(r.refunds),
      failed: Number(r.failed),
      runStatus: r.run_status,
      differences: Number(r.differences ?? 0),
    }));
  }
}

interface ReconciliationDay {
  date: string;
  capturedCents: number;
  payments: number;
  refundsCents: number;
  refunds: number;
  failed: number;
  runStatus: string | null;
  differences: number;
}

function companyOrder(sort: string | undefined): SQL {
  const [field, dir] = (sort ?? 'code:desc').split(':');
  const column: Record<string, SQL> = {
    code: sql`x.code`,
    tradingName: sql`lower(x.trading_name)`,
    paidUnits: sql`x.paid_units`,
    serviceFees: sql`(x.captured - x.refunded)`,
    validUntil: sql`x.ends_on`,
    status: sql`x.display_status`,
  };
  const expr = column[field] ?? column.code;
  return dir === 'asc' ? sql`${expr} asc nulls last` : sql`${expr} desc nulls last`;
}

function toCompanyRow(r: CompanyRow): CompanyActivityRow {
  const endsOn = r.ends_on === null ? null : r.ends_on instanceof Date ? r.ends_on.toISOString().slice(0, 10) : String(r.ends_on).slice(0, 10);
  return {
    companyId: r.id,
    tradingName: r.trading_name,
    state: r.state,
    code: r.code,
    planName: r.plan_name,
    validUntil: endsOn,
    paidStcs: Number(r.paid_units),
    serviceFeesCents: Number(r.captured) - Number(r.refunded),
    estimatedStcs: Number(r.estimated),
    displayStatus: r.display_status,
    lastActivityAt: r.last_activity ? new Date(r.last_activity).toISOString() : null,
  };
}
