import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, lte, ne, notInArray, sql } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  companies,
  customers,
  declarationTemplates,
  jobDeclarations,
  type JobDeclarationSnapshot,
  jobEquipment,
  jobs,
  jobTeam,
  signatureOrderExceptions,
  signatureRequests,
  signatures,
  signingTokens,
  type SignerRole,
  sites,
  users,
} from '../../database/schema';
import { capacityText } from '../jobs/job-totals';
import {
  CARD_ROLES,
  defaultCustomerChannel,
  documentHashOf,
  joinLabels,
  PROFESSIONAL_ROLES,
  type ProfessionalRole,
  ROLE_LABELS,
  ROLE_SEQUENCE,
  shortAddress,
} from './signature-rules';

export type JobRow = typeof jobs.$inferSelect;
export type DeclarationRow = typeof jobDeclarations.$inferSelect;
export type RequestRow = typeof signatureRequests.$inferSelect;
export type SignatureRow = typeof signatures.$inferSelect;
export type TokenRow = typeof signingTokens.$inferSelect;
export type ExceptionRow = typeof signatureOrderExceptions.$inferSelect;
export type TemplateRow = typeof declarationTemplates.$inferSelect;
export type CustomerRow = typeof customers.$inferSelect;
export type SiteRow = typeof sites.$inferSelect;

/** Job statuses in which declarations are issued and signatures collected (after assignment, before cancellation). */
export const SIGNING_JOB_STATUSES = ['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold'] as const;

/** Requests that are no longer part of the signing set of a declaration revision. */
const CLOSED_REQUEST_STATUSES = ['invalidated', 'cancelled', 'not_required'] as const;

export interface TeamMember {
  userId: string;
  membershipId: string;
  jobRole: string;
  isPrimary: boolean;
  name: string;
  credentialStatus: string | null;
  credentialId: string | null;
}

export interface CompanyInfo {
  id: string;
  tradingName: string;
  timezone: string;
}

/** Everything a signatures screen needs about one job, after the lazy sync. */
export interface SignatureState {
  job: JobRow;
  company: CompanyInfo;
  customer: CustomerRow | null;
  site: SiteRow | null;
  team: TeamMember[];
  /** Current declaration per role. */
  declarations: Map<SignerRole, DeclarationRow>;
  /** Roles that need a declaration but have no published wording (signing blocked). */
  missingWording: SignerRole[];
  /** Requests of the current declarations (all statuses). */
  requests: RequestRow[];
  signatures: Map<string, SignatureRow>;
  /** Live link or handover per request (unused, unrevoked, not a preview). */
  liveTokens: Map<string, TokenRow>;
  /** Pending or approved order exception of the current customer request. */
  exception: ExceptionRow | null;
  /** True when the job is in a status where signatures are collected. */
  active: boolean;
  /** Most recent declaration revision that was superseded by a material change (C16 "Job details changed"). */
  supersededVersion: number | null;
}

export interface OrderState {
  professionalComplete: boolean;
  /** Professional roles still to sign (labels), for "Waiting for: Designer, Electrician." */
  waitingFor: string[];
  exceptionApproved: boolean;
  customerUnlocked: boolean;
  lockReason: string | null;
}

/**
 * Lazy synchronisation of a job's declarations and signature requests (BRD p10; T08). Called at the
 * start of every signatures read and write, in the caller's transaction and with the job row locked:
 *  1. a declaration issued for an older job revision is superseded, its requests and signatures are
 *     invalidated, live links revoked (material_change) and order exceptions revoked;
 *  2. customer links past their expiry become "expired";
 *  3. declarations are issued from the published wording of each signer role (never invented: a role
 *     without published wording is reported in missingWording and cannot sign);
 *  4. one request per assigned professional (two installers → two rows) and one for the customer.
 * The jobs module does not publish material changes yet, so this sync is the consumer (see README).
 */
@Injectable()
export class SignatureStateService {
  constructor(
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  // ------------------------------------------------------------------ access
  /**
   * Loads the job for a company or field actor with the scope of `permission`: company scope sees every
   * job of the tenant, assigned scope only jobs the actor is on (job_team, not removed). Anything else 404.
   */
  async loadJob(tx: Tx, actor: Actor, jobId: string, permission: string, lock = true): Promise<JobRow> {
    const scope = scopeOf(actor, permission);
    const companyId = actor.companyId;
    if (!companyId || !scope) throw new NotFoundError('job', 'Job not found.');
    const query = tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)));
    const [job] = lock ? await query.for('update') : await query;
    if (!job) throw new NotFoundError('job', 'Job not found.');
    if (scope === 'assigned' && !(await this.onTeam(tx, jobId, actor.userId))) throw new NotFoundError('job', 'Job not found.');
    return job;
  }

  /** Job row for a signing principal or a worker (tenant already fixed by the transaction). */
  async loadJobById(tx: Tx, companyId: string, jobId: string): Promise<JobRow> {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId)))
      .for('update');
    if (!job) throw new NotFoundError('job', 'Job not found.');
    return job;
  }

  async onTeam(tx: Tx, jobId: string, userId: string): Promise<boolean> {
    return !!firstRow(await tx.execute(sql`select 1 from job_team where job_id = ${jobId} and user_id = ${userId} and status <> 'removed' limit 1`));
  }

  /** Field endpoints are for field sessions only (CONVENTIONS §2.1). */
  assertField(actor: Actor): void {
    if (actor.surface !== 'field') throw new ForbiddenError('Use the Solara field app for this action.', 'FIELD_SESSION_REQUIRED');
  }

  /** Company endpoints are for company portal sessions only. */
  assertCompany(actor: Actor): void {
    if (actor.surface !== 'company') throw new ForbiddenError('Use the Company Admin portal for this action.', 'COMPANY_SESSION_REQUIRED');
  }

  // ------------------------------------------------------------------ sync
  async sync(tx: Tx, job: JobRow, actorUserId: string | null, now = new Date()): Promise<SignatureState> {
    const active = (SIGNING_JOB_STATUSES as readonly string[]).includes(job.status);
    const company = await this.company(tx, job.companyId);
    const customer = job.customerId ? ((await tx.select().from(customers).where(eq(customers.id, job.customerId)).limit(1))[0] ?? null) : null;
    const site = job.siteId ? ((await tx.select().from(sites).where(eq(sites.id, job.siteId)).limit(1))[0] ?? null) : null;
    const team = await this.team(tx, job.id);

    const supersededVersion = active ? await this.supersedeStale(tx, job, actorUserId, now) : null;
    if (active) await this.expireLinks(tx, job, now);

    const missingWording: SignerRole[] = [];
    if (active) {
      const needed = this.neededRoles(job, team);
      const current = await this.currentDeclarations(tx, job.id);
      for (const role of needed) {
        if (current.has(role)) continue;
        const [template] = await tx
          .select()
          .from(declarationTemplates)
          .where(and(eq(declarationTemplates.role, role), eq(declarationTemplates.status, 'published')))
          .limit(1);
        if (!template || !template.bodyHash || !template.consentTextHash) {
          missingWording.push(role);
          continue;
        }
        await this.issueDeclaration(tx, job, template, customer, site, actorUserId);
      }
      await this.ensureRequests(tx, job, team, customer, actorUserId, now);
    }

    const declarations = await this.currentDeclarations(tx, job.id);
    const declIds = [...declarations.values()].map((d) => d.id);
    const requests = declIds.length
      ? await tx.select().from(signatureRequests).where(inArray(signatureRequests.jobDeclarationId, declIds)).orderBy(asc(signatureRequests.sequence), asc(signatureRequests.createdAt))
      : [];
    const reqIds = requests.map((r) => r.id);
    const sigRows = reqIds.length ? await tx.select().from(signatures).where(inArray(signatures.signatureRequestId, reqIds)) : [];
    const tokenRows = reqIds.length
      ? await tx
          .select()
          .from(signingTokens)
          .where(and(inArray(signingTokens.signatureRequestId, reqIds), isNull(signingTokens.usedAt), isNull(signingTokens.revokedAt), ne(signingTokens.mode, 'preview')))
      : [];
    const customerRequest = requests.find((r) => r.signerRole === 'customer' && !(CLOSED_REQUEST_STATUSES as readonly string[]).includes(r.status));
    const [exception] = customerRequest
      ? await tx
          .select()
          .from(signatureOrderExceptions)
          .where(and(eq(signatureOrderExceptions.signatureRequestId, customerRequest.id), inArray(signatureOrderExceptions.status, ['pending', 'approved'])))
          .limit(1)
      : [];
    // Also report wording gaps for roles whose current declaration exists (none) or that are not issued.
    const lastSuperseded =
      supersededVersion ??
      (firstRow<{ v: number | null }>(await tx.execute(sql`select max(version_no) as v from job_declarations where job_id = ${job.id} and status = 'superseded'`))?.v ?? null);
    return {
      job,
      company,
      customer,
      site,
      team,
      declarations,
      missingWording,
      requests,
      signatures: new Map(sigRows.map((s) => [s.signatureRequestId, s])),
      liveTokens: new Map(tokenRows.map((t) => [t.signatureRequestId, t])),
      exception: exception ?? null,
      active,
      supersededVersion: lastSuperseded,
    };
  }

  /** Roles that sign this job: assigned professional roles (job_team) and the customer. */
  neededRoles(job: JobRow, team: TeamMember[]): SignerRole[] {
    const roles: SignerRole[] = PROFESSIONAL_ROLES.filter((r) => team.some((m) => m.jobRole === r));
    if (job.customerId) roles.push('customer');
    return roles;
  }

  /** Professionals-first rule (BRD p10-13) for the current state. */
  orderState(state: SignatureState): OrderState {
    const professional = state.requests.filter((r) => r.signerRole !== 'customer' && !(CLOSED_REQUEST_STATUSES as readonly string[]).includes(r.status));
    const waitingRoles = new Set<string>();
    for (const r of professional) if (r.status !== 'signed') waitingRoles.add(r.signerRole);
    // A role whose wording is missing cannot sign, so the customer stays locked behind it.
    for (const role of state.missingWording) if (role !== 'customer') waitingRoles.add(role);
    for (const role of PROFESSIONAL_ROLES) {
      if (state.team.some((m) => m.jobRole === role) && !state.declarations.has(role)) waitingRoles.add(role);
    }
    const waitingFor = PROFESSIONAL_ROLES.filter((r) => waitingRoles.has(r)).map((r) => ROLE_LABELS[r]);
    const professionalComplete = state.active && waitingFor.length === 0;
    const exceptionApproved = state.exception?.status === 'approved';
    const customerUnlocked = state.active && (professionalComplete || exceptionApproved);
    let lockReason: string | null = null;
    if (!state.active) lockReason = state.job.status === 'draft' ? 'Available after the job is assigned.' : 'Signatures are closed for this job.';
    else if (!customerUnlocked) lockReason = `Available after the ${joinLabels(waitingFor.map((l) => l.toLowerCase()))} ${waitingFor.length === 1 ? 'signs' : 'sign'}.`;
    return { professionalComplete, waitingFor, exceptionApproved, customerUnlocked, lockReason };
  }

  // ------------------------------------------------------------------ helpers
  async company(tx: Tx, companyId: string): Promise<CompanyInfo> {
    const [row] = await tx.select({ id: companies.id, tradingName: companies.tradingName, timezone: companies.timezone }).from(companies).where(eq(companies.id, companyId)).limit(1);
    return row ?? { id: companyId, tradingName: '', timezone: 'Australia/Melbourne' };
  }

  async team(tx: Tx, jobId: string): Promise<TeamMember[]> {
    const rows = await tx
      .select({
        userId: jobTeam.userId,
        membershipId: jobTeam.membershipId,
        jobRole: jobTeam.jobRole,
        isPrimary: jobTeam.isPrimary,
        firstName: users.firstName,
        lastName: users.lastName,
        credentialStatus: jobTeam.credentialStatus,
        credentialId: jobTeam.credentialId,
      })
      .from(jobTeam)
      .innerJoin(users, eq(users.id, jobTeam.userId))
      .where(and(eq(jobTeam.jobId, jobId), eq(jobTeam.status, 'active')))
      .orderBy(desc(jobTeam.isPrimary), asc(jobTeam.assignedAt));
    return rows.map((r) => ({
      userId: r.userId,
      membershipId: r.membershipId,
      jobRole: r.jobRole,
      isPrimary: r.isPrimary,
      name: [r.firstName, r.lastName].filter(Boolean).join(' ').trim() || 'Team member',
      credentialStatus: r.credentialStatus,
      credentialId: r.credentialId,
    }));
  }

  async currentDeclarations(tx: Tx, jobId: string): Promise<Map<SignerRole, DeclarationRow>> {
    const rows = await tx
      .select()
      .from(jobDeclarations)
      .where(and(eq(jobDeclarations.jobId, jobId), eq(jobDeclarations.status, 'current')));
    return new Map(rows.map((r) => [r.role, r]));
  }

  /** Lead installer and company administrators (renewal requests, declines, expiries). */
  async leadAndAdmins(tx: Tx, job: JobRow): Promise<string[]> {
    const rows = rowsOf<{ user_id: string }>(
      await tx.execute(sql`
        select jt.user_id from job_team jt where jt.job_id = ${job.id} and jt.is_primary and jt.status = 'active'
        union
        select m.user_id from memberships m
          join membership_roles mr on mr.membership_id = m.id
          join roles r on r.id = mr.role_id
         where m.company_id = ${job.companyId} and m.status = 'active' and r.code = 'company_admin'`),
    );
    return [...new Set(rows.map((r) => r.user_id))];
  }

  private async supersedeStale(tx: Tx, job: JobRow, actorUserId: string | null, now: Date): Promise<number | null> {
    const stale = await tx
      .select()
      .from(jobDeclarations)
      .where(and(eq(jobDeclarations.jobId, job.id), eq(jobDeclarations.status, 'current'), sql`${jobDeclarations.jobVersion} < ${job.materialVersion}`));
    if (!stale.length) return null;
    const change = firstRow<{ id: string }>(
      await tx.execute(sql`select id from job_material_changes where job_id = ${job.id} and to_version = ${job.materialVersion} limit 1`),
    );
    const reason = `Job details changed (revision v${job.materialVersion}).`;
    let latest = 0;
    for (const decl of stale) {
      latest = Math.max(latest, decl.versionNo);
      const open = await tx
        .select()
        .from(signatureRequests)
        .where(and(eq(signatureRequests.jobDeclarationId, decl.id), notInArray(signatureRequests.status, [...CLOSED_REQUEST_STATUSES])));
      for (const req of open) {
        await tx
          .update(signingTokens)
          .set({ revokedAt: now, revokedReason: 'material_change', revokedBy: actorUserId, updatedAt: now })
          .where(and(eq(signingTokens.signatureRequestId, req.id), isNull(signingTokens.usedAt), isNull(signingTokens.revokedAt)));
        await tx
          .update(signatureRequests)
          .set({
            status: 'invalidated',
            invalidatedAt: now,
            invalidatedBy: actorUserId,
            invalidatedReason: reason,
            invalidatedByMaterialChangeId: change?.id ?? null,
            orderExceptionId: null,
            orderExceptionApprovedBy: null,
            orderExceptionApprovedAt: null,
            orderExceptionReason: null,
            expiresAt: null,
            updatedAt: now,
            rowVersion: sql`${signatureRequests.rowVersion} + 1`,
          })
          .where(eq(signatureRequests.id, req.id));
        await tx
          .update(signatureOrderExceptions)
          .set({ status: 'revoked', revokedAt: now, revokedBy: actorUserId, revokedReason: reason, revokedByMaterialChangeId: change?.id ?? null, updatedAt: now, rowVersion: sql`${signatureOrderExceptions.rowVersion} + 1` })
          .where(and(eq(signatureOrderExceptions.signatureRequestId, req.id), inArray(signatureOrderExceptions.status, ['pending', 'approved'])));
        await tx
          .update(signatures)
          .set({ status: 'invalidated', invalidatedAt: now, invalidatedBy: actorUserId, invalidatedReason: reason, invalidatedByMaterialChangeId: change?.id ?? null })
          .where(and(eq(signatures.signatureRequestId, req.id), eq(signatures.status, 'valid')));
      }
      await tx
        .update(jobDeclarations)
        .set({ status: 'superseded', supersededAt: now, supersededReason: reason, supersededByMaterialChangeId: change?.id ?? null })
        .where(eq(jobDeclarations.id, decl.id));
      await this.audit.record(
        {
          action: 'declaration.superseded',
          entityType: 'job_declaration',
          entityId: decl.id,
          companyId: job.companyId,
          jobId: job.id,
          summary: `${ROLE_LABELS[decl.role]} declaration v${decl.versionNo} of ${job.jobNumber} superseded by revision v${job.materialVersion}; ${open.length} signature request${open.length === 1 ? '' : 's'} invalidated`,
          before: { status: 'current', versionNo: decl.versionNo },
          after: { status: 'superseded', jobVersion: job.materialVersion, invalidatedRequestIds: open.map((r) => r.id) },
          reason,
          actorType: actorUserId ? 'user' : 'system',
          module: 'signatures',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
    }
    return latest || null;
  }

  private async expireLinks(tx: Tx, job: JobRow, now: Date): Promise<void> {
    const due = await tx
      .select()
      .from(signatureRequests)
      .where(and(eq(signatureRequests.jobId, job.id), inArray(signatureRequests.status, ['sent', 'viewed']), lte(signatureRequests.expiresAt, now)));
    for (const req of due) await this.markExpired(tx, job, req, now);
  }

  /** sent/viewed → expired (C16 "Link expired"); tells whoever sent the link (BRD p10 "notify each … expiry"). */
  async markExpired(tx: Tx, job: Pick<JobRow, 'id' | 'companyId' | 'jobNumber'>, req: RequestRow, now: Date): Promise<void> {
    await tx
      .update(signatureRequests)
      .set({ status: 'expired', expiredAt: now, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
      .where(and(eq(signatureRequests.id, req.id), inArray(signatureRequests.status, ['sent', 'viewed'])));
    await this.audit.record(
      {
        action: 'signing.link_expired',
        entityType: 'signature_request',
        entityId: req.id,
        companyId: job.companyId,
        jobId: job.id,
        summary: `${req.signerName}'s signing link for ${job.jobNumber} expired unused`,
        before: { status: req.status },
        after: { status: 'expired' },
        actorType: 'system',
        module: 'signatures',
        referenceDisplay: job.jobNumber,
      },
      tx,
    );
    const recipients = [req.requestedBy].filter((u): u is string => !!u);
    if (recipients.length) {
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: job.companyId,
          type: 'signature.link_expired',
          title: `Signing link expired on ${job.jobNumber}`,
          body: `${req.signerName}'s signing link expired before it was used. Send a new link from the job.`,
          severity: 'warning',
          link: `/jobs/${job.id}/signatures`,
          entityType: 'signature_request',
          entityId: req.id,
          jobId: job.id,
          requiresAction: 'response',
        },
        tx,
      );
    }
  }

  private async issueDeclaration(tx: Tx, job: JobRow, template: TemplateRow, customer: CustomerRow | null, site: SiteRow | null, actorUserId: string | null): Promise<void> {
    const lines = await tx
      .select({ category: jobEquipment.category, quantity: jobEquipment.quantity, snapshot: jobEquipment.snapshot })
      .from(jobEquipment)
      .where(and(eq(jobEquipment.jobId, job.id), isNull(jobEquipment.removedAt)))
      .orderBy(asc(jobEquipment.lineNo));
    const snapshot: JobDeclarationSnapshot = {
      jobNumber: job.jobNumber,
      jobName: job.name ?? job.jobNumber,
      jobType: job.jobType,
      installationDate: job.installationDate ?? '',
      customerName: customer?.displayName ?? '',
      addressShort: shortAddress(site),
      solarKwDc: capacityText(job.dcKw),
      storageUsableKwh: capacityText(job.batteryUsableKwh),
      equipment: lines.map((l) => ({ category: l.category, label: [l.snapshot.brand, l.snapshot.model].filter(Boolean).join(' '), quantity: l.quantity })),
      wordingCode: template.code,
      wordingVersion: template.versionNo,
      declarationText: template.body,
      consentText: template.consentText,
      consentVersion: template.consentVersion,
    };
    const id = randomUUID();
    await tx.insert(jobDeclarations).values({
      id,
      companyId: job.companyId,
      jobId: job.id,
      role: template.role,
      versionNo: job.materialVersion,
      jobVersion: job.materialVersion,
      declarationTemplateId: template.id,
      consentVersion: template.consentVersion,
      documentHash: documentHashOf(snapshot),
      snapshot,
      createdBy: actorUserId,
    });
    await this.audit.record(
      {
        action: 'declaration.issued',
        entityType: 'job_declaration',
        entityId: id,
        companyId: job.companyId,
        jobId: job.id,
        summary: `${ROLE_LABELS[template.role]} declaration v${job.materialVersion} issued for ${job.jobNumber} (wording ${template.code} v${template.versionNo})`,
        after: { role: template.role, versionNo: job.materialVersion, wordingCode: template.code, wordingVersion: template.versionNo, consentVersion: template.consentVersion },
        actorType: actorUserId ? 'user' : 'system',
        module: 'signatures',
        referenceDisplay: job.jobNumber,
      },
      tx,
    );
  }

  private async ensureRequests(tx: Tx, job: JobRow, team: TeamMember[], customer: CustomerRow | null, actorUserId: string | null, now: Date): Promise<void> {
    const declarations = await this.currentDeclarations(tx, job.id);
    for (const [role, decl] of declarations) {
      const existing = await tx.select().from(signatureRequests).where(eq(signatureRequests.jobDeclarationId, decl.id));
      const open = existing.filter((r) => !(CLOSED_REQUEST_STATUSES as readonly string[]).includes(r.status));
      if (role === 'customer') {
        if (!customer || open.length) continue;
        const channel = defaultCustomerChannel(customer.email, customer.mobile) ?? 'in_person';
        const id = randomUUID();
        await tx.insert(signatureRequests).values({
          id,
          companyId: job.companyId,
          jobId: job.id,
          jobDeclarationId: decl.id,
          jobVersion: decl.jobVersion,
          signerRole: 'customer',
          customerId: customer.id,
          signerName: customer.displayName ?? 'Customer',
          signerEmail: customer.email,
          signerMobile: customer.mobile,
          declarationTemplateId: decl.declarationTemplateId,
          declarationVersion: decl.versionNo,
          documentHash: decl.documentHash,
          channel,
          status: 'pending',
          sequence: ROLE_SEQUENCE.customer,
          createdBy: actorUserId,
        });
        await this.linkSuperseded(tx, job.id, 'customer', null, customer.id, id);
        continue;
      }
      const members = team.filter((m) => m.jobRole === role);
      const memberIds = new Set(members.map((m) => m.userId));
      for (const r of open) {
        if (r.signerUserId && !memberIds.has(r.signerUserId) && r.status !== 'signed') {
          await tx
            .update(signatureRequests)
            .set({ status: 'cancelled', cancelledAt: now, cancelledBy: actorUserId, cancelReason: 'Removed from the job team.', updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
            .where(eq(signatureRequests.id, r.id));
        }
      }
      const seen = new Set(open.map((r) => r.signerUserId));
      for (const m of members) {
        if (seen.has(m.userId)) continue;
        seen.add(m.userId);
        const id = randomUUID();
        await tx.insert(signatureRequests).values({
          id,
          companyId: job.companyId,
          jobId: job.id,
          jobDeclarationId: decl.id,
          jobVersion: decl.jobVersion,
          signerRole: role,
          signerUserId: m.userId,
          signerMembershipId: m.membershipId,
          signerName: m.name,
          declarationTemplateId: decl.declarationTemplateId,
          declarationVersion: decl.versionNo,
          documentHash: decl.documentHash,
          channel: 'in_app',
          status: 'pending',
          sequence: ROLE_SEQUENCE[role as ProfessionalRole],
          createdBy: actorUserId,
        });
        await this.linkSuperseded(tx, job.id, role, m.userId, null, id);
      }
    }
  }

  /** Points the invalidated request of the previous revision at its replacement (T08 "Re-signing creates a new version"). */
  private async linkSuperseded(tx: Tx, jobId: string, role: SignerRole, userId: string | null, customerId: string | null, newId: string): Promise<void> {
    await tx.execute(sql`
      update signature_requests set superseded_by_request_id = ${newId}, updated_at = now(), row_version = row_version + 1
       where job_id = ${jobId} and signer_role = ${role} and status = 'invalidated' and superseded_by_request_id is null
         and ${userId ? sql`signer_user_id = ${userId}` : sql`customer_id = ${customerId}`}`);
  }
}

export { CARD_ROLES };
