/*
 * C01 Installation dashboard (company-admin-1): KPI summary, jobs-created series and the
 * "Needs attention" list. Every query honours the reader's jobs.read scope (assigned-scope readers
 * see only jobs they are on) and the session tenant; nothing is written and nothing is audited.
 *
 * Counting rules (BRD p5, p11, p13):
 * - KPIs bound jobs by installation date in the range and reuse the C02 filter builder, so "Jobs in
 *   progress" and "Ready for review" equal the C02 tab counts for the same filters.
 * - The chart counts jobs by creation date (company time zone), discarded drafts excluded.
 * - Estimated STCs add current indicative estimates only; a job without one is reported as
 *   unavailable, never as zero.
 */
import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { ISSUE_ACTIVE_STATUSES, ISSUE_REASON_GROUPS, type IssueReasonGroup } from '../../database/schema';
import type { JobFiltersDto } from '../jobs/dto/jobs.dto';
import { ACTION_NEEDED_SQL, JobListService } from '../jobs/job-list.service';
import { buildAttention, type AttentionRow, type AttentionSource } from './attention';
import type { AttentionQueryDto, DashboardQueryDto } from './dto/dashboard.dto';
import type { ActionCategory, CompanyAttentionList, DashboardRange, CompanyDashboardSummary, JobsCreatedSeries } from './dto/dashboard.response';
import { jobListFilterSql } from './job-filters';
import { cityOf, datesOf, instantBoundsSql, readPositiveInt, resolveRange, todayIn } from './report-range';

const list = (values: readonly string[]): SQL => sql.join(values.map((v) => sql`${v}`), sql`, `);

/** Reason codes of one C27 reporting group (from the schema mapping, not restated here). */
export function reasonCodesOf(group: IssueReasonGroup): string[] {
  return Object.entries(ISSUE_REASON_GROUPS)
    .filter(([, g]) => g === group)
    .map(([code]) => code);
}

/** Open blocker issues of job `j` matching `condition` (alias ri). */
function openBlocker(condition: SQL): SQL {
  return sql`exists (select 1 from review_issues ri where ri.job_id = j.id and ri.status in (${list(ISSUE_ACTIVE_STATUSES)}) and ri.severity = 'blocker' and ${condition})`;
}

/** C01 KPI 3 small line: which blocker categories count, in tie-break order. */
const CATEGORY_CONDITIONS: Record<ActionCategory, SQL> = {
  missing_serials: sql`(ri.kind in ('missing_unit', 'duplicate_serial') or ri.reason_code in (${list(reasonCodesOf('serial'))}))`,
  location_flags: sql`(ri.kind = 'site_review' or ri.reason_code in (${list(reasonCodesOf('gps'))}))`,
  document_requests: sql`ri.reason_code in (${list(reasonCodesOf('document'))})`,
  signature_issues: sql`(ri.kind in ('declaration_issue', 'customer_change') or ri.reason_code in (${list(reasonCodesOf('signature'))}))`,
};

/** Signature requests that still wait for the signer (C01 "awaiting signatures"). */
const WAITING_SIGNATURE_STATUSES = ['pending', 'requested', 'sent', 'viewed'] as const;

interface SummaryRow {
  in_progress: number;
  field_teams: number;
  review: number;
  awaiting: number;
  action: number;
  missing_serials: number;
  location_flags: number;
  document_requests: number;
  signature_issues: number;
  stcs: string | number;
  pv: string | number;
  battery: string | number;
  estimated_jobs: number;
  unavailable: number;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly db: DbService,
    private readonly jobList: JobListService,
  ) {}

  /** Range in the company time zone, bounded by setting dashboard.maxRangeDays. */
  private async range(tx: Tx, actor: Actor, q: Pick<JobFiltersDto, 'from' | 'to'>): Promise<DashboardRange> {
    const { today, timeZone } = todayIn(actor.companyTimezone);
    const maxDays = await readPositiveInt(tx, 'dashboard.maxRangeDays');
    const r = resolveRange(q.from, q.to, today, maxDays);
    return { from: r.from, to: r.to, defaulted: r.defaulted, today, timeZone, maxDays };
  }

  async summary(actor: Actor, q: DashboardQueryDto): Promise<CompanyDashboardSummary> {
    return this.db.tx(async (tx) => {
      const range = await this.range(tx, actor, q);
      const where = sql.join(jobListFilterSql(this.jobList, actor, { ...q, from: range.from, to: range.to }), sql` and `);
      const categories = Object.entries(CATEGORY_CONDITIONS).map(([kind, condition]) => sql`${openBlocker(condition)} as ${sql.raw(kind)}`);
      const row = firstRow<SummaryRow>(
        await tx.execute(sql`
          with v as (
            select j.id, j.status, j.material_version, j.estimate_status, j.estimated_stcs, j.estimated_pv_stcs, j.estimated_battery_stcs,
              ${ACTION_NEEDED_SQL} as action_needed,
              ${sql.join(categories, sql`, `)}
            from jobs j
            where ${where} and j.status not in ('draft', 'cancelled')
          )
          select
            count(*) filter (where v.status = 'in_progress')::int as in_progress,
            (select count(distinct t.membership_id)::int from job_team t join v x on x.id = t.job_id
              where x.status = 'in_progress' and t.is_primary and t.status <> 'removed') as field_teams,
            count(*) filter (where v.status in ('field_submitted', 'in_review'))::int as review,
            (select count(*)::int from v x where x.status in ('field_submitted', 'in_review') and exists (
              select 1 from signature_requests sr where sr.job_id = x.id and sr.job_version = x.material_version
                and sr.status in (${list(WAITING_SIGNATURE_STATUSES)}))) as awaiting,
            count(*) filter (where v.action_needed)::int as action,
            count(*) filter (where v.missing_serials)::int as missing_serials,
            count(*) filter (where v.location_flags)::int as location_flags,
            count(*) filter (where v.document_requests)::int as document_requests,
            count(*) filter (where v.signature_issues)::int as signature_issues,
            coalesce(sum(v.estimated_stcs) filter (where v.estimate_status = 'current'), 0)::bigint as stcs,
            coalesce(sum(v.estimated_pv_stcs) filter (where v.estimate_status = 'current'), 0)::bigint as pv,
            coalesce(sum(v.estimated_battery_stcs) filter (where v.estimate_status = 'current'), 0)::bigint as battery,
            count(*) filter (where v.estimate_status = 'current')::int as estimated_jobs,
            count(*) filter (where v.estimate_status <> 'current')::int as unavailable
          from v`),
      );
      const visible = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from jobs j where ${JobListService.scopeSql(actor)} and j.status <> 'cancelled'`),
      );
      const company = firstRow<{ state: string | null }>(await tx.execute(sql`select state from companies where id = ${actor.companyId!}`));
      const r = row ?? ({} as Partial<SummaryRow>);
      return {
        range,
        place: { city: cityOf(range.timeZone), state: company?.state ?? null },
        visibleJobs: visible?.n ?? 0,
        inProgress: { count: r.in_progress ?? 0, fieldTeams: r.field_teams ?? 0 },
        readyForReview: { count: r.review ?? 0, awaitingSignatures: r.awaiting ?? 0 },
        actionNeeded: { count: r.action ?? 0, topCategory: topCategory(r) },
        estimatedStcs: {
          total: Number(r.stcs ?? 0),
          pv: Number(r.pv ?? 0),
          battery: Number(r.battery ?? 0),
          unavailableJobs: r.unavailable ?? 0,
          estimatedJobs: r.estimated_jobs ?? 0,
        },
      };
    });
  }

  async jobsCreated(actor: Actor, q: DashboardQueryDto): Promise<JobsCreatedSeries> {
    return this.db.tx(async (tx) => {
      const range = await this.range(tx, actor, q);
      // The range applies to the creation date here; the other filters stay as on the KPIs.
      const where = sql.join(jobListFilterSql(this.jobList, actor, { ...q, from: undefined, to: undefined }), sql` and `);
      const { lo, hi } = instantBoundsSql(range, range.timeZone);
      const rows = rowsOf<{ d: string; n: number }>(
        await tx.execute(sql`
          select ((j.created_at at time zone ${range.timeZone})::date)::text as d, count(*)::int as n
          from jobs j
          where ${where} and j.created_at >= ${lo} and j.created_at < ${hi}
            and not (j.status = 'cancelled' and j.cancel_reason_code = 'draft_discarded')
          group by 1`),
      );
      return seriesOf(range, rows);
    });
  }

  async attention(actor: Actor, q: AttentionQueryDto): Promise<CompanyAttentionList> {
    const limit = q.limit ?? 4;
    return this.db.tx(async (tx) => {
      const visible = sql`${JobListService.scopeSql(actor)} and j.status not in ('draft', 'cancelled')`;
      const companyId = actor.companyId!;
      const active = list(ISSUE_ACTIVE_STATUSES);
      const sources: Array<[AttentionSource, SQL]> = [
        [
          'missing_unit',
          sql`select ri.id as source_id, ri.kind as sub_kind, j.id as job_id, j.job_number, coalesce(ri.sent_at, ri.raised_at) as since,
                t.label as label, t.accepted_quantity as done, t.required_quantity as required, null::double precision as distance_m, null::uuid as asset_id, null::timestamptz as due_at
              from review_issues ri join jobs j on j.id = ri.job_id left join job_tasks t on t.id = ri.job_task_id
              where ri.company_id = ${companyId} and ri.kind in ('missing_unit', 'duplicate_serial') and ri.status in (${active}) and ri.severity = 'blocker' and ${visible}`,
        ],
        [
          'location',
          sql`select qi.id as source_id, qi.source_type as sub_kind, j.id as job_id, j.job_number, qi.waiting_since as since,
                null::text as label, null::int as done, null::int as required, a.distance_m, a.id as asset_id, null::timestamptz as due_at
              from review_queue_items qi join jobs j on j.id = qi.job_id
                left join evidence_assets a on qi.source_type = 'asset' and a.id = qi.source_id
              where qi.company_id = ${companyId} and qi.item_type = 'location_flag' and qi.status = 'open' and ${visible}`,
        ],
        [
          'document',
          sql`select qi.id as source_id, 'review' as sub_kind, j.id as job_id, j.job_number, qi.waiting_since as since,
                d.title as label, null::int as done, null::int as required, null::double precision as distance_m, null::uuid as asset_id, null::timestamptz as due_at
              from review_queue_items qi join jobs j on j.id = qi.job_id left join job_documents d on d.id = qi.source_id
              where qi.company_id = ${companyId} and qi.item_type = 'document_review' and qi.status = 'open' and ${visible}
            union all
            select t.id as source_id, 'required' as sub_kind, j.id as job_id, j.job_number, coalesce(j.field_submitted_at, t.created_at) as since,
                t.label as label, null::int as done, null::int as required, null::double precision as distance_m, null::uuid as asset_id, null::timestamptz as due_at
              from job_tasks t join jobs j on j.id = t.job_id
              where t.company_id = ${companyId} and t.evidence_type = 'document' and t.applicability = 'required' and t.status in ('not_started', 'returned')
                and j.status in ('field_submitted', 'in_review', 'correction') and ${visible}`,
        ],
        [
          'signature_expired',
          sql`select qi.id as source_id, 'expired' as sub_kind, j.id as job_id, j.job_number, qi.waiting_since as since,
                null::text as label, null::int as done, null::int as required, null::double precision as distance_m, null::uuid as asset_id, null::timestamptz as due_at
              from review_queue_items qi join jobs j on j.id = qi.job_id
              where qi.company_id = ${companyId} and qi.item_type = 'signature_expired' and qi.status = 'open' and ${visible}`,
        ],
        [
          'overdue_task',
          sql`select t.id as source_id, t.status as sub_kind, j.id as job_id, j.job_number, t.due_at as since,
                t.label as label, null::int as done, null::int as required, null::double precision as distance_m, null::uuid as asset_id, t.due_at as due_at
              from job_tasks t join jobs j on j.id = t.job_id
              where t.company_id = ${companyId} and t.due_at < now() and t.applicability = 'required'
                and t.status in ('not_started', 'in_progress', 'returned', 'blocked')
                and j.status in ('assigned', 'in_progress', 'correction') and ${visible}`,
        ],
      ];
      // Each source is bounded to the oldest `limit` rows; count(*) over () gives its full size.
      const rows: AttentionRow[] = [];
      let total = 0;
      for (const [source, query] of sources) {
        const found = rowsOf<Omit<AttentionRow, 'source'> & { total: number }>(
          await tx.execute(sql`select s.*, count(*) over ()::int as total from (${query}) s order by s.since asc, s.source_id limit ${limit}`),
        );
        total += found[0]?.total ?? 0;
        rows.push(...found.map((r) => ({ ...r, source })));
      }
      const timeZone = todayIn(actor.companyTimezone).timeZone;
      return { items: buildAttention(rows, timeZone).slice(0, limit), total };
    });
  }
}

/** Largest open-blocker category (ties keep the C01 order: serials, location, documents, signatures). */
export function topCategory(r: Partial<Record<ActionCategory, number>>): { kind: ActionCategory; count: number } | null {
  let best: { kind: ActionCategory; count: number } | null = null;
  for (const kind of Object.keys(CATEGORY_CONDITIONS) as ActionCategory[]) {
    const count = r[kind] ?? 0;
    if (count > 0 && (!best || count > best.count)) best = { kind, count };
  }
  return best;
}

/** One point per day (zeros included), the total and the earliest highest day. */
export function seriesOf(range: DashboardRange, rows: Array<{ d: string; n: number }>): JobsCreatedSeries {
  const byDate = new Map(rows.map((r) => [r.d, r.n]));
  const points = datesOf(range).map((date) => ({ date, count: byDate.get(date) ?? 0 }));
  let peak: { date: string; count: number } | null = null;
  let total = 0;
  for (const p of points) {
    total += p.count;
    if (p.count > 0 && (!peak || p.count > peak.count)) peak = p;
  }
  return { range, points, total, peak };
}
