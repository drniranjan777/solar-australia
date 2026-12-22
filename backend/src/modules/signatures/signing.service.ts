import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type { CookieOptions } from 'express';
import type { SigningPrincipal } from '../../common/context/request-context';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, TooManyRequestsError, ValidationFailedError } from '../../common/errors/app-errors';
import { encryptSecret, hmacSha256Hex, randomNumericCode, randomToken, safeEqual, sha256Hex } from '../../common/utils/crypto';
import { formatLocalDateTime } from '../../common/utils/dates';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { SEALED_VARIABLES_KEY } from '../../core/notifications/message-secrets';
import { MESSAGE_SEND_TOPIC, NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import {
  fileAccessLog,
  jobDeclarations,
  jobs,
  signatureRequests,
  signatures,
  signingRenewalRequests,
  signingTokens,
  termsDocuments,
} from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import type { CustomerSignatureDto, DeclineDto } from './dto/signatures.dto';
import type { SigningCompleteResponse, SigningSummaryResponse } from './dto/signatures.response';
import { SignatureCaptureService } from './signature-capture.service';
import { coveredSystems, DECLINE_REASON_LABELS, firstNameOf, maskEmail, maskMobile, type MinInk, ROLE_LABELS, sha256 } from './signature-rules';
import { type RequestRow, type SignatureState, SignatureStateService, type TokenRow } from './signature-state.service';
import { SignaturesService } from './signatures.service';
import { SigningGoneError, SigningSessionError } from './signing-errors';

/** Restricted signing session cookie (BRD p13 "separate restricted session"); scoped to the token's API path. */
export const SIGNING_COOKIE = 'solara_signing';

interface Loaded {
  token: TokenRow;
  req: RequestRow;
  st: SignatureState;
}

/**
 * Public customer signing (`/signing/:token/*`, M19–M21, M39–M41, M54): one-time code by email or
 * SMS with attempt limits and lockout, a restricted session cookie, the frozen declaration, sign,
 * decline, close and renewal requests. The token is resolved by the core guard; this service applies
 * the rules the resolver does not (used, locked, preview, session).
 */
@Injectable()
export class SigningService {
  constructor(
    private readonly db: DbService,
    private readonly state: SignatureStateService,
    private readonly signaturesService: SignaturesService,
    private readonly capture: SignatureCaptureService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly outbox: OutboxService,
    private readonly storage: StorageService,
  ) {}

  cookieOptions(rawToken: string, expires?: Date): CookieOptions {
    const cfg = config();
    const secure = cfg.COOKIE_SECURE || cfg.APP_ENV === 'staging' || cfg.APP_ENV === 'production';
    return {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: `/${cfg.API_PREFIX.replace(/^\/+|\/+$/g, '')}/signing/${rawToken}`,
      ...(cfg.COOKIE_DOMAIN ? { domain: cfg.COOKIE_DOMAIN } : {}),
      ...(expires ? { expires } : {}),
    };
  }

  // ------------------------------------------------------------------ loading
  /**
   * Commits the lazy sync (material-change invalidation, link expiry) in its own transaction first,
   * so a request that then fails (409 DOCUMENT_CHANGED, 410) does not roll the invalidation back.
   */
  private async presync(p: SigningPrincipal): Promise<void> {
    await this.db.tx(async (tx) => {
      const job = await this.state.loadJobById(tx, p.companyId, p.jobId);
      await this.state.sync(tx, job, null);
    });
  }

  private async load(tx: Tx, p: SigningPrincipal): Promise<Loaded> {
    const job = await this.state.loadJobById(tx, p.companyId, p.jobId);
    const st = await this.state.sync(tx, job, null);
    const [token] = await tx.select().from(signingTokens).where(eq(signingTokens.id, p.tokenId));
    const [req] = await tx.select().from(signatureRequests).where(eq(signatureRequests.id, p.signatureRequestId));
    if (!token || !req) throw new SigningGoneError('LINK_EXPIRED', 'This link is no longer valid.');
    return { token, req, st };
  }

  /** Revoked by the sync (material change) or locked: the link cannot continue. */
  private assertLive(l: Loaded): void {
    const t = l.token;
    if (t.revokedAt) {
      if (t.revokedReason === 'material_change' || l.req.status === 'invalidated') {
        throw new ConflictError('DOCUMENT_CHANGED', 'This record has changed. Your installer will send a new link.');
      }
      if (t.revokedReason === 'locked') throw new SigningGoneError('LINK_LOCKED', 'Too many incorrect codes. Ask your installer for a new link.');
      throw new SigningGoneError('LINK_EXPIRED', 'This link is no longer valid.');
    }
    if (t.expiresAt <= new Date() && !t.usedAt) throw new SigningGoneError('LINK_EXPIRED', 'This link has expired.');
  }

  private assertUnused(l: Loaded): void {
    if (l.token.usedAt || l.token.closedAt || ['signed', 'declined'].includes(l.req.status)) {
      throw new SigningGoneError('LINK_USED', 'This link has already been used.');
    }
  }

  /** True when the request carries a valid restricted session (or needs none). Touches the idle clock. */
  private async sessionValid(tx: Tx, token: TokenRow, cookie: string | undefined, touch = true): Promise<boolean> {
    if (token.mode !== 'remote' || !token.verificationRequired) return true;
    if (!cookie || !token.sessionHash || !token.sessionExpiresAt || !token.sessionLastSeenAt) return false;
    if (!safeEqual(sha256Hex(cookie), token.sessionHash)) return false;
    const now = new Date();
    const idle = await readSetting<number>(tx, 'signing.sessionIdleMinutes');
    if (token.sessionExpiresAt <= now || token.sessionLastSeenAt.getTime() + idle * 60000 <= now.getTime()) return false;
    if (touch) await tx.update(signingTokens).set({ sessionLastSeenAt: now, updatedAt: now }).where(eq(signingTokens.id, token.id));
    return true;
  }

  private async requireSession(tx: Tx, token: TokenRow, cookie: string | undefined): Promise<void> {
    if (!(await this.sessionValid(tx, token, cookie))) throw new SigningSessionError();
  }

  // ------------------------------------------------------------------ GET /signing/:token
  async summary(p: SigningPrincipal, cookie: string | undefined): Promise<SigningSummaryResponse> {
    await this.presync(p);
    return this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      const { token, req, st } = l;
      const base = this.emptySummary(st, token);
      if (token.usedAt || token.closedAt || ['signed', 'declined'].includes(req.status)) {
        // No private data after completion (M21 "Reloading shows M41 or M54").
        return { ...base, state: token.closedAt ? 'closed' : req.status === 'declined' || token.consumedFor === 'decline' ? 'declined' : 'signed' };
      }
      this.assertLive(l);
      const now = new Date();
      if (token.mode !== 'preview') {
        await tx
          .update(signingTokens)
          .set({ firstViewedAt: token.firstViewedAt ?? now, lastViewedAt: now, viewCount: sql`${signingTokens.viewCount} + 1`, updatedAt: now })
          .where(eq(signingTokens.id, token.id));
        if (req.status === 'sent') {
          await tx
            .update(signatureRequests)
            .set({ status: 'viewed', viewedAt: now, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
            .where(and(eq(signatureRequests.id, req.id), eq(signatureRequests.status, 'sent')));
        }
      }
      const verified = await this.sessionValid(tx, token, cookie);
      if (!verified) {
        const resendSeconds = await readSetting<number>(tx, 'signing.otpResendSeconds');
        const maxSends = await readSetting<number>(tx, 'signing.otpMaxSends');
        return {
          ...base,
          state: 'verify',
          requiresVerification: true,
          verificationChannels: this.channels(token, req),
          codeSentTo: token.otpChannel ?? null,
          resendAvailableAt: token.otpSentAt ? new Date(token.otpSentAt.getTime() + resendSeconds * 1000).toISOString() : null,
          codeSendsLeft: Math.max(0, maxSends - token.otpSendCount),
        };
      }
      return this.fullSummary(tx, l, base);
    });
  }

  private emptySummary(st: SignatureState, token: TokenRow): SigningSummaryResponse {
    return {
      state: 'ready',
      mode: token.mode,
      tenantTradingName: st.company.tradingName,
      requiresVerification: false,
      verificationChannels: [],
      resendAvailableAt: null,
      codeSendsLeft: null,
      codeSentTo: null,
      expiresAt: token.expiresAt.toISOString(),
      idleMinutes: 15,
      signerFirstName: null,
      signerName: null,
      jobName: null,
      jobNumber: null,
      customerName: null,
      addressShort: null,
      solarKw: null,
      storageKwh: null,
      hasSolar: false,
      hasStorage: false,
      installationDate: null,
      equipment: [],
      declaration: null,
      privacyNotice: null,
      declineReasons: [],
      locked: false,
      minInk: null,
      timezone: null,
    };
  }

  private async fullSummary(tx: Tx, l: Loaded, base: SigningSummaryResponse): Promise<SigningSummaryResponse> {
    const { token, req, st } = l;
    const [decl] = await tx.select().from(jobDeclarations).where(eq(jobDeclarations.id, req.jobDeclarationId));
    if (!decl) throw new SigningGoneError('LINK_EXPIRED', 'This link is no longer valid.');
    const s = decl.snapshot;
    const order = this.state.orderState(st);
    const notice = await this.privacyNotice(tx);
    const idle = await readSetting<number>(tx, token.mode === 'handover' ? 'signing.customerModeIdleMinutes' : 'signing.sessionIdleMinutes');
    return {
      ...base,
      state: 'ready',
      idleMinutes: idle,
      signerFirstName: firstNameOf(req.signerName),
      signerName: req.signerName,
      jobName: s.jobName,
      jobNumber: s.jobNumber,
      customerName: s.customerName,
      addressShort: s.addressShort,
      solarKw: s.solarKwDc,
      storageKwh: s.storageUsableKwh,
      ...coveredSystems(s),
      installationDate: s.installationDate || null,
      equipment: s.equipment.map((e) => `${e.quantity} × ${e.label || e.category}`),
      declaration: {
        version: decl.versionNo,
        wordingVersion: s.wordingVersion,
        summaryText: s.declarationText,
        consentText: s.consentText,
        consentTextVersion: s.consentVersion,
        documentHash: decl.documentHash,
        hasFullDocument: true,
      },
      privacyNotice: notice ? { title: notice.title, body: notice.body, versionNo: notice.versionNo } : null,
      declineReasons: Object.entries(DECLINE_REASON_LABELS).map(([code, label]) => ({ code, label })),
      locked: !order.customerUnlocked,
      minInk: { ...(await readSetting<MinInk>(tx, 'signing.signatureMinInk')) },
      timezone: st.company.timezone,
    };
  }

  private channels(token: TokenRow, req: RequestRow): Array<{ type: 'email' | 'sms'; masked: string }> {
    const out: Array<{ type: 'email' | 'sms'; masked: string }> = [];
    const email = token.sentToEmailMasked ?? maskEmail(req.signerEmail);
    const mobile = token.sentToMobileMasked ?? maskMobile(req.signerMobile);
    if (token.channel !== 'sms' && req.signerEmail && email) out.push({ type: 'email', masked: email });
    if (token.channel !== 'email' && req.signerMobile && mobile) out.push({ type: 'sms', masked: mobile });
    return out;
  }

  private async privacyNotice(tx: Tx) {
    const [n] = await tx
      .select({ id: termsDocuments.id, title: termsDocuments.title, body: termsDocuments.body, versionNo: termsDocuments.versionNo })
      .from(termsDocuments)
      .where(and(eq(termsDocuments.kind, 'privacy_notice'), eq(termsDocuments.audience, 'customers'), eq(termsDocuments.status, 'published')))
      .orderBy(desc(termsDocuments.versionNo))
      .limit(1);
    return n ?? null;
  }

  // ------------------------------------------------------------------ OTP
  async sendCode(p: SigningPrincipal, channel: 'email' | 'sms'): Promise<void> {
    await this.presync(p);
    const outcome = await this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      this.assertUnused(l);
      this.assertLive(l);
      const { token, req, st } = l;
      if (token.mode !== 'remote' || !token.verificationRequired) throw new BusinessRuleError('VERIFICATION_NOT_NEEDED', 'This session does not need a code.');
      if (!this.channels(token, req).some((c) => c.type === channel)) throw ValidationFailedError.field('channel', 'Choose one of the listed contacts.');
      const maxSends = await readSetting<number>(tx, 'signing.otpMaxSends');
      const resendSeconds = await readSetting<number>(tx, 'signing.otpResendSeconds');
      const ttl = await readSetting<number>(tx, 'signing.otpTtlMinutes');
      const now = new Date();
      if (token.otpSendCount >= maxSends) return 'limit' as const;
      if (token.otpSentAt && token.otpSentAt.getTime() + resendSeconds * 1000 > now.getTime()) return 'wait' as const;
      const code = randomNumericCode(6);
      await tx
        .update(signingTokens)
        .set({
          otpHash: sha256Hex(`${token.id}:${code}`),
          otpChannel: channel,
          otpSentAt: now,
          otpExpiresAt: new Date(now.getTime() + ttl * 60000),
          otpSendCount: token.otpSendCount + 1,
          updatedAt: now,
        })
        .where(eq(signingTokens.id, token.id));
      await this.outbox.enqueue(
        MESSAGE_SEND_TOPIC,
        {
          channel,
          to: channel === 'email' ? { email: req.signerEmail, name: req.signerName } : { mobile: req.signerMobile, name: req.signerName },
          // Customer-audience template carrying only {{code}} (sealed; never stored in clear).
          templateKey: 'signing.verification_code',
          variables: {},
          [SEALED_VARIABLES_KEY]: encryptSecret(JSON.stringify({ code })),
          recipientType: 'customer',
          relatedEntityType: 'signature_request',
          relatedEntityId: req.id,
          signingTokenId: token.id,
          jobId: st.job.id,
        },
        { companyId: st.job.companyId, dedupeKey: `signing-otp:${token.id}:${token.otpSendCount + 1}` },
        tx,
      );
      await this.audit.record(
        {
          action: 'signing.code_sent',
          entityType: 'signing_token',
          entityId: token.id,
          jobId: st.job.id,
          summary: `Signing verification code sent by ${channel === 'email' ? 'email' : 'SMS'} for ${st.job.jobNumber}`,
          after: { channel, sendCount: token.otpSendCount + 1 },
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      return 'sent' as const;
    });
    if (outcome === 'limit') throw new TooManyRequestsError('No more codes can be sent for this link. Ask your installer for a new link.');
    if (outcome === 'wait') throw new TooManyRequestsError('Wait a minute before asking for another code.');
  }

  /** Checks the code; failures are committed before the error so attempts and lockout persist. */
  async verify(p: SigningPrincipal, code: string): Promise<{ session: string; expiresAt: Date }> {
    await this.presync(p);
    const result = await this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      this.assertUnused(l);
      this.assertLive(l);
      const { token, req, st } = l;
      if (token.mode !== 'remote' || !token.verificationRequired) throw new BusinessRuleError('VERIFICATION_NOT_NEEDED', 'This session does not need a code.');
      const now = new Date();
      if (!token.otpHash || !token.otpExpiresAt) return { kind: 'no_code' as const };
      if (token.otpExpiresAt <= now) return { kind: 'expired' as const };
      const maxAttempts = await readSetting<number>(tx, 'signing.otpMaxAttempts');
      if (!safeEqual(sha256Hex(`${token.id}:${code}`), token.otpHash)) {
        const attempts = token.otpAttempts + 1;
        if (attempts >= maxAttempts) {
          await tx
            .update(signingTokens)
            .set({ otpAttempts: attempts, lockedAt: now, revokedAt: now, revokedReason: 'locked', updatedAt: now })
            .where(eq(signingTokens.id, token.id));
          await this.audit.record(
            {
              action: 'signing.link_locked',
              entityType: 'signing_token',
              entityId: token.id,
              jobId: st.job.id,
              summary: `Signing link for ${st.job.jobNumber} locked after ${attempts} incorrect codes`,
              after: { attempts },
              actorType: 'signer',
              actorLabel: req.signerName,
              source: 'signing_page',
              module: 'signatures',
              referenceDisplay: st.job.jobNumber,
            },
            tx,
          );
          const recipients = [...new Set([req.requestedBy, ...(await this.state.leadAndAdmins(tx, st.job))].filter((x): x is string => !!x))];
          await this.notifier.notify(
            {
              userIds: recipients,
              companyId: st.job.companyId,
              type: 'signature.link_locked',
              title: `Signing link locked on ${st.job.jobNumber}`,
              body: `${req.signerName}'s link was locked after too many incorrect codes. Send a new link if they still need to sign.`,
              severity: 'warning',
              link: `/jobs/${st.job.id}/signatures`,
              entityType: 'signature_request',
              entityId: req.id,
              jobId: st.job.id,
            },
            tx,
          );
          return { kind: 'locked' as const };
        }
        await tx.update(signingTokens).set({ otpAttempts: attempts, updatedAt: now }).where(eq(signingTokens.id, token.id));
        return { kind: 'invalid' as const, attemptsLeft: maxAttempts - attempts };
      }
      const absolute = await readSetting<number>(tx, 'signing.sessionAbsoluteMinutes');
      const session = randomToken(32);
      const expiresAt = new Date(Math.min(now.getTime() + absolute * 60000, token.expiresAt.getTime()));
      await tx
        .update(signingTokens)
        .set({
          otpHash: null,
          otpExpiresAt: null,
          verifiedAt: now,
          sessionHash: sha256Hex(session),
          sessionStartedAt: now,
          sessionLastSeenAt: now,
          sessionExpiresAt: expiresAt,
          updatedAt: now,
        })
        .where(eq(signingTokens.id, token.id));
      await this.audit.record(
        {
          action: 'signing.verified',
          entityType: 'signing_token',
          entityId: token.id,
          jobId: st.job.id,
          summary: `${req.signerName} verified their identity for ${st.job.jobNumber}`,
          after: { channel: token.otpChannel },
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      return { kind: 'ok' as const, session, expiresAt };
    });
    switch (result.kind) {
      case 'ok':
        return { session: result.session, expiresAt: result.expiresAt };
      case 'locked':
        throw new SigningGoneError('LINK_LOCKED', 'Too many incorrect codes. This link is locked. Ask your installer for a new link.');
      case 'invalid':
        throw new BusinessRuleError('INVALID_CODE', `That code is not right. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left.`, { attemptsLeft: result.attemptsLeft });
      case 'expired':
        throw new BusinessRuleError('CODE_EXPIRED', 'That code has expired. Send a new code.');
      default:
        throw new BusinessRuleError('CODE_NOT_SENT', 'Send a code first.');
    }
  }

  // ------------------------------------------------------------------ document
  async document(p: SigningPrincipal, cookie: string | undefined): Promise<{ body: Buffer; fileName: string }> {
    await this.presync(p);
    return this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      this.assertUnused(l);
      this.assertLive(l);
      await this.requireSession(tx, l.token, cookie);
      const [decl] = await tx.select().from(jobDeclarations).where(eq(jobDeclarations.id, l.req.jobDeclarationId));
      if (!decl) throw new SigningGoneError('LINK_EXPIRED', 'This link is no longer valid.');
      const key = await this.signaturesService.ensureDeclarationPdf(tx, l.st.job, decl);
      const body = await this.storage.getBuffer(key);
      const ctx = RequestContext.current();
      await tx.insert(fileAccessLog).values({
        companyId: l.st.job.companyId,
        actorType: 'signer',
        resourceType: 'declaration',
        resourceId: decl.id,
        jobId: l.st.job.id,
        action: 'view',
        outcome: 'allowed',
        purpose: 'customer_signing',
        signingTokenId: l.token.id,
        correlationId: ctx?.requestId ?? null,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
      });
      return { body, fileName: `${l.st.job.jobNumber}-declaration-v${decl.versionNo}.pdf` };
    });
  }

  // ------------------------------------------------------------------ sign
  async sign(p: SigningPrincipal, cookie: string | undefined, dto: CustomerSignatureDto): Promise<SigningCompleteResponse> {
    await this.presync(p);
    return this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      const { token, req, st } = l;
      if (token.mode === 'preview') throw new ConflictError('PREVIEW_ONLY', 'This is a preview. Signing is turned off.');
      this.assertUnused(l);
      this.assertLive(l);
      await this.requireSession(tx, token, cookie);
      const decl = st.declarations.get('customer');
      if (req.status === 'invalidated' || !decl || decl.id !== req.jobDeclarationId || decl.documentHash !== dto.documentHash || decl.consentVersion !== dto.consentTextVersion) {
        throw new ConflictError('DOCUMENT_CHANGED', 'This record has changed. Your installer will send a new link.');
      }
      const order = this.state.orderState(st);
      if (!order.customerUnlocked) throw new ConflictError('CUSTOMER_LOCKED', order.lockReason ?? 'Your installer’s team must sign first.', { waitingFor: order.waitingFor });
      const captured = await this.capture.validate(tx, dto.strokes, dto.imagePng);
      const id = randomUUID();
      const stored = await this.capture.store(st.job.companyId, st.job.id, id, captured.png);
      const notice = await this.privacyNotice(tx);
      const now = new Date();
      const ctx = RequestContext.current();
      const channel = token.mode === 'handover' ? 'in_person' : (token.otpChannel ?? (token.channel === 'sms' ? 'sms' : 'email')) === 'sms' ? 'sms_link' : 'email_link';
      await tx.insert(signatures).values({
        id,
        companyId: st.job.companyId,
        jobId: st.job.id,
        signatureRequestId: req.id,
        jobDeclarationId: decl.id,
        signerRole: 'customer',
        signerName: req.signerName,
        customerId: req.customerId,
        signingTokenId: token.id,
        witnessUserId: token.mode === 'handover' ? token.witnessUserId : null,
        imageKey: stored.key,
        imageSha256: stored.sha256,
        strokes: captured.strokes,
        consentGiven: true,
        consentVersion: decl.consentVersion,
        consentTextHash: sha256(decl.snapshot.consentText),
        privacyNoticeId: notice?.id ?? null,
        documentHash: decl.documentHash,
        jobVersion: decl.jobVersion,
        channel,
        signedAt: now,
        signedAtClient: dto.signedAtClient ? new Date(dto.signedAtClient) : null,
        clientTimezone: dto.clientTimezone ?? null,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
        deviceId: token.mode === 'handover' ? token.handoverDeviceId : null,
      });
      await tx
        .update(signatureRequests)
        .set({ status: 'signed', signedAt: now, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
        .where(eq(signatureRequests.id, req.id));
      await tx.update(signingTokens).set({ usedAt: now, consumedFor: 'signature', updatedAt: now }).where(eq(signingTokens.id, token.id));
      await tx
        .update(signingTokens)
        .set({ revokedAt: now, revokedReason: 'request_closed', updatedAt: now })
        .where(and(eq(signingTokens.signatureRequestId, req.id), ne(signingTokens.id, token.id), isNull(signingTokens.usedAt), isNull(signingTokens.revokedAt)));
      await this.audit.record(
        {
          action: 'signature.signed',
          entityType: 'signature',
          entityId: id,
          jobId: st.job.id,
          summary: `${req.signerName} signed the customer declaration v${decl.versionNo} for ${st.job.jobNumber}`,
          after: { role: 'customer', declarationVersion: decl.versionNo, documentHash: decl.documentHash, consentVersion: decl.consentVersion, channel, imageSha256: stored.sha256, privacyNoticeId: notice?.id ?? null },
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      await this.audit.record(
        {
          action: 'signing.token_consumed',
          entityType: 'signing_token',
          entityId: token.id,
          jobId: st.job.id,
          summary: `Signing ${token.mode === 'handover' ? 'session' : 'link'} for ${st.job.jobNumber} used`,
          after: { consumedFor: 'signature' },
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      const recipients = [...new Set([req.requestedBy, ...(await this.state.leadAndAdmins(tx, st.job))].filter((x): x is string => !!x))];
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: st.job.companyId,
          type: 'signature.signed',
          title: `${req.signerName} signed ${st.job.jobNumber}`,
          body: `The customer declaration v${decl.versionNo} is signed.`,
          severity: 'success',
          link: `/jobs/${st.job.id}/signatures`,
          entityType: 'signature',
          entityId: id,
          jobId: st.job.id,
        },
        tx,
      );
      return {
        reference: st.job.jobNumber,
        signedAt: now.toISOString(),
        signedAtLocal: formatLocalDateTime(now, st.company.timezone),
        declarationVersion: decl.versionNo,
        // No signed-copy message template exists yet, so no copy is sent (the page says "Ask your installer for a copy").
        copySentToMasked: null,
        signerFirstName: firstNameOf(req.signerName),
      };
    });
  }

  // ------------------------------------------------------------------ decline (M39)
  async decline(p: SigningPrincipal, cookie: string | undefined, dto: DeclineDto): Promise<void> {
    if (dto.reasonCode === 'other' && !(dto.comment && dto.comment.length >= 3)) throw ValidationFailedError.field('comment', 'Tell us what is incorrect.');
    await this.presync(p);
    await this.db.tx(async (tx) => {
      const l = await this.load(tx, p);
      const { token, req, st } = l;
      if (token.mode === 'preview') throw new ConflictError('PREVIEW_ONLY', 'This is a preview. Requests are turned off.');
      this.assertUnused(l);
      this.assertLive(l);
      await this.requireSession(tx, token, cookie);
      const now = new Date();
      await tx
        .update(signatureRequests)
        .set({ status: 'declined', declinedAt: now, declineReasonCode: dto.reasonCode, declineReason: dto.comment || null, expiresAt: req.expiresAt, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
        .where(eq(signatureRequests.id, req.id));
      await tx.update(signingTokens).set({ usedAt: now, consumedFor: 'decline', updatedAt: now }).where(eq(signingTokens.id, token.id));
      await this.audit.record(
        {
          action: 'signature.declined',
          entityType: 'signature_request',
          entityId: req.id,
          jobId: st.job.id,
          summary: `${req.signerName} asked for a change to ${st.job.jobNumber}: ${DECLINE_REASON_LABELS[dto.reasonCode] ?? dto.reasonCode}`,
          before: { status: req.status },
          after: { status: 'declined', reasonCode: dto.reasonCode },
          reason: dto.comment ?? null,
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: st.job.jobNumber,
        },
        tx,
      );
      const recipients = [...new Set([req.requestedBy, ...(await this.state.leadAndAdmins(tx, st.job))].filter((x): x is string => !!x))];
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: st.job.companyId,
          type: 'signature.declined',
          title: `${req.signerName} requested a change on ${st.job.jobNumber}`,
          body: `${DECLINE_REASON_LABELS[dto.reasonCode] ?? dto.reasonCode}${dto.comment ? `: ${dto.comment}` : ''}. Correct the job, then send a new link.`,
          severity: 'warning',
          link: `/jobs/${st.job.id}/signatures`,
          entityType: 'signature_request',
          entityId: req.id,
          jobId: st.job.id,
          requiresAction: 'response',
        },
        tx,
      );
    });
  }

  // ------------------------------------------------------------------ close (M41)
  async close(p: SigningPrincipal): Promise<void> {
    await this.db.tx(async (tx) => {
      const [token] = await tx.select().from(signingTokens).where(eq(signingTokens.id, p.tokenId));
      if (!token || token.closedAt) return;
      const now = new Date();
      await tx
        .update(signingTokens)
        .set({ closedAt: now, sessionExpiresAt: token.sessionHash ? now : token.sessionExpiresAt, updatedAt: now })
        .where(eq(signingTokens.id, token.id));
      const [job] = await tx.select({ jobNumber: jobs.jobNumber }).from(jobs).where(eq(jobs.id, p.jobId));
      await this.audit.record(
        {
          action: 'signing.session_closed',
          entityType: 'signing_token',
          entityId: token.id,
          jobId: p.jobId,
          summary: `Signing session for ${job?.jobNumber ?? 'job'} closed`,
          actorType: 'signer',
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: job?.jobNumber ?? null,
        },
        tx,
      );
    });
  }

  // ------------------------------------------------------------------ renewal (M54)
  /**
   * "Request a new link": accepts any well-formed token, even expired, revoked or unknown, always
   * answers 202 and returns nothing (no enumeration). Rate-limited per token per day and per IP per
   * hour; notifies the lead installer and company admins; never sends a new link automatically.
   */
  async renewal(rawToken: string, ip: string | undefined): Promise<void> {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)) return;
    const tokenHash = sha256Hex(rawToken);
    const ipHash = ip ? hmacSha256Hex(config().JWT_ACCESS_SECRET, `signing-renewal:${ip}`) : null;
    await this.db.systemTx(async (tx) => {
      const now = new Date();
      if (ipHash) {
        const perIp = await readSetting<number>(tx, 'signing.renewalRequestsPerIpPerHour');
        const [n] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(signingRenewalRequests)
          .where(and(eq(signingRenewalRequests.ipHash, ipHash), gte(signingRenewalRequests.requestedAt, new Date(now.getTime() - 3600000))));
        if ((n?.n ?? 0) >= perIp) return;
      }
      const [token] = await tx.select().from(signingTokens).where(eq(signingTokens.tokenHash, tokenHash)).limit(1);
      if (!token || token.mode === 'preview') {
        await tx.insert(signingRenewalRequests).values({ companyId: null, tokenHash, outcome: 'unknown_token', ipHash });
        return;
      }
      const [req] = await tx.select().from(signatureRequests).where(eq(signatureRequests.id, token.signatureRequestId));
      const [job] = req ? await tx.select().from(jobs).where(eq(jobs.id, req.jobId)) : [];
      if (!req || !job) {
        await tx.insert(signingRenewalRequests).values({ companyId: null, tokenHash, outcome: 'unknown_token', ipHash });
        return;
      }
      const record = (outcome: 'notified' | 'already_signed' | 'rate_limited' | 'job_inactive', notifiedCount = 0) =>
        tx.insert(signingRenewalRequests).values({ companyId: job.companyId, tokenHash, signingTokenId: token.id, signatureRequestId: req.id, jobId: job.id, outcome, notifiedCount, ipHash });
      if (req.status === 'signed') return void (await record('already_signed'));
      if (['draft', 'cancelled'].includes(job.status)) return void (await record('job_inactive'));
      const perDay = await readSetting<number>(tx, 'signing.renewalRequestsPerDay');
      const [d] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(signingRenewalRequests)
        .where(and(eq(signingRenewalRequests.signatureRequestId, req.id), eq(signingRenewalRequests.outcome, 'notified'), gte(signingRenewalRequests.requestedAt, new Date(now.getTime() - 86400000))));
      if ((d?.n ?? 0) >= perDay) return void (await record('rate_limited'));
      const recipients = await this.state.leadAndAdmins(tx, job);
      await tx
        .update(signingTokens)
        .set({ renewalRequestCount: sql`${signingTokens.renewalRequestCount} + 1`, lastRenewalRequestedAt: now, updatedAt: now })
        .where(eq(signingTokens.id, token.id));
      if (recipients.length) {
        await this.notifier.notify(
          {
            userIds: recipients,
            companyId: job.companyId,
            type: 'signature.renewal_requested',
            title: `${req.signerName} asked for a new signing link`,
            body: `The ${ROLE_LABELS[req.signerRole].toLowerCase()} link for ${job.jobNumber} can no longer be used. Send a new link if they still need to sign.`,
            severity: 'warning',
            link: `/jobs/${job.id}/signatures/customer/send`,
            entityType: 'signature_request',
            entityId: req.id,
            jobId: job.id,
            requiresAction: 'response',
          },
          tx,
        );
      }
      await record('notified', Math.max(1, recipients.length));
      await this.audit.record(
        {
          action: 'signing.renewal_requested',
          entityType: 'signature_request',
          entityId: req.id,
          companyId: job.companyId,
          jobId: job.id,
          summary: `${req.signerName} asked for a new signing link for ${job.jobNumber}`,
          actorType: 'signer',
          actorLabel: req.signerName,
          source: 'signing_page',
          module: 'signatures',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
    });
  }
}
