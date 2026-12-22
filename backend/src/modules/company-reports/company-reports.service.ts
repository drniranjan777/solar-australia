/*
 * C27 Operations reports and the UI-12 installation list (company-admin-3).
 *
 * Definitions (BRD p2 pilot measures, p5 installation date):
 * - Jobs are those installed in the range (installation date), drafts and cancelled jobs excluded.
 *   "Jobs created" is the exception: it counts jobs by creation date (company time zone).
 * - Submission: the job reached field hand-off (field_submitted_at or a field_submissions row).
 * - Return: a review decision `return` or `report_mismatch` on the job (corrections, returned documents).
 *   Reasons are grouped with ISSUE_REASON_GROUPS (schema), a decision without a reason counts as "other".
 * - First pass: submitted, approved, and never returned. Rate = first pass ÷ submissions.
 * - Export time: first assignment → first export (job_state_history; lifecycle columns as fallback).
 * - Total STCs: current indicative estimates only; jobs without one are reported as unavailable.
 * - Crew rows group jobs by lead installer (job_team.is_primary).
 * The operations report is company-wide (operations.read is a company-scope permission). The
 * installation list is company-wide with operations.read; a reader holding only reports.download
 * sees the jobs their jobs.read scope allows.
 */
import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { ISSUE_REASON_GROUP_CODES, ISSUE_REASON_GROUPS, type IssueReasonCode, type IssueReasonGroup, type PilotMeasure } from '../../database/schema';
import { seriesOf } from '../dashboard/dashboard.service';
import type { DashboardRange } from '../dashboard/dto/dashboard.response';
import { instantBoundsSql, readPositiveInt, resolveRange, todayIn } from '../dashboard/report-range';
import { JobListService } from '../jobs/job-list.service';
import { PILOT_MEASURE_INFO } from '../platform-reports/pilot-measures.service';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { InstallationsQueryDto, OperationsJobsQueryDto, OperationsQueryDto } from './dto/company-reports.dto';
import type { CrewRow, InstallationPage, OperationsJobPage, InstallationRow, OperationsReport, PilotBaselineView, ReturnReasonCount } from './dto/company-reports.response';

/** Review decisions that return work to the field or the uploader. */
const RETURN_DECISIONS = sql`('return', 'report_mismatch')`;

/** Rows of the installation CSV (UI-12 columns plus the date, estimate state and lead installer). */
export interface InstallationExportRow extends InstallationRow {
  leadInstaller: string | null;
}

/** One line of the operations CSV: KPIs, the daily series, reasons and crew rows in one sheet. */
export interface OperationsExportRow {
  section: string;
  item: string;
  date: string | null;
  value: string | number | null;
  submitted: number | null;
  firstPass: number | null;
  returned: number | null;
  medianDays: number | null;
}

const round1 = (n: number | string | null | undefined): number | null => {
  if (n === null || n === undefined) return null;
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
};

/** Counts per reason group, every group present (zeros included), in the C27 legend order. */
export function groupReasons(rows: Array<{ reason_code: string | null; n: number }>): ReturnReasonCount[] {
  const counts = new Map<IssueReasonGroup, number>(ISSUE_REASON_GROUP_CODES.map((g) => [g, 0]));
  for (const r of rows) {
    const group = (r.reason_code && ISSUE_REASON_GROUPS[r.reason_code as IssueReasonCode]) || 'other';
    counts.set(group, (counts.get(group) ?? 0) + r.n);
  }
  return ISSUE_REASON_GROUP_CODES.map((reason) => ({ reason, count: counts.get(reason) ?? 0 }));
}

/** Largest reason group (legend order breaks ties); null when nothing was returned. */
export function topReason(reasons: ReturnReasonCount[]): { reason: string; count: number } | null {
  let best: { reason: string; count: number } | null = null;
  for (const r of reasons) if (r.count > 0 && (!best || r.count > best.count)) best = r;
  return best;
}

@Injectable()
export class CompanyReportsService {
  constructor(private readonly db: DbService) {}

  private async range(tx: Tx, actor: Actor, q: OperationsQueryDto): Promise<DashboardRange> {
    const { today, timeZone } = todayIn(actor.companyTimezone);
    const maxDays = await readPositiveInt(tx, 'reports.operationsMaxRangeDays');
    const r = resolveRange(q.from, q.to, today, maxDays);
    return { from: r.from, to: r.to, defaulted: r.defaulted, today, timeZone, maxDays };
  }

  /** Jobs of the company installed in the range (alias j). */
  private inRange(companyId: string, range: DashboardRange): SQL {
    return sql`j.company_id = ${companyId} and j.installation_date >= ${range.from} and j.installation_date <= ${range.to} and j.status not in ('draft', 'cancelled')`;
  }

  async operations(actor: Actor, q: OperationsQueryDto): Promise<OperationsReport> {
    const companyId = actor.companyId!;
    return this.db.tx(async (tx) => {
      const range = await this.range(tx, actor, q);
      const where = this.inRange(companyId, range);
      const base = sql`
        with base as (
          select j.id, j.estimate_status, j.estimated_stcs,
            (j.field_submitted_at is not null or exists (select 1 from field_submissions fs where fs.job_id = j.id)) as submitted,
            exists (select 1 from review_decisions d where d.job_id = j.id and d.decision in ${RETURN_DECISIONS}) as returned,
            (j.approved_at is not null) as approved,
            lead.membership_id as lead_id, lead.name as lead_name,
            -- greatest() ignores nulls, so the case keeps jobs that were never exported out of the median.
            case when coalesce(fx.at, j.exported_at) is not null and coalesce(fa.at, j.assigned_at) is not null
              then greatest(0, extract(epoch from (coalesce(fx.at, j.exported_at) - coalesce(fa.at, j.assigned_at))) / 86400.0) end as export_days,
            exists (select 1 from job_tasks t where t.job_id = j.id and t.evidence_type = 'serial_scan' and t.applicability = 'required'
              and t.accepted_quantity < t.required_quantity) as incomplete_serials
          from jobs j
          left join lateral (
            select t.membership_id, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name
            from job_team t join users u on u.id = t.user_id
            where t.job_id = j.id and t.is_primary and t.status <> 'removed'
            limit 1
          ) lead on true
          left join lateral (select min(h.created_at) as at from job_state_history h where h.job_id = j.id and h.to_status = 'assigned') fa on true
          left join lateral (select min(h.created_at) as at from job_state_history h where h.job_id = j.id and h.to_status = 'exported') fx on true
          where ${where}
        )`;
      const k = firstRow<{
        jobs: number;
        submissions: number;
        first_pass: number;
        returned: number;
        exported: number;
        median_days: number | string | null;
        stcs: number | string;
        unavailable: number;
        incomplete: number;
      }>(
        await tx.execute(sql`${base}
          select count(*)::int as jobs,
            count(*) filter (where submitted)::int as submissions,
            count(*) filter (where submitted and approved and not returned)::int as first_pass,
            count(*) filter (where returned)::int as returned,
            count(export_days)::int as exported,
            percentile_cont(0.5) within group (order by export_days) as median_days,
            coalesce(sum(estimated_stcs) filter (where estimate_status = 'current'), 0)::bigint as stcs,
            count(*) filter (where estimate_status <> 'current')::int as unavailable,
            count(*) filter (where submitted and incomplete_serials)::int as incomplete
          from base`),
      );
      const crewRows = rowsOf<{ lead_id: string | null; name: string | null; submitted: number; first_pass: number; returned: number; median_days: number | string | null }>(
        await tx.execute(sql`${base}
          select lead_id, min(lead_name) as name,
            count(*) filter (where submitted)::int as submitted,
            count(*) filter (where submitted and approved and not returned)::int as first_pass,
            count(*) filter (where returned)::int as returned,
            percentile_cont(0.5) within group (order by export_days) as median_days
          from base
          group by lead_id
          order by count(*) filter (where submitted) desc, min(lead_name) nulls last`),
      );
      const reasons = groupReasons(
        rowsOf<{ reason_code: string | null; n: number }>(
          await tx.execute(sql`
            select d.reason_code, count(*)::int as n
            from review_decisions d join jobs j on j.id = d.job_id
            where ${where} and d.company_id = ${companyId} and d.decision in ${RETURN_DECISIONS}
            group by d.reason_code`),
        ),
      );
      const { lo, hi } = instantBoundsSql(range, range.timeZone);
      const created = rowsOf<{ d: string; n: number }>(
        await tx.execute(sql`
          select ((j.created_at at time zone ${range.timeZone})::date)::text as d, count(*)::int as n
          from jobs j
          where j.company_id = ${companyId} and j.created_at >= ${lo} and j.created_at < ${hi}
            and not (j.status = 'cancelled' and j.cancel_reason_code = 'draft_discarded')
          group by 1`),
      );
      const uploads = firstRow<{ retries: number | string; with_retries: number; uploads: number }>(
        await tx.execute(sql`
          select coalesce(sum(greatest(us.client_attempt_count - 1, us.retry_count, 0)), 0)::bigint as retries,
            count(*) filter (where greatest(us.client_attempt_count - 1, us.retry_count, 0) > 0)::int as with_retries,
            count(*)::int as uploads
          from upload_sessions us join jobs j on j.id = us.job_id
          where ${where} and us.company_id = ${companyId}`),
      );
      const baselines = await this.baselines(tx, companyId);

      const submissions = k?.submissions ?? 0;
      const firstPass = k?.first_pass ?? 0;
      const top = topReason(reasons);
      const medianDays = round1(k?.median_days);
      return {
        range,
        kpis: {
          firstPass: { rate: submissions > 0 ? firstPass / submissions : null, approved: firstPass, submissions },
          returnedJobs: { count: k?.returned ?? 0, topReason: top?.reason ?? null, topReasonCount: top?.count ?? 0 },
          medianExportDays: medianDays,
          exportedJobs: k?.exported ?? 0,
          totalStcs: Number(k?.stcs ?? 0),
          unavailableEstimates: k?.unavailable ?? 0,
          jobs: k?.jobs ?? 0,
        },
        jobsCreated: seriesOf(range, created).points,
        returnReasons: reasons,
        crew: crewRows.map(
          (r): CrewRow => ({
            leadInstallerId: r.lead_id,
            name: r.lead_id ? (r.name ?? 'Team member') : 'No lead installer',
            submitted: r.submitted,
            firstPass: r.first_pass,
            returned: r.returned,
            medianDays: round1(r.median_days),
          }),
        ),
        pilotMeasures: {
          incompleteSerialSets: { jobs: k?.incomplete ?? 0, submittedJobs: submissions, perJob: submissions > 0 ? (k?.incomplete ?? 0) / submissions : null },
          uploadRetries: { retries: Number(uploads?.retries ?? 0), uploadsWithRetries: uploads?.with_retries ?? 0, uploads: uploads?.uploads ?? 0 },
          medianAssignmentToExportHours: k?.median_days === null || k?.median_days === undefined ? null : round1(Number(k.median_days) * 24),
          baselines,
        },
      };
    });
  }

  /** The company's approved pilot baselines, newest per measure and dimension (BRD p2). */
  private async baselines(tx: Tx, companyId: string): Promise<PilotBaselineView[]> {
    const rows = rowsOf<{ measure: PilotMeasure; dimension: string | null; value: string; unit: string; period_start: string; period_end: string }>(
      await tx.execute(sql`
        select distinct on (b.measure, coalesce(b.dimension, '')) b.measure, b.dimension, b.value::text as value, b.unit,
          b.period_start::text as period_start, b.period_end::text as period_end
        from pilot_measure_baselines b
        where b.company_id = ${companyId} and b.status = 'approved'
        order by b.measure, coalesce(b.dimension, ''), b.decided_at desc nulls last`),
    );
    return rows.map((r) => ({
      measure: r.measure,
      label: PILOT_MEASURE_INFO[r.measure]?.label ?? r.measure,
      dimension: r.dimension,
      value: r.value,
      unit: r.unit,
      periodStart: r.period_start,
      periodEnd: r.period_end,
    }));
  }

  /** Visibility of the installation list: company-wide with operations.read, otherwise the jobs.read scope. */
  private installationScope(actor: Actor): SQL {
    return can(actor, 'operations.read') ? sql`j.company_id = ${actor.companyId!}` : JobListService.scopeSql(actor);
  }

  private installationSelect(): SQL {
    return sql`
      select j.id, j.job_number, c.display_name as customer_name, s.suburb, s.state, j.job_type, j.dc_kw::text as dc_kw,
        j.battery_usable_kwh::text as battery_usable_kwh, j.estimate_status, j.estimated_stcs, j.status,
        j.installation_date::text as installation_date, lead.name as lead_name
      from jobs j
      left join customers c on c.id = j.customer_id
      left join sites s on s.id = j.site_id
      left join lateral (
        select nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name
        from job_team t join users u on u.id = t.user_id
        where t.job_id = j.id and t.is_primary and t.status <> 'removed'
        limit 1
      ) lead on true`;
  }

  private installationWhere(actor: Actor, range: DashboardRange): SQL {
    return sql`${this.installationScope(actor)} and j.installation_date >= ${range.from} and j.installation_date <= ${range.to} and j.status not in ('draft', 'cancelled')`;
  }

  async installations(actor: Actor, q: InstallationsQueryDto): Promise<InstallationPage> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 20;
    return this.db.tx(async (tx) => {
      const range = await this.range(tx, actor, q);
      const where = this.installationWhere(actor, range);
      const rows = rowsOf<InstallationDbRow>(
        await tx.execute(sql`${this.installationSelect()} where ${where} order by j.installation_date desc, j.job_sequence_no desc, j.id limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      const count = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from jobs j where ${where}`));
      const showCustomer = can(actor, 'customers.read');
      return { items: rows.map((r) => toInstallation(r, showCustomer)), page, pageSize, total: count?.n ?? 0, range };
    });
  }

  async installationExportRows(actor: Actor, q: OperationsQueryDto, limit: number): Promise<InstallationExportRow[]> {
    return this.db.tx(async (tx) => {
      const range = await this.range(tx, actor, q);
      const rows = rowsOf<InstallationDbRow>(
        await tx.execute(sql`${this.installationSelect()} where ${this.installationWhere(actor, range)} order by j.installation_date desc, j.job_sequence_no desc, j.id limit ${limit}`),
      );
      const showCustomer = can(actor, 'customers.read');
      return rows.map((r) => ({ ...toInstallation(r, showCustomer), leadInstaller: r.lead_name }));
    });
  }

  /** Resolved range (for export file names) without running the report. */
  async resolve(actor: Actor, q: OperationsQueryDto): Promise<DashboardRange> {
    return this.db.tx((tx) => this.range(tx, actor, q));
  }

  /** Row cap of synchronous CSV exports (setting exports.csvMaxRows). */
  async csvMaxRows(): Promise<number> {
    return this.db.tx((tx) => readPositiveInt(tx, 'exports.csvMaxRows'));
  }
  /** C27 drill-down: contract only until the billingReports slice of Phase 5 builds it. */
  operationsJobs(_actor: Actor, _query: OperationsJobsQueryDto): Promise<OperationsJobPage> {
    return pendingSlice('billingReports');
  }
}

interface InstallationDbRow {
  id: string;
  job_number: string;
  customer_name: string | null;
  suburb: string | null;
  state: string | null;
  job_type: string;
  dc_kw: string | null;
  battery_usable_kwh: string | null;
  estimate_status: string;
  estimated_stcs: number | null;
  status: string;
  installation_date: string | null;
  lead_name: string | null;
}

/** Customer names are personal data: only members with customers.read see them (as in global search). */
function toInstallation(r: InstallationDbRow, showCustomer: boolean): InstallationRow {
  return {
    jobId: r.id,
    jobNumber: r.job_number,
    customerName: showCustomer ? r.customer_name : null,
    suburb: r.suburb,
    state: r.state,
    jobType: r.job_type,
    dcKw: r.dc_kw,
    batteryUsableKwh: r.battery_usable_kwh,
    indicativeStcs: r.estimate_status === 'current' ? r.estimated_stcs : null,
    estimateStatus: r.estimate_status,
    status: r.status,
    installationDate: r.installation_date,
  };
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  assigned: 'Assigned',
  in_progress: 'In progress',
  field_submitted: 'In review',
  in_review: 'In review',
  correction: 'Correction',
  on_hold: 'On hold',
  approved: 'Approved',
  exported: 'Exported',
  cancelled: 'Cancelled',
};

/** C02 status vocabulary for CSV cells. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export const REASON_LABELS: Record<IssueReasonGroup, string> = {
  serial: 'Serial',
  gps: 'GPS',
  photo: 'Photo',
  document: 'Document',
  signature: 'Signature',
  other: 'Other',
};

/** Flattens the report into CSV lines (company-admin-3 C27 "Export CSV": KPIs, daily series, reasons, crew). */
export function operationsCsvRows(report: OperationsReport): OperationsExportRow[] {
  const blank = { date: null, submitted: null, firstPass: null, returned: null, medianDays: null };
  const k = report.kpis;
  const rows: OperationsExportRow[] = [
    { section: 'Range', item: 'Installation dates', ...blank, value: `${report.range.from} to ${report.range.to}` },
    { section: 'Summary', item: 'Jobs installed', ...blank, value: k.jobs },
    { section: 'Summary', item: 'First-pass approval (%)', ...blank, value: k.firstPass.rate === null ? null : Math.round(k.firstPass.rate * 1000) / 10 },
    { section: 'Summary', item: 'First-pass approvals', ...blank, value: k.firstPass.approved },
    { section: 'Summary', item: 'Submissions', ...blank, value: k.firstPass.submissions },
    { section: 'Summary', item: 'Returned jobs', ...blank, value: k.returnedJobs.count },
    { section: 'Summary', item: 'Median export time (days)', ...blank, value: k.medianExportDays },
    { section: 'Summary', item: 'Exported jobs', ...blank, value: k.exportedJobs },
    { section: 'Summary', item: 'Total STCs (indicative)', ...blank, value: k.totalStcs },
    { section: 'Summary', item: 'Jobs with an unavailable estimate', ...blank, value: k.unavailableEstimates },
    { section: 'Pilot measures', item: 'Jobs with incomplete serial sets', ...blank, value: report.pilotMeasures.incompleteSerialSets.jobs },
    { section: 'Pilot measures', item: 'Upload retries', ...blank, value: report.pilotMeasures.uploadRetries.retries },
    ...report.jobsCreated.map((p) => ({ section: 'Jobs created', item: 'Jobs created', ...blank, date: p.date, value: p.count })),
    ...report.returnReasons.map((r) => ({ section: 'Reasons for return', item: REASON_LABELS[r.reason as IssueReasonGroup] ?? r.reason, ...blank, value: r.count })),
    ...report.crew.map((c) => ({
      section: 'Crew breakdown',
      item: c.name,
      date: null,
      value: null,
      submitted: c.submitted,
      firstPass: c.firstPass,
      returned: c.returned,
      medianDays: c.medianDays,
    })),
  ];
  return rows;
}
