import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { type IssueReasonCode, reviewIssues, reviewQueueItems, signatureRequests } from '../../database/schema';
import { assertFieldSession, isActiveFieldMember, membersWithPermission } from '../field/field-access';
import { designTotals, type DesignLine } from './design-totals';
import { DECLARATION_ISSUE_REASONS, type FieldSignatureIssueDto } from './dto/signatures.dto';
import type { FieldDesignReviewResponse, FieldSignatureIssueResponse } from './dto/signatures.response';
import { type ProfessionalRole, ROLE_LABELS, SIGN_PERMISSION } from './signature-rules';
import { SignatureStateService } from './signature-state.service';

type RequestRow = typeof signatureRequests.$inferSelect;
type IssueRow = typeof reviewIssues.$inferSelect;

const OPEN_PROFESSIONAL_STATUSES = ['pending', 'requested'];
const FIELD_LABELS: Record<string, string> = { panels: 'Panels', inverter: 'Inverter', battery: 'Battery', other: 'Other' };
const REASON_LABELS: Record<string, string> = {
  equipment_details: 'Equipment details',
  customer_details: 'Customer details',
  evidence_attribution: 'Evidence attribution',
  electrical_details: 'Electrical details',
  design_revision: 'Design revision',
  design_mismatch: 'Design mismatch',
  other: 'Other',
};

/**
 * Field requests about a professional declaration (field-app-1 M18 "Report incorrect details", M44 / M53
 * "Request a correction", M25 designer review and "Report mismatch"; field-app-2 M30 declaration_issue /
 * design_mismatch). Field sessions only; the caller must be the request's signer and an active member of
 * the job's team (field-access.ts). A report raises a REQ- issue for the office and leaves the request
 * pending (the declaration stays unsigned until the office answers).
 */
@Injectable()
export class FieldSignatureRequestsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly refs: ReferenceService,
    private readonly state: SignatureStateService,
  ) {}

  async reportIssue(actor: Actor, requestId: string, dto: FieldSignatureIssueDto): Promise<FieldSignatureIssueResponse> {
    assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const req = await this.ownRequest(tx, actor, requestId);
      const [replay] = await tx.select().from(reviewIssues).where(and(eq(reviewIssues.companyId, actor.companyId!), eq(reviewIssues.idempotencyKey, dto.clientRequestId))).limit(1);
      if (replay) {
        if (replay.signatureRequestId !== req.id || replay.raisedBy !== actor.userId) throw new ConflictError('CLIENT_ID_IN_USE', 'This request id was already used for another record.');
        return this.response(replay, req, true);
      }
      const role = req.signerRole as ProfessionalRole;
      if (!can(actor, 'evidence.raise_issue') && !can(actor, SIGN_PERMISSION[role])) throw new ForbiddenError('You don’t have permission to report a problem with this declaration.');
      if (req.status === 'signed') throw new ConflictError('ALREADY_SIGNED', 'This declaration is already signed.');
      if (!OPEN_PROFESSIONAL_STATUSES.includes(req.status)) throw new ConflictError('REQUEST_CLOSED', 'This declaration request is closed. Open the current declaration.');

      let reasonCode: IssueReasonCode;
      let fields: string[] | undefined;
      if (dto.type === 'design_mismatch') {
        if (role !== 'designer') throw ValidationFailedError.field('type', 'Only the designer reports a design mismatch.');
        if (dto.reason && dto.reason !== 'design_mismatch') throw ValidationFailedError.field('reason', 'A design mismatch has no other reason.');
        fields = [...new Set(dto.fields ?? [])];
        if (!fields.length) throw ValidationFailedError.field('fields', 'Choose what does not match the design.');
        reasonCode = 'design_mismatch';
      } else {
        const allowed = DECLARATION_ISSUE_REASONS[role] as readonly string[] | undefined;
        if (!dto.reason || !allowed?.includes(dto.reason)) throw ValidationFailedError.field('reason', 'Choose a reason.');
        if (dto.fields?.length) throw ValidationFailedError.field('fields', 'Fields apply to a design mismatch only.');
        reasonCode = dto.reason as IssueReasonCode;
      }

      const job = firstRow<{ id: string; job_number: string; material_version: number; reviewer_membership_id: string | null }>(
        await tx.execute(sql`select id, job_number, material_version, reviewer_membership_id from jobs where id = ${req.jobId}`),
      )!;
      const now = new Date();
      const reference = await this.refs.next(tenantCounter('issue.req', req.companyId), 'REQ', { pad: 2 }, tx);
      const note = dto.note.trim();
      const [issue] = await tx
        .insert(reviewIssues)
        .values({
          reference,
          companyId: req.companyId,
          jobId: req.jobId,
          signatureRequestId: req.id,
          kind: dto.type,
          // The unsigned declaration already blocks approval (signatures gate); the request itself is a follow-up.
          severity: 'warning',
          reasonCode,
          reasonText: note,
          correctionPath: 'review_only',
          raisedVia: 'field',
          idempotencyKey: dto.clientRequestId,
          reviewerMembershipId: job.reviewer_membership_id,
          jobVersion: Number(job.material_version),
          status: 'open',
          raisedBy: actor.userId,
          raisedByMembershipId: actor.membershipId!,
          deviceId: actor.deviceId ?? null,
          sentBy: actor.userId,
          sentAt: now,
          notifyChannels: ['in_app'],
          fieldContext: { ...(dto.deviceTime ? { deviceTime: dto.deviceTime } : {}), ...(fields ? { fields } : {}) },
        })
        .returning();
      await tx
        .insert(reviewQueueItems)
        .values({
          companyId: req.companyId,
          jobId: req.jobId,
          itemType: 'field_request',
          sourceType: 'issue',
          sourceId: issue!.id,
          blocking: false,
          reviewerMembershipId: job.reviewer_membership_id,
          waitingSince: now,
          status: 'open',
        })
        .onConflictDoNothing();
      const what = dto.type === 'design_mismatch' ? `Design mismatch (${fields!.map((f) => FIELD_LABELS[f] ?? f).join(', ')})` : REASON_LABELS[reasonCode] ?? reasonCode;
      await this.audit.record(
        {
          action: 'signature.issue_reported',
          entityType: 'review_issue',
          entityId: issue!.id,
          jobId: req.jobId,
          summary: `${reference} reported on the ${ROLE_LABELS[role].toLowerCase()} declaration v${req.declarationVersion} of ${job.job_number}: ${what}`,
          after: { reference, type: dto.type, reason: reasonCode, fields: fields ?? null, signatureRequestId: req.id, declarationVersion: req.declarationVersion },
          reason: note,
          module: 'signatures',
          referenceDisplay: reference,
        },
        tx,
      );
      const reviewers = await membersWithPermission(tx, req.companyId, 'evidence.review');
      const recipients = new Set(reviewers.map((r) => r.userId));
      if (job.reviewer_membership_id) {
        const r = firstRow<{ user_id: string }>(await tx.execute(sql`select user_id from memberships where id = ${job.reviewer_membership_id} and status = 'active'`));
        if (r) recipients.add(r.user_id);
      }
      recipients.delete(actor.userId);
      await this.notifier.notify(
        {
          userIds: [...recipients],
          companyId: req.companyId,
          type: 'signature.issue_reported',
          title: `${dto.type === 'design_mismatch' ? 'Design mismatch reported' : 'Declaration correction requested'} • ${job.job_number}`,
          body: `${req.signerName} (${ROLE_LABELS[role]}): ${what} (${reference}).`,
          severity: 'warning',
          link: `/jobs/${req.jobId}/audit/${issue!.id}`,
          entityType: 'review_issue',
          entityId: issue!.id,
          jobId: req.jobId,
          requiresAction: 'response',
        },
        tx,
      );
      return this.response(issue!, req, false);
    });
  }

  /**
   * M25. The declarations are synchronised first, as on every signatures read: equipment figures of the new
   * revision must never appear next to a signature of the old one.
   */
  async designReview(actor: Actor, jobId: string): Promise<FieldDesignReviewResponse> {
    assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      if (!(await isActiveFieldMember(tx, actor, jobId))) throw new NotFoundError('job', 'Job not found.');
      const designer = firstRow<{ user_id: string; name: string }>(
        await tx.execute(sql`select x.user_id, btrim(u.first_name || ' ' || u.last_name) as name from job_team x join users u on u.id = x.user_id
          where x.job_id = ${jobId} and x.membership_id = ${actor.membershipId!} and x.job_role = 'designer' and x.status = 'active' and x.removed_at is null limit 1`),
      );
      if (!designer) throw new ForbiddenError('Only the designer on this job can open the designer review.', 'NOT_JOB_DESIGNER');
      const job = await this.state.loadJobById(tx, actor.companyId!, jobId);
      const st = await this.state.sync(tx, job, actor.userId);
      const lines = rowsOf<DesignLine>(
        await tx.execute(sql`select category, quantity, snapshot->>'panelW' as panel_w, snapshot->>'nominalAcKw' as ac_kw, snapshot->>'usableKwh' as usable_kwh
          from job_equipment where job_id = ${jobId} and removed_at is null order by line_no`),
      );
      const panels = lines.filter((l) => l.category === 'panel');
      const doc = firstRow<{ id: string; file_name: string; version_no: number; uploaded_at: Date | string; byte_size: number | string }>(
        await tx.execute(sql`select id, file_name, version_no, uploaded_at, byte_size from job_documents
          where job_id = ${jobId} and doc_type = 'design' and superseded_at is null and scan_status = 'clean'
          order by is_default desc, version_no desc, uploaded_at desc limit 1`),
      );
      // Requests of the current declaration only.
      const request = st.requests.filter((r) => r.signerRole === 'designer' && r.signerUserId === actor.userId && !['cancelled', 'not_required'].includes(r.status)).at(-1);
      const earlierSignature = firstRow(
        await tx.execute(sql`select 1 from signature_requests where job_id = ${jobId} and signer_role = 'designer' and signer_user_id = ${actor.userId}
          and status = 'invalidated' and signed_at is not null limit 1`),
      );
      const mismatch = firstRow<{ reference: string }>(
        await tx.execute(sql`select reference from review_issues where job_id = ${jobId} and kind = 'design_mismatch' and raised_by = ${actor.userId}
          and status in ('open', 'resubmitted', 'under_assessment') order by raised_at desc limit 1`),
      );
      return {
        jobId: job.id,
        jobNumber: job.jobNumber,
        designer: { userId: designer.user_id, name: designer.name },
        panelLines: panels.map((l) => ({ qty: Number(l.quantity), w: l.panel_w === null ? null : Number(l.panel_w) })),
        ...designTotals(job.jobType, lines),
        jobVersion: job.materialVersion,
        designDocument: doc
          ? { id: doc.id, fileName: doc.file_name, versionLabel: `v${doc.version_no}`, uploadedAt: new Date(doc.uploaded_at).toISOString(), sizeBytes: Number(doc.byte_size) }
          : null,
        signatureRequestId: request?.id ?? null,
        status: request?.status ?? null,
        reSignRequired: st.active && !!earlierSignature && request?.status !== 'signed',
        openMismatchReference: mismatch?.reference ?? null,
      };
    });
  }

  /** The caller's own professional request on a job they are actively on; anything else is 404. */
  private async ownRequest(tx: Tx, actor: Actor, requestId: string): Promise<RequestRow> {
    const [req] = await tx
      .select()
      .from(signatureRequests)
      .where(and(eq(signatureRequests.id, requestId), eq(signatureRequests.companyId, actor.companyId!)))
      .limit(1);
    if (!req || req.signerUserId !== actor.userId || req.signerRole === 'customer') throw new NotFoundError('signature_request', 'Signature request not found.');
    if (!(await isActiveFieldMember(tx, actor, req.jobId))) throw new NotFoundError('signature_request', 'Signature request not found.');
    const job = firstRow<{ status: string }>(await tx.execute(sql`select status from jobs where id = ${req.jobId}`));
    if (job && ['approved', 'exported', 'cancelled'].includes(job.status)) throw new BusinessRuleError('JOB_NOT_ACTIVE', 'Signatures are closed for this job.');
    return req;
  }

  private response(issue: IssueRow, req: RequestRow, replayed: boolean): FieldSignatureIssueResponse {
    return { issueId: issue.id, reference: issue.reference, status: issue.status, requestStatus: req.status, serverReceivedAt: issue.raisedAt.toISOString(), replayed };
  }
}
