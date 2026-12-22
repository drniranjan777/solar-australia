/*
 * Job list query model (company-admin-1 §0.7): C02 list, tab counts, C33 filter options, selection
 * summary and the CSV export share one filter builder. The tenant comes from the session; "assigned"
 * jobs.read scope limits every query to jobs where the reader is on the active team.
 */
import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { likePattern, paged } from '../../common/http/pagination';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { ISSUE_ACTIVE_STATUSES } from '../../database/schema';
import { SHORT_ADDRESS_SQL } from '../customers/customers.service';
import { readJobSettings } from '../customers/settings';
import type { JobFiltersDto, JobListQueryDto, JobTab } from './dto/jobs.dto';
import type { JobCounts, JobFilterOptions, JobListItem, JobPage, SelectionSummary } from './dto/jobs.response';

/** Installer roles counted by the C02 "Installer" filter and the lead installer column. */
const FIELD_ROLES = sql`('installer', 'field_lead', 'technician', 'electrician')`;

/**
 * C01 "Action needed" on alias `j`: correction or on hold, or an active blocker review issue. Shared with
 * the dashboard KPI so the card's count equals the list it opens (C02 ?actionNeeded=true).
 */
export const ACTION_NEEDED_SQL = sql`(j.status in ('correction', 'on_hold') or exists (select 1 from review_issues ri where ri.job_id = j.id
  and ri.status in (${sql.join(ISSUE_ACTIVE_STATUSES.map((v) => sql`${v}`), sql`, `)}) and ri.severity = 'blocker'))`;

const TAB_WHERE: Record<JobTab, SQL> = {
  all: sql`j.status not in ('draft', 'cancelled')`,
  assigned: sql`j.status = 'assigned'`,
  in_progress: sql`j.status = 'in_progress'`,
  review: sql`j.status in ('field_submitted', 'in_review')`,
  corrections: sql`j.status in ('correction', 'on_hold')`,
  approved: sql`j.status = 'approved'`,
  exported: sql`j.status = 'exported'`,
  drafts: sql`j.status = 'draft'`,
};

export interface JobExportRow {
  jobNumber: string;
  reference: string | null;
  name: string | null;
  jobType: string;
  status: string;
  installationDate: string | null;
  customer: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  dcKw: string | null;
  acKw: string | null;
  usableKwh: string | null;
  pvStcs: number | null;
  batteryStcs: number | null;
  totalStcs: number | null;
  leadInstaller: string | null;
  partner: string | null;
  retailer: string | null;
  externalStatus: string | null;
}

interface ListRow {
  id: string;
  job_number: string;
  reference: string | null;
  name: string | null;
  job_type: string;
  status: string;
  status_changed_at: string | Date;
  installation_date: string | null;
  customer_id: string | null;
  customer_name: string | null;
  short_address: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  dc_kw: string | null;
  ac_kw: string | null;
  battery_usable_kwh: string | null;
  panel_count: number;
  battery_module_count: number;
  estimate_status: string;
  estimated_stcs: number | null;
  estimated_pv_stcs: number | null;
  estimated_battery_stcs: number | null;
  lead_member_id: string | null;
  lead_name: string | null;
  wizard_step: string;
  missing_required_count: number;
  external_status: string | null;
  external_reference: string | null;
  external_status_updated_at: string | Date | null;
  partner_name: string | null;
  retailer_name: string | null;
  updated_at: string | Date;
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

@Injectable()
export class JobListService {
  constructor(private readonly db: DbService) {}

  /** Visibility of jobs for the reader (company or assigned scope); false when jobs.read is missing. */
  static scopeSql(actor: Actor, alias = 'j'): SQL {
    const scope = scopeOf(actor, 'jobs.read');
    const base = sql`${sql.raw(alias)}.company_id = ${actor.companyId!}`;
    if (scope === 'company') return base;
    if (scope === 'assigned') {
      return sql`${base} and exists (select 1 from job_team st where st.job_id = ${sql.raw(alias)}.id and st.status <> 'removed' and st.user_id = ${actor.userId})`;
    }
    return sql`false`;
  }

  /**
   * Filters of §0.7 except tab and status, scope first, on alias `j` for jobs. Public so other read
   * models (dashboard KPIs) count exactly what the list shows; the free-text `q` needs the `c`/`s` joins.
   */
  filterSql(actor: Actor, f: JobFiltersDto): SQL[] {
    const where: SQL[] = [JobListService.scopeSql(actor)];
    if (f.q?.trim()) {
      const like = likePattern(f.q);
      where.push(sql`(j.job_number ilike ${like} or j.reference ilike ${like} or j.name ilike ${like} or c.display_name ilike ${like}
        or s.suburb ilike ${like} or s.postcode ilike ${like} or s.formatted_address ilike ${like})`);
    }
    if (f.jobType) where.push(sql`j.job_type = ${f.jobType}`);
    if (f.installerIds?.length) {
      where.push(sql`exists (select 1 from job_team it where it.job_id = j.id and it.status <> 'removed' and it.job_role in ${FIELD_ROLES} and it.membership_id in (${sql.join(f.installerIds.map((id) => sql`${id}`), sql`, `)}))`);
    }
    if (f.from) where.push(sql`j.installation_date >= ${f.from}`);
    if (f.to) where.push(sql`j.installation_date <= ${f.to}`);
    if (f.partnerIds?.length) where.push(sql`j.partner_id in (${sql.join(f.partnerIds.map((id) => sql`${id}`), sql`, `)})`);
    if (f.retailerIds?.length) where.push(sql`j.retailer_id in (${sql.join(f.retailerIds.map((id) => sql`${id}`), sql`, `)})`);
    if (f.clientType) where.push(sql`j.client_type = ${f.clientType}`);
    if (f.accountManagerIds?.length) where.push(sql`j.account_manager_membership_id in (${sql.join(f.accountManagerIds.map((id) => sql`${id}`), sql`, `)})`);
    if (f.productVerified !== undefined) where.push(sql`j.product_verified = ${f.productVerified}`);
    if (f.installationVerified !== undefined) where.push(sql`j.installation_verified = ${f.installationVerified}`);
    if (f.auditIssues) where.push(sql`j.audit_issue_state = ${f.auditIssues}`);
    if (f.actionNeeded === true) where.push(sql`(${ACTION_NEEDED_SQL}) and j.status not in ('draft', 'cancelled')`);
    if (f.externalStatus?.length) where.push(sql`j.external_status in (${sql.join(f.externalStatus.map((s) => sql`${s}`), sql`, `)})`);
    return where;
  }

  private whereFor(actor: Actor, q: JobListQueryDto & { ids?: string[] }): SQL {
    const where = this.filterSql(actor, q);
    if (q.status?.length) where.push(sql`j.status in (${sql.join(q.status.map((s) => sql`${s}`), sql`, `)})`);
    else where.push(TAB_WHERE[q.tab ?? 'all']);
    if (q.ids?.length) where.push(sql`j.id in (${sql.join(q.ids.map((id) => sql`${id}`), sql`, `)})`);
    return sql.join(where, sql` and `);
  }

  private orderSql(q: JobListQueryDto): SQL {
    const fallback = q.tab === 'drafts' && !q.status?.length ? 'updatedAt:desc' : 'installationDate:desc';
    const [field, dir] = (q.sort ?? fallback).split(':');
    const d = sql.raw(dir === 'asc' ? 'asc' : 'desc');
    switch (field) {
      case 'jobNumber':
        return sql`j.job_sequence_no ${d}`;
      case 'estimatedStcs':
        return sql`j.estimated_stcs ${d} nulls last, j.job_sequence_no desc`;
      case 'createdAt':
        return sql`j.created_at ${d}`;
      case 'updatedAt':
        return sql`j.updated_at ${d}`;
      default:
        return sql`j.installation_date ${d} nulls last, j.job_sequence_no desc`;
    }
  }

  private selectSql(): SQL {
    return sql`
      select j.id, j.job_number, j.reference, j.name, j.job_type, j.status, j.status_changed_at, j.installation_date::text as installation_date,
        j.customer_id, c.display_name as customer_name, ${SHORT_ADDRESS_SQL('s')} as short_address, s.suburb, s.state, s.postcode,
        j.dc_kw::text as dc_kw, j.ac_kw::text as ac_kw, j.battery_usable_kwh::text as battery_usable_kwh,
        j.panel_count, j.battery_module_count,
        j.estimate_status, j.estimated_stcs, j.estimated_pv_stcs, j.estimated_battery_stcs,
        lead.membership_id as lead_member_id, lead.name as lead_name, j.wizard_step, j.missing_required_count,
        j.external_status, j.external_reference, j.external_status_updated_at, pa.name as partner_name, re.name as retailer_name, j.updated_at
      from jobs j
      left join customers c on c.id = j.customer_id
      left join sites s on s.id = j.site_id
      left join company_partners pa on pa.id = j.partner_id
      left join company_partners re on re.id = j.retailer_id
      left join lateral (
        select t.membership_id, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name
        from job_team t join users u on u.id = t.user_id
        where t.job_id = j.id and t.status <> 'removed' and t.job_role in ${FIELD_ROLES}
        order by t.is_primary desc, t.assigned_at asc limit 1
      ) lead on true`;
  }

  async list(actor: Actor, q: JobListQueryDto): Promise<JobPage> {
    const pageSize = q.pageSize ?? 20;
    const page = q.page ?? 1;
    return this.db.tx(async (tx) => {
      const labels = await this.externalLabels(tx);
      const where = this.whereFor(actor, q);
      const rows = rowsOf<ListRow>(await tx.execute(sql`${this.selectSql()} where ${where} order by ${this.orderSql(q)}, j.id limit ${pageSize} offset ${(page - 1) * pageSize}`));
      const [count] = rowsOf<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from jobs j left join customers c on c.id = j.customer_id left join sites s on s.id = j.site_id where ${where}`),
      );
      return paged(rows.map((r) => this.toItem(r, labels)), count?.n ?? 0, { page, pageSize });
    });
  }

  private async externalLabels(tx: Tx): Promise<Map<string, string>> {
    const settings = await readJobSettings(tx);
    return new Map(settings.externalStatusOptions.map((o) => [o.code, o.label]));
  }

  private toItem(r: ListRow, labels: Map<string, string>): JobListItem {
    const draft = r.status === 'draft';
    return {
      id: r.id,
      jobNumber: r.job_number,
      reference: r.reference,
      name: r.name,
      jobType: r.job_type,
      status: r.status,
      statusChangedAt: iso(r.status_changed_at)!,
      installationDate: r.installation_date,
      customer: r.customer_id ? { id: r.customer_id, displayName: r.customer_name } : null,
      site: r.short_address || r.suburb ? { shortAddress: r.short_address, suburb: r.suburb, state: r.state, postcode: r.postcode } : null,
      system: { dcKw: r.dc_kw, acKw: r.ac_kw, batteryUsableKwh: r.battery_usable_kwh, panelCount: Number(r.panel_count), batteryModuleCount: Number(r.battery_module_count) },
      estimate: {
        status: r.estimate_status,
        totalStcs: r.estimated_stcs,
        pvStcs: r.estimated_pv_stcs,
        batteryStcs: r.estimated_battery_stcs,
        reason: r.estimate_status === 'invalidated' ? 'Estimate out of date' : r.estimate_status === 'unavailable' ? 'Estimate unavailable' : null,
      },
      leadInstaller: r.lead_member_id ? { memberId: r.lead_member_id, name: r.lead_name ?? 'Team member' } : null,
      externalStatus: r.external_status
        ? { code: r.external_status, label: labels.get(r.external_status) ?? r.external_status, reference: r.external_reference, updatedAt: iso(r.external_status_updated_at) }
        : null,
      ...(draft ? { wizardStep: r.wizard_step, missingCount: r.missing_required_count } : {}),
      updatedAt: iso(r.updated_at)!,
      selectable: !draft && r.status !== 'cancelled',
    };
  }

  async counts(actor: Actor, f: JobFiltersDto): Promise<JobCounts> {
    return this.db.tx(async (tx) => {
      const where = sql.join(this.filterSql(actor, f), sql` and `);
      const row = firstRow<Record<string, number>>(
        await tx.execute(sql`
          select count(*) filter (where ${TAB_WHERE.all})::int as all,
            count(*) filter (where ${TAB_WHERE.assigned})::int as assigned,
            count(*) filter (where ${TAB_WHERE.in_progress})::int as in_progress,
            count(*) filter (where ${TAB_WHERE.review})::int as review,
            count(*) filter (where ${TAB_WHERE.corrections})::int as corrections,
            count(*) filter (where ${TAB_WHERE.approved})::int as approved,
            count(*) filter (where ${TAB_WHERE.exported})::int as exported,
            count(*) filter (where ${TAB_WHERE.drafts})::int as drafts
          from jobs j left join customers c on c.id = j.customer_id left join sites s on s.id = j.site_id
          where ${where}`),
      );
      return {
        all: row?.all ?? 0,
        assigned: row?.assigned ?? 0,
        inProgress: row?.in_progress ?? 0,
        review: row?.review ?? 0,
        corrections: row?.corrections ?? 0,
        approved: row?.approved ?? 0,
        exported: row?.exported ?? 0,
        drafts: row?.drafts ?? 0,
      };
    });
  }

  async filterOptions(actor: Actor): Promise<JobFilterOptions> {
    return this.db.tx(async (tx) => {
      const partners = rowsOf<{ id: string; kind: string; name: string; status: string; is_default: boolean }>(
        await tx.execute(sql`select id, kind, name, status, is_default from company_partners where company_id = ${actor.companyId!} order by status asc, lower(name)`),
      );
      const members = rowsOf<{ membership_id: string; name: string; field: boolean }>(
        await tx.execute(sql`
          select m.id as membership_id, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name,
            (m.app_access or exists (select 1 from job_team t where t.membership_id = m.id and t.job_role in ${FIELD_ROLES})) as field
          from memberships m join users u on u.id = m.user_id
          where m.company_id = ${actor.companyId!} and m.status = 'active'
          order by lower(u.first_name), lower(u.last_name)`),
      );
      const settings = await readJobSettings(tx);
      const plan = await this.currentPlan(tx, actor.companyId!);
      const company = firstRow<{ settings: { defaultJobType?: string } | null }>(await tx.execute(sql`select settings from companies where id = ${actor.companyId!}`));
      const toOption = (p: (typeof partners)[number]) => ({ id: p.id, name: p.name, status: p.status, isDefault: p.is_default });
      return {
        partners: partners.filter((p) => p.kind === 'partner').map(toOption),
        retailers: partners.filter((p) => p.kind === 'retailer').map(toOption),
        installers: members.filter((m) => m.field).map((m) => ({ memberId: m.membership_id, name: m.name ?? 'Team member' })),
        accountManagers: members.map((m) => ({ memberId: m.membership_id, name: m.name ?? 'Team member' })),
        externalStatuses: settings.externalStatusOptions,
        eligibleJobTypes: plan?.eligibleJobTypes ?? [],
        defaultJobType: company?.settings?.defaultJobType ?? null,
      };
    });
  }

  /** The company's current subscription plan version (active on today's date). */
  async currentPlan(tx: Tx, companyId: string): Promise<{ planVersionId: string; versionNo: number; eligibleJobTypes: string[]; pvRateCents: number | null; batteryRateCents: number | null } | null> {
    const row = firstRow<{ id: string; version_no: number; eligible_job_types: string[]; pv_rate_cents: number | null; battery_rate_cents: number | null }>(
      await tx.execute(sql`
        select pv.id, pv.version_no, pv.eligible_job_types, pv.pv_rate_cents, pv.battery_rate_cents
        from company_subscriptions cs join plan_versions pv on pv.plan_id = cs.plan_id and pv.status = 'active'
        where cs.company_id = ${companyId} and cs.status = 'active' and cs.starts_on <= current_date and cs.ends_on >= current_date
        order by cs.starts_on desc, pv.effective_from desc limit 1`),
    );
    return row
      ? { planVersionId: row.id, versionNo: row.version_no, eligibleJobTypes: row.eligible_job_types ?? [], pvRateCents: row.pv_rate_cents, batteryRateCents: row.battery_rate_cents }
      : null;
  }

  /**
   * C02 selection bar: STC totals of the selected visible jobs and the indicative platform fee. Captured
   * billing events (paid or covered) win; other jobs use the current plan version rates (BRD p12).
   */
  async selectionSummary(actor: Actor, jobIds: string[]): Promise<SelectionSummary> {
    const unique = [...new Set(jobIds)];
    return this.db.tx(async (tx) => {
      const rows = rowsOf<{ id: string; status: string; estimate_status: string; pv: number | null; battery: number | null; total: number | null; billed_fee: number | null }>(
        await tx.execute(sql`
          select j.id, j.status, j.estimate_status, j.estimated_pv_stcs as pv, j.estimated_battery_stcs as battery, j.estimated_stcs as total,
            (select sum(b.fee_cents)::int from billing_events b where b.job_id = j.id and b.status in ('paid', 'covered')) as billed_fee
          from jobs j
          where ${JobListService.scopeSql(actor)} and j.status not in ('draft', 'cancelled') and j.id in (${sql.join(unique.map((id) => sql`${id}`), sql`, `)})`),
      );
      const plan = await this.currentPlan(tx, actor.companyId!);
      let stcs = 0;
      let pvStcs = 0;
      let batteryStcs = 0;
      let unavailable = 0;
      let fee = 0;
      let feeAvailable = scopeOf(actor, 'billing.read') !== undefined;
      for (const r of rows) {
        if (r.estimate_status !== 'current' || r.total === null) {
          unavailable++;
          if (r.billed_fee === null) feeAvailable = false;
          if (r.billed_fee !== null) fee += r.billed_fee;
          continue;
        }
        stcs += r.total;
        pvStcs += r.pv ?? 0;
        batteryStcs += r.battery ?? 0;
        if (r.billed_fee !== null) fee += r.billed_fee;
        else if (plan && plan.pvRateCents !== null && plan.batteryRateCents !== null) fee += (r.pv ?? 0) * plan.pvRateCents + (r.battery ?? 0) * plan.batteryRateCents;
        else feeAvailable = false;
      }
      const canSeeFee = scopeOf(actor, 'billing.read') !== undefined;
      return {
        count: rows.length,
        stcs,
        pvStcs,
        batteryStcs,
        unavailableCount: unavailable,
        ...(canSeeFee ? { feeCents: feeAvailable ? fee : null } : {}),
        feeAvailable: canSeeFee && feeAvailable,
        rate: canSeeFee && plan ? { pvRateCents: plan.pvRateCents, batteryRateCents: plan.batteryRateCents, versionNo: plan.versionNo } : { pvRateCents: null, batteryRateCents: null, versionNo: null },
      };
    });
  }

  async exportRows(actor: Actor, q: JobListQueryDto & { ids?: string[] }, limit: number): Promise<JobExportRow[]> {
    return this.db.tx(async (tx) => {
      const labels = await this.externalLabels(tx);
      const rows = rowsOf<ListRow>(await tx.execute(sql`${this.selectSql()} where ${this.whereFor(actor, q)} order by ${this.orderSql(q)}, j.id limit ${limit}`));
      return rows.map((r) => ({
        jobNumber: r.job_number,
        reference: r.reference,
        name: r.name,
        jobType: r.job_type === 'PVB' ? 'PV + battery' : 'PV',
        status: r.status,
        installationDate: r.installation_date,
        customer: r.customer_name,
        suburb: r.suburb,
        state: r.state,
        postcode: r.postcode,
        dcKw: r.dc_kw,
        acKw: r.ac_kw,
        usableKwh: r.battery_usable_kwh,
        pvStcs: r.estimate_status === 'current' ? r.estimated_pv_stcs : null,
        batteryStcs: r.estimate_status === 'current' ? r.estimated_battery_stcs : null,
        totalStcs: r.estimate_status === 'current' ? r.estimated_stcs : null,
        leadInstaller: r.lead_name,
        partner: r.partner_name,
        retailer: r.retailer_name,
        externalStatus: r.external_status ? (labels.get(r.external_status) ?? r.external_status) : null,
      }));
    });
  }
}
