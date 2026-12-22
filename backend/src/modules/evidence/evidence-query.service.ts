import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { can, scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern } from '../../common/http/pagination';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { LocationStatus, TaskStage } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { STAGE_LABELS } from '../checklists/checklist-vocabulary';
import type { JobRow } from '../jobs/job-types';
import { JobListService } from '../jobs/job-list.service';
import { JobsService } from '../jobs/jobs.service';
import { attemptLabel, CAPTURE_METHOD_LABELS, locationReason, overlayState, RESTRICTED_REASON_LABELS, viewerTitle } from './capture-rules';
import type { EvidenceListQueryDto, EvidenceReviewQueryDto, GallerySection } from './dto/evidence.dto';
import type {
  AllowedDecision,
  EvidenceReviewPage,
  EvidenceViewerResponse,
  GalleryItem,
  GalleryResponse,
  SerialRegisterLine,
  SerialRegisterResponse,
  SignedUrlResponse,
} from './dto/evidence.response';
import { companyTimezone, iso, localStamp, logFileAccess, num, previewTtlSeconds } from './evidence-support';
import { LOCKED_JOB_STATUSES } from './evidence.service';

interface GalleryRow {
  id: string;
  reference: string;
  caption: string | null;
  kind: string;
  job_task_id: string;
  code: string;
  task_label: string;
  stage: TaskStage;
  slot_no: number;
  slot_label: string | null;
  device_captured_at: Date | string;
  captured_by_name: string | null;
  distance_m: number | null;
  radius_policy_m: number | null;
  location_status: LocationStatus;
  has_position: boolean;
  accuracy_known: boolean;
  review_status: string;
  restricted_reason: string | null;
  restricted_released_at: Date | string | null;
  location_exception_accepted: boolean;
  quality_flags: string[] | null;
  sha256: string;
  device_sha256: string;
  preview_key: string | null;
  row_version: number;
  serial: string | null;
}

const FIELD_ROLES = sql`('installer', 'field_lead', 'technician', 'electrician')`;
const LIVE_ASSET = sql`a.review_status not in ('superseded')`;
const RESTRICTED = sql`(a.restricted_reason is not null and a.restricted_released_at is null)`;

function encodeCursor(at: Date | string, id: string): string {
  return Buffer.from(JSON.stringify({ t: new Date(at).toISOString(), id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { t: string; id: string } {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { t?: unknown; id?: unknown };
    if (typeof v.t === 'string' && typeof v.id === 'string' && /^[0-9a-f-]{36}$/i.test(v.id) && !Number.isNaN(Date.parse(v.t))) return { t: v.t, id: v.id };
  } catch {
    /* fall through */
  }
  throw ValidationFailedError.field('cursor', 'The list position is no longer valid. Reload the gallery.');
}

const allowed = (ok: boolean, reason: string | null = null, noteRequired?: boolean): AllowedDecision => ({ allowed: ok, reason: ok ? null : reason, ...(noteRequired !== undefined ? { noteRequired } : {}) });

/**
 * Read models of evidence for the Company Admin portal: C13 gallery (with missing slots and the serial
 * register of C11), the C14/C39/C41/C42 viewer, signed file links (originals logged and permissioned)
 * and the UI-CA-06 evidence review list. Every response that discloses coordinates, maps or distances
 * writes the location access log (BRD p14-39).
 */
/** C13 sections: attendance selfies (task_definitions.evidence_section) versus every other tile. */
function sectionSql(section: GallerySection, definitionId: SQL): SQL {
  const attendance = sql`exists (select 1 from task_definitions sd where sd.id = ${definitionId} and sd.evidence_section = 'attendance')`;
  return section === 'attendance' ? attendance : sql`not ${attendance}`;
}

@Injectable()
export class EvidenceQueryService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
    private readonly accessLog: AccessLogService,
  ) {}

  /** evidence.view_original at assigned scope covers only jobs the reader is on. */
  private async canViewOriginal(tx: Tx, actor: Actor, jobId: string): Promise<boolean> {
    const scope = scopeOf(actor, 'evidence.view_original');
    if (scope === 'company') return true;
    if (scope === 'assigned') return !!firstRow(await tx.execute(sql`select 1 from job_team where job_id = ${jobId} and user_id = ${actor.userId} and status <> 'removed' limit 1`));
    return false;
  }

  // ================================================================== C13 gallery

  async gallery(actor: Actor, jobId: string, q: EvidenceListQueryDto): Promise<GalleryResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const tz = await companyTimezone(tx, job.companyId);
      const limit = q.limit ?? 24;
      const where: SQL[] = [sql`a.job_id = ${job.id}`, LIVE_ASSET];
      if (q.stage) where.push(sql`t.stage = ${q.stage}`);
      if (q.taskId) where.push(sql`a.job_task_id = ${q.taskId}`);
      if (q.installerId) where.push(sql`a.membership_id = ${q.installerId}`);
      if (q.equipmentLineId) where.push(sql`coalesce(s.job_equipment_id, t.job_equipment_id) = ${q.equipmentLineId}`);
      if (q.section) where.push(sectionSql(q.section, sql`t.task_definition_id`));
      if (q.status === 'synced') where.push(sql`not ${RESTRICTED} and (a.location_status = 'ok' or a.location_exception_accepted)`);
      if (q.status === 'pending_review') where.push(sql`a.review_status = 'pending' and not ${RESTRICTED}`);
      if (q.status === 'accepted') where.push(sql`a.review_status = 'accepted'`);
      if (q.status === 'flagged') where.push(sql`a.review_status in ('flagged', 'on_hold')`);
      if (q.status === 'returned') where.push(sql`a.review_status = 'returned'`);
      if (q.status === 'restricted') where.push(RESTRICTED);
      if (q.q?.trim()) {
        const like = likePattern(q.q);
        where.push(sql`(a.reference ilike ${like} or a.caption ilike ${like} or s.label ilike ${like} or t.code ilike ${like} or t.label ilike ${like}
          or exists (select 1 from serial_records sr where sr.frame_asset_id = a.id and sr.serial ilike ${like}))`);
      }
      if (q.cursor) {
        const c = decodeCursor(q.cursor);
        where.push(sql`(a.device_captured_at, a.id) < (${c.t}::timestamptz, ${c.id}::uuid)`);
      }
      const rows = rowsOf<GalleryRow>(
        await tx.execute(sql`
          select a.id, a.reference, a.caption, a.kind, a.job_task_id, t.code, t.label as task_label, t.stage, a.slot_no, s.label as slot_label,
            a.device_captured_at, nullif(btrim(u.first_name || ' ' || u.last_name), '') as captured_by_name, a.distance_m, a.radius_policy_m,
            a.location_status, a.latitude is not null as has_position, a.accuracy_m is not null as accuracy_known,
            a.review_status, a.restricted_reason, a.restricted_released_at, a.location_exception_accepted, a.quality_flags,
            a.sha256, a.device_sha256, a.preview_key, a.row_version,
            (select r.serial from serial_records r where (r.frame_asset_id = a.id or r.label_asset_id = a.id) and r.status <> 'superseded' order by r.captured_at desc limit 1) as serial
          from evidence_assets a
          join job_tasks t on t.id = a.job_task_id
          left join job_task_slots s on s.job_task_id = a.job_task_id and s.slot_no = a.slot_no
          left join users u on u.id = a.captured_by
          where ${sql.join(where, sql` and `)}
          order by a.device_captured_at desc, a.id desc
          limit ${limit + 1}`),
      );
      const page = rows.slice(0, limit);
      const ttl = await previewTtlSeconds(tx);
      const previews = new Map<string, { url: string; expiresAt: Date }>();
      for (const r of page) {
        if (r.preview_key) previews.set(r.id, await this.storage.signedDownloadUrl(r.preview_key, { expiresInSeconds: ttl, disposition: 'inline', contentType: 'image/jpeg' }));
      }
      if (previews.size) {
        const first = [...previews.values()][0]!;
        await logFileAccess(tx, actor, { resourceType: 'evidence_preview', resourceIds: [...previews.keys()], jobId: job.id, purpose: 'evidence_gallery', expiresAt: first.expiresAt });
      }
      const items: GalleryItem[] = page.map((r) => ({
        assetId: r.id,
        reference: r.reference,
        caption: r.caption ?? r.reference,
        kind: r.kind,
        taskId: r.job_task_id,
        taskCode: r.code,
        taskLabel: r.task_label,
        stage: r.stage,
        stageLabel: STAGE_LABELS[r.stage] ?? r.stage,
        slotNo: r.slot_no,
        slotLabel: r.slot_label,
        capturedAt: iso(r.device_captured_at)!,
        capturedAtLocal: localStamp(r.device_captured_at, tz),
        capturedByName: r.captured_by_name,
        distanceM: num(r.distance_m),
        radiusM: num(r.radius_policy_m),
        locationStatus: r.location_status,
        overlayState: overlayState({ restrictedReason: r.restricted_reason, restrictedReleasedAt: r.restricted_released_at, locationStatus: r.location_status, locationExceptionAccepted: r.location_exception_accepted, hasPosition: r.has_position, accuracyKnown: r.accuracy_known }),
        reviewStatus: r.review_status,
        restrictedReason: r.restricted_reason && !r.restricted_released_at ? r.restricted_reason : null,
        flags: r.quality_flags ?? [],
        integrityOk: r.sha256 === r.device_sha256,
        serial: r.serial,
        previewUrl: previews.get(r.id)?.url ?? null,
        rowVersion: Number(r.row_version),
      }));
      const withDistance = items.filter((i) => i.distanceM !== null).length;
      await this.accessLog.record({ subjectType: 'evidence_asset', itemCount: withDistance, dataKinds: ['distance'], purpose: 'evidence_gallery', jobId: job.id, endpoint: 'GET /jobs/:jobId/evidence' }, tx);

      const counts = firstRow<Record<string, number>>(
        await tx.execute(sql`
          select count(*)::int as total,
            count(*) filter (where a.review_status = 'pending' and not ${RESTRICTED})::int as pending,
            count(*) filter (where a.review_status = 'accepted')::int as accepted,
            count(*) filter (where a.review_status in ('flagged', 'on_hold', 'returned'))::int as flagged,
            count(*) filter (where ${RESTRICTED})::int as restricted,
            count(*) filter (where a.location_status <> 'ok' and not a.location_exception_accepted and a.review_status not in ('accepted'))::int as location
          from evidence_assets a where a.job_id = ${job.id} and ${LIVE_ASSET}`),
      );
      const site = firstRow<{ ok: boolean }>(await tx.execute(sql`select (latitude is not null and pin_version >= 1) as ok from sites where id = ${job.siteId}`));
      return {
        items,
        nextCursor: rows.length > limit ? encodeCursor(page.at(-1)!.device_captured_at, page.at(-1)!.id) : null,
        counts: {
          total: Number(counts?.total ?? 0),
          pendingReview: Number(counts?.pending ?? 0),
          accepted: Number(counts?.accepted ?? 0),
          flagged: Number(counts?.flagged ?? 0),
          restricted: Number(counts?.restricted ?? 0),
          locationAttention: Number(counts?.location ?? 0),
        },
        missingSlots: await this.missingSlots(tx, job, q.section),
        serialRegister: await this.serialRegisterFor(tx, job, tz),
        filters: await this.filters(tx, job.id),
        timezone: tz,
        sitePinConfirmed: !!site?.ok,
        canReview: can(actor, 'evidence.review') && !LOCKED_JOB_STATUSES.has(job.status),
        canViewOriginal: await this.canViewOriginal(tx, actor, job.id),
        jobVersion: job.materialVersion,
      };
    });
  }

  private async missingSlots(tx: Tx, job: JobRow, section?: GallerySection): Promise<GalleryResponse['missingSlots']> {
    const rows = rowsOf<{ task_id: string; code: string; label: string; stage: TaskStage; slot_no: number; slot_label: string | null; time_sensitive: boolean; stage_closed_at: Date | null }>(
      await tx.execute(sql`
        select t.id as task_id, t.code, t.label, t.stage, s.slot_no, s.label as slot_label, d.time_sensitive, t.stage_closed_at
        from job_task_slots s
        join job_tasks t on t.id = s.job_task_id
        join task_definitions d on d.id = t.task_definition_id
        where t.job_id = ${job.id} and t.applicability = 'required' and s.applicability = 'required'
          and t.evidence_type in ('photo', 'selfie', 'serial_scan', 'label_photo')
          and ${section ? sectionSql(section, sql`t.task_definition_id`) : sql`true`}
          and not exists (select 1 from evidence_assets a where a.job_task_id = s.job_task_id and a.slot_no = s.slot_no and a.review_status not in ('superseded', 'duplicate_blocked'))
          and not exists (select 1 from serial_records r where r.job_task_id = s.job_task_id and r.slot_no = s.slot_no and r.status not in ('superseded', 'rejected'))
        order by t.display_order, s.slot_no
        limit 200`),
    );
    const fieldDone = ['field_submitted', 'in_review', 'correction', 'approved', 'exported'].includes(job.status);
    return rows.map((r) => ({
      taskId: r.task_id,
      taskCode: r.code,
      taskLabel: r.label,
      slotNo: r.slot_no,
      slotLabel: r.slot_label,
      stageLabel: STAGE_LABELS[r.stage] ?? r.stage,
      historic: !!r.time_sensitive && (!!r.stage_closed_at || fieldDone),
    }));
  }

  private async filters(tx: Tx, jobId: string): Promise<GalleryResponse['filters']> {
    const stages = rowsOf<{ stage: TaskStage }>(await tx.execute(sql`select distinct t.stage, min(t.display_order) over (partition by t.stage) as o from job_tasks t where t.job_id = ${jobId} and t.evidence_type in ('photo', 'selfie', 'serial_scan', 'label_photo') order by o`));
    const seen = new Set<string>();
    const installers = rowsOf<{ membership_id: string; name: string }>(
      await tx.execute(sql`select distinct m.membership_id, btrim(u.first_name || ' ' || u.last_name) as name from job_team m join users u on u.id = m.user_id
        where m.job_id = ${jobId} and m.job_role in ${FIELD_ROLES} order by name`),
    );
    const tasks = rowsOf<{ id: string; code: string; label: string }>(
      await tx.execute(sql`select id, code, label from job_tasks where job_id = ${jobId} and evidence_type in ('photo', 'selfie', 'serial_scan', 'label_photo') and applicability = 'required' order by display_order`),
    );
    const lines = rowsOf<{ id: string; label: string; category: string }>(
      await tx.execute(sql`select id, category, nullif(btrim(coalesce(snapshot ->> 'brand', '') || ' ' || coalesce(snapshot ->> 'model', '')), '') as label from job_equipment where job_id = ${jobId} and removed_at is null order by line_no`),
    );
    return {
      stages: stages.filter((s) => (seen.has(s.stage) ? false : (seen.add(s.stage), true))).map((s) => ({ value: s.stage, label: STAGE_LABELS[s.stage] ?? s.stage })),
      installers: installers.map((i) => ({ value: i.membership_id, label: i.name })),
      tasks: tasks.map((t) => ({ value: t.id, label: `${t.code} • ${t.label}` })),
      equipmentLines: lines.map((l) => ({ value: l.id, label: l.label ?? l.category })),
    };
  }

  // ================================================================== C11 serial register

  async serialRegister(actor: Actor, jobId: string): Promise<SerialRegisterResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      return this.serialRegisterFor(tx, job, await companyTimezone(tx, job.companyId));
    });
  }

  private async serialRegisterFor(tx: Tx, job: JobRow, tz: string): Promise<SerialRegisterResponse> {
    const lines = rowsOf<{ line_id: string; category: string; product_label: string | null; task_id: string; task_label: string; required: number }>(
      await tx.execute(sql`
        select coalesce(s.job_equipment_id, t.job_equipment_id) as line_id, e.category,
          nullif(btrim(coalesce(e.snapshot ->> 'brand', '') || ' ' || coalesce(e.snapshot ->> 'model', '')), '') as product_label,
          t.id as task_id, t.label as task_label, count(*) filter (where s.applicability = 'required' and t.applicability = 'required')::int as required
        from job_task_slots s
        join job_tasks t on t.id = s.job_task_id
        join job_equipment e on e.id = coalesce(s.job_equipment_id, t.job_equipment_id)
        where t.job_id = ${job.id} and t.evidence_type = 'serial_scan'
        group by 1, 2, 3, 4, 5, e.line_no, t.display_order
        order by e.line_no, t.display_order`),
    );
    const serials = rowsOf<{
      id: string;
      job_equipment_id: string;
      job_task_id: string;
      serial: string;
      slot_no: number;
      slot_label: string | null;
      status: string;
      format_check: string;
      capture_method: string;
      symbology: string | null;
      duplicate_scope: string | null;
      restricted_reason: string | null;
      captured_at: Date | string;
      name: string | null;
      frame_asset_id: string;
      label_asset_id: string | null;
      correction_note: string | null;
      row_version: number;
    }>(
      await tx.execute(sql`
        select r.id, r.job_equipment_id, r.job_task_id, r.serial, r.slot_no, s.label as slot_label, r.status, r.format_check, r.capture_method, r.symbology,
          r.duplicate_scope, r.restricted_reason, r.captured_at, nullif(btrim(u.first_name || ' ' || u.last_name), '') as name, r.frame_asset_id, r.label_asset_id,
          r.correction_note, r.row_version
        from serial_records r
        left join job_task_slots s on s.job_task_id = r.job_task_id and s.slot_no = r.slot_no
        left join users u on u.id = r.captured_by
        where r.job_id = ${job.id} and r.status <> 'superseded'
        order by r.slot_no, r.captured_at`),
    );
    const out: SerialRegisterLine[] = lines.map((l) => {
      const mine = serials.filter((s) => s.job_equipment_id === l.line_id && s.job_task_id === l.task_id);
      const live = mine.filter((s) => ['pending_review', 'accepted', 'returned', 'on_hold', 'duplicate'].includes(s.status));
      const capturedSlots = new Set(live.map((s) => s.slot_no)).size;
      return {
        equipmentLineId: l.line_id,
        category: l.category,
        productLabel: l.product_label ?? l.category,
        taskId: l.task_id,
        taskLabel: l.task_label,
        required: Number(l.required),
        captured: capturedSlots,
        accepted: mine.filter((s) => s.status === 'accepted').length,
        missing: Math.max(0, Number(l.required) - capturedSlots),
        duplicates: mine.filter((s) => s.status === 'duplicate' || s.duplicate_scope !== null).length,
        serials: mine.map((s) => ({
          serialId: s.id,
          serial: s.serial,
          slotNo: s.slot_no,
          slotLabel: s.slot_label,
          status: s.status,
          formatCheck: s.format_check,
          captureMethod: s.capture_method,
          symbology: s.symbology,
          duplicateScope: s.duplicate_scope,
          restrictedReason: s.restricted_reason,
          capturedAt: iso(s.captured_at)!,
          capturedAtLocal: localStamp(s.captured_at, tz),
          capturedByName: s.name,
          frameAssetId: s.frame_asset_id,
          labelAssetId: s.label_asset_id,
          correctionNote: s.correction_note,
          rowVersion: Number(s.row_version),
        })),
      };
    });
    return {
      lines: out,
      required: out.reduce((n, l) => n + l.required, 0),
      captured: out.reduce((n, l) => n + l.captured, 0),
      accepted: out.reduce((n, l) => n + l.accepted, 0),
      timezone: tz,
    };
  }

  // ================================================================== C14 / C39 / C41 / C42 viewer

  async viewer(actor: Actor, jobId: string, assetId: string): Promise<EvidenceViewerResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const tz = await companyTimezone(tx, job.companyId);
      const a = firstRow<Record<string, any>>(
        await tx.execute(sql`
          select a.*, t.code, t.label as task_label, t.stage, t.evidence_type, t.status as task_status, t.required_quantity, t.accepted_quantity,
            d.viewer_title, d.checklist_group_label, d.label as def_label, s.label as slot_label,
            nullif(btrim(u.first_name || ' ' || u.last_name), '') as captured_by_name,
            nullif(btrim(rv.first_name || ' ' || rv.last_name), '') as reviewed_by_name,
            nullif(btrim(coalesce(dv.platform, '') || ' ' || coalesce(dv.model, '')), '') as device_label
          from evidence_assets a
          join job_tasks t on t.id = a.job_task_id
          join task_definitions d on d.id = t.task_definition_id
          left join job_task_slots s on s.job_task_id = a.job_task_id and s.slot_no = a.slot_no
          left join users u on u.id = a.captured_by
          left join users rv on rv.id = a.reviewed_by
          left join devices dv on dv.id = a.device_id
          where a.id = ${assetId} and a.job_id = ${job.id}`),
      );
      if (!a) throw new NotFoundError('evidence', 'Evidence not found.');
      const serial = firstRow<Record<string, any>>(
        await tx.execute(sql`
          select r.*, (select j2.job_number from serial_records d2 join jobs j2 on j2.id = d2.job_id where d2.id = r.duplicate_of_id) as duplicate_job_number,
            nullif(btrim(coalesce(e.snapshot ->> 'brand', '') || ' ' || coalesce(e.snapshot ->> 'model', '')), '') as product_label
          from serial_records r left join job_equipment e on e.id = r.job_equipment_id
          where (r.frame_asset_id = ${a.id} or r.label_asset_id = ${a.id}) and r.status <> 'superseded'
          order by r.captured_at desc limit 1`),
      );
      const attempts = rowsOf<Record<string, any>>(
        await tx.execute(sql`
          select ta.id, ta.attempt_no, ta.kind, ta.status, x.id as asset_id, x.reference, x.review_status, x.device_captured_at
          from task_attempts ta
          join lateral (select id, reference, review_status, device_captured_at from evidence_assets x where x.attempt_id = ta.id and x.slot_no = ${a.slot_no} and x.kind = ${a.kind}
            order by x.device_captured_at desc limit 1) x on true
          where ta.job_task_id = ${a.job_task_id}
          order by ta.attempt_no`),
      );
      const decisions = rowsOf<Record<string, any>>(
        await tx.execute(sql`
          select d.decision, d.reason, d.reason_code, d.created_at, d.bulk_decision_id, nullif(btrim(u.first_name || ' ' || u.last_name), '') as name
          from review_decisions d left join users u on u.id = d.reviewer_id
          where d.asset_id = ${a.id} or (${serial?.id ?? null}::uuid is not null and d.serial_record_id = ${serial?.id ?? null}::uuid)
          order by d.created_at desc limit 50`),
      );
      const neighbours = firstRow<{ prev: string | null; next: string | null }>(
        await tx.execute(sql`
          select
            (select id from evidence_assets x where x.job_id = ${job.id} and x.review_status <> 'superseded' and (x.device_captured_at, x.id) > (${a.device_captured_at}::timestamptz, ${a.id}::uuid)
              order by x.device_captured_at, x.id limit 1) as prev,
            (select id from evidence_assets x where x.job_id = ${job.id} and x.review_status <> 'superseded' and (x.device_captured_at, x.id) < (${a.device_captured_at}::timestamptz, ${a.id}::uuid)
              order by x.device_captured_at desc, x.id desc limit 1) as next`),
      );
      const openIssue = !!firstRow(await tx.execute(sql`select 1 from review_issues where asset_id = ${a.id} and status in ('open', 'resubmitted', 'under_assessment') limit 1`));

      let preview: { url: string; expiresAt: Date } | null = null;
      if (a.preview_key) {
        preview = await this.storage.signedDownloadUrl(a.preview_key, { expiresInSeconds: await previewTtlSeconds(tx), disposition: 'inline', contentType: 'image/jpeg' });
        await logFileAccess(tx, actor, { resourceType: 'evidence_preview', resourceIds: [a.id], jobId: job.id, purpose: 'evidence_review', expiresAt: preview.expiresAt });
      }
      const hasCoordinates = a.latitude !== null || a.site_latitude !== null;
      const kinds: Array<'coordinates' | 'map' | 'distance'> = [];
      if (hasCoordinates) kinds.push('coordinates', 'map');
      if (a.distance_m !== null || a.device_distance_m !== null) kinds.push('distance');
      if (kinds.length) await this.accessLog.record({ subjectType: 'evidence_asset', subjectId: a.id, dataKinds: kinds, purpose: 'evidence_review', jobId: job.id, endpoint: 'GET /jobs/:jobId/evidence/:assetId' }, tx);

      const locked = LOCKED_JOB_STATUSES.has(job.status);
      const reviewer = can(actor, 'evidence.review');
      const restricted = !!a.restricted_reason && !a.restricted_released_at;
      const integrityOk = a.sha256 === a.device_sha256;
      const own = a.captured_by === actor.userId;
      const locationOk = a.location_status === 'ok';
      let acceptReason: string | null = null;
      if (!reviewer) acceptReason = 'You don’t have permission to accept evidence.';
      else if (locked) acceptReason = 'This job’s evidence is locked.';
      else if (a.review_status !== 'pending' && a.review_status !== 'flagged') acceptReason = `This item is ${String(a.review_status).replace(/_/g, ' ')}.`;
      else if (own) acceptReason = 'You captured this item, so someone else must accept it.';
      else if (restricted) acceptReason = 'Release this capture from restricted review first.';
      else if (!integrityOk) acceptReason = 'The checksum does not match the device’s, so it can’t be accepted.';
      else if (openIssue) acceptReason = 'A correction request is open for this item.';
      const viewOriginal = await this.canViewOriginal(tx, actor, job.id);
      const distance = num(a.distance_m);
      const radius = num(a.radius_policy_m);
      const required = Number(a.required_quantity);
      return {
        assetId: a.id,
        reference: a.reference,
        title: viewerTitle({ viewerTitle: a.viewer_title, label: a.def_label ?? a.task_label }, { slotNo: a.slot_no, label: a.slot_label }, required),
        caption: a.caption ?? a.reference,
        kind: a.kind,
        job: { id: job.id, jobNumber: job.jobNumber, status: job.status, version: job.rowVersion, locked },
        task: {
          id: a.job_task_id,
          code: a.code,
          label: a.task_label,
          stage: a.stage,
          stageLabel: STAGE_LABELS[a.stage as TaskStage] ?? a.stage,
          groupLabel: a.checklist_group_label ?? null,
          evidenceType: a.evidence_type,
          status: a.task_status,
          requiredQuantity: required,
          acceptedQuantity: Number(a.accepted_quantity),
        },
        slot: { slotNo: a.slot_no, label: a.slot_label },
        capture: {
          captureSource: a.capture_source,
          methodLabel: CAPTURE_METHOD_LABELS[a.capture_source] ?? a.capture_source,
          deviceCapturedAt: iso(a.device_captured_at)!,
          deviceLocalTime: a.device_local_time,
          capturedAtLocal: localStamp(a.device_captured_at, tz),
          serverReceivedAt: iso(a.server_received_at)!,
          serverReceivedAtLocal: localStamp(a.server_received_at, tz),
          clockDriftS: num(a.clock_drift_s),
          capturedByName: a.captured_by_name,
          deviceLabel: a.device_label,
          appVersion: a.app_version,
          connectivity: a.connectivity,
          cameraFacing: a.camera_facing,
          widthPx: num(a.width_px),
          heightPx: num(a.height_px),
          contentType: a.content_type,
          byteSize: Number(a.byte_size),
        },
        location: {
          status: a.location_status,
          reason: locationReason(a.location_status, { maxFixAgeS: num(a.max_fix_age_s) }),
          latitude: num(a.latitude),
          longitude: num(a.longitude),
          accuracyM: num(a.accuracy_m),
          fixAgeS: num(a.fix_age_s),
          fixAt: iso(a.fix_at),
          provider: a.location_provider,
          mock: !!a.mock_location,
          siteLatitude: num(a.site_latitude),
          siteLongitude: num(a.site_longitude),
          sitePinVersion: num(a.site_pin_version),
          distanceM: distance,
          deviceDistanceM: num(a.device_distance_m),
          radiusM: radius,
          accuracyLimitM: num(a.accuracy_limit_m),
          maxFixAgeS: num(a.max_fix_age_s),
          withinRadius: distance === null || radius === null ? null : distance <= radius,
          exceptionAccepted: !!a.location_exception_accepted,
        },
        integrity: { sha256: a.sha256, deviceSha256: a.device_sha256, matches: integrityOk },
        serial: serial
          ? {
              serialId: serial.id,
              serial: serial.serial,
              decodedValue: serial.decoded_value,
              captureMethod: serial.capture_method,
              symbology: serial.symbology,
              formatCheck: serial.format_check,
              serialPattern: serial.serial_pattern_applied,
              status: serial.status,
              duplicateScope: serial.duplicate_scope,
              duplicateJobNumber: serial.duplicate_job_number ?? null,
              correctionReason: serial.correction_reason,
              correctionNote: serial.correction_note,
              productLabel: serial.product_label,
              rowVersion: Number(serial.row_version),
            }
          : null,
        attempts: attempts.map((t) => ({
          attemptId: t.id,
          attemptNo: Number(t.attempt_no),
          label: attemptLabel(Number(t.attempt_no), t.kind),
          status: t.status,
          assetId: t.asset_id,
          assetReference: t.reference,
          reviewStatus: t.review_status,
          capturedAt: iso(t.device_captured_at),
          capturedAtLocal: t.device_captured_at ? localStamp(t.device_captured_at, tz) : null,
          current: t.asset_id === a.id,
        })),
        decisions: decisions.map((d) => ({
          decision: d.decision,
          reviewerName: d.name,
          decidedAt: iso(d.created_at)!,
          decidedAtLocal: localStamp(d.created_at, tz),
          note: d.reason,
          reasonCode: d.reason_code,
          bulk: !!d.bulk_decision_id,
        })),
        reviewStatus: a.review_status,
        reviewNote: a.review_note,
        reviewedByName: a.reviewed_by_name,
        reviewedAt: iso(a.reviewed_at),
        overlayState: overlayState({ restrictedReason: a.restricted_reason, restrictedReleasedAt: a.restricted_released_at, locationStatus: a.location_status, locationExceptionAccepted: !!a.location_exception_accepted, hasPosition: a.latitude !== null, accuracyKnown: a.accuracy_m !== null }),
        restrictedReason: a.restricted_reason,
        restrictedReasonLabel: a.restricted_reason ? (RESTRICTED_REASON_LABELS[a.restricted_reason] ?? a.restricted_reason) : null,
        restrictedReleased: !!a.restricted_released_at,
        flags: a.quality_flags ?? [],
        supersededByAssetId: a.superseded_by_asset_id,
        previewUrl: preview?.url ?? null,
        previewExpiresAt: preview ? preview.expiresAt.toISOString() : null,
        previousAssetId: neighbours?.prev ?? null,
        nextAssetId: neighbours?.next ?? null,
        allowed: {
          accept: allowed(acceptReason === null, acceptReason, !locationOk),
          flag: allowed(reviewer && !locked && (a.review_status === 'pending' || a.review_status === 'accepted'), !reviewer ? 'You don’t have permission to review evidence.' : locked ? 'This job’s evidence is locked.' : 'Only pending or accepted items can be flagged.'),
          release: allowed(reviewer && !locked && restricted && !own, !restricted ? 'Not held for restricted review.' : own ? 'You captured this item.' : 'You can’t release this capture.', true),
          viewOriginal: allowed(viewOriginal, 'You don’t have permission to view originals.'),
          export: allowed(viewOriginal, 'You don’t have permission to export originals.'),
        },
        rowVersion: Number(a.row_version),
        timezone: tz,
      };
    });
  }

  // ================================================================== signed file links

  async file(actor: Actor, jobId: string, assetId: string, variant: 'preview' | 'original'): Promise<SignedUrlResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const a = firstRow<{ id: string; reference: string; storage_key: string; preview_key: string | null; content_type: string }>(
        await tx.execute(sql`select id, reference, storage_key, preview_key, content_type from evidence_assets where id = ${assetId} and job_id = ${job.id}`),
      );
      if (!a) throw new NotFoundError('evidence', 'Evidence not found.');
      const original = await this.canViewOriginal(tx, actor, job.id);
      const wantsOriginal = variant === 'original' || !a.preview_key;
      if (wantsOriginal && !original) {
        throw new ForbiddenError(variant === 'original' ? 'You don’t have permission to view original evidence.' : 'The preview is still being prepared.', variant === 'original' ? 'FORBIDDEN' : 'PREVIEW_NOT_READY');
      }
      StorageService.assertTenantKey(job.companyId, wantsOriginal ? a.storage_key : a.preview_key!);
      const ext = a.content_type === 'image/png' ? 'png' : a.content_type === 'image/heic' ? 'heic' : 'jpg';
      const link = wantsOriginal
        ? await this.storage.signedDownloadUrl(a.storage_key, {
            expiresInSeconds: await previewTtlSeconds(tx),
            filename: `${a.reference}.${ext}`,
            disposition: variant === 'original' ? 'attachment' : 'inline',
            contentType: a.content_type,
          })
        : await this.storage.signedDownloadUrl(a.preview_key!, { expiresInSeconds: await previewTtlSeconds(tx), disposition: 'inline', contentType: 'image/jpeg', filename: `${a.reference}-preview.jpg` });
      await logFileAccess(tx, actor, { resourceType: wantsOriginal ? 'evidence_original' : 'evidence_preview', resourceIds: [a.id], jobId: job.id, purpose: variant === 'original' ? 'original_download' : 'evidence_review', expiresAt: link.expiresAt });
      return { url: link.url, expiresAt: link.expiresAt.toISOString(), variant: wantsOriginal ? 'original' : 'preview', originalServed: wantsOriginal && variant === 'preview' };
    });
  }

  // ================================================================== UI-CA-06 evidence review

  async evidenceReview(actor: Actor, q: EvidenceReviewQueryDto): Promise<EvidenceReviewPage> {
    return this.db.tx(async (tx) => {
      const tz = await companyTimezone(tx, actor.companyId!);
      const where: SQL[] = [JobListService.scopeSql(actor), sql`j.status not in ('draft', 'cancelled')`, sql`j.assigned_at is not null`];
      if (q.q?.trim()) {
        const like = likePattern(q.q);
        where.push(sql`(j.job_number ilike ${like} or j.reference ilike ${like} or c.display_name ilike ${like} or s.suburb ilike ${like} or s.formatted_address ilike ${like})`);
      }
      if (q.jobType) where.push(sql`j.job_type = ${q.jobType}`);
      if (q.installerId) where.push(sql`exists (select 1 from job_team it where it.job_id = j.id and it.status <> 'removed' and it.membership_id = ${q.installerId})`);
      if (q.installedFrom) where.push(sql`j.installation_date >= ${q.installedFrom}`);
      if (q.installedTo) where.push(sql`j.installation_date <= ${q.installedTo}`);
      // Set-based per-job counters: the scoped jobs once, then one grouped aggregate per source table (no
      // correlated subqueries per job). Used by the tab counts and the page below.
      const base = sql`
        with scoped as (
          select j.id from jobs j
          left join customers c on c.id = j.customer_id
          left join sites s on s.id = j.site_id
          where ${sql.join(where, sql` and `)}
        ),
        task_agg as (
          select t.job_id, sum(t.required_quantity)::int as required, sum(t.accepted_quantity)::int as accepted
          from job_tasks t join scoped sc on sc.id = t.job_id
          where t.applicability = 'required' and t.evidence_type in ('photo', 'selfie', 'serial_scan', 'label_photo')
          group by t.job_id
        ),
        asset_agg as (
          select a.job_id,
            count(*) filter (where a.review_status = 'pending' and not (a.restricted_reason is not null and a.restricted_released_at is null))::int as pending,
            count(*) filter (where a.review_status in ('flagged', 'returned', 'on_hold'))::int as flagged,
            count(*) filter (where a.restricted_reason is not null and a.restricted_released_at is null and a.review_status <> 'superseded')::int as restricted,
            count(*) filter (where a.location_status <> 'ok' and not a.location_exception_accepted and a.review_status not in ('superseded', 'accepted'))::int as location_flags
          from evidence_assets a join scoped sc on sc.id = a.job_id
          group by a.job_id
        ),
        serial_agg as (
          select r.job_id,
            count(*) filter (where r.status = 'pending_review' and r.restricted_reason is null)::int as pending,
            count(*) filter (where r.status in ('returned', 'on_hold'))::int as flagged,
            count(*) filter (where r.restricted_reason is not null and r.status not in ('superseded', 'rejected'))::int as restricted,
            count(*) filter (where r.status = 'duplicate')::int as duplicates
          from serial_records r join scoped sc on sc.id = r.job_id
          group by r.job_id
        ),
        received_agg as (
          select x.job_id, count(*)::int as received from (
            select a.job_id, a.job_task_id, a.slot_no from evidence_assets a join scoped sc on sc.id = a.job_id join job_tasks t on t.id = a.job_task_id
              where a.review_status not in ('superseded', 'duplicate_blocked') and t.applicability = 'required'
            union select r.job_id, r.job_task_id, r.slot_no from serial_records r join scoped sc on sc.id = r.job_id where r.status not in ('superseded', 'rejected')) x
          group by x.job_id
        ),
        stats as (
          select sc.id,
            coalesce(ta.required, 0)::int as required,
            coalesce(ta.accepted, 0)::int as accepted,
            coalesce(ra.received, 0)::int as received,
            (coalesce(aa.pending, 0) + coalesce(sa.pending, 0))::int as pending,
            (coalesce(aa.flagged, 0) + coalesce(sa.flagged, 0))::int as flagged,
            (coalesce(aa.restricted, 0) + coalesce(sa.restricted, 0))::int as restricted,
            coalesce(aa.location_flags, 0)::int as location_flags,
            coalesce(sa.duplicates, 0)::int as duplicates
          from scoped sc
          left join task_agg ta on ta.job_id = sc.id
          left join asset_agg aa on aa.job_id = sc.id
          left join serial_agg sa on sa.job_id = sc.id
          left join received_agg ra on ra.job_id = sc.id
        )`;
      const tabSql: Record<string, SQL> = {
        needs_review: sql`x.pending > 0`,
        flagged: sql`(x.flagged + x.restricted + x.location_flags + x.duplicates) > 0`,
        missing: sql`x.received < x.required and j.status in ('in_progress', 'field_submitted', 'in_review', 'correction', 'on_hold')`,
        complete: sql`x.required > 0 and x.accepted >= x.required`,
        all: sql`true`,
      };
      const tab = q.tab ?? 'needs_review';
      const countRow = firstRow<Record<string, number>>(
        await tx.execute(sql`${base} select
            count(*) filter (where ${tabSql.needs_review})::int as needs_review,
            count(*) filter (where ${tabSql.flagged})::int as flagged,
            count(*) filter (where ${tabSql.missing})::int as missing,
            count(*) filter (where ${tabSql.complete})::int as complete,
            count(*)::int as all
          from stats x join jobs j on j.id = x.id`),
      );
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 25;
      const rows = rowsOf<Record<string, any>>(
        await tx.execute(sql`${base}
          select j.id, j.job_number, j.reference, j.job_type, j.status, j.installation_date, j.dc_kw, j.estimated_stcs, c.display_name as customer_name, s.formatted_address,
            (select string_agg(btrim(u.first_name || ' ' || u.last_name), ', ' order by tm.is_primary desc, u.first_name) from job_team tm join users u on u.id = tm.user_id
              where tm.job_id = j.id and tm.status <> 'removed' and tm.job_role in ${FIELD_ROLES}) as installer_names,
            x.required, x.accepted, x.received, x.pending, x.flagged, x.restricted, x.location_flags, x.duplicates
          from stats x join jobs j on j.id = x.id
          left join customers c on c.id = j.customer_id
          left join sites s on s.id = j.site_id
          where ${tabSql[tab]}
          order by (x.pending + x.flagged + x.restricted + x.duplicates) desc, j.installation_date desc nulls last, j.job_sequence_no desc
          limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      const installers = rowsOf<{ membership_id: string; name: string }>(
        await tx.execute(sql`select distinct tm.membership_id, btrim(u.first_name || ' ' || u.last_name) as name from job_team tm join users u on u.id = tm.user_id
          join jobs j on j.id = tm.job_id where ${JobListService.scopeSql(actor)} and tm.status <> 'removed' and tm.job_role in ${FIELD_ROLES} order by name limit 200`),
      );
      const counts = {
        needs_review: Number(countRow?.needs_review ?? 0),
        flagged: Number(countRow?.flagged ?? 0),
        missing: Number(countRow?.missing ?? 0),
        complete: Number(countRow?.complete ?? 0),
        all: Number(countRow?.all ?? 0),
      };
      return {
        items: rows.map((r) => ({
          jobId: r.id,
          jobNumber: r.job_number,
          reference: r.reference,
          customerName: r.customer_name,
          siteAddress: r.formatted_address,
          jobType: r.job_type,
          pvCapacityKw: num(r.dc_kw),
          estimatedStcs: num(r.estimated_stcs),
          required: Number(r.required),
          received: Math.min(Number(r.received), Number(r.required)),
          accepted: Number(r.accepted),
          pendingReview: Number(r.pending),
          flagged: Number(r.flagged),
          restricted: Number(r.restricted),
          locationFlags: Number(r.location_flags),
          duplicateSerials: Number(r.duplicates),
          status: r.status,
          installationDate: r.installation_date ? String(r.installation_date).slice(0, 10) : null,
          installerNames: r.installer_names,
        })),
        page,
        pageSize,
        total: counts[tab],
        counts,
        installers: installers.map((i) => ({ value: i.membership_id, label: i.name })),
        timezone: tz,
      };
    });
  }
}
