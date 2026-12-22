import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import {
  credentials,
  fileAccessLog,
  jobDeclarations,
  messageTemplates,
  messageTemplateVersions,
  signatureOrderExceptions,
  signatureRequests,
  signatures,
  type SignerRole,
  users,
} from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import { renderDeclarationPdf } from './declaration-pdf';
import type { CreateOrderExceptionDto, CreateSignatureRequestDto, SignatureRequestPreviewDto } from './dto/signatures.dto';
import type {
  DeclarationDetailResponse,
  DownloadUrlResponse,
  FieldJobSignaturesResponse,
  FieldSignatureRequestResponse,
  FieldSignerRow,
  HandoverResponse,
  JobSignaturesResponse,
  LinkOptionsResponse,
  MessagePreviewResponse,
  OrderExceptionResponse,
  ProfessionalSignatureResult,
  SignatureCardResponse,
  SignatureCardSignatureResponse,
  SignatureRequestResultResponse,
} from './dto/signatures.response';
import type { FieldSignatureDto } from './dto/signatures.dto';
import { SignatureCaptureService } from './signature-capture.service';
import {
  CARD_ROLES,
  CHANNEL_LABELS,
  DECLINE_REASON_LABELS,
  displayMobile,
  displayStatusOf,
  firstNameOf,
  humaniseCode,
  type MinInk,
  PROFESSIONAL_ROLES,
  type ProfessionalRole,
  renderPlaceholders,
  ROLE_LABELS,
  SIGN_PERMISSION,
  sha256,
} from './signature-rules';
import { type ExceptionRow, type JobRow, type RequestRow, type SignatureState, SignatureStateService } from './signature-state.service';
import { type CustomerLinkChannel, SigningLinksService } from './signing-links.service';
import { isActiveFieldMember } from '../field/field-access';
import { maskEmail, maskMobile } from '../auth/auth.util';

const OPEN_PROFESSIONAL = ['pending', 'requested'] as const;
const CLOSED = ['invalidated', 'cancelled', 'not_required'];

/**
 * Job signatures for the Company Admin portal (C16, C43) and the field app (M17, M18, M37):
 * declaration cards, professional requests and reminders, customer links and handover, order
 * exceptions and professional signing with the credential snapshot (BRD p4, p7, p10, p13; T08).
 */
@Injectable()
export class SignaturesService {
  constructor(
    private readonly db: DbService,
    private readonly state: SignatureStateService,
    private readonly links: SigningLinksService,
    private readonly capture: SignatureCaptureService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly storage: StorageService,
  ) {}

  // ================================================================== company: C16
  async jobSignatures(actor: Actor, jobId: string): Promise<JobSignaturesResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.read');
      const st = await this.state.sync(tx, job, actor.userId);
      return this.view(tx, actor, st);
    });
  }

  private async view(tx: Tx, actor: Actor, st: SignatureState): Promise<JobSignaturesResponse> {
    const order = this.state.orderState(st);
    const canRequest = can(actor, 'signatures.request');
    const cards = await this.cards(tx, st, canRequest, order.customerUnlocked, order.lockReason);
    const reasons = await this.exceptionReasons(tx);
    const anyDecl = [...st.declarations.values()][0];
    const required = cards.filter((c) => c.requestId && c.displayStatus !== 'not_required');
    const allSigned = st.active && required.length > 0 && required.every((c) => c.displayStatus === 'signed') && st.missingWording.length === 0;
    const customerReq = st.requests.find((r) => r.signerRole === 'customer' && !CLOSED.includes(r.status));
    return {
      jobId: st.job.id,
      jobNumber: st.job.jobNumber,
      jobStatus: st.job.status,
      timezone: st.company.timezone,
      active: st.active,
      inactiveReason: st.active ? null : st.job.status === 'draft' ? 'Signatures open once the job is assigned.' : 'Signatures are closed for this job.',
      jobVersion: st.job.materialVersion,
      declarationVersion: anyDecl?.versionNo ?? null,
      supersededVersion: st.supersededVersion,
      cards,
      wording: this.state.neededRoles(st.job, st.team).map((role) => ({ role, roleLabel: ROLE_LABELS[role], configured: !st.missingWording.includes(role) })),
      professionalComplete: order.professionalComplete,
      waitingFor: order.waitingFor,
      customerUnlocked: order.customerUnlocked,
      lockReason: order.lockReason,
      allSigned,
      exception: st.exception ? await this.exceptionView(tx, actor, st.exception, reasons) : null,
      exceptionReasons: reasons,
      canRequestException:
        canRequest && reasons.length > 0 && st.active && !order.customerUnlocked && !st.exception && !!customerReq && customerReq.status !== 'signed',
    };
  }

  private async cards(tx: Tx, st: SignatureState, canRequest: boolean, unlocked: boolean, lockReason: string | null): Promise<SignatureCardResponse[]> {
    const witnessIds = [...st.signatures.values()].map((s) => s.witnessUserId).filter((x): x is string => !!x);
    const witnesses = witnessIds.length
      ? new Map((await tx.select({ id: users.id, f: users.firstName, l: users.lastName }).from(users).where(inArray(users.id, witnessIds))).map((u) => [u.id, `${u.f} ${u.l}`.trim()]))
      : new Map<string, string>();
    const now = new Date();
    const out: SignatureCardResponse[] = [];
    for (const role of CARD_ROLES) {
      const decl = st.declarations.get(role);
      const reqs = st.requests.filter((r) => r.signerRole === role && !['cancelled', 'not_required'].includes(r.status));
      const needed = role === 'customer' ? !!st.job.customerId : st.team.some((m) => m.jobRole === role);
      if (!reqs.length) {
        const wordingMissing = st.missingWording.includes(role);
        out.push(
          this.emptyCard(
            role,
            !st.active
              ? 'not_requested'
              : needed
                ? 'not_requested'
                : 'not_required',
            !st.active
              ? null
              : wordingMissing
                ? 'Declaration wording not configured'
                : needed
                  ? null
                  : role === 'customer'
                    ? 'No customer on this job'
                    : `No ${ROLE_LABELS[role].toLowerCase()} assigned to this job`,
            role === 'customer' && needed ? (st.customer?.displayName ?? null) : (st.team.find((m) => m.jobRole === role)?.name ?? null),
            !wordingMissing,
            role === 'customer' ? !unlocked : false,
            role === 'customer' ? lockReason : null,
          ),
        );
        continue;
      }
      for (const r of reqs) {
        const sig = st.signatures.get(r.id) ?? null;
        const live = st.liveTokens.get(r.id) ?? null;
        const display = displayStatusOf(r.status, r.expiresAt, now);
        const isCustomer = role === 'customer';
        const locked = isCustomer && !unlocked && r.status !== 'signed';
        const signable = st.active && !!decl && r.status !== 'signed' && r.status !== 'invalidated';
        out.push({
          requestId: r.id,
          role,
          roleLabel: ROLE_LABELS[role],
          signerName: r.signerName,
          signerIsRepresentative: r.signerIsRepresentative,
          status: r.status,
          displayStatus: display,
          channel: r.channel,
          channelLabel: CHANNEL_LABELS[r.channel] ?? r.channel,
          declarationId: decl?.id ?? r.jobDeclarationId,
          declarationVersion: r.declarationVersion,
          wordingConfigured: true,
          requestedAt: iso(r.requestedAt),
          sentAt: iso(r.sentAt),
          viewedAt: iso(r.viewedAt),
          signedAt: iso(r.signedAt),
          linkExpiresAt: isCustomer ? iso(r.expiresAt) : null,
          linkActive: !!live,
          sentToEmailMasked: live?.sentToEmailMasked ?? null,
          sentToMobileMasked: live?.sentToMobileMasked ?? null,
          declinedAt: iso(r.declinedAt),
          declineReasonCode: r.declineReasonCode,
          declineReasonLabel: r.declineReasonCode ? (DECLINE_REASON_LABELS[r.declineReasonCode] ?? r.declineReasonCode) : null,
          declineReason: r.declineReason,
          reason: r.status === 'invalidated' ? r.invalidatedReason : r.status === 'not_required' ? r.notRequiredReason : null,
          reminderCount: r.reminderCount,
          signature: sig
            ? {
                id: sig.id,
                signedAt: sig.signedAt.toISOString(),
                channel: sig.channel,
                channelLabel: CHANNEL_LABELS[sig.channel] ?? sig.channel,
                witnessName: sig.witnessUserId ? (witnesses.get(sig.witnessUserId) ?? null) : null,
                status: sig.status,
              }
            : null,
          locked,
          lockReason: locked ? lockReason : null,
          actions: {
            canRequest: canRequest && signable && !isCustomer && r.status === 'pending',
            canRemind: canRequest && signable && !isCustomer && r.status === 'requested',
            canSendLink: canRequest && signable && isCustomer && !locked,
            canCancelLink: canRequest && isCustomer && !!live && live.mode === 'remote' && r.status !== 'signed',
            canHandover: canRequest && signable && isCustomer && !locked,
          },
        });
      }
    }
    return out;
  }

  private emptyCard(role: SignerRole, display: string, reason: string | null, name: string | null, wordingConfigured: boolean, locked: boolean, lockReason: string | null): SignatureCardResponse {
    return {
      requestId: null,
      role,
      roleLabel: ROLE_LABELS[role],
      signerName: name,
      signerIsRepresentative: false,
      status: null,
      displayStatus: display,
      channel: null,
      channelLabel: null,
      declarationId: null,
      declarationVersion: null,
      wordingConfigured,
      requestedAt: null,
      sentAt: null,
      viewedAt: null,
      signedAt: null,
      linkExpiresAt: null,
      linkActive: false,
      sentToEmailMasked: null,
      sentToMobileMasked: null,
      declinedAt: null,
      declineReasonCode: null,
      declineReasonLabel: null,
      declineReason: null,
      reason,
      reminderCount: 0,
      signature: null,
      locked,
      lockReason: locked ? lockReason : null,
      actions: { canRequest: false, canRemind: false, canSendLink: false, canCancelLink: false, canHandover: false },
    };
  }

  // ================================================================== declarations
  async declaration(actor: Actor, jobId: string, declarationId: string): Promise<DeclarationDetailResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.read', false);
      const decl = await this.loadDeclaration(tx, job, declarationId);
      const sigs = await tx.select().from(signatures).where(eq(signatures.jobDeclarationId, decl.id));
      const witnessIds = sigs.map((s) => s.witnessUserId).filter((x): x is string => !!x);
      const witnesses = witnessIds.length
        ? new Map((await tx.select({ id: users.id, f: users.firstName, l: users.lastName }).from(users).where(inArray(users.id, witnessIds))).map((u) => [u.id, `${u.f} ${u.l}`.trim()]))
        : new Map<string, string>();
      return {
        id: decl.id,
        role: decl.role,
        roleLabel: ROLE_LABELS[decl.role],
        versionNo: decl.versionNo,
        status: decl.status,
        jobNumber: job.jobNumber,
        wordingCode: decl.snapshot.wordingCode,
        wordingVersion: decl.snapshot.wordingVersion,
        consentVersion: decl.consentVersion,
        declarationText: decl.snapshot.declarationText,
        consentText: decl.snapshot.consentText,
        documentHash: decl.documentHash,
        issuedAt: decl.createdAt.toISOString(),
        supersededAt: iso(decl.supersededAt),
        supersededReason: decl.supersededReason,
        signatures: sigs.map(
          (s): SignatureCardSignatureResponse => ({
            id: s.id,
            signedAt: s.signedAt.toISOString(),
            channel: s.channel,
            channelLabel: `${s.signerName} • ${CHANNEL_LABELS[s.channel] ?? s.channel}`,
            witnessName: s.witnessUserId ? (witnesses.get(s.witnessUserId) ?? null) : null,
            status: s.status,
          }),
        ),
      };
    });
  }

  /** C16 "View declaration" PDF: rendered once from the frozen snapshot, then served by signed URL (access logged). */
  async declarationFile(actor: Actor, jobId: string, declarationId: string): Promise<DownloadUrlResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.read', false);
      const decl = await this.loadDeclaration(tx, job, declarationId);
      const key = await this.ensureDeclarationPdf(tx, job, decl);
      const minutes = await readSetting<number>(tx, 'documents.downloadUrlMinutes');
      const fileName = `${job.jobNumber}-${decl.role}-declaration-v${decl.versionNo}.pdf`;
      const link = await this.storage.signedDownloadUrl(key, { expiresInSeconds: minutes * 60, disposition: 'inline', filename: fileName, contentType: 'application/pdf' });
      const ctx = RequestContext.current();
      await tx.insert(fileAccessLog).values({
        companyId: job.companyId,
        userId: actor.userId,
        membershipId: actor.membershipId ?? null,
        actorType: actor.supportGrantId ? 'support' : 'user',
        resourceType: 'declaration',
        resourceId: decl.id,
        jobId: job.id,
        action: 'signed_url',
        outcome: 'allowed',
        purpose: 'view_declaration',
        supportGrantId: actor.supportGrantId ?? null,
        signedUrlExpiresAt: link.expiresAt,
        correlationId: ctx?.requestId ?? null,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
      });
      return { url: link.url, expiresAt: link.expiresAt.toISOString(), fileName };
    });
  }

  /** Stores the declaration PDF once (job_declarations allows storage_key/pdf_sha256/generated_at to be set once). */
  async ensureDeclarationPdf(tx: Tx, job: Pick<JobRow, 'companyId' | 'id'>, decl: typeof jobDeclarations.$inferSelect): Promise<string> {
    if (decl.storageKey) return decl.storageKey;
    const company = await this.state.company(tx, job.companyId);
    const pdf = await renderDeclarationPdf({ role: decl.role, versionNo: decl.versionNo, companyName: company.tradingName, documentHash: decl.documentHash, snapshot: decl.snapshot });
    const key = StorageService.companyKey(job.companyId, 'declarations', job.id, `${decl.id}.pdf`);
    const { sha256 } = await this.storage.put(key, pdf, { contentType: 'application/pdf' });
    await tx.update(jobDeclarations).set({ storageKey: key, pdfSha256: sha256, generatedAt: new Date() }).where(and(eq(jobDeclarations.id, decl.id), sql`${jobDeclarations.storageKey} is null`));
    return key;
  }

  private async loadDeclaration(tx: Tx, job: JobRow, declarationId: string): Promise<typeof jobDeclarations.$inferSelect> {
    const [decl] = await tx
      .select()
      .from(jobDeclarations)
      .where(and(eq(jobDeclarations.id, declarationId), eq(jobDeclarations.jobId, job.id)))
      .limit(1);
    if (!decl) throw new NotFoundError('declaration', 'Declaration not found.');
    return decl;
  }

  // ================================================================== requests (C16 / C43)
  async request(actor: Actor, jobId: string, dto: CreateSignatureRequestDto, idempotencyKey?: string): Promise<SignatureRequestResultResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      if (dto.role === 'customer') {
        if (!dto.channel || dto.channel === 'in_app') throw ValidationFailedError.field('channel', 'Choose email, SMS or email and SMS for a customer link.');
        if (!dto.validForHours) throw ValidationFailedError.field('validForHours', 'Choose how long the link stays valid.');
        if (!dto.recipient) throw ValidationFailedError.field('recipient.name', 'Enter the recipient’s name.');
        const sent = await this.links.sendCustomerLink(
          tx,
          actor,
          st,
          { channel: dto.channel as CustomerLinkChannel, ttlHours: dto.validForHours, recipient: dto.recipient, idempotencyKey, source: 'company_admin' },
          dto.requestId,
        );
        return {
          requestIds: [sent.requestId],
          outcome: 'link_sent',
          linkExpiresAt: sent.linkExpiresAt.toISOString(),
          sentToEmailMasked: sent.sentToEmailMasked,
          sentToMobileMasked: sent.sentToMobileMasked,
          replacedPrevious: sent.replacedPrevious,
          recipientName: dto.recipient.name,
        };
      }
      if (dto.channel && dto.channel !== 'in_app') throw ValidationFailedError.field('channel', 'Professionals sign in the Solara app.');
      return this.requestProfessional(tx, actor, st, dto.role, dto.requestId);
    });
  }

  private async requestProfessional(tx: Tx, actor: Actor, st: SignatureState, role: ProfessionalRole, requestId?: string): Promise<SignatureRequestResultResponse> {
    if (st.missingWording.includes(role)) throw wordingMissing();
    let targets = st.requests.filter((r) => r.signerRole === role && (OPEN_PROFESSIONAL as readonly string[]).includes(r.status));
    if (requestId) {
      const one = st.requests.find((r) => r.id === requestId && r.signerRole === role);
      if (!one) throw new NotFoundError('signature_request', 'Signature request not found.');
      if (one.status === 'signed') throw new ConflictError('ALREADY_SIGNED', `${one.signerName} has already signed.`);
      if (!(OPEN_PROFESSIONAL as readonly string[]).includes(one.status)) throw new ConflictError('DOCUMENT_CHANGED', 'This request was replaced. Reload to see the current declaration.');
      targets = [one];
    }
    if (!targets.length) throw new BusinessRuleError('NOTHING_TO_REQUEST', `There is no open ${ROLE_LABELS[role].toLowerCase()} signature to request.`);
    const now = new Date();
    let outcome: 'requested' | 'reminded' = 'requested';
    for (const r of targets) {
      const reminder = r.status === 'requested';
      if (reminder) outcome = 'reminded';
      await tx
        .update(signatureRequests)
        .set(
          reminder
            ? { reminderCount: r.reminderCount + 1, lastReminderAt: now, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` }
            : { status: 'requested', requestedAt: now, requestedBy: actor.userId, channel: 'in_app', updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` },
        )
        .where(eq(signatureRequests.id, r.id));
      if (r.signerUserId) {
        await this.notifier.notify(
          {
            userIds: [r.signerUserId],
            companyId: st.job.companyId,
            type: 'signature.requested',
            title: `${reminder ? 'Reminder: sign' : 'Sign'} the ${ROLE_LABELS[role].toLowerCase()} declaration for ${st.job.jobNumber}`,
            body: `${st.company.tradingName} needs your ${ROLE_LABELS[role].toLowerCase()} declaration for ${st.job.jobNumber}. Open the job in the Solara app to review and sign.`,
            severity: 'info',
            link: `/jobs/${st.job.id}/signatures`,
            entityType: 'signature_request',
            entityId: r.id,
            jobId: st.job.id,
            requiresAction: 'response',
            channels: ['push'],
          },
          tx,
        );
      }
      await this.audit.record(
        {
          action: reminder ? 'signature.reminded' : 'signature.requested',
          entityType: 'signature_request',
          entityId: r.id,
          jobId: st.job.id,
          summary: `${reminder ? 'Reminder sent to' : 'Signature requested from'} ${r.signerName} (${ROLE_LABELS[role]}) for ${st.job.jobNumber}`,
          before: { status: r.status, reminderCount: r.reminderCount },
          after: { status: 'requested', reminderCount: reminder ? r.reminderCount + 1 : r.reminderCount },
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
    }
    return { requestIds: targets.map((t) => t.id), outcome, linkExpiresAt: null, sentToEmailMasked: null, sentToMobileMasked: null, replacedPrevious: false, recipientName: null };
  }

  async linkOptions(actor: Actor, jobId: string): Promise<LinkOptionsResponse> {
    return this.db.tx(async (tx) => {
      const job = actor.surface === 'field' ? await this.loadFieldJob(tx, actor, jobId) : await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      if (actor.surface !== 'field') this.state.assertCompany(actor);
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      const req = this.links.customerRequest(st);
      const order = this.state.orderState(st);
      const opts = await this.links.linkOptions(tx);
      const email = req.signerEmail ?? st.customer?.email ?? null;
      const mobile = req.signerMobile ?? st.customer?.mobile ?? null;
      const live = st.liveTokens.get(req.id) ?? null;
      const channels = [
        { value: 'email_and_sms', label: 'Email and SMS', ok: !!email && !!mobile, why: !email ? 'No email on record' : !mobile ? 'No mobile on record' : null },
        { value: 'email', label: 'Email', ok: !!email, why: email ? null : 'No email on record' },
        { value: 'sms', label: 'SMS', ok: !!mobile, why: mobile ? null : 'No mobile on record' },
      ];
      return {
        signatureRequestId: req.id,
        jobNumber: job.jobNumber,
        declarationVersion: req.declarationVersion,
        status: req.status,
        // The office form edits the contacts; on a phone they are shown in full only to members who may see them.
        recipient:
          actor.surface === 'field' && !can(actor, 'customers.contact_details')
            ? { name: req.signerName, email: maskEmail(email), mobile: null, mobileDisplay: maskMobile(mobile) }
            : { name: req.signerName, email, mobile, mobileDisplay: displayMobile(mobile) },
        // The office may type new contacts (C43), so every channel is offered; the field app only offers what is on record (M37).
        channels: channels.map((c) => ({ value: c.value, label: c.label, available: actor.surface === 'field' ? c.ok : true, unavailableReason: actor.surface === 'field' ? c.why : null })),
        defaultChannel: channels.find((c) => c.ok)?.value ?? (actor.surface === 'field' ? null : 'email'),
        ttlOptionsHours: opts.ttlOptionsHours,
        defaultTtlHours: opts.defaultTtlHours,
        activeLink: live
          ? {
              channel: live.channel,
              sentAt: iso(live.sentAt),
              expiresAt: live.expiresAt.toISOString(),
              sentToEmailMasked: live.sentToEmailMasked,
              sentToMobileMasked: live.sentToMobileMasked,
              mode: live.mode,
            }
          : null,
        unlocked: order.customerUnlocked,
        lockReason: order.customerUnlocked ? null : order.lockReason,
        waitingFor: order.waitingFor,
        timezone: st.company.timezone,
      };
    });
  }

  /** C43 message preview from the published platform template (link shown as "[secure link]"). */
  async preview(actor: Actor, jobId: string, dto: SignatureRequestPreviewDto): Promise<MessagePreviewResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      const req = this.links.customerRequest(st);
      const [tpl] = await tx
        .select({ title: messageTemplateVersions.title, body: messageTemplateVersions.body, smsText: messageTemplateVersions.smsText, ctaLabel: messageTemplateVersions.ctaLabel })
        .from(messageTemplateVersions)
        .innerJoin(messageTemplates, eq(messageTemplates.id, messageTemplateVersions.templateId))
        .where(and(eq(messageTemplates.key, 'signature_request'), eq(messageTemplateVersions.status, 'published')))
        .limit(1);
      const hours = dto.validForHours ?? (await this.links.linkOptions(tx)).defaultTtlHours;
      const expires = new Date(Date.now() + hours * 3600 * 1000);
      const vars: Record<string, string> = {
        'customer.first_name': firstNameOf(dto.recipientName || req.signerName),
        'company.name': st.company.tradingName,
        'job.number': job.jobNumber,
        'signing.link': '[secure link]',
        'signing.expires_at': new Intl.DateTimeFormat('en-AU', { timeZone: st.company.timezone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(expires),
      };
      let previewUrl: string | null = null;
      let previewExpiresAt: string | null = null;
      if (dto.includePageLink) {
        const p = await this.links.createPreview(tx, actor, st, dto.channel ?? 'email');
        previewUrl = p.url;
        previewExpiresAt = p.expiresAt.toISOString();
      }
      return {
        templateConfigured: !!tpl,
        companyName: st.company.tradingName,
        title: tpl ? renderPlaceholders(tpl.title, vars) : null,
        body: tpl ? renderPlaceholders(tpl.body, vars) : null,
        smsText: tpl?.smsText ? renderPlaceholders(tpl.smsText, vars) : null,
        ctaLabel: tpl?.ctaLabel ?? null,
        previewUrl,
        previewExpiresAt,
      };
    });
  }

  async revoke(actor: Actor, jobId: string, requestId: string, reason?: string): Promise<void> {
    this.state.assertCompany(actor);
    await this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      const st = await this.state.sync(tx, job, actor.userId);
      const req = st.requests.find((r) => r.id === requestId);
      if (!req) throw new NotFoundError('signature_request', 'Signature request not found.');
      await this.links.cancelLink(tx, actor, st, req, reason);
    });
  }

  async handover(actor: Actor, jobId: string): Promise<HandoverResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      const h = await this.links.startHandover(tx, actor, st, 'company_admin');
      return {
        handoverUrl: `${config().SIGNING_BASE_URL.replace(/\/+$/, '')}/${h.token}?mode=handover`,
        signingToken: h.token,
        signatureRequestId: h.requestId,
        expiresAt: h.expiresAt.toISOString(),
      };
    });
  }

  // ================================================================== order exceptions
  async exceptionReasons(tx: Tx): Promise<Array<{ code: string; label: string }>> {
    const codes = await readSetting<unknown>(tx, 'signing.orderExceptionReasonCodes');
    if (!Array.isArray(codes)) return [];
    return codes
      .map((c) => (typeof c === 'string' ? { code: c, label: humaniseCode(c) } : c && typeof c === 'object' && typeof (c as { code?: unknown }).code === 'string' ? { code: (c as { code: string }).code, label: String((c as { label?: unknown }).label ?? humaniseCode((c as { code: string }).code)) } : null))
      .filter((c): c is { code: string; label: string } => !!c && /^[a-z][a-z0-9_]{1,63}$/.test(c.code));
  }

  private async exceptionView(tx: Tx, actor: Actor, e: ExceptionRow, reasons: Array<{ code: string; label: string }>): Promise<OrderExceptionResponse> {
    const ids = [e.requestedBy, e.decidedBy].filter((x): x is string => !!x);
    const names = new Map((await tx.select({ id: users.id, f: users.firstName, l: users.lastName }).from(users).where(inArray(users.id, ids))).map((u) => [u.id, `${u.f} ${u.l}`.trim()]));
    const approver = can(actor, 'signatures.approve_exception');
    return {
      id: e.id,
      status: e.status,
      reasonCode: e.reasonCode,
      reasonLabel: reasons.find((r) => r.code === e.reasonCode)?.label ?? humaniseCode(e.reasonCode),
      note: e.note,
      requestedBy: e.requestedBy,
      requestedByName: names.get(e.requestedBy) ?? 'Team member',
      requestedAt: e.requestedAt.toISOString(),
      decidedByName: e.decidedBy ? (names.get(e.decidedBy) ?? null) : null,
      decidedAt: iso(e.decidedAt),
      decisionNote: e.decisionNote,
      canDecide: approver && e.status === 'pending' && e.requestedBy !== actor.userId,
      canWithdraw: e.status === 'pending' && e.requestedBy === actor.userId,
      canRevoke: approver && e.status === 'approved',
    };
  }

  async requestException(actor: Actor, jobId: string, dto: CreateOrderExceptionDto, idempotencyKey?: string): Promise<OrderExceptionResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.request');
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      const reasons = await this.exceptionReasons(tx);
      if (!reasons.length) throw new BusinessRuleError('EXCEPTIONS_NOT_CONFIGURED', 'Signing-order exception reasons are not configured by the platform, so exceptions cannot be requested.');
      if (!reasons.some((r) => r.code === dto.reasonCode)) throw ValidationFailedError.field('reasonCode', 'Choose one of the listed reasons.');
      const req = this.links.customerRequest(st);
      if (req.status === 'signed') throw new ConflictError('ALREADY_SIGNED', 'The customer has already signed.');
      if (this.state.orderState(st).professionalComplete) throw new BusinessRuleError('NOT_NEEDED', 'The professionals have signed, so no exception is needed.');
      if (st.exception) throw new ConflictError('EXCEPTION_EXISTS', 'An exception is already pending or approved for this declaration.');
      const id = randomUUID();
      await tx.insert(signatureOrderExceptions).values({
        id,
        companyId: job.companyId,
        jobId: job.id,
        signatureRequestId: req.id,
        jobVersion: req.jobVersion,
        reasonCode: dto.reasonCode,
        note: dto.note,
        status: 'pending',
        requestedBy: actor.userId,
        requestedByMembershipId: actor.membershipId!,
        idempotencyKey: idempotencyKey ?? null,
      });
      await this.audit.record(
        {
          action: 'signature.exception_requested',
          entityType: 'signature_order_exception',
          entityId: id,
          jobId: job.id,
          summary: `Customer-first signing exception requested for ${job.jobNumber} (${humaniseCode(dto.reasonCode)})`,
          after: { reasonCode: dto.reasonCode, status: 'pending' },
          reason: dto.note,
          module: 'signatures',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      const approvers = rowsOf<{ user_id: string }>(
        await tx.execute(sql`
          select distinct m.user_id from memberships m
            join membership_roles mr on mr.membership_id = m.id
            join roles r on r.id = mr.role_id
           where m.company_id = ${job.companyId} and m.status = 'active' and r.code = 'company_admin' and m.user_id <> ${actor.userId}`),
      ).map((r) => r.user_id);
      if (approvers.length) {
        await this.notifier.notify(
          {
            userIds: approvers,
            companyId: job.companyId,
            type: 'signature.exception_requested',
            title: `Signing-order exception requested on ${job.jobNumber}`,
            body: `${actor.name} asked to let the customer sign before the professionals. Review the reason on the job’s signatures tab.`,
            severity: 'warning',
            link: `/jobs/${job.id}/signatures`,
            entityType: 'signature_order_exception',
            entityId: id,
            jobId: job.id,
            requiresAction: 'approval',
          },
          tx,
        );
      }
      const [row] = await tx.select().from(signatureOrderExceptions).where(eq(signatureOrderExceptions.id, id));
      return this.exceptionView(tx, actor, row!, reasons);
    });
  }

  async decideException(actor: Actor, jobId: string, exceptionId: string, decision: 'approve' | 'reject' | 'withdraw' | 'revoke', note?: string): Promise<OrderExceptionResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const job = await this.state.loadJob(tx, actor, jobId, 'signatures.read');
      const st = await this.state.sync(tx, job, actor.userId);
      const [row] = await tx
        .select()
        .from(signatureOrderExceptions)
        .where(and(eq(signatureOrderExceptions.id, exceptionId), eq(signatureOrderExceptions.jobId, job.id)))
        .for('update');
      if (!row) throw new NotFoundError('signature_order_exception', 'Exception not found.');
      const now = new Date();
      const reasons = await this.exceptionReasons(tx);
      if (decision === 'withdraw') {
        if (row.requestedBy !== actor.userId) throw new ForbiddenError('Only the person who asked can withdraw this request.', 'NOT_REQUESTER');
        if (row.status !== 'pending') throw new ConflictError('EXCEPTION_DECIDED', 'This exception has already been decided.');
        await tx.update(signatureOrderExceptions).set({ status: 'withdrawn', withdrawnAt: now, updatedAt: now, rowVersion: sql`${signatureOrderExceptions.rowVersion} + 1` }).where(eq(signatureOrderExceptions.id, row.id));
      } else {
        if (!can(actor, 'signatures.approve_exception')) throw new ForbiddenError('You do not have permission to decide signing-order exceptions.', 'FORBIDDEN');
        if (decision === 'revoke') {
          if (row.status !== 'approved' && row.status !== 'pending') throw new ConflictError('EXCEPTION_DECIDED', 'Only a pending or approved exception can be revoked.');
          if (!note || note.length < 5) throw ValidationFailedError.field('note', 'Give a reason for revoking the exception.');
          await tx
            .update(signatureOrderExceptions)
            .set({ status: 'revoked', revokedAt: now, revokedBy: actor.userId, revokedReason: note, updatedAt: now, rowVersion: sql`${signatureOrderExceptions.rowVersion} + 1` })
            .where(eq(signatureOrderExceptions.id, row.id));
          await tx
            .update(signatureRequests)
            .set({ orderExceptionId: null, orderExceptionApprovedBy: null, orderExceptionApprovedAt: null, orderExceptionReason: null, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
            .where(and(eq(signatureRequests.id, row.signatureRequestId), eq(signatureRequests.orderExceptionId, row.id)));
          // A customer link issued under the exception stops working while the professionals are outstanding.
          const req = st.requests.find((r) => r.id === row.signatureRequestId);
          if (req && req.status !== 'signed' && !this.state.orderState(st).professionalComplete) await this.links.revokeLive(tx, actor.userId, req, 'cancelled', now, job.jobNumber, note);
        } else {
          if (row.status !== 'pending') throw new ConflictError('EXCEPTION_DECIDED', 'This exception has already been decided.');
          if (row.requestedBy === actor.userId) throw new ForbiddenError('Another administrator must decide an exception you requested.', 'SELF_APPROVAL');
          if (decision === 'reject' && (!note || note.length < 5)) throw ValidationFailedError.field('note', 'Give a reason for rejecting the exception.');
          if (decision === 'approve' && row.jobVersion !== job.materialVersion) throw new ConflictError('DOCUMENT_CHANGED', 'The job changed after this request. Ask for a new exception.');
          await tx
            .update(signatureOrderExceptions)
            .set({
              status: decision === 'approve' ? 'approved' : 'rejected',
              decidedBy: actor.userId,
              decidedByMembershipId: actor.membershipId ?? null,
              decidedAt: now,
              decisionNote: note ?? null,
              updatedAt: now,
              rowVersion: sql`${signatureOrderExceptions.rowVersion} + 1`,
            })
            .where(eq(signatureOrderExceptions.id, row.id));
          if (decision === 'approve') {
            await tx
              .update(signatureRequests)
              .set({
                orderExceptionId: row.id,
                orderExceptionApprovedBy: actor.userId,
                orderExceptionApprovedAt: now,
                orderExceptionReason: `${humaniseCode(row.reasonCode)}: ${row.note}`,
                updatedAt: now,
                rowVersion: sql`${signatureRequests.rowVersion} + 1`,
              })
              .where(eq(signatureRequests.id, row.signatureRequestId));
          }
        }
        await this.notifier.notify(
          {
            userIds: [row.requestedBy],
            companyId: job.companyId,
            type: `signature.exception_${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'revoked'}`,
            title: `Signing-order exception ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'revoked'} on ${job.jobNumber}`,
            body: note ? `${actor.name}: ${note}` : `${actor.name} ${decision === 'approve' ? 'approved' : 'updated'} the exception.`,
            severity: decision === 'approve' ? 'success' : 'warning',
            link: `/jobs/${job.id}/signatures`,
            entityType: 'signature_order_exception',
            entityId: row.id,
            jobId: job.id,
          },
          tx,
        );
      }
      await this.audit.record(
        {
          action: `signature.exception_${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'withdraw' ? 'withdrawn' : 'revoked'}`,
          entityType: 'signature_order_exception',
          entityId: row.id,
          jobId: job.id,
          summary: `Customer-first signing exception for ${job.jobNumber} ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'withdraw' ? 'withdrawn' : 'revoked'}`,
          before: { status: row.status },
          after: { status: decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : decision === 'withdraw' ? 'withdrawn' : 'revoked' },
          reason: note ?? null,
          module: 'signatures',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      const [updated] = await tx.select().from(signatureOrderExceptions).where(eq(signatureOrderExceptions.id, row.id));
      return this.exceptionView(tx, actor, updated!, reasons);
    });
  }

  // ================================================================== field app
  /**
   * Field job loader: the caller's membership must be an active member of the team of a job that has left
   * draft (field-access.ts, the same rule as /field/jobs) — planned and removed members get 404.
   */
  async loadFieldJob(tx: Tx, actor: Actor, jobId: string): Promise<JobRow> {
    this.state.assertField(actor);
    if (!actor.companyId) throw new NotFoundError('job', 'Job not found.');
    if (!(await isActiveFieldMember(tx, actor, jobId))) throw new NotFoundError('job', 'Job not found.');
    const job = await this.state.loadJobById(tx, actor.companyId, jobId).catch(() => null);
    if (!job) throw new NotFoundError('job', 'Job not found.');
    return job;
  }

  async fieldJobSignatures(actor: Actor, jobId: string): Promise<FieldJobSignaturesResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.loadFieldJob(tx, actor, jobId);
      const st = await this.state.sync(tx, job, actor.userId);
      const order = this.state.orderState(st);
      const now = new Date();
      const signers = st.requests
        .filter((r) => !['cancelled', 'not_required'].includes(r.status))
        .map((r): FieldSignerRow => {
          const display = displayStatusOf(r.status, r.expiresAt, now);
          const status = r.signerRole === 'customer' && display === 'awaiting' && (r.status === 'sent' || r.status === 'viewed') ? 'link_sent' : display;
          return {
            requestId: r.id,
            role: r.signerRole,
            roleLabel: ROLE_LABELS[r.signerRole],
            signerName: r.signerName,
            status: status === 'awaiting' ? 'awaiting' : status,
            signedAt: iso(r.signedAt),
            channel: r.channel,
            linkExpiresAt: r.signerRole === 'customer' ? iso(r.expiresAt) : null,
            isCurrentUser: r.signerUserId === actor.userId,
            reason: r.status === 'invalidated' ? r.invalidatedReason : null,
          };
        });
      for (const role of st.missingWording) {
        signers.push({ requestId: null, role, roleLabel: ROLE_LABELS[role], signerName: null, status: 'blocked', signedAt: null, channel: null, linkExpiresAt: null, isCurrentUser: false, reason: 'Declaration wording not configured' });
      }
      for (const role of PROFESSIONAL_ROLES) {
        if (!st.team.some((m) => m.jobRole === role) && st.active) {
          signers.push({ requestId: null, role, roleLabel: ROLE_LABELS[role], signerName: null, status: 'not_required', signedAt: null, channel: null, linkExpiresAt: null, isCurrentUser: false, reason: `No ${ROLE_LABELS[role].toLowerCase()} assigned` });
        }
      }
      const required = signers.filter((s) => s.status !== 'not_required' && s.status !== 'invalidated');
      const customerReq = st.requests.find((r) => r.signerRole === 'customer' && !CLOSED.includes(r.status)) ?? null;
      const live = customerReq ? (st.liveTokens.get(customerReq.id) ?? null) : null;
      let exceptionApproved: { by: string | null; reason: string } | null = null;
      if (st.exception?.status === 'approved') {
        const [u] = st.exception.decidedBy ? await tx.select({ f: users.firstName, l: users.lastName }).from(users).where(eq(users.id, st.exception.decidedBy)) : [];
        exceptionApproved = { by: u ? `${u.f} ${u.l}`.trim() : null, reason: humaniseCode(st.exception.reasonCode) };
      }
      return {
        declarationVersion: [...st.declarations.values()][0]?.versionNo ?? null,
        jobVersion: job.materialVersion,
        jobNumber: job.jobNumber,
        signedCount: required.filter((s) => s.status === 'signed').length,
        requiredCount: required.length,
        signers,
        customer: {
          name: customerReq?.signerName ?? st.customer?.displayName ?? null,
          requestId: customerReq?.id ?? null,
          unlocked: order.customerUnlocked,
          lockReason: order.customerUnlocked ? null : order.lockReason,
          exceptionApproved,
          activeLink: live
            ? { channel: live.channel, sentAt: iso(live.sentAt), expiresAt: live.expiresAt.toISOString(), sentToEmailMasked: live.sentToEmailMasked, sentToMobileMasked: live.sentToMobileMasked, mode: live.mode }
            : null,
        },
        timezone: st.company.timezone,
      };
    });
  }

  /** The caller's own request (M18 / M44 / M53); another signer's request is 404 (BRD p4 "only their own role and version"). */
  async fieldRequest(actor: Actor, requestId: string): Promise<FieldSignatureRequestResponse> {
    return this.db.tx(async (tx) => {
      const { st, req } = await this.ownRequest(tx, actor, requestId);
      const decl = st.declarations.get(req.signerRole);
      const blocked = await this.professionalBlock(tx, actor, st, req);
      const snapshot = decl?.snapshot ?? (await tx.select().from(jobDeclarations).where(eq(jobDeclarations.id, req.jobDeclarationId)))[0]!.snapshot;
      const member = st.team.find((m) => m.userId === actor.userId && m.jobRole === req.signerRole);
      const [cred] = member?.credentialId ? await tx.select().from(credentials).where(eq(credentials.id, member.credentialId)).limit(1) : [];
      return {
        requestId: req.id,
        role: req.signerRole,
        roleLabel: ROLE_LABELS[req.signerRole],
        signerName: req.signerName,
        jobNumber: st.job.jobNumber,
        jobName: snapshot.jobName,
        declarationVersion: req.declarationVersion,
        wordingVersion: snapshot.wordingVersion,
        declarationText: snapshot.declarationText,
        consentText: snapshot.consentText,
        consentTextVersion: snapshot.consentVersion,
        documentHash: req.documentHash,
        jobId: st.job.id,
        timezone: st.company.timezone,
        minInk: { ...(await readSetting<MinInk>(tx, 'signing.signatureMinInk')) },
        status: req.status,
        credential: cred ? { number: cred.number, validTo: cred.expiresOn, status: cred.status } : member ? { number: null, validTo: null, status: member.credentialStatus } : null,
        canSign: !blocked,
        blockedReason: blocked,
        signedAt: iso(req.signedAt),
      };
    });
  }

  private async ownRequest(tx: Tx, actor: Actor, requestId: string): Promise<{ st: SignatureState; req: RequestRow }> {
    this.state.assertField(actor);
    const [row] = await tx
      .select({ jobId: signatureRequests.jobId, signerUserId: signatureRequests.signerUserId })
      .from(signatureRequests)
      .where(and(eq(signatureRequests.id, requestId), eq(signatureRequests.companyId, actor.companyId ?? '')))
      .limit(1);
    if (!row || row.signerUserId !== actor.userId) throw new NotFoundError('signature_request', 'Signature request not found.');
    const job = await this.loadFieldJob(tx, actor, row.jobId);
    const st = await this.state.sync(tx, job, actor.userId);
    let req = st.requests.find((r) => r.id === requestId);
    if (!req) {
      // Superseded by a material change: the request is outside the current set; report it as is.
      [req] = await tx.select().from(signatureRequests).where(eq(signatureRequests.id, requestId));
    }
    return { st, req: req! };
  }

  /** Reason the caller cannot sign now, or null (credential snapshot, wording, status, permission). */
  private async professionalBlock(tx: Tx, actor: Actor, st: SignatureState, req: RequestRow): Promise<string | null> {
    if (req.signerRole === 'customer') return 'Customers sign on the signing page.';
    if (req.status === 'signed') return 'Already signed.';
    if (req.status === 'invalidated') return 'The job changed. Open the new declaration.';
    if (!['pending', 'requested'].includes(req.status)) return 'This request is closed.';
    if (!st.active) return 'Signatures are closed for this job.';
    if (st.missingWording.includes(req.signerRole)) return 'Declaration wording not configured';
    if (!can(actor, SIGN_PERMISSION[req.signerRole as ProfessionalRole])) return `Your role cannot sign the ${ROLE_LABELS[req.signerRole].toLowerCase()} declaration.`;
    return this.credentialProblem(tx, st, actor.userId, req.signerRole);
  }

  /** BRD p7: the credential on the job must be verified and valid on the installation date. */
  private async credentialProblem(tx: Tx, st: SignatureState, userId: string, role: SignerRole): Promise<string | null> {
    const member = st.team.find((m) => m.userId === userId && m.jobRole === role);
    if (!member) return 'You are not assigned to this job in that role.';
    if (!member.credentialStatus || !['verified', 'not_required'].includes(member.credentialStatus)) return 'Your credential is not verified for this job.';
    if (member.credentialId) {
      const [cred] = await tx.select().from(credentials).where(eq(credentials.id, member.credentialId)).limit(1);
      if (!cred || cred.status !== 'verified') return 'Your credential is not verified.';
      const onDate = st.job.installationDate ?? new Date().toISOString().slice(0, 10);
      if (cred.expiresOn && cred.expiresOn < onDate) return 'Accreditation expired';
    }
    return null;
  }

  async fieldSign(actor: Actor, requestId: string, dto: FieldSignatureDto): Promise<ProfessionalSignatureResult> {
    // Commit the lazy sync first so a 409 DOCUMENT_CHANGED does not roll back a material-change invalidation.
    await this.db.tx((tx) => this.ownRequest(tx, actor, requestId)).catch(() => undefined);
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId ?? '';
      const [replay] = await tx
        .select()
        .from(signatures)
        .where(and(eq(signatures.companyId, companyId), eq(signatures.clientSignatureId, dto.clientSignatureId)))
        .limit(1);
      if (replay) {
        if (replay.signatureRequestId !== requestId || replay.signerUserId !== actor.userId) throw new ConflictError('IDEMPOTENCY_KEY_REUSED', 'This signature key was already used.');
        const [r] = await tx.select({ v: signatureRequests.declarationVersion }).from(signatureRequests).where(eq(signatureRequests.id, requestId));
        return { signatureId: replay.id, signedAt: replay.signedAt.toISOString(), declarationVersion: r?.v ?? 1, replayed: true };
      }
      const { st, req } = await this.ownRequest(tx, actor, requestId);
      if (req.status === 'signed') throw new ConflictError('ALREADY_SIGNED', 'You have already signed this declaration.');
      if (req.status === 'invalidated' || req.documentHash !== dto.documentHash) throw new ConflictError('DOCUMENT_CHANGED', 'The job changed. Review the new declaration before signing.');
      const decl = st.declarations.get(req.signerRole);
      if (!decl || decl.id !== req.jobDeclarationId) throw new ConflictError('DOCUMENT_CHANGED', 'The job changed. Review the new declaration before signing.');
      if (dto.consentTextVersion !== decl.consentVersion) throw new ConflictError('DOCUMENT_CHANGED', 'The consent wording changed. Review it before signing.');
      if (!can(actor, SIGN_PERMISSION[req.signerRole as ProfessionalRole])) {
        throw new ForbiddenError(`Your role cannot sign the ${ROLE_LABELS[req.signerRole].toLowerCase()} declaration.`, 'FORBIDDEN');
      }
      const block = await this.professionalBlock(tx, actor, st, req);
      if (block) {
        const credential = /credential|Accreditation|assigned/i.test(block);
        if (credential) throw new ForbiddenError(block, 'CREDENTIAL_INVALID');
        throw new BusinessRuleError(block === 'Declaration wording not configured' ? 'WORDING_NOT_CONFIGURED' : 'CANNOT_SIGN', block);
      }
      const captured = await this.capture.validate(tx, dto.strokes, dto.imagePng);
      const id = randomUUID();
      const stored = await this.capture.store(st.job.companyId, st.job.id, id, captured.png);
      const now = new Date();
      const ctx = RequestContext.current();
      const member = st.team.find((m) => m.userId === actor.userId && m.jobRole === req.signerRole)!;
      await tx.insert(signatures).values({
        id,
        companyId: st.job.companyId,
        jobId: st.job.id,
        signatureRequestId: req.id,
        jobDeclarationId: decl.id,
        signerRole: req.signerRole,
        signerName: req.signerName,
        signerUserId: actor.userId,
        signerMembershipId: member.membershipId,
        imageKey: stored.key,
        imageSha256: stored.sha256,
        strokes: captured.strokes,
        consentGiven: true,
        consentVersion: decl.consentVersion,
        consentTextHash: sha256(decl.snapshot.consentText),
        documentHash: decl.documentHash,
        jobVersion: decl.jobVersion,
        channel: 'in_app',
        signedAt: now,
        signedAtClient: dto.signedAtDevice ? new Date(dto.signedAtDevice) : null,
        clientTimezone: dto.clientTimezone ?? null,
        clientSignatureId: dto.clientSignatureId,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
        deviceId: actor.deviceId ?? null,
        latitude: dto.latitude !== undefined && dto.longitude !== undefined ? dto.latitude : null,
        longitude: dto.latitude !== undefined && dto.longitude !== undefined ? dto.longitude : null,
        accuracyM: dto.latitude !== undefined && dto.longitude !== undefined ? (dto.accuracyM ?? null) : null,
      });
      await tx
        .update(signatureRequests)
        .set({ status: 'signed', signedAt: now, requestedAt: req.requestedAt ?? now, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
        .where(eq(signatureRequests.id, req.id));
      const credential = member.credentialId ? (await tx.select({ number: credentials.number, expiresOn: credentials.expiresOn, status: credentials.status }).from(credentials).where(eq(credentials.id, member.credentialId)))[0] : null;
      await this.audit.record(
        {
          action: 'signature.signed',
          entityType: 'signature',
          entityId: id,
          jobId: st.job.id,
          summary: `${req.signerName} signed the ${ROLE_LABELS[req.signerRole].toLowerCase()} declaration v${decl.versionNo} for ${st.job.jobNumber}`,
          after: {
            role: req.signerRole,
            declarationVersion: decl.versionNo,
            documentHash: decl.documentHash,
            consentVersion: decl.consentVersion,
            imageSha256: stored.sha256,
            credentialSnapshot: { status: member.credentialStatus, number: credential?.number ?? null, expiresOn: credential?.expiresOn ?? null },
          },
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      if (req.requestedBy && req.requestedBy !== actor.userId) {
        await this.notifier.notify(
          {
            userIds: [req.requestedBy],
            companyId: st.job.companyId,
            type: 'signature.signed',
            title: `${req.signerName} signed ${st.job.jobNumber}`,
            body: `The ${ROLE_LABELS[req.signerRole].toLowerCase()} declaration v${decl.versionNo} is signed.`,
            severity: 'success',
            link: `/jobs/${st.job.id}/signatures`,
            entityType: 'signature',
            entityId: id,
            jobId: st.job.id,
          },
          tx,
        );
      }
      return { signatureId: id, signedAt: now.toISOString(), declarationVersion: decl.versionNo, replayed: false };
    });
  }

  async fieldHandover(actor: Actor, jobId: string, signatureRequestId?: string): Promise<{ signingToken: string; expiresAt: string }> {
    return this.db.tx(async (tx) => {
      const job = await this.loadFieldJob(tx, actor, jobId);
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      this.assertFieldUnlocked(st);
      const h = await this.links.startHandover(tx, actor, st, 'field_app', signatureRequestId);
      return { signingToken: h.token, expiresAt: h.expiresAt.toISOString() };
    });
  }

  async fieldSendLink(actor: Actor, jobId: string, channel: CustomerLinkChannel, ttlHours: number, signatureRequestId?: string, clientRequestId?: string) {
    return this.db.tx(async (tx) => {
      const job = await this.loadFieldJob(tx, actor, jobId);
      const st = await this.state.sync(tx, job, actor.userId);
      this.assertActive(st);
      this.assertFieldUnlocked(st);
      const sent = await this.links.sendCustomerLink(tx, actor, st, { channel, ttlHours, idempotencyKey: clientRequestId, source: 'field_app' }, signatureRequestId);
      return {
        sentToEmailMasked: sent.sentToEmailMasked,
        sentToMobileMasked: sent.sentToMobileMasked,
        sentAt: sent.sentAt.toISOString(),
        expiresAt: sent.linkExpiresAt.toISOString(),
        status: 'link_sent',
      };
    });
  }

  /** Field contract answers 409 CUSTOMER_LOCKED (field-app-1 M17/M20). */
  private assertFieldUnlocked(st: SignatureState): void {
    const order = this.state.orderState(st);
    if (!order.customerUnlocked) throw new ConflictError('CUSTOMER_LOCKED', order.lockReason ?? 'Customer signing is locked.', { waitingFor: order.waitingFor });
  }

  private assertActive(st: SignatureState): void {
    if (!st.active) {
      throw new BusinessRuleError('JOB_NOT_SIGNABLE', st.job.status === 'draft' ? 'Assign the job before collecting signatures.' : 'Signatures are closed for this job.');
    }
  }
}

function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}


function wordingMissing(): BusinessRuleError {
  return new BusinessRuleError('WORDING_NOT_CONFIGURED', 'Declaration wording not configured. Signing is blocked until the platform publishes it.');
}

