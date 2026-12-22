import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { formatLocalTime, formatLongDate, localIsoDate } from '../../common/utils/dates';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { jobPackageDownloads, type JobPackageDownloadTrigger, type ProductSnapshot } from '../../database/schema';
import { JOB_ROLE_LABELS } from '../assignments/assignment-rules';
import { AccessLogService } from '../audit/access-log.service';
import { readSetting } from '../checklists/checklist-support';
import { attemptLabel } from '../evidence/capture-rules';
import { captureSettings } from '../evidence/evidence-support';
import type { ChecklistView, FieldJobScope, FieldJobsQueryDto } from './dto/field.dto';
import type {
  FieldAddress,
  FieldChecklistGroup,
  FieldChecklistResponse,
  FieldContactsResponse,
  FieldEquipmentLine,
  FieldEquipmentResponse,
  FieldHomeResponse,
  FieldJobDetail,
  FieldJobList,
  FieldJobListItem,
  FieldPackage,
  FieldPackageTask,
  FieldProgress,
  FieldSite,
  FieldSlot,
  FieldTaskDetail,
  FieldTaskHistory,
  FieldTeamMember,
  FieldVisit,
} from './dto/field.response';
import { assertFieldSession, assignedJobIds, loadFieldJob, memberName, type FieldJob } from './field-access';
import {
  decodeCursor,
  displayPhone,
  encodeCursor,
  FIELD_LOCKED_JOB_STATUSES,
  FIELD_WORK_JOB_STATUSES,
  fieldStatus,
  groupState,
  initials,
  isoOrNull,
  jobTypeLabel,
  num,
  percent,
  POST_FIELD_JOB_STATUSES,
  STATE_TONES,
  type RequirementState,
} from './field-rules';
import { captureBlock, isMine, loadWork, nextAction, taskLocationPolicy, type WorkTask } from './field-work';

/** Version of the package JSON layout; bump when its shape changes incompatibly. */
export const PACKAGE_SCHEMA_VERSION = 1;

const VISIT_TYPE_LABELS: Record<string, string> = { installation: 'Installation', inspection: 'Inspection', site_check: 'Site check', return_visit: 'Return visit' };

interface SiteRow {
  id: string;
  unit_type: string | null;
  unit_number: string | null;
  street_number: string | null;
  street_name: string | null;
  street_type: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  formatted_address: string | null;
  timezone: string | null;
  access_notes: string | null;
  pin_id: string | null;
  pin_version_no: number | null;
  pin_lat: number | null;
  pin_lng: number | null;
}

interface VisitRow {
  id: string;
  visit_no: number;
  visit_type: string;
  label: string | null;
  starts_at: Date | string;
  ends_at: Date | string;
  status: string;
}

/** Address forms used by the field screens (§0.3), built from the stored parts. */
export function addressOf(s: Pick<SiteRow, 'unit_type' | 'unit_number' | 'street_number' | 'street_name' | 'street_type' | 'suburb' | 'state' | 'postcode' | 'formatted_address'> | null): FieldAddress {
  if (!s) return { line: null, full: null, street: null, suburb: null, state: null, postcode: null };
  const street = [s.street_name, s.street_type].filter(Boolean).join(' ') || null;
  const number = [s.unit_number ? `${s.unit_number}/` : '', s.street_number ?? ''].join('');
  const first = [number, street].filter(Boolean).join(' ') || null;
  const line = first && s.suburb ? `${first}, ${s.suburb}` : (first ?? s.suburb ?? null);
  const tail = [s.state, s.postcode].filter(Boolean).join(' ');
  const full = line ? (tail ? `${line} ${tail}` : line) : (s.formatted_address ?? null);
  return { line: line ?? s.formatted_address ?? null, full, street, suburb: s.suburb, state: s.state, postcode: s.postcode };
}

function visitOut(v: VisitRow | null | undefined, tz: string): FieldVisit | null {
  if (!v) return null;
  const starts = new Date(v.starts_at);
  return {
    visitId: v.id,
    visitNo: Number(v.visit_no),
    visitType: v.visit_type,
    label: v.label?.trim() || VISIT_TYPE_LABELS[v.visit_type] || v.visit_type,
    startsAt: starts.toISOString(),
    endsAt: new Date(v.ends_at).toISOString(),
    startLocal: formatLocalTime(starts, tz),
    status: v.status,
  };
}

/** "17 Dec • 08:00 AEDT" (§0.3 date + time). */
function dayAndTime(instant: Date, tz: string): string {
  const [d, m] = formatLongDate(localIsoDate(instant, tz)).split(' ');
  return `${d} ${m} • ${formatLocalTime(instant, tz)}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function progressOf(tasks: readonly WorkTask[]): FieldProgress {
  const capture = tasks.filter((t) => t.fieldCapture && t.applicability === 'required' && t.required > 0);
  const complete = capture.filter((t) => t.state === 'complete').length;
  return { complete, applicable: capture.length, percent: percent(complete, capture.length) };
}

/**
 * Field app job reads (M03, M04, M05, M22, M33, M34, M36, M42, M43, M50, M55, offline package). Assigned
 * work only: every read goes through loadFieldJob (404 for jobs the caller is not actively on).
 */
@Injectable()
export class FieldJobsService {
  constructor(
    private readonly db: DbService,
    private readonly accessLog: AccessLogService,
  ) {}

  private tz(actor: Actor): string {
    return actor.companyTimezone || 'Australia/Melbourne';
  }

  // ================================================================== shared loaders

  private async site(tx: Tx, siteId: string | null): Promise<SiteRow | null> {
    if (!siteId) return null;
    return (firstRow<SiteRow>(
      await tx.execute(sql`select s.id, s.unit_type, s.unit_number, s.street_number, s.street_name, s.street_type, s.suburb, s.state, s.postcode, s.formatted_address,
          s.timezone, s.access_notes, p.id as pin_id, p.version_no as pin_version_no, p.latitude as pin_lat, p.longitude as pin_lng
        from sites s left join site_pin_history p on p.id = s.current_pin_history_id and s.pin_status <> 'unconfirmed'
        where s.id = ${siteId}`),
    )) ?? null;
  }

  private siteOut(s: SiteRow | null, tz: string): FieldSite | null {
    if (!s) return null;
    return {
      siteId: s.id,
      address: addressOf(s),
      pin: s.pin_id ? { pinVersionId: s.pin_id, versionNo: Number(s.pin_version_no), lat: Number(s.pin_lat), lng: Number(s.pin_lng) } : null,
      timezone: s.timezone || tz,
      accessNote: s.access_notes,
    };
  }

  /** The caller's visit of the job: the booked visit on `onDate` when given, else the next live one, else the latest. */
  private async visit(tx: Tx, actor: Actor, jobId: string, onDate?: string): Promise<VisitRow | null> {
    const tz = this.tz(actor);
    const rows = rowsOf<VisitRow & { local_date: string }>(
      await tx.execute(sql`select v.id, v.visit_no, v.visit_type, v.label, v.starts_at, v.ends_at, v.status, ((v.starts_at at time zone ${tz})::date)::text as local_date
        from job_visits v
        where v.job_id = ${jobId} and v.status <> 'cancelled'
          and (exists (select 1 from job_visit_members vm where vm.visit_id = v.id and vm.membership_id = ${actor.membershipId!} and vm.removed_at is null)
               or not exists (select 1 from job_visit_members vm2 where vm2.visit_id = v.id and vm2.removed_at is null))
        order by v.starts_at`),
    );
    if (onDate) return rows.find((r) => r.local_date === onDate) ?? null;
    const now = Date.now();
    return rows.find((r) => new Date(r.ends_at).getTime() >= now && r.status !== 'completed') ?? rows[rows.length - 1] ?? null;
  }

  private async team(tx: Tx, jobId: string): Promise<FieldTeamMember[]> {
    const rows = rowsOf<{ user_id: string; membership_id: string; first_name: string; last_name: string; roles: string[]; is_lead: boolean }>(
      await tx.execute(sql`select x.user_id, x.membership_id, u.first_name, u.last_name, array_agg(distinct x.job_role) as roles, bool_or(x.is_primary) as is_lead
        from job_team x join users u on u.id = x.user_id
        where x.job_id = ${jobId} and x.status = 'active' and x.removed_at is null
        group by x.user_id, x.membership_id, u.first_name, u.last_name
        order by bool_or(x.is_primary) desc, u.first_name, u.last_name`),
    );
    return rows.map((r) => ({
      userId: r.user_id,
      memberId: r.membership_id,
      name: `${r.first_name} ${r.last_name}`.trim(),
      initials: initials(r.first_name, r.last_name),
      jobRoles: r.roles,
      roleLabel: r.roles.map((role) => JOB_ROLE_LABELS[role as keyof typeof JOB_ROLE_LABELS] ?? role).join(' • '),
      isLead: !!r.is_lead,
    }));
  }

  private async equipment(tx: Tx, jobId: string): Promise<FieldEquipmentLine[]> {
    const rows = rowsOf<{ id: string; line_no: number; category: string; quantity: number; snapshot: ProductSnapshot }>(
      await tx.execute(sql`select id, line_no, category, quantity, snapshot from job_equipment where job_id = ${jobId} and removed_at is null order by line_no`),
    );
    return rows.map((r) => ({
      equipmentLineId: r.id,
      lineNo: Number(r.line_no),
      category: r.category,
      brand: r.snapshot?.brand ?? '',
      model: r.snapshot?.model ?? '',
      quantity: Number(r.quantity),
      panelW: num(r.snapshot?.panelW),
      acKw: num(r.snapshot?.nominalAcKw),
      usableKwh: num(r.snapshot?.usableKwh),
      nominalKwh: num(r.snapshot?.nominalKwh),
      moduleCount: r.snapshot?.moduleCount ?? null,
      serialUnit: r.snapshot?.serialUnit ?? null,
      serialPattern: r.snapshot?.serialPattern ?? null,
    }));
  }

  private async template(tx: Tx, templateVersionId: string | null): Promise<{ templateVersionId: string; code: string; label: string; versionNo: number } | null> {
    if (!templateVersionId) return null;
    const row = firstRow<{ code: string; name: string; version_no: number }>(
      await tx.execute(sql`select t.code, t.name, v.version_no from template_versions v join task_templates t on t.id = v.template_id where v.id = ${templateVersionId}`),
    );
    return row ? { templateVersionId, code: row.code, label: row.name, versionNo: Number(row.version_no) } : null;
  }

  private async customerName(tx: Tx, customerId: string | null): Promise<string | null> {
    if (!customerId) return null;
    const row = firstRow<{ display_name: string | null }>(await tx.execute(sql`select display_name from customers where id = ${customerId}`));
    return row?.display_name ?? null;
  }

  private canCapture(actor: Actor): boolean {
    return can(actor, 'evidence.capture');
  }

  private async detail(tx: Tx, actor: Actor, job: FieldJob, work: WorkTask[], site: SiteRow | null): Promise<FieldJobDetail> {
    const tz = this.tz(actor);
    const capture = this.canCapture(actor);
    const active = FIELD_WORK_JOB_STATUSES.has(job.status);
    const visit = await this.visit(tx, actor, job.id);
    return {
      jobId: job.id,
      jobNumber: job.job_number,
      name: job.name,
      jobType: job.job_type,
      jobTypeLabel: jobTypeLabel(job.job_type),
      status: job.status,
      fieldStatus: fieldStatus(job.status),
      readOnly: !active,
      materialVersion: job.material_version,
      packageVersion: job.package_version,
      template: await this.template(tx, job.template_version_id),
      installationDate: job.installation_date,
      visit: visitOut(visit, tz),
      site: this.siteOut(site, tz),
      system: {
        dcKw: num(job.dc_kw),
        acKw: num(job.ac_kw),
        batteryUsableKwh: num(job.battery_usable_kwh),
        batteryNominalKwh: num(job.battery_nominal_kwh),
        panelCount: Number(job.panel_count),
        inverterCount: Number(job.inverter_count),
        batteryModuleCount: Number(job.battery_module_count),
      },
      team: await this.team(tx, job.id),
      customerName: await this.customerName(tx, job.customer_id),
      notes: job.notes,
      myRoles: job.my_roles,
      isLead: job.is_lead,
      progress: progressOf(work),
      nextAction: nextAction(actor, { status: job.status, isLead: job.is_lead, canCapture: capture }, work),
      permissions: {
        canCheckIn: capture && active,
        canCapture: capture && active,
        canRaiseIssue: can(actor, 'evidence.raise_issue') && active,
        canSign: ['signatures.sign_installer', 'signatures.sign_designer', 'signatures.sign_electrician'].some((c) => can(actor, c)),
        canSubmit: capture && job.is_lead && (job.status === 'in_progress' || job.status === 'correction'),
        canSeeContacts: can(actor, 'customers.contact_details'),
      },
    };
  }

  // ================================================================== M04 job detail

  async job(actor: Actor, jobId: string): Promise<FieldJobDetail> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const site = await this.site(tx, job.site_id);
      const out = await this.detail(tx, actor, job, await loadWork(tx, job.id), site);
      if (out.site?.pin) {
        await this.accessLog.record({ subjectType: 'job', subjectId: job.id, jobId: job.id, dataKinds: ['coordinates'], purpose: 'field_navigation', endpoint: 'GET /field/jobs/:jobId' }, tx);
      }
      return out;
    });
  }

  // ================================================================== M22 / M42 / M43 lists

  async list(actor: Actor, q: FieldJobsQueryDto): Promise<FieldJobList> {
    assertFieldSession(actor);
    const scope: FieldJobScope = q.scope ?? 'today';
    const limit = q.limit ?? 20;
    const offset = decodeCursor(q.cursor);
    return this.db.tx(async (tx) => {
      const tz = this.tz(actor);
      const today = localIsoDate(new Date(), tz);
      const page = await this.listRows(tx, actor, scope, today, { q: q.q, limit: limit + 1, offset });
      const more = page.length > limit;
      const items: FieldJobListItem[] = [];
      for (const r of page.slice(0, limit)) items.push(await this.listItem(tx, actor, r, tz));
      return { items, nextCursor: more ? encodeCursor(offset + limit) : null, scope, today };
    });
  }

  private async listRows(tx: Tx, actor: Actor, scope: FieldJobScope, today: string, opts: { q?: string; limit: number; offset: number }): Promise<ListRow[]> {
    const tz = this.tz(actor);
    const ids = await assignedJobIds(tx, actor);
    if (!ids.length) return [];
    const upcomingDays = Number(await readSetting<number>(tx, 'field.upcomingDays'));
    const completedDays = Number(await readSetting<number>(tx, 'field.completedDays'));
    const from = scope === 'today' ? today : scope === 'upcoming' ? addDaysIso(today, 1) : addDaysIso(today, -completedDays);
    const to = scope === 'today' ? today : scope === 'upcoming' ? addDaysIso(today, upcomingDays) : today;
    const pattern = opts.q ? `%${opts.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
    const visitDate = sql`((v.starts_at at time zone ${tz})::date)`;
    const scopeSql =
      scope === 'completed'
        ? sql`j.status in ('field_submitted', 'in_review', 'approved', 'exported') and (j.field_submitted_at at time zone ${tz})::date >= ${from}::date`
        : scope === 'today'
          ? sql`j.status <> 'cancelled' and (v.id is not null or (j.installation_date = ${today}::date and not exists (select 1 from job_visits v2 where v2.job_id = j.id and v2.status <> 'cancelled')))`
          : sql`j.status in ('assigned', 'in_progress', 'correction', 'on_hold') and (v.id is not null or (j.installation_date between ${from}::date and ${to}::date and not exists (select 1 from job_visits v2 where v2.job_id = j.id and v2.status <> 'cancelled')))`;
    const visitWindow = scope === 'completed' ? sql`true` : sql`${visitDate} between ${from}::date and ${to}::date`;
    const order = scope === 'completed' ? sql`j.field_submitted_at desc nulls last, j.job_sequence_no desc` : sql`coalesce(v.starts_at, j.scheduled_start_at, j.installation_date::timestamptz) asc nulls last, j.job_sequence_no`;
    return rowsOf<ListRow>(
      await tx.execute(sql`
        select j.id, j.job_number, j.name, j.job_type, j.status, j.installation_date::text as installation_date, j.package_version, j.material_version, j.field_submitted_at,
          s.unit_type, s.unit_number, s.street_number, s.street_name, s.street_type, s.suburb, s.state, s.postcode, s.formatted_address, c.display_name as customer_name,
          v.id as visit_id, v.visit_no, v.visit_type, v.label as visit_label, v.starts_at, v.ends_at, v.status as visit_status
        from jobs j
        left join sites s on s.id = j.site_id
        left join customers c on c.id = j.customer_id
        left join lateral (select v.* from job_visits v
          where v.job_id = j.id and v.status <> 'cancelled' and ${visitWindow}
            and (exists (select 1 from job_visit_members vm where vm.visit_id = v.id and vm.membership_id = ${actor.membershipId!} and vm.removed_at is null)
                 or not exists (select 1 from job_visit_members vm2 where vm2.visit_id = v.id and vm2.removed_at is null))
          order by ${scope === 'completed' ? sql`v.starts_at desc` : sql`v.starts_at`} limit 1) v on true
        where j.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)}) and ${scopeSql}
          ${pattern ? sql`and (j.job_number ilike ${pattern} or j.name ilike ${pattern} or s.street_name ilike ${pattern} or s.suburb ilike ${pattern} or c.display_name ilike ${pattern})` : sql``}
        order by ${order}
        limit ${opts.limit} offset ${opts.offset}`),
    );
  }

  private async listItem(tx: Tx, actor: Actor, r: ListRow, tz: string): Promise<FieldJobListItem> {
    const work = await loadWork(tx, r.id);
    return {
      jobId: r.id,
      jobNumber: r.job_number,
      name: r.name,
      visit: r.visit_id
        ? visitOut({ id: r.visit_id, visit_no: r.visit_no!, visit_type: r.visit_type!, label: r.visit_label, starts_at: r.starts_at!, ends_at: r.ends_at!, status: r.visit_status! }, tz)
        : null,
      installationDate: r.installation_date,
      address: addressOf(r),
      jobType: r.job_type,
      jobTypeLabel: jobTypeLabel(r.job_type),
      customerName: r.customer_name,
      status: r.status,
      fieldStatus: fieldStatus(r.status),
      progress: progressOf(work),
      packageVersion: Number(r.package_version),
      materialVersion: Number(r.material_version),
      submittedAt: isoOrNull(r.field_submitted_at),
    };
  }

  // ================================================================== M03 home

  async home(actor: Actor): Promise<FieldHomeResponse> {
    assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const tz = this.tz(actor);
      const today = localIsoDate(new Date(), tz);
      const user = firstRow<{ first_name: string; last_name: string }>(await tx.execute(sql`select first_name, last_name from users where id = ${actor.userId}`));
      const todays = await this.listRows(tx, actor, 'today', today, { limit: 200, offset: 0 });
      const upcoming = await this.listRows(tx, actor, 'upcoming', today, { limit: 3, offset: 0 });
      const corrections = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from review_issues where company_id = ${actor.companyId!} and owner_membership_id = ${actor.membershipId!} and kind = 'correction' and status = 'open'`),
      );
      const unread = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from notifications where user_id = ${actor.userId} and company_id = ${actor.companyId!} and read_at is null and archived_at is null`),
      );
      const focus = todays.find((r) => FIELD_WORK_JOB_STATUSES.has(r.status) && !POST_FIELD_JOB_STATUSES.has(r.status)) ?? todays[0] ?? null;
      let priority: FieldHomeResponse['priority'] = null;
      if (focus) {
        const job = await loadFieldJob(tx, actor, focus.id);
        const work = await loadWork(tx, focus.id);
        priority = {
          jobId: focus.id,
          jobNumber: focus.job_number,
          name: focus.name,
          address: addressOf(focus),
          status: fieldStatus(focus.status),
          progress: progressOf(work),
          nextAction: nextAction(actor, { status: job.status, isLead: job.is_lead, canCapture: this.canCapture(actor) }, work),
          visit: focus.visit_id
            ? visitOut({ id: focus.visit_id, visit_no: focus.visit_no!, visit_type: focus.visit_type!, label: focus.visit_label, starts_at: focus.starts_at!, ends_at: focus.ends_at!, status: focus.visit_status! }, tz)
            : null,
        };
      }
      return {
        date: today,
        timezone: tz,
        user: { firstName: user?.first_name ?? '', initials: initials(user?.first_name, user?.last_name) },
        counts: { jobsToday: todays.length, openCorrections: Number(corrections?.n ?? 0), unreadNotifications: Number(unread?.n ?? 0) },
        priority,
        upNext: upcoming.map((r) => {
          const a = addressOf(r);
          const starts = r.starts_at ? new Date(r.starts_at) : null;
          return {
            jobId: r.id,
            jobNumber: r.job_number,
            street: a.street,
            suburb: a.suburb,
            startsAt: starts ? starts.toISOString() : null,
            startLocal: starts ? dayAndTime(starts, tz) : null,
            visitLabel: r.visit_id ? (r.visit_label?.trim() || VISIT_TYPE_LABELS[r.visit_type!] || null) : null,
          };
        }),
      };
    });
  }

  // ================================================================== offline package (field-app-1 §0.6)

  /**
   * Builds the offline package. The ETag covers the job revision, the package version and the package
   * content, so a 304 is only returned when nothing the device holds has changed. Full downloads are
   * recorded per device (job_package_downloads) and location reads are logged (BRD p14-39).
   */
  async package(actor: Actor, jobId: string, opts: { ifNoneMatch?: string; trigger?: JobPackageDownloadTrigger }): Promise<{ notModified: boolean; etag: string; body: FieldPackage | null }> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const site = await this.site(tx, job.site_id);
      const work = await loadWork(tx, job.id);
      const settings = await captureSettings(tx);
      const detail = await this.detail(tx, actor, job, work, site);
      const tasks = await this.packageTasks(tx, actor, job, work, settings.defaults);
      const knownSerials = rowsOf<{ job_task_id: string; slot_no: number; normalized_serial: string; status: string }>(
        await tx.execute(sql`select job_task_id, slot_no, normalized_serial, status from serial_records where job_id = ${job.id} and status not in ('superseded', 'rejected') order by captured_at`),
      ).map((r) => ({ taskId: r.job_task_id, slotNo: Number(r.slot_no), value: r.normalized_serial, status: r.status }));
      const myIssues = rowsOf<{ id: string; reference: string; kind: string; status: string; job_task_id: string | null; slot_ids: string[]; reason_code: string; instructions: string | null; due_at: Date | string | null }>(
        await tx.execute(sql`select id, reference, kind, status, job_task_id, slot_ids, reason_code, instructions, due_at from review_issues
          where job_id = ${job.id} and owner_membership_id = ${actor.membershipId!} and status in ('open', 'resubmitted', 'under_assessment') order by raised_at`),
      ).map((i) => ({ issueId: i.id, reference: i.reference, kind: i.kind, status: i.status, taskId: i.job_task_id, slotIds: i.slot_ids ?? [], reasonCode: i.reason_code, instructions: i.instructions, dueAt: isoOrNull(i.due_at) }));
      const signatures = rowsOf<{ id: string; signer_role: string; signer_name: string; status: string; signer_membership_id: string | null }>(
        await tx.execute(sql`select id, signer_role, signer_name, status, signer_membership_id from signature_requests where job_id = ${job.id} and job_version = ${job.material_version} order by sequence, created_at`),
      ).map((s) => ({ requestId: s.id, signerRole: s.signer_role, signerName: s.signer_name, status: s.status, isMine: s.signer_membership_id === actor.membershipId }));
      const content = {
        schemaVersion: PACKAGE_SCHEMA_VERSION,
        packageVersion: job.package_version,
        materialVersion: job.material_version,
        job: detail,
        captureDefaults: { ...settings.defaults, clockDriftToleranceS: settings.clockDriftToleranceS, distanceMismatchM: settings.distanceMismatchM },
        equipment: await this.equipment(tx, job.id),
        tasks,
        knownSerials,
        myIssues,
        signatures,
      };
      const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 16);
      const etag = `"p${job.package_version}-m${job.material_version}-${hash}"`;
      if (opts.ifNoneMatch && opts.ifNoneMatch.split(',').map((v) => v.trim().replace(/^W\//, '')).includes(etag)) {
        return { notModified: true, etag, body: null };
      }
      if (actor.deviceId) {
        await tx.insert(jobPackageDownloads).values({
          companyId: job.company_id,
          jobId: job.id,
          deviceId: actor.deviceId,
          membershipId: actor.membershipId!,
          materialVersion: job.material_version,
          packageVersion: job.package_version,
          trigger: opts.trigger ?? 'job_opened',
        });
      }
      if (detail.site?.pin) {
        await this.accessLog.record({ subjectType: 'job', subjectId: job.id, jobId: job.id, dataKinds: ['coordinates', 'map'], purpose: 'field_offline_package', endpoint: 'GET /field/jobs/:jobId/package' }, tx);
      }
      return { notModified: false, etag, body: { ...content, etag, generatedAt: new Date().toISOString() } };
    });
  }

  private async slotRows(tx: Tx, jobId: string): Promise<Map<string, FieldSlot[]>> {
    const rows = rowsOf<{
      id: string;
      job_task_id: string;
      slot_no: number;
      label: string;
      applicability: string;
      job_equipment_id: string | null;
      unit_no: number | null;
      module_no: number | null;
      subject_membership_id: string | null;
      evidence_type: string;
      asset_id: string | null;
      review_status: string | null;
      asset_restricted: boolean | null;
      serial_id: string | null;
      serial_status: string | null;
      serial_value: string | null;
      serial_restricted: boolean | null;
    }>(
      await tx.execute(sql`
        select s.id, s.job_task_id, s.slot_no, s.label, s.applicability, s.job_equipment_id, s.unit_no, s.module_no, s.subject_membership_id, t.evidence_type,
          a.id as asset_id, a.review_status, a.restricted as asset_restricted, r.id as serial_id, r.status as serial_status, r.serial as serial_value, r.restricted as serial_restricted
        from job_task_slots s
        join job_tasks t on t.id = s.job_task_id
        left join lateral (select x.id, x.review_status, (x.restricted_reason is not null and x.restricted_released_at is null) as restricted
          from evidence_assets x where x.job_task_id = s.job_task_id and x.slot_no = s.slot_no and x.review_status not in ('superseded', 'duplicate_blocked')
          order by (x.review_status = 'accepted') desc, x.device_captured_at desc limit 1) a on true
        left join lateral (select y.id, y.status, y.serial, (y.restricted_reason is not null) as restricted
          from serial_records y where y.job_task_id = s.job_task_id and y.slot_no = s.slot_no and y.status <> 'superseded'
          order by (y.status = 'accepted') desc, y.captured_at desc limit 1) r on true
        where s.job_id = ${jobId}
        order by s.job_task_id, s.slot_no`),
    );
    const out = new Map<string, FieldSlot[]>();
    for (const r of rows) {
      const serialTask = r.evidence_type === 'serial_scan';
      let state: string;
      if (r.applicability === 'not_required') state = 'not_required';
      else if (serialTask ? r.serial_status === 'accepted' : r.review_status === 'accepted') state = 'accepted';
      else if (r.serial_status === 'duplicate') state = 'duplicate';
      else if (r.asset_restricted || r.serial_restricted) state = 'restricted';
      else if (['flagged', 'returned', 'on_hold'].includes(r.review_status ?? '') || ['returned', 'on_hold', 'rejected'].includes(r.serial_status ?? '')) state = 'flagged';
      else if (serialTask ? !!r.serial_id : !!(r.asset_id || r.serial_id)) state = 'received';
      else state = 'missing';
      const list = out.get(r.job_task_id) ?? [];
      list.push({
        slotId: r.id,
        slotNo: Number(r.slot_no),
        label: r.label,
        applicability: r.applicability,
        equipmentLineId: r.job_equipment_id,
        unitNo: r.unit_no === null ? null : Number(r.unit_no),
        moduleNo: r.module_no === null ? null : Number(r.module_no),
        subjectMemberId: r.subject_membership_id,
        state,
        assetId: r.asset_id,
        serialId: r.serial_id,
        serialValue: r.serial_value,
      });
      out.set(r.job_task_id, list);
    }
    return out;
  }

  private async dependencyMap(tx: Tx, work: WorkTask[]): Promise<Map<string, string[]>> {
    const defIds = [...new Set(work.map((t) => t.taskDefinitionId))];
    if (!defIds.length) return new Map();
    const deps = rowsOf<{ definition_id: string; depends_on_id: string }>(
      await tx.execute(sql`select definition_id, depends_on_id from task_dependencies where required and definition_id in (${sql.join(defIds.map((id) => sql`${id}`), sql`, `)})`),
    );
    const out = new Map<string, string[]>();
    for (const t of work) {
      const defs = deps.filter((d) => d.definition_id === t.taskDefinitionId).map((d) => d.depends_on_id);
      out.set(
        t.id,
        work.filter((x) => defs.includes(x.taskDefinitionId) && (!t.subjectMembershipId || !x.subjectMembershipId || x.subjectMembershipId === t.subjectMembershipId)).map((x) => x.id),
      );
    }
    return out;
  }

  private async packageTasks(tx: Tx, actor: Actor, job: FieldJob, work: WorkTask[], defaults: { radiusM: number; accuracyLimitM: number; maxFixAgeS: number }): Promise<FieldPackageTask[]> {
    const slots = await this.slotRows(tx, job.id);
    const deps = await this.dependencyMap(tx, work);
    return work.map((t) => this.taskOut(actor, job, t, slots.get(t.id) ?? [], deps.get(t.id) ?? [], defaults));
  }

  private taskOut(actor: Actor, job: FieldJob, t: WorkTask, slots: FieldSlot[], dependsOn: string[], defaults: { radiusM: number; accuracyLimitM: number; maxFixAgeS: number }): FieldPackageTask {
    const blocked = this.canCapture(actor) ? captureBlock(actor, job.status, t) : 'NOT_ASSIGNED_TASK';
    return {
      taskId: t.id,
      code: t.code,
      label: t.label,
      stage: t.stage,
      stageLabel: t.stageLabel,
      displayOrder: t.displayOrder,
      evidenceType: t.evidenceType,
      instruction: t.instructions,
      cameraDefault: t.cameraDefault,
      correctionPolicy: t.correctionPolicy,
      timeSensitive: t.timeSensitive,
      locationPolicy: taskLocationPolicy(t, defaults),
      acceptsBarcode: t.acceptsBarcode,
      groupCode: t.groupCode,
      groupLabel: t.groupLabel,
      handoffGroup: t.handoffGroup,
      requiredBefore: t.requiredBefore,
      applicability: t.applicability,
      notRequiredReason: t.notRequiredReason,
      requiredQuantity: t.required,
      received: t.received,
      acceptedQuantity: t.accepted,
      status: t.status,
      state: t.state,
      lockedReason: t.lockedReason,
      dependsOn,
      assigneeMemberId: t.assigneeMembershipId,
      assigneeName: t.assigneeName,
      subjectMemberId: t.subjectMembershipId,
      equipmentLineId: t.jobEquipmentId,
      dueAt: t.dueAt,
      stageClosedAt: t.stageClosedAt,
      isMine: isMine(actor, t),
      canCapture: !blocked,
      captureBlockedReason: blocked,
      openIssue: t.openIssue ? { issueId: t.openIssue.id, reference: t.openIssue.reference, kind: t.openIssue.kind, status: t.openIssue.status } : null,
      slots,
    };
  }

  // ================================================================== M05 / M34 / M36 checklist

  async checklist(actor: Actor, jobId: string, view: ChecklistView = 'mine'): Promise<FieldChecklistResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const work = await loadWork(tx, job.id);
      const listed = view === 'all' ? work : work.filter((t) => isMine(actor, t) || (t.evidenceType === 'location' && t.applicability === 'required'));
      const fieldTasks = listed.filter((t) => t.fieldCapture);
      const groups = new Map<string, { key: string; label: string; stage: string; order: number; tasks: WorkTask[] }>();
      for (const t of fieldTasks) {
        const key = t.groupCode ?? t.code;
        const g = groups.get(key) ?? { key, label: t.groupLabel ?? t.label, stage: t.stage, order: t.displayOrder, tasks: [] };
        g.tasks.push(t);
        g.order = Math.min(g.order, t.displayOrder);
        groups.set(key, g);
      }
      const out: FieldChecklistGroup[] = [...groups.values()]
        .sort((a, b) => a.order - b.order)
        .map((g) => {
          const applicable = g.tasks.filter((t) => t.applicability === 'required');
          const state: RequirementState = groupState(g.tasks.map((t) => t.state));
          const done = applicable.reduce((n, t) => n + Math.min(t.received, t.required), 0);
          const required = applicable.reduce((n, t) => n + t.required, 0);
          const issue = g.tasks.find((t) => t.openIssue)?.openIssue ?? null;
          return {
            key: g.key,
            label: g.label,
            stage: g.stage,
            order: g.order,
            taskIds: g.tasks.map((t) => t.id),
            done,
            required,
            synced: done,
            held: applicable.reduce((n, t) => n + t.held, 0),
            state,
            tone: STATE_TONES[state].tone,
            icon: STATE_TONES[state].icon,
            timeSensitive: g.tasks.some((t) => t.timeSensitive),
            notRequiredReason: state === 'not_required' ? (g.tasks.find((t) => t.notRequiredReason)?.notRequiredReason ?? null) : null,
            lockedReason: state === 'locked' ? (g.tasks.find((t) => t.lockedReason)?.lockedReason ?? null) : null,
            issueId: issue?.id ?? null,
          };
        });
      const me = firstRow<{ first_name: string; last_name: string }>(await tx.execute(sql`select first_name, last_name from users where id = ${actor.userId}`));
      const template = await this.template(tx, job.template_version_id);
      return {
        view,
        jobNumber: job.job_number,
        templateLabel: template ? `${template.label} v${template.versionNo}` : null,
        member: {
          name: `${me?.first_name ?? ''} ${me?.last_name ?? ''}`.trim(),
          initials: initials(me?.first_name, me?.last_name),
          jobRoles: job.my_roles,
          roleLabel: job.my_roles.map((r) => JOB_ROLE_LABELS[r as keyof typeof JOB_ROLE_LABELS] ?? r).join(' • '),
        },
        alertsCount: fieldTasks.filter((t) => t.openIssue).length,
        summary: progressOf(fieldTasks),
        groups: out,
        nextAction: nextAction(actor, { status: job.status, isLead: job.is_lead, canCapture: this.canCapture(actor) }, work),
      };
    });
  }

  // ================================================================== tasks (M07, M10, M49 targets; attempt history)

  private async taskJob(tx: Tx, actor: Actor, taskId: string): Promise<FieldJob> {
    assertFieldSession(actor);
    const row = firstRow<{ job_id: string }>(await tx.execute(sql`select job_id from job_tasks where id = ${taskId} and company_id = ${actor.companyId!}`));
    if (!row) throw new NotFoundError('task', 'Task not found.');
    try {
      return await loadFieldJob(tx, actor, row.job_id);
    } catch (e) {
      if (e instanceof NotFoundError) throw new NotFoundError('task', 'Task not found.');
      throw e;
    }
  }

  async task(actor: Actor, taskId: string): Promise<FieldTaskDetail> {
    return this.db.tx(async (tx) => {
      const job = await this.taskJob(tx, actor, taskId);
      const work = await loadWork(tx, job.id);
      const t = work.find((x) => x.id === taskId)!;
      const settings = await captureSettings(tx);
      const slots = (await this.slotRows(tx, job.id)).get(taskId) ?? [];
      const deps = await this.dependencyMap(tx, work);
      const lines = await this.equipment(tx, job.id);
      return {
        ...this.taskOut(actor, job, t, slots, deps.get(taskId) ?? [], settings.defaults),
        jobId: job.id,
        jobNumber: job.job_number,
        equipmentLine: lines.find((l) => l.equipmentLineId === t.jobEquipmentId) ?? null,
        currentAttemptId: t.currentAttemptId,
      };
    });
  }

  async taskHistory(actor: Actor, taskId: string): Promise<FieldTaskHistory> {
    return this.db.tx(async (tx) => {
      await this.taskJob(tx, actor, taskId);
      const rows = rowsOf<{
        id: string;
        attempt_no: number;
        kind: string;
        status: string;
        received_at: Date | string;
        submitted_at: Date | string | null;
        by_name: string | null;
        result_received_count: number | null;
        result_required_count: number | null;
        issue_reference: string | null;
        issue_reason_code: string | null;
      }>(
        await tx.execute(sql`select a.id, a.attempt_no, a.kind, a.status, a.received_at, a.submitted_at, nullif(btrim(u.first_name || ' ' || u.last_name), '') as by_name,
            a.result_received_count, a.result_required_count, i.reference as issue_reference, i.reason_code as issue_reason_code
          from task_attempts a left join users u on u.id = a.submitted_by left join review_issues i on i.id = a.issue_id
          where a.job_task_id = ${taskId} order by a.attempt_no`),
      );
      return {
        taskId,
        attempts: rows.map((r) => ({
          attemptId: r.id,
          attemptNo: Number(r.attempt_no),
          kind: r.kind,
          label: attemptLabel(Number(r.attempt_no), r.kind),
          status: r.status,
          receivedAt: new Date(r.received_at).toISOString(),
          submittedAt: isoOrNull(r.submitted_at),
          byName: r.by_name,
          receivedCount: r.result_received_count === null ? null : Number(r.result_received_count),
          requiredCount: r.result_required_count === null ? null : Number(r.result_required_count),
          issueReference: r.issue_reference,
          issueReasonCode: r.issue_reason_code,
        })),
      };
    });
  }

  // ================================================================== M33 site contacts

  async contacts(actor: Actor, jobId: string): Promise<FieldContactsResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      if (FIELD_LOCKED_JOB_STATUSES.has(job.status)) throw new NotFoundError('job', 'Job not found.');
      const phones = can(actor, 'customers.contact_details');
      const site = await this.site(tx, job.site_id);
      const customer = job.customer_id
        ? firstRow<{ display_name: string | null; mobile: string | null; phone: string | null }>(await tx.execute(sql`select display_name, mobile, phone from customers where id = ${job.customer_id}`))
        : null;
      const customerPhone = customer?.mobile ?? customer?.phone ?? null;
      const phoneOf = (e164: string | null) => (phones && e164 ? { e164, display: displayPhone(e164)! } : null);
      // Team phones are shared only when the company turns it on (C28 field.share_team_phone, default off).
      const share = firstRow<{ share: boolean }>(await tx.execute(sql`select coalesce((settings->>'fieldShareTeamPhone')::boolean, false) as share from companies where id = ${job.company_id}`));
      const teamPhoneOf = (e164: string | null) => (share?.share && e164 ? { e164, display: displayPhone(e164)! } : null);
      const officePhoneOf = (e164: string | null) => (e164 ? { e164, display: displayPhone(e164)! } : null);
      const team = await this.team(tx, job.id);
      const memberPhones = new Map(
        rowsOf<{ id: string; phone: string | null; mobile: string | null }>(
          await tx.execute(sql`select m.id, m.phone, u.mobile from memberships m join users u on u.id = m.user_id where m.id in (
            select membership_id from job_team where job_id = ${job.id} and status = 'active' and removed_at is null
            union select account_manager_membership_id from jobs where id = ${job.id} and account_manager_membership_id is not null)`),
        ).map((r) => [r.id, r.phone ?? r.mobile]),
      );
      const work = await loadWork(tx, job.id);
      const groups = new Map(
        rowsOf<{ code: string; label: string }>(
          await tx.execute(sql`select g.code, g.short_label as label from task_assignment_groups g where g.template_version_id = ${job.template_version_id}`),
        ).map((g) => [g.code, g.label]),
      );
      let companyContact: FieldContactsResponse['companyContact'] = null;
      if (job.account_manager_membership_id) {
        const m = await memberName(tx, job.account_manager_membership_id);
        if (m) {
          const [first, ...rest] = m.name.split(' ');
          companyContact = { userId: m.userId, name: m.name, initials: initials(first, rest.pop()), roleLabel: 'Account manager', phone: officePhoneOf(memberPhones.get(job.account_manager_membership_id) ?? null) };
        }
      }
      return {
        job: { jobNumber: job.job_number, name: job.name, suburb: site?.suburb ?? null, state: site?.state ?? null },
        customer: { name: customer?.display_name ?? null, phone: phoneOf(customerPhone), callable: phones && !!customerPhone },
        companyContact,
        team: team.map((m) => {
          const mine = work.filter((t) => t.assigneeMembershipId === m.memberId && t.applicability === 'required');
          const open = mine.filter((t) => t.state !== 'complete' && t.dueAt).map((t) => t.dueAt!).sort();
          const summary = [...new Set(mine.map((t) => (t.assignmentGroupCode ? (groups.get(t.assignmentGroupCode) ?? null) : null)).filter((v): v is string => !!v))];
          return {
            userId: m.userId,
            name: m.name,
            initials: m.initials,
            roleLabel: m.roleLabel,
            jobRoles: m.jobRoles,
            isLead: m.isLead,
            assignmentSummary: summary,
            dueAt: open[0] ?? null,
            phone: m.userId === actor.userId ? null : teamPhoneOf(memberPhones.get(m.memberId) ?? null),
          };
        }),
      };
    });
  }

  // ================================================================== M50 / M55 equipment line

  async equipmentLine(actor: Actor, jobId: string, lineId: string): Promise<FieldEquipmentResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const line = (await this.equipment(tx, job.id)).find((l) => l.equipmentLineId === lineId);
      if (!line) throw new NotFoundError('equipment', 'Equipment line not found.');
      const work = await loadWork(tx, job.id);
      const slots = await this.slotRows(tx, job.id);
      const rows = work
        .map((t) => ({ t, lineSlots: (slots.get(t.id) ?? []).filter((s) => s.equipmentLineId === lineId || (!s.equipmentLineId && t.jobEquipmentId === lineId)) }))
        .filter(({ t, lineSlots }) => t.fieldCapture && lineSlots.length > 0)
        .map(({ t, lineSlots }) => {
          const required = lineSlots.filter((s) => s.applicability === 'required');
          const done = required.filter((s) => s.state !== 'missing' && s.state !== 'duplicate').length;
          return {
            key: t.code,
            label: t.label,
            taskId: t.id,
            slotIds: lineSlots.map((s) => s.slotId),
            done,
            required: required.length,
            synced: done,
            state: t.state,
            serialValues: lineSlots.map((s) => s.serialValue).filter((v): v is string => !!v),
            isMine: isMine(actor, t),
            assigneeName: t.assigneeName,
          };
        });
      return { line, rows };
    });
  }
}

interface ListRow {
  id: string;
  job_number: string;
  name: string | null;
  job_type: string;
  status: string;
  installation_date: string | null;
  package_version: number;
  material_version: number;
  field_submitted_at: Date | string | null;
  unit_type: string | null;
  unit_number: string | null;
  street_number: string | null;
  street_name: string | null;
  street_type: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  formatted_address: string | null;
  customer_name: string | null;
  visit_id: string | null;
  visit_no: number | null;
  visit_type: string | null;
  visit_label: string | null;
  starts_at: Date | string | null;
  ends_at: Date | string | null;
  visit_status: string | null;
}
