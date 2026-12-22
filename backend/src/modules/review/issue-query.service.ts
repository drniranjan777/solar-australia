import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { likePattern } from '../../common/http/pagination';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { AccessLogService } from '../audit/access-log.service';
import { STAGE_LABELS } from '../checklists/checklist-vocabulary';
import { normaliseSerial } from '../evidence/capture-rules';
import { companyTimezone, iso, logFileAccess, previewTtlSeconds } from '../evidence/evidence-support';
import { JobListService } from '../jobs/job-list.service';
import { JobsService } from '../jobs/jobs.service';
import type { IssuesQueryDto, IssueTab, ReviewQueueQueryDto } from './dto/review.dto';
import type { IssueSummary, IssuesPage, ReviewQueueItem, ReviewQueuePage, SerialVerificationResponse } from './dto/review.response';
import { displayStatus, independentReviewConflict, longStamp, QUEUE_ITEM_ORDER, queueSubject, reasonLabel, shortStamp } from './review-rules';
import { companyRequiresIndependentReview, priorWork, reviewSettings } from './review-support';

interface SummaryRow {
  id: string;
  reference: string;
  job_id: string;
  job_number: string;
  suburb: string | null;
  kind: string;
  job_task_id: string | null;
  task_label: string | null;
  stage: string | null;
  target_label: string | null;
  reason_code: string;
  owner_membership_id: string | null;
  owner_user_id: string | null;
  owner_name: string | null;
  owner_role: string | null;
  due_at: Date | string | null;
  status: string;
  raised_at: Date | string;
  resubmitted_at: Date | string | null;
}

const TAB_WHERE: Record<IssueTab, SQL> = {
  open: sql`i.status = 'open' and i.kind <> 'hold'`,
  resubmitted: sql`i.status = 'resubmitted'`,
  compliance_hold: sql`((i.kind = 'hold' and i.status in ('open', 'under_assessment')) or (i.kind <> 'hold' and i.status = 'under_assessment'))`,
  overdue: sql`i.status = 'open' and i.due_at < now()`,
  closed: sql`i.status in ('resolved', 'cancelled')`,
};

const TAB_ORDER: Record<IssueTab, SQL> = {
  open: sql`i.due_at asc nulls last, i.raised_at`,
  resubmitted: sql`i.resubmitted_at asc nulls last`,
  compliance_hold: sql`i.raised_at asc`,
  overdue: sql`i.due_at asc`,
  closed: sql`i.resolved_at desc nulls last`,
};

const CAPTURE_LABELS: Record<string, string> = { barcode: 'Barcode scan', qr: 'QR scan', manual_correction: 'Manual correction' };
const CORRECTION_REASON_LABELS: Record<string, string> = { label_damaged: 'Label damaged', barcode_unreadable: 'Barcode unreadable', other: 'Other' };

/**
 * Cross-job reads of the review module: the job and company issue lists (C15 Issues panel, UI-CA-09),
 * the review queue (C18) and serial verification (C45). Lists follow jobs.read scope.
 */
@Injectable()
export class IssueQueryService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly accessLog: AccessLogService,
    private readonly storage: StorageService,
  ) {}

  async names(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((v): v is string => !!v))];
    if (!list.length) return new Map();
    const rows = rowsOf<{ id: string; name: string }>(
      await tx.execute(sql`select id, btrim(first_name || ' ' || last_name) as name from users where id in (${sql.join(list.map((id) => sql`${id}::uuid`), sql`, `)})`),
    );
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async summaries(tx: Tx, where: SQL, tz: string, page: { limit: number; offset: number; order: SQL }): Promise<IssueSummary[]> {
    const rows = rowsOf<SummaryRow>(
      await tx.execute(sql`
        select i.id, i.reference, i.job_id, j.job_number, s.suburb, i.kind, i.job_task_id, t.label as task_label, t.stage,
          case when i.job_task_id is null then null
               when cardinality(i.slot_ids) = 0 then t.label
               when cardinality(i.slot_ids) = 1 then (select coalesce(nullif(btrim(ts.label), ''), 'Item ' || lpad(ts.slot_no::text, 2, '0')) from job_task_slots ts where ts.id = i.slot_ids[1])
               else cardinality(i.slot_ids)::text || ' items' end as target_label,
          i.reason_code, i.owner_membership_id, ou.id as owner_user_id, nullif(btrim(ou.first_name || ' ' || ou.last_name), '') as owner_name,
          (select tm.job_role from job_team tm where tm.job_id = i.job_id and tm.membership_id = i.owner_membership_id order by tm.is_primary desc limit 1) as owner_role,
          i.due_at, i.status, i.raised_at, i.resubmitted_at
        from review_issues i
        join jobs j on j.id = i.job_id
        left join sites s on s.id = j.site_id
        left join job_tasks t on t.id = i.job_task_id
        left join memberships om on om.id = i.owner_membership_id
        left join users ou on ou.id = om.user_id
        where i.status <> 'draft' and ${where}
        order by ${page.order}
        limit ${page.limit} offset ${page.offset}`),
    );
    const now = Date.now();
    return rows.map((r) => ({
      issueId: r.id,
      issueNumber: r.reference,
      jobId: r.job_id,
      jobNumber: r.job_number,
      suburb: r.suburb,
      kind: r.kind,
      taskId: r.job_task_id,
      taskLabel: r.task_label,
      stageLabel: r.stage ? (STAGE_LABELS[r.stage as keyof typeof STAGE_LABELS] ?? r.stage) : null,
      targetLabel: r.target_label,
      reasonCode: r.reason_code,
      reasonLabel: reasonLabel(r.reason_code),
      assignee: r.owner_membership_id && r.owner_user_id
        ? { userId: r.owner_user_id, membershipId: r.owner_membership_id, name: r.owner_name ?? '', roleLabel: r.owner_role ? r.owner_role[0]!.toUpperCase() + r.owner_role.slice(1).replace(/_/g, ' ') : null }
        : null,
      dueAt: iso(r.due_at),
      dueLocal: shortStamp(r.due_at, tz),
      overdue: r.status === 'open' && !!r.due_at && new Date(r.due_at).getTime() < now,
      status: r.status,
      displayStatus: displayStatus(r.kind, r.status),
      raisedAt: new Date(r.raised_at).toISOString(),
      raisedLocal: shortStamp(r.raised_at, tz)!,
      resubmittedAt: iso(r.resubmitted_at),
    }));
  }

  /** UI-CA-09 Audit issues. */
  async issuesPage(actor: Actor, q: IssuesQueryDto): Promise<IssuesPage> {
    return this.db.tx(async (tx) => {
      const tz = await companyTimezone(tx, actor.companyId!);
      const tab = q.tab ?? 'open';
      const base: SQL[] = [JobListService.scopeSql(actor, 'j'), sql`i.company_id = ${actor.companyId!}`];
      if (q.q?.trim()) {
        const like = likePattern(q.q);
        base.push(sql`(i.reference ilike ${like} or j.job_number ilike ${like} or t.label ilike ${like} or s.suburb ilike ${like}
          or (ou.first_name || ' ' || ou.last_name) ilike ${like})`);
      }
      if (q.reasonCode) base.push(sql`i.reason_code = ${q.reasonCode}`);
      if (q.assigneeId) base.push(sql`i.owner_membership_id = ${q.assigneeId}`);
      if (q.dueFrom) base.push(sql`(i.due_at at time zone ${tz})::date >= ${q.dueFrom}::date`);
      if (q.dueTo) base.push(sql`(i.due_at at time zone ${tz})::date <= ${q.dueTo}::date`);
      const where = sql.join(base, sql` and `);
      const from = sql`from review_issues i join jobs j on j.id = i.job_id left join sites s on s.id = j.site_id left join job_tasks t on t.id = i.job_task_id
        left join memberships om on om.id = i.owner_membership_id left join users ou on ou.id = om.user_id`;
      const counts = firstRow<Record<IssueTab, number>>(
        await tx.execute(sql`select
            count(*) filter (where ${TAB_WHERE.open})::int as open,
            count(*) filter (where ${TAB_WHERE.resubmitted})::int as resubmitted,
            count(*) filter (where ${TAB_WHERE.compliance_hold})::int as compliance_hold,
            count(*) filter (where ${TAB_WHERE.overdue})::int as overdue,
            count(*) filter (where ${TAB_WHERE.closed})::int as closed
          ${from} where i.status <> 'draft' and ${where}`),
      );
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 25;
      const items = await this.summaries(tx, sql`${where} and ${TAB_WHERE[tab]}`, tz, { limit: pageSize, offset: (page - 1) * pageSize, order: TAB_ORDER[tab] });
      const c = { open: Number(counts?.open ?? 0), resubmitted: Number(counts?.resubmitted ?? 0), compliance_hold: Number(counts?.compliance_hold ?? 0), overdue: Number(counts?.overdue ?? 0), closed: Number(counts?.closed ?? 0) };
      // Filter options come from the issues in scope (jobs.read scope), not from the active filters.
      const scope = sql.join([JobListService.scopeSql(actor, 'j'), sql`i.company_id = ${actor.companyId!}`, sql`i.status <> 'draft'`], sql` and `);
      const reasonRows = rowsOf<{ reason_code: string }>(
        await tx.execute(sql`select distinct i.reason_code from review_issues i join jobs j on j.id = i.job_id where ${scope} and i.reason_code is not null`),
      );
      const assigneeRows = rowsOf<{ id: string; name: string }>(
        await tx.execute(sql`select distinct om.id, btrim(ou.first_name || ' ' || ou.last_name) as name
          from review_issues i join jobs j on j.id = i.job_id join memberships om on om.id = i.owner_membership_id join users ou on ou.id = om.user_id
          where ${scope} order by 2`),
      );
      const reasons = reasonRows.map((r) => ({ code: r.reason_code, label: reasonLabel(r.reason_code) })).sort((a, b) => a.label.localeCompare(b.label, 'en-AU'));
      const assignees = assigneeRows.map((r) => ({ membershipId: r.id, name: r.name }));
      return { items, page, pageSize, total: c[tab], counts: c, reasons, assignees, timezone: tz };
    });
  }

  // ================================================================== C18 review queue

  async reviewQueue(actor: Actor, q: ReviewQueueQueryDto): Promise<ReviewQueuePage> {
    return this.db.tx(async (tx) => {
      const tz = await companyTimezone(tx, actor.companyId!);
      const where: SQL[] = [
        JobListService.scopeSql(actor, 'j'),
        sql`qi.company_id = ${actor.companyId!}`,
        sql`qi.status = 'open'`,
        sql`j.status not in ('approved', 'exported', 'cancelled', 'draft')`,
        sql`(qi.item_type <> 'ready_for_approval' or j.status in ('in_review', 'field_submitted'))`,
      ];
      if (q.q?.trim()) {
        const like = likePattern(q.q);
        where.push(sql`(j.job_number ilike ${like} or c.display_name ilike ${like} or s.suburb ilike ${like} or (ru.first_name || ' ' || ru.last_name) ilike ${like})`);
      }
      if (q.reviewerId) where.push(sql`qi.reviewer_membership_id = ${q.reviewerId}`);
      if (q.state) where.push(sql`qi.item_type = ${q.state}`);
      if (q.installedFrom) where.push(sql`j.installation_date >= ${q.installedFrom}::date`);
      if (q.installedTo) where.push(sql`j.installation_date <= ${q.installedTo}::date`);
      const cond = sql.join(where, sql` and `);
      const from = sql`from review_queue_items qi join jobs j on j.id = qi.job_id left join customers c on c.id = j.customer_id left join sites s on s.id = j.site_id
        left join memberships rm on rm.id = qi.reviewer_membership_id left join users ru on ru.id = rm.user_id`;
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 50;
      const total = Number(firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n ${from} where ${cond}`))?.n ?? 0);
      const order = sql.raw(`array_position(array[${QUEUE_ITEM_ORDER.map((t) => `'${t}'`).join(', ')}]::text[], qi.item_type)`);
      const rows = rowsOf<{
        id: string;
        item_type: string;
        job_id: string;
        job_number: string;
        suburb: string | null;
        blocking: boolean;
        waiting_since: Date | string;
        source_type: string;
        source_id: string;
        job_task_id: string | null;
        reviewer_membership_id: string | null;
        reviewer_user_id: string | null;
        reviewer_name: string | null;
        installation_date: string | null;
      }>(
        await tx.execute(sql`select qi.id, qi.item_type, qi.job_id, j.job_number, s.suburb, qi.blocking, qi.waiting_since, qi.source_type, qi.source_id, qi.job_task_id,
            qi.reviewer_membership_id, ru.id as reviewer_user_id, nullif(btrim(ru.first_name || ' ' || ru.last_name), '') as reviewer_name, j.installation_date::text as installation_date
          ${from} where ${cond}
          order by qi.blocking desc, ${order}, qi.waiting_since asc, qi.id
          limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      // Source details are batch-loaded per source type (one query each, not one per queue row).
      const idsOf = (type: string): string[] => [...new Set(rows.filter((r) => r.source_type === type).map((r) => r.source_id))];
      const inList = (ids: string[]) => sql.join(ids.map((id) => sql`${id}`), sql`, `);
      const issueIds = idsOf('issue');
      const assetIds = idsOf('asset');
      const serialIds = idsOf('serial_record');
      const documentIds = idsOf('document');
      const taskIds = [...new Set(rows.map((r) => r.job_task_id).filter((id): id is string => !!id))];
      const issueInfo = new Map(
        (issueIds.length
          ? rowsOf<{ id: string; task_label: string | null; slot_label: string | null }>(
              await tx.execute(sql`select i.id, t.label as task_label,
                  case when cardinality(i.slot_ids) = 1 then (select coalesce(nullif(btrim(ts.label), ''), 'Item ' || lpad(ts.slot_no::text, 2, '0')) from job_task_slots ts where ts.id = i.slot_ids[1]) end as slot_label
                from review_issues i left join job_tasks t on t.id = i.job_task_id where i.id in (${inList(issueIds)})`),
            )
          : []
        ).map((x) => [x.id, x]),
      );
      const assetInfo = new Map(
        (assetIds.length
          ? rowsOf<{ id: string; accuracy_m: string | null; distance_m: string | null; radius_policy_m: number | null; accuracy_limit_m: number | null; location_status: string; has_position: boolean }>(
              await tx.execute(sql`select id, accuracy_m, distance_m, radius_policy_m, accuracy_limit_m, location_status, latitude is not null as has_position from evidence_assets where id in (${inList(assetIds)})`),
            )
          : []
        ).map((x) => [x.id, x]),
      );
      const serialAsset = new Map(
        (serialIds.length
          ? rowsOf<{ id: string; asset_id: string | null }>(await tx.execute(sql`select id, coalesce(label_asset_id, frame_asset_id) as asset_id from serial_records where id in (${inList(serialIds)})`))
          : []
        ).map((x) => [x.id, x.asset_id]),
      );
      const documentTitle = new Map(
        (documentIds.length ? rowsOf<{ id: string; title: string }>(await tx.execute(sql`select id, title from job_documents where id in (${inList(documentIds)})`)) : []).map((x) => [x.id, x.title]),
      );
      const taskLabels = new Map(
        (taskIds.length ? rowsOf<{ id: string; label: string }>(await tx.execute(sql`select id, label from job_tasks where id in (${inList(taskIds)})`)) : []).map((x) => [x.id, x.label]),
      );
      const items: ReviewQueueItem[] = [];
      let located = 0;
      for (const r of rows) {
        let issueId: string | null = null;
        let assetId: string | null = null;
        let documentId: string | null = null;
        let slotLabel: string | null = null;
        let taskLabel: string | null = null;
        let docLabel: string | null = null;
        let accuracyM: number | null = null;
        let distanceM: number | null = null;
        let radiusM: number | null = null;
        let accuracyLimitM: number | null = null;
        let locationStatus: string | null = null;
        let hasPosition: boolean | null = null;
        if (r.source_type === 'issue') {
          issueId = r.source_id;
          const i = issueInfo.get(r.source_id);
          taskLabel = i?.task_label ?? null;
          slotLabel = i?.slot_label ?? null;
        } else if (r.source_type === 'asset') {
          assetId = r.source_id;
          const a = assetInfo.get(r.source_id);
          accuracyM = a?.accuracy_m === null || a?.accuracy_m === undefined ? null : Number(a.accuracy_m);
          distanceM = a?.distance_m === null || a?.distance_m === undefined ? null : Number(a.distance_m);
          radiusM = a?.radius_policy_m ?? null;
          accuracyLimitM = a?.accuracy_limit_m ?? null;
          locationStatus = a?.location_status ?? null;
          hasPosition = a ? !!a.has_position : null;
          if (distanceM !== null) located += 1;
        } else if (r.source_type === 'serial_record') {
          assetId = serialAsset.get(r.source_id) ?? null;
        } else if (r.source_type === 'document') {
          documentId = r.source_id;
          docLabel = documentTitle.get(r.source_id) ?? null;
        }
        if (r.job_task_id && !taskLabel) taskLabel = taskLabels.get(r.job_task_id) ?? null;
        items.push({
          itemId: r.id,
          itemType: r.item_type,
          jobId: r.job_id,
          jobNumber: r.job_number,
          suburb: r.suburb,
          subject: queueSubject(r.item_type, { slotLabel, taskLabel, docLabel }),
          blocking: !!r.blocking,
          waitingSince: new Date(r.waiting_since).toISOString(),
          waitingLocal: shortStamp(r.waiting_since, tz)!,
          sourceType: r.source_type,
          sourceId: r.source_id,
          issueId,
          assetId,
          documentId,
          target: this.target(r.item_type, r.job_id, { issueId, assetId, documentId }),
          reviewer: r.reviewer_membership_id && r.reviewer_user_id ? { userId: r.reviewer_user_id, membershipId: r.reviewer_membership_id, name: r.reviewer_name ?? '', roleLabel: null } : null,
          installationDate: r.installation_date,
          accuracyM,
          distanceM,
          radiusM,
          accuracyLimitM,
          locationStatus,
          hasPosition,
        });
      }
      if (located) await this.accessLog.record({ subjectType: 'evidence_asset', itemCount: located, dataKinds: ['distance'], purpose: 'review_queue', endpoint: 'GET /review-queue' }, tx);
      const reviewers = rowsOf<{ id: string; name: string }>(
        await tx.execute(sql`select distinct rm.id, btrim(ru.first_name || ' ' || ru.last_name) as name
          from review_queue_items qi join memberships rm on rm.id = qi.reviewer_membership_id join users ru on ru.id = rm.user_id
          where qi.company_id = ${actor.companyId!} and qi.status = 'open' order by 2`),
      );
      return { items, page, pageSize, total, reviewers: reviewers.map((r) => ({ membershipId: r.id, name: r.name })), timezone: tz };
    });
  }

  private target(itemType: string, jobId: string, ids: { issueId: string | null; assetId: string | null; documentId: string | null }): string {
    switch (itemType) {
      case 'resubmission':
        return `/jobs/${jobId}/audit/${ids.issueId}/review`;
      case 'compliance_hold':
      case 'field_request':
        return `/jobs/${jobId}/audit/${ids.issueId}`;
      case 'document_review':
        return `/jobs/${jobId}/documents?highlight=${ids.documentId}`;
      case 'location_flag':
      case 'duplicate_serial':
      case 'restricted_review':
        return ids.assetId ? `/jobs/${jobId}/photos/${ids.assetId}` : `/jobs/${jobId}/photos`;
      case 'signature_expired':
      case 'signature_declined':
      case 'signing_renewal':
        return `/jobs/${jobId}/signatures`;
      case 'ready_for_approval':
        // C19 Report and export carries "Approve report", the fee quote and the export.
        return `/jobs/${jobId}/report`;
      default:
        return `/jobs/${jobId}`;
    }
  }

  // ================================================================== C45 serial verification

  async serialVerification(actor: Actor, jobId: string, serialId: string): Promise<SerialVerificationResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const r = firstRow<{
        id: string;
        row_version: number;
        status: string;
        serial: string;
        normalized_serial: string;
        decoded_value: string | null;
        capture_method: string;
        correction_reason: string | null;
        correction_note: string | null;
        captured_at: Date | string;
        server_received_at: Date | string;
        duplicate_scope: string | null;
        duplicate_job: string | null;
        label_asset_id: string | null;
        frame_asset_id: string | null;
        captured_by: string;
        attempt_id: string;
        model: string | null;
        slot_label: string | null;
        slot_no: number;
      }>(
        await tx.execute(sql`select r.id, r.row_version, r.status, r.serial, r.normalized_serial, r.decoded_value, r.capture_method, r.correction_reason, r.correction_note,
            r.captured_at, r.server_received_at, r.duplicate_scope, dj.job_number as duplicate_job, r.label_asset_id, r.frame_asset_id, r.captured_by, r.attempt_id,
            e.snapshot->>'model' as model, ts.label as slot_label, r.slot_no
          from serial_records r
          left join job_equipment e on e.id = r.job_equipment_id
          left join job_task_slots ts on ts.job_task_id = r.job_task_id and ts.slot_no = r.slot_no
          left join serial_records d on d.id = r.duplicate_of_id
          left join jobs dj on dj.id = d.job_id
          where r.id = ${serialId} and r.job_id = ${job.id} and r.company_id = ${job.companyId}`),
      );
      if (!r) throw new NotFoundError('serial', 'Serial record not found.');
      const tz = await companyTimezone(tx, job.companyId);
      const { pairs } = await reviewSettings(tx);
      const own = await priorWork(tx, job.id, actor.userId, r.attempt_id);
      const ownWork = r.captured_by === actor.userId || independentReviewConflict('evidence.review', own, pairs, await companyRequiresIndependentReview(tx, job.companyId));
      const names = await this.names(tx, [r.captured_by]);
      const duplicate = r.status === 'duplicate' || r.duplicate_scope !== null;
      // C45 source label preview: the label photo (else the scan frame), as a short-lived inline link.
      const labelAssetId = r.label_asset_id ?? r.frame_asset_id;
      let labelPreview: { url: string; expiresAt: Date } | null = null;
      if (labelAssetId) {
        const a = firstRow<{ preview_key: string | null }>(await tx.execute(sql`select preview_key from evidence_assets where id = ${labelAssetId} and job_id = ${job.id}`));
        if (a?.preview_key) {
          labelPreview = await this.storage.signedDownloadUrl(a.preview_key, { expiresInSeconds: await previewTtlSeconds(tx), disposition: 'inline', contentType: 'image/jpeg' });
          await logFileAccess(tx, actor, { resourceType: 'evidence_preview', resourceIds: [labelAssetId], jobId: job.id, purpose: 'serial_verification', expiresAt: labelPreview.expiresAt });
        }
      }
      return {
        serialId: r.id,
        rowVersion: Number(r.row_version),
        status: r.status,
        model: r.model,
        slotLabel: r.slot_label?.trim() || `Item ${String(r.slot_no).padStart(2, '0')}`,
        labelAssetId: r.label_asset_id,
        frameAssetId: r.frame_asset_id,
        labelPreviewUrl: labelPreview?.url ?? null,
        labelPreviewExpiresAt: labelPreview ? labelPreview.expiresAt.toISOString() : null,
        decodedValue: r.decoded_value,
        registerValue: r.serial,
        mismatch: r.decoded_value !== null && normaliseSerial(r.decoded_value) !== r.normalized_serial,
        originalCaptureAt: new Date(r.captured_at).toISOString(),
        originalCaptureLocal: longStamp(r.captured_at, tz)!,
        receivedAt: new Date(r.server_received_at).toISOString(),
        receivedLocal: longStamp(r.server_received_at, tz)!,
        duplicateCheck: !duplicate ? 'clear' : r.duplicate_scope === 'platform' ? 'possible_duplicate_external' : r.duplicate_scope === 'job' ? 'duplicate_in_job' : 'duplicate_in_company',
        duplicateJobNumber: r.duplicate_scope === 'platform' ? null : r.duplicate_job,
        captureMethod: r.capture_method,
        captureMethodLabel: CAPTURE_LABELS[r.capture_method] ?? r.capture_method,
        correctionReason: r.correction_reason ? (CORRECTION_REASON_LABELS[r.correction_reason] ?? r.correction_reason) : null,
        correctionNote: r.correction_note,
        capturedBy: { userId: r.captured_by, name: names.get(r.captured_by) ?? '' },
        ownWork,
      };
    });
  }
}
