import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { formatLocalTime } from '../../common/utils/dates';
import { geodesicMetres, isValidLatLng } from '../../common/utils/geo';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { fieldCheckIns, jobs, jobTasks, jobVisits, reviewIssues, reviewQueueItems, siteReviewRequests } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { evaluateLocation, type DeviceFix } from '../evidence/capture-rules';
import { appliedPolicy, captureSettings } from '../evidence/evidence-support';
import { JobsService } from '../jobs/jobs.service';
import type { CheckInDto, SiteReviewRequestDto } from './dto/field.dto';
import type { FieldCheckInResponse, FieldSiteReviewResponse } from './dto/field.response';
import { assertFieldSession, loadFieldJob, membersWithPermission } from './field-access';
import { checkInAccepted, evaluateCheckIn, FIELD_WORK_JOB_STATUSES, num, offsetMinutes } from './field-rules';

type CheckInRow = typeof fieldCheckIns.$inferSelect;

/** M30 reason labels shown to reviewers (field-app-2 M30 site_review mode). */
const SITE_REVIEW_REASON_LABELS: Record<string, string> = {
  pin_incorrect: 'Site pin is in the wrong place',
  gps_unreliable: 'GPS is unreliable at this site',
  other: 'Other',
};

interface PinRow {
  id: string;
  version_no: number;
  latitude: number;
  longitude: number;
  current: boolean;
  site_timezone: string | null;
}

interface JobForCheckIn {
  id: string;
  company_id: string;
  job_number: string;
  status: string;
  material_version: number;
  site_id: string | null;
  reviewer_membership_id: string | null;
  /** The caller's membership left the job (offline capture received afterwards). */
  removed_at: Date | string | null;
}

/**
 * Site check-in (M06, CHK-01) and site review requests (M09 / M30 site_review). The server evaluates the
 * device fix against the confirmed pin version the device held, with the task's location policy (else the
 * platform settings). The fix is stored exactly as reported; the job pin is never substituted for a
 * missing measurement (BRD p9). Both calls are idempotent on the device's client id (offline queue).
 */
@Injectable()
export class FieldCheckInsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly accessLog: AccessLogService,
    private readonly notifier: NotifierService,
    private readonly refs: ReferenceService,
    private readonly jobs: JobsService,
  ) {}

  /**
   * The job for an arrival: an active member always; a member removed after the device recorded the
   * arrival offline is accepted for the record (flag assignment_removed, never satisfying CHK-01). Anyone
   * else gets 404.
   */
  private async jobFor(tx: Tx, actor: Actor, jobId: string, deviceTimeUtc: Date | null): Promise<JobForCheckIn> {
    try {
      const j = await loadFieldJob(tx, actor, jobId);
      return { id: j.id, company_id: j.company_id, job_number: j.job_number, status: j.status, material_version: j.material_version, site_id: j.site_id, reviewer_membership_id: j.reviewer_membership_id, removed_at: null };
    } catch (e) {
      if (!(e instanceof NotFoundError) || !deviceTimeUtc) throw e;
      const former = firstRow<JobForCheckIn>(
        await tx.execute(sql`select j.id, j.company_id, j.job_number, j.status, j.material_version, j.site_id, j.reviewer_membership_id, max(x.removed_at) as removed_at
          from jobs j join job_team x on x.job_id = j.id and x.user_id = ${actor.userId} and x.membership_id = ${actor.membershipId!} and x.removed_at is not null and x.notified_at is not null
          where j.id = ${jobId} and j.company_id = ${actor.companyId!}
            and not exists (select 1 from job_team y where y.job_id = j.id and y.membership_id = ${actor.membershipId!} and y.status = 'active' and y.removed_at is null)
          group by j.id`),
      );
      if (!former || !former.removed_at || deviceTimeUtc.getTime() >= new Date(former.removed_at).getTime()) throw e;
      return { ...former, material_version: Number(former.material_version) };
    }
  }

  /** The pin version the device measured against (must belong to the job's site), else the confirmed pin. */
  private async pinFor(tx: Tx, siteId: string | null, pinVersionId: string | undefined): Promise<PinRow> {
    if (!siteId) throw new BusinessRuleError('SITE_PIN_NOT_CONFIRMED', 'This job has no confirmed site pin. Ask the office to confirm the site location.');
    const row = firstRow<PinRow>(
      await tx.execute(sql`select p.id, p.version_no, p.latitude, p.longitude, (p.id = s.current_pin_history_id) as current, s.timezone as site_timezone
        from sites s join site_pin_history p on p.site_id = s.id
        where s.id = ${siteId} and ${pinVersionId ? sql`p.id = ${pinVersionId}` : sql`p.id = s.current_pin_history_id and s.pin_status <> 'unconfirmed'`}`),
    );
    if (!row) {
      if (pinVersionId) throw ValidationFailedError.field('sitePinVersionId', 'This pin version does not belong to the job site.');
      throw new BusinessRuleError('SITE_PIN_NOT_CONFIRMED', 'This job has no confirmed site pin. Ask the office to confirm the site location.');
    }
    return { ...row, version_no: Number(row.version_no), latitude: Number(row.latitude), longitude: Number(row.longitude) };
  }

  private fix(dto: { fix?: CheckInDto['fix'] }): DeviceFix | null {
    if (!dto.fix) return null;
    return { lat: dto.fix.lat, lng: dto.fix.lng, accuracyM: dto.fix.accuracyM, fixAgeS: dto.fix.fixAgeS ?? null, mock: dto.fix.mock ?? false };
  }

  // ================================================================== check-ins (M06)

  async checkIn(actor: Actor, jobId: string, dto: CheckInDto): Promise<FieldCheckInResponse> {
    assertFieldSession(actor);
    const deviceTimeUtc = new Date(dto.deviceTime);
    if (Number.isNaN(deviceTimeUtc.getTime())) throw ValidationFailedError.field('deviceTime', 'deviceTime must be a valid date and time.');
    const tzOffset = offsetMinutes(dto.deviceTime);
    if (tzOffset < -840 || tzOffset > 840) throw ValidationFailedError.field('deviceTime', 'The UTC offset of deviceTime is not valid.');
    return this.db.tx(async (tx) => {
      const job = await this.jobFor(tx, actor, jobId, deviceTimeUtc);
      const [existing] = await tx.select().from(fieldCheckIns).where(and(eq(fieldCheckIns.companyId, actor.companyId!), eq(fieldCheckIns.clientCheckInId, dto.clientCheckInId)));
      if (existing) {
        if (existing.jobId !== job.id || existing.userId !== actor.userId) throw new ConflictError('CLIENT_ID_IN_USE', 'This check-in id was already used for another record.');
        return this.response(tx, existing, job.status, true);
      }
      if (!FIELD_WORK_JOB_STATUSES.has(job.status)) throw new BusinessRuleError('JOB_NOT_ACTIVE', 'This job is not open for field work.');
      const pin = await this.pinFor(tx, job.site_id, dto.sitePinVersionId);
      const task = firstRow<{ id: string; location_policy: Parameters<typeof appliedPolicy>[0] }>(
        await tx.execute(sql`select t.id, d.location_policy from job_tasks t join task_definitions d on d.id = t.task_definition_id
          where t.job_id = ${job.id} and t.evidence_type = 'location' and t.applicability = 'required' order by t.display_order limit 1`),
      );
      const settings = await captureSettings(tx);
      const policy = appliedPolicy(task?.location_policy ?? null, settings.defaults);
      const fix = this.fix(dto);
      const evaluation = evaluateLocation(fix, { lat: pin.latitude, lng: pin.longitude }, policy, dto.locationPermission ?? 'granted');
      const review = firstRow<{ id: string }>(
        await tx.execute(sql`select r.id from site_review_requests r left join review_issues i on i.site_review_request_id = r.id
          where r.job_id = ${job.id} and r.raised_by = ${actor.userId} and r.site_pin_history_id = ${pin.id}
            and (r.check_in_client_id = ${dto.clientCheckInId} or i.status in ('open', 'resubmitted', 'under_assessment'))
          order by r.server_received_at desc limit 1`),
      );
      const now = new Date();
      const clockDriftS = dto.clockDriftS ?? (dto.connectivity === 'online' ? Math.round((deviceTimeUtc.getTime() - now.getTime()) / 1000) : null);
      const result = evaluateCheckIn({
        evaluation,
        siteReviewPending: !!review,
        deviceDistanceM: dto.distanceMDevice ?? null,
        distanceMismatchM: settings.distanceMismatchM,
        clockDriftS,
        clockDriftToleranceS: settings.clockDriftToleranceS,
        deviceAheadS: (deviceTimeUtc.getTime() - now.getTime()) / 1000,
        versionChanged: dto.jobVersion !== job.material_version || !pin.current,
        assignmentRemoved: !!job.removed_at,
      });
      const visitId = await this.visitFor(tx, actor, job.id, dto.visitId);
      const validFix = !!fix && isValidLatLng({ lat: fix.lat, lng: fix.lng });
      // Without a stored measurement the only honest outcomes are "no fix" or a pending site review.
      if (!validFix && result.status !== 'no_fix' && result.status !== 'review_requested') {
        result.status = 'no_fix';
        if (!result.flags.includes('no_fix')) result.flags.push('no_fix');
      }
      const [row] = await tx
        .insert(fieldCheckIns)
        .values({
          companyId: job.company_id,
          jobId: job.id,
          siteId: job.site_id!,
          visitId,
          jobTaskId: task?.id ?? null,
          userId: actor.userId,
          membershipId: actor.membershipId!,
          deviceId: actor.deviceId!,
          clientCheckInId: dto.clientCheckInId,
          latitude: validFix ? fix!.lat : null,
          longitude: validFix ? fix!.lng : null,
          accuracyM: validFix && fix!.accuracyM !== null ? String(fix!.accuracyM) : null,
          fixTimeUtc: dto.fix?.fixAt ? new Date(dto.fix.fixAt) : null,
          fixAgeS: dto.fix?.fixAgeS !== undefined && dto.fix?.fixAgeS !== null ? Math.round(dto.fix.fixAgeS) : null,
          provider: dto.fix?.provider ?? null,
          isMock: !!dto.fix?.mock,
          deviceTime: dto.deviceTime,
          deviceTimeUtc,
          deviceTzOffsetMin: tzOffset,
          sitePinHistoryId: pin.id,
          sitePinVersionNo: pin.version_no,
          distanceMDevice: dto.distanceMDevice !== undefined ? dto.distanceMDevice.toFixed(2) : null,
          distanceMServer: evaluation.distanceM !== null ? evaluation.distanceM.toFixed(2) : null,
          radiusM: Math.round(policy.radiusM),
          accuracyLimitM: Math.round(policy.accuracyLimitM),
          maxFixAgeS: Math.round(policy.maxFixAgeS),
          withinRadius: evaluation.withinRadius,
          accuracyOk: evaluation.accuracyWithinLimit,
          status: result.status,
          flags: result.flags,
          clockDriftS,
          connectivity: dto.connectivity,
          jobMaterialVersion: dto.jobVersion,
          siteReviewRequestId: result.status === 'review_requested' ? review!.id : null,
        })
        .returning();
      if (checkInAccepted(result)) await this.afterAcceptedArrival(tx, actor, job.id, task?.id ?? null, visitId, result.status === 'in_range');
      await this.audit.record(
        {
          action: 'check_in.recorded',
          entityType: 'field_check_in',
          entityId: row!.id,
          jobId: job.id,
          summary: `Site check-in on ${job.job_number}: ${result.status.replace(/_/g, ' ')}`,
          after: { status: result.status, flags: result.flags, distanceMServer: evaluation.distanceM, radiusM: policy.radiusM, accuracyLimitM: policy.accuracyLimitM, sitePinVersionNo: pin.version_no, connectivity: dto.connectivity },
          module: 'jobs',
          referenceDisplay: job.job_number,
        },
        tx,
      );
      const [job2] = await tx.select({ status: jobs.status }).from(jobs).where(eq(jobs.id, job.id));
      return this.response(tx, row!, job2?.status ?? job.status, false, pin.site_timezone);
    });
  }

  /** CHK-01 satisfied, first field activity (assigned → in_progress, BRD p10), visit started. */
  private async afterAcceptedArrival(tx: Tx, actor: Actor, jobId: string, taskId: string | null, visitId: string | null, inRange: boolean): Promise<void> {
    const now = new Date();
    if (taskId) {
      const [task] = await tx.select().from(jobTasks).where(eq(jobTasks.id, taskId)).for('update');
      if (task && task.status !== 'accepted' && task.applicability === 'required') {
        if (inRange) {
          await tx
            .update(jobTasks)
            .set({
              status: 'accepted',
              acceptedAt: now,
              acceptedQuantity: task.requiredQuantity,
              submittedQuantity: task.requiredQuantity,
              startedAt: task.startedAt ?? now,
              submittedAt: task.submittedAt ?? now,
              lockedReason: null,
              lastActivityAt: now,
              updatedAt: now,
              rowVersion: sql`${jobTasks.rowVersion} + 1` as never,
            })
            .where(eq(jobTasks.id, taskId));
        } else if (['not_started', 'in_progress', 'blocked'].includes(task.status)) {
          // Relying on a site review: received, waiting for the office to confirm the pin (M06 Q3).
          await tx
            .update(jobTasks)
            .set({
              status: 'submitted',
              submittedQuantity: task.requiredQuantity,
              startedAt: task.startedAt ?? now,
              submittedAt: now,
              lockedReason: null,
              lastActivityAt: now,
              updatedAt: now,
              rowVersion: sql`${jobTasks.rowVersion} + 1` as never,
            })
            .where(eq(jobTasks.id, taskId));
        }
      }
    }
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (job?.status === 'assigned') {
      await this.jobs.transition(tx, actor, job, 'in_progress', { set: { firstFieldActivityAt: job.firstFieldActivityAt ?? now, firstFieldActivityBy: job.firstFieldActivityBy ?? actor.userId } });
    } else if (job && !job.firstFieldActivityAt) {
      await tx.update(jobs).set({ firstFieldActivityAt: now, firstFieldActivityBy: actor.userId }).where(eq(jobs.id, jobId));
    }
    if (visitId) {
      await tx
        .update(jobVisits)
        .set({ checkInAt: now, status: sql`case when ${jobVisits.status} = 'scheduled' then 'in_progress' else ${jobVisits.status} end` as never, updatedAt: now, rowVersion: sql`${jobVisits.rowVersion} + 1` as never })
        .where(and(eq(jobVisits.id, visitId), sql`${jobVisits.checkInAt} is null`));
    }
  }

  /** The visit named by the device (same job), else the caller's booked visit today, else none. */
  private async visitFor(tx: Tx, actor: Actor, jobId: string, visitId: string | undefined): Promise<string | null> {
    if (visitId) {
      const v = firstRow<{ id: string }>(await tx.execute(sql`select id from job_visits where id = ${visitId} and job_id = ${jobId}`));
      if (!v) throw ValidationFailedError.field('visitId', 'This visit does not belong to the job.');
      return v.id;
    }
    const tz = actor.companyTimezone || 'Australia/Melbourne';
    const v = firstRow<{ id: string }>(
      await tx.execute(sql`select v.id from job_visits v where v.job_id = ${jobId} and v.status <> 'cancelled'
        and (v.starts_at at time zone ${tz})::date = (now() at time zone ${tz})::date
        and (exists (select 1 from job_visit_members vm where vm.visit_id = v.id and vm.membership_id = ${actor.membershipId!} and vm.removed_at is null)
             or not exists (select 1 from job_visit_members vm2 where vm2.visit_id = v.id and vm2.removed_at is null))
        order by v.starts_at limit 1`),
    );
    return v?.id ?? null;
  }

  private async response(tx: Tx, row: CheckInRow, jobStatus: string, replayed: boolean, siteTimezone?: string | null): Promise<FieldCheckInResponse> {
    const distance = num(row.distanceMServer);
    if (distance !== null) {
      await this.accessLog.record({ subjectType: 'field_check_in', subjectId: row.id, jobId: row.jobId, dataKinds: ['distance'], purpose: 'field_check_in', endpoint: 'POST /field/jobs/:jobId/check-ins' }, tx);
    }
    let tz = siteTimezone;
    if (tz === undefined) {
      const s = firstRow<{ timezone: string | null }>(await tx.execute(sql`select timezone from sites where id = ${row.siteId}`));
      tz = s?.timezone ?? null;
    }
    const zone = tz || (await this.companyZone(tx, row.companyId));
    return {
      checkInId: row.id,
      status: row.status,
      accepted: checkInAccepted({ status: row.status, flags: row.flags }),
      flags: row.flags,
      distanceMServer: distance,
      distanceMDevice: num(row.distanceMDevice),
      radiusM: row.radiusM,
      accuracyLimitM: row.accuracyLimitM,
      maxFixAgeS: row.maxFixAgeS,
      withinRadius: row.withinRadius,
      accuracyOk: row.accuracyOk,
      sitePinVersionNo: row.sitePinVersionNo,
      serverReceivedAt: row.serverReceivedAt.toISOString(),
      receivedLocal: formatLocalTime(row.serverReceivedAt, zone),
      jobStatus,
      replayed,
    };
  }

  private async companyZone(tx: Tx, companyId: string): Promise<string> {
    const c = firstRow<{ timezone: string | null }>(await tx.execute(sql`select timezone from companies where id = ${companyId}`));
    return c?.timezone || 'Australia/Melbourne';
  }

  // ================================================================== site review requests (M09, M30)

  async siteReview(actor: Actor, jobId: string, dto: SiteReviewRequestDto): Promise<FieldSiteReviewResponse> {
    assertFieldSession(actor);
    let deviceTimeUtc: Date | null = null;
    if (dto.deviceTime) {
      deviceTimeUtc = new Date(dto.deviceTime);
      if (Number.isNaN(deviceTimeUtc.getTime())) throw ValidationFailedError.field('deviceTime', 'deviceTime must be a valid date and time.');
    }
    if (dto.reason === 'other' && !dto.note.trim()) throw ValidationFailedError.field('note', 'Describe the problem.');
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const [existing] = await tx
        .select()
        .from(siteReviewRequests)
        .where(and(eq(siteReviewRequests.companyId, actor.companyId!), eq(siteReviewRequests.clientRequestId, dto.clientRequestId)));
      if (existing) {
        if (existing.jobId !== job.id || existing.raisedBy !== actor.userId) throw new ConflictError('CLIENT_ID_IN_USE', 'This request id was already used for another record.');
        const issue = firstRow<{ id: string; reference: string; status: string }>(await tx.execute(sql`select id, reference, status from review_issues where site_review_request_id = ${existing.id}`));
        return this.reviewResponse(tx, existing, issue!, true);
      }
      if (!FIELD_WORK_JOB_STATUSES.has(job.status)) throw new BusinessRuleError('JOB_NOT_ACTIVE', 'This job is not open for field work.');
      const pin = await this.pinFor(tx, job.site_id, dto.sitePinVersionId);
      const fix = this.fix(dto);
      const validFix = !!fix && isValidLatLng({ lat: fix.lat, lng: fix.lng });
      const distance = validFix ? geodesicMetres({ lat: pin.latitude, lng: pin.longitude }, { lat: fix!.lat, lng: fix!.lng }) : null;
      const checkIn = dto.checkInClientId
        ? firstRow<{ id: string }>(
            await tx.execute(sql`select id from field_check_ins where company_id = ${actor.companyId!} and client_check_in_id = ${dto.checkInClientId} and job_id = ${job.id}`),
          )
        : null;
      const note = dto.note.trim();
      const [request] = await tx
        .insert(siteReviewRequests)
        .values({
          companyId: job.company_id,
          jobId: job.id,
          siteId: job.site_id!,
          sitePinHistoryId: pin.id,
          sitePinVersionNo: pin.version_no,
          clientRequestId: dto.clientRequestId,
          reason: dto.reason,
          note,
          raisedBy: actor.userId,
          membershipId: actor.membershipId!,
          deviceId: actor.deviceId!,
          latitude: validFix ? fix!.lat : null,
          longitude: validFix ? fix!.lng : null,
          accuracyM: validFix && fix!.accuracyM !== null ? String(fix!.accuracyM) : null,
          fixTimeUtc: dto.fix?.fixAt ? new Date(dto.fix.fixAt) : null,
          fixAgeS: dto.fix?.fixAgeS !== undefined && dto.fix?.fixAgeS !== null ? Math.round(dto.fix.fixAgeS) : null,
          provider: dto.fix?.provider ?? null,
          isMock: !!dto.fix?.mock,
          distanceMDevice: dto.distanceMDevice !== undefined ? dto.distanceMDevice.toFixed(2) : null,
          distanceMServer: distance !== null ? distance.toFixed(2) : null,
          deviceTime: dto.deviceTime ?? null,
          deviceTimeUtc,
          checkInClientId: dto.checkInClientId ?? null,
          checkInId: checkIn?.id ?? null,
          connectivity: dto.connectivity ?? null,
        })
        .returning();
      // Link both ways: the request references the arrival (site_review_requests.check_in_id) and the
      // arrival is back-filled once with the request (the only change field_check_in_immutable() allows).
      if (checkIn) {
        await tx.execute(sql`update field_check_ins set site_review_request_id = ${request!.id} where id = ${checkIn.id} and site_review_request_id is null`);
      }
      const now = new Date();
      const reference = await this.refs.next(tenantCounter('issue.req', job.company_id), 'REQ', { pad: 2 }, tx);
      const [issue] = await tx
        .insert(reviewIssues)
        .values({
          reference,
          companyId: job.company_id,
          jobId: job.id,
          siteReviewRequestId: request!.id,
          kind: 'site_review',
          severity: 'blocker',
          reasonCode: dto.reason,
          reasonText: note,
          correctionPath: 'review_only',
          raisedVia: 'field',
          idempotencyKey: dto.clientRequestId,
          reviewerMembershipId: job.reviewer_membership_id,
          jobVersion: job.material_version,
          status: 'open',
          raisedBy: actor.userId,
          raisedByMembershipId: actor.membershipId!,
          deviceId: actor.deviceId!,
          sentBy: actor.userId,
          sentAt: now,
          notifyChannels: ['in_app'],
          fieldContext: { deviceTime: dto.deviceTime, ...(fix ? { fix: { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM, fixAgeS: fix.fixAgeS ?? undefined, mock: !!fix.mock } } : {}) },
        })
        .returning({ id: reviewIssues.id, reference: reviewIssues.reference, status: reviewIssues.status });
      await tx
        .insert(reviewQueueItems)
        .values({
          companyId: job.company_id,
          jobId: job.id,
          itemType: 'field_request',
          sourceType: 'issue',
          sourceId: issue!.id,
          blocking: true,
          reviewerMembershipId: job.reviewer_membership_id,
          waitingSince: now,
          status: 'open',
        })
        .onConflictDoNothing();
      await this.audit.record(
        {
          action: 'site_review.requested',
          entityType: 'review_issue',
          entityId: issue!.id,
          jobId: job.id,
          summary: `${reference} site review requested on ${job.job_number}: ${SITE_REVIEW_REASON_LABELS[dto.reason]}`,
          after: { reference, reason: dto.reason, sitePinVersionNo: pin.version_no, distanceMServer: distance, checkInId: checkIn?.id ?? null },
          module: 'jobs',
          referenceDisplay: reference,
        },
        tx,
      );
      const reviewers = await membersWithPermission(tx, job.company_id, 'evidence.review');
      const recipients = new Set(reviewers.map((r) => r.userId));
      if (job.reviewer_membership_id) {
        const r = firstRow<{ user_id: string }>(await tx.execute(sql`select user_id from memberships where id = ${job.reviewer_membership_id} and status = 'active'`));
        if (r) recipients.add(r.user_id);
      }
      recipients.delete(actor.userId);
      await this.notifier.notify(
        {
          userIds: [...recipients],
          companyId: job.company_id,
          type: 'site_review.requested',
          title: `Site review requested • ${job.job_number}`,
          body: `${SITE_REVIEW_REASON_LABELS[dto.reason]} (${reference}).`,
          severity: 'warning',
          link: `/jobs/${job.id}`,
          entityType: 'review_issue',
          entityId: issue!.id,
          jobId: job.id,
          requiresAction: 'response',
        },
        tx,
      );
      return this.reviewResponse(tx, request!, issue!, false);
    });
  }

  private async reviewResponse(tx: Tx, request: typeof siteReviewRequests.$inferSelect, issue: { id: string; reference: string; status: string }, replayed: boolean): Promise<FieldSiteReviewResponse> {
    const distance = num(request.distanceMServer);
    if (distance !== null) {
      await this.accessLog.record(
        { subjectType: 'site_review_request', subjectId: request.id, jobId: request.jobId, dataKinds: ['distance'], purpose: 'field_site_review', endpoint: 'POST /field/jobs/:jobId/site-review-requests' },
        tx,
      );
    }
    return { requestId: request.id, issueId: issue.id, reference: issue.reference, status: issue.status, distanceMServer: distance, serverReceivedAt: request.serverReceivedAt.toISOString(), replayed };
  }
}
