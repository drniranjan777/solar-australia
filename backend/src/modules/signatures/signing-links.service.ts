import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, TooManyRequestsError, ValidationFailedError } from '../../common/errors/app-errors';
import { encryptSecret, randomToken, sha256Hex } from '../../common/utils/crypto';
import { formatLocalDateTime } from '../../common/utils/dates';
import { normaliseAuMobile } from '../../common/validation/au';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { SEALED_VARIABLES_KEY } from '../../core/notifications/message-secrets';
import { MESSAGE_SEND_TOPIC } from '../../core/notifications/notifier.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import type { Tx } from '../../database/db.types';
import { SIGNING_TOKEN_SOURCES, signatureRequests, signingTokens } from '../../database/schema';

export type SigningTokenSource = (typeof SIGNING_TOKEN_SOURCES)[number];
import { readSetting } from '../checklists/checklist-support';
import { firstNameOf, maskEmail, maskMobile } from './signature-rules';
import { type RequestRow, type SignatureState, SignatureStateService } from './signature-state.service';

export type CustomerLinkChannel = 'email' | 'sms' | 'email_and_sms';

export interface SendLinkInput {
  channel: CustomerLinkChannel;
  ttlHours: number;
  /** Office only (C43): recipient name and contacts; the field app always uses the customer record. */
  recipient?: { name?: string; email?: string | null; mobile?: string | null };
  idempotencyKey?: string;
  source: SigningTokenSource;
}

export interface SentLink {
  requestId: string;
  tokenId: string;
  channel: CustomerLinkChannel;
  sentAt: Date;
  linkExpiresAt: Date;
  sentToEmailMasked: string | null;
  sentToMobileMasked: string | null;
  replacedPrevious: boolean;
}

export interface LinkOptions {
  ttlOptionsHours: number[];
  defaultTtlHours: number;
  maxTtlHours: number;
}

/** Templates owned by the platform (S17); variables only, never addresses or equipment (field-app-2 M37). */
const SIGNATURE_REQUEST_TEMPLATE = 'signature_request';

/**
 * Customer signing links and handover sessions (BRD p10 "Signing channels", p13; C16, C43, M17, M37; T08).
 * Only the SHA-256 hash of a 256-bit token is stored; a new link or handover revokes the request's
 * earlier live tokens (reason resend); links are sent through the outbox with the token link sealed.
 */
@Injectable()
export class SigningLinksService {
  constructor(
    private readonly state: SignatureStateService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async linkOptions(tx: Tx): Promise<LinkOptions> {
    const max = await readSetting<number>(tx, 'signing.linkTtlMaxHours');
    const options = ((await readSetting<number[]>(tx, 'signing.linkTtlOptionsHours')) ?? []).filter((h) => Number.isInteger(h) && h >= 1 && h <= max);
    const preferred = await readSetting<number>(tx, 'signing.linkTtlHours');
    return { ttlOptionsHours: options, defaultTtlHours: options.includes(preferred) ? preferred : (options[0] ?? Math.min(preferred, max)), maxTtlHours: max };
  }

  /** The customer's open request of the current declaration, or 422. */
  customerRequest(state: SignatureState): RequestRow {
    const req = state.requests.find((r) => r.signerRole === 'customer' && !['invalidated', 'cancelled', 'not_required'].includes(r.status));
    if (!req) {
      if (state.missingWording.includes('customer')) throw wordingMissing();
      throw new BusinessRuleError('NO_CUSTOMER_REQUEST', 'This job has no customer signature to collect yet.');
    }
    return req;
  }

  /** Professionals first unless an approved exception exists (409 PROFESSIONAL_SIGNATURES_OUTSTANDING with waitingFor). */
  assertUnlocked(state: SignatureState): void {
    const order = this.state.orderState(state);
    if (!order.customerUnlocked) {
      throw new ConflictError('PROFESSIONAL_SIGNATURES_OUTSTANDING', order.lockReason ?? 'Customer signing is locked.', { waitingFor: order.waitingFor });
    }
  }

  async sendCustomerLink(tx: Tx, actor: Actor, state: SignatureState, input: SendLinkInput, requestId?: string): Promise<SentLink> {
    const req = this.customerRequest(state);
    if (requestId && requestId !== req.id) throw new ConflictError('DOCUMENT_CHANGED', 'This declaration was replaced. Reload to see the current version.');
    if (req.status === 'signed') throw new ConflictError('ALREADY_SIGNED', 'The customer has already signed this declaration.');
    this.assertUnlocked(state);

    if (input.idempotencyKey) {
      const [replay] = await tx
        .select()
        .from(signingTokens)
        .where(and(eq(signingTokens.companyId, state.job.companyId), eq(signingTokens.idempotencyKey, input.idempotencyKey)))
        .limit(1);
      if (replay) {
        if (replay.signatureRequestId !== req.id) throw new ConflictError('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for another link.');
        return {
          requestId: req.id,
          tokenId: replay.id,
          channel: replay.channel as CustomerLinkChannel,
          sentAt: replay.sentAt ?? replay.createdAt,
          linkExpiresAt: replay.expiresAt,
          sentToEmailMasked: replay.sentToEmailMasked,
          sentToMobileMasked: replay.sentToMobileMasked,
          replacedPrevious: false,
        };
      }
    }

    const options = await this.linkOptions(tx);
    if (!options.ttlOptionsHours.includes(input.ttlHours) || input.ttlHours > options.maxTtlHours) {
      throw ValidationFailedError.field('validForHours', `Choose one of the offered link lifetimes (${options.ttlOptionsHours.join(', ')} hours).`);
    }

    const customer = state.customer;
    const name = (input.recipient?.name ?? req.signerName ?? customer?.displayName ?? '').trim();
    const emailRaw = input.recipient ? input.recipient.email : customer?.email;
    const mobileRaw = input.recipient ? input.recipient.mobile : customer?.mobile;
    const email = emailRaw?.trim().toLowerCase() || null;
    const mobile = mobileRaw ? normaliseAuMobile(mobileRaw) : null;
    const wantsEmail = input.channel !== 'sms';
    const wantsSms = input.channel !== 'email';
    if (input.recipient) {
      const errors: Record<string, string[]> = {};
      if (name.length < 2 || name.length > 120) errors['recipient.name'] = ['Enter the recipient’s name (2–120 characters).'];
      if (wantsEmail && !email) errors['recipient.email'] = ['Enter the contact email for an email link.'];
      if (wantsSms && !mobile) errors['recipient.mobile'] = [mobileRaw ? 'Enter an Australian mobile number, e.g. 0412 345 678.' : 'Enter the contact mobile for an SMS link.'];
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);
    } else {
      if (wantsEmail && !email) throw new BusinessRuleError('CONTACT_MISSING', 'No email on record. Ask the office to update the customer.', { field: 'email' });
      if (wantsSms && !mobile) throw new BusinessRuleError('CONTACT_MISSING', 'No mobile on record. Ask the office to update the customer.', { field: 'mobile' });
    }

    const limit = await readSetting<number>(tx, 'signing.linkSendsPerHour');
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(signingTokens)
      .where(and(eq(signingTokens.signatureRequestId, req.id), eq(signingTokens.mode, 'remote'), gte(signingTokens.createdAt, since)));
    if ((recent[0]?.n ?? 0) >= limit) throw new TooManyRequestsError('Too many links sent for this customer. Try again later.');

    const now = new Date();
    const replaced = await this.revokeLive(tx, actor.userId, req, 'resend', now, state.job.jobNumber);
    const raw = randomToken(32);
    const tokenId = randomUUID();
    const expiresAt = new Date(now.getTime() + input.ttlHours * 3600 * 1000);
    const emailMasked = wantsEmail ? maskEmail(email) : null;
    const mobileMasked = wantsSms ? maskMobile(mobile) : null;
    await tx.insert(signingTokens).values({
      id: tokenId,
      companyId: state.job.companyId,
      signatureRequestId: req.id,
      tokenHash: sha256Hex(raw),
      mode: 'remote',
      channel: input.channel,
      sentToEmailMasked: emailMasked,
      sentToMobileMasked: mobileMasked,
      ttlHours: input.ttlHours,
      expiresAt,
      idempotencyKey: input.idempotencyKey ?? null,
      source: input.source,
      createdBy: actor.userId,
      sentAt: now,
      verificationRequired: true,
    });
    const representative = !!customer && name.toLowerCase() !== (customer.displayName ?? '').trim().toLowerCase();
    await tx
      .update(signatureRequests)
      .set({
        status: 'sent',
        channel: input.channel,
        signerName: name || req.signerName,
        signerIsRepresentative: representative,
        signerEmail: email,
        signerMobile: mobile,
        requestedBy: req.requestedBy ?? actor.userId,
        requestedAt: req.requestedAt ?? now,
        sentAt: now,
        expiresAt,
        expiredAt: null,
        viewedAt: null,
        updatedAt: now,
        rowVersion: sql`${signatureRequests.rowVersion} + 1`,
      })
      .where(eq(signatureRequests.id, req.id));

    const link = `${config().SIGNING_BASE_URL.replace(/\/+$/, '')}/${raw}`;
    const variables = {
      'customer.first_name': firstNameOf(name || req.signerName),
      'company.name': state.company.tradingName,
      'job.number': state.job.jobNumber,
      'signing.expires_at': formatLocalDateTime(expiresAt, state.company.timezone),
    };
    const sealed = encryptSecret(JSON.stringify({ 'signing.link': link }));
    for (const channel of [wantsEmail ? 'email' : null, wantsSms ? 'sms' : null].filter((c): c is 'email' | 'sms' => !!c)) {
      await this.outbox.enqueue(
        MESSAGE_SEND_TOPIC,
        {
          channel,
          to: channel === 'email' ? { email, name } : { mobile, name },
          templateKey: SIGNATURE_REQUEST_TEMPLATE,
          variables,
          [SEALED_VARIABLES_KEY]: sealed,
          recipientType: 'customer',
          relatedEntityType: 'signature_request',
          relatedEntityId: req.id,
          signingTokenId: tokenId,
          jobId: state.job.id,
        },
        { companyId: state.job.companyId, dedupeKey: `signing-link:${tokenId}:${channel}` },
        tx,
      );
    }
    await this.audit.record(
      {
        action: 'signing.link_sent',
        entityType: 'signature_request',
        entityId: req.id,
        jobId: state.job.id,
        summary: `Secure signing link for ${state.job.jobNumber} sent to ${name} (${[emailMasked, mobileMasked].filter(Boolean).join(' and ')})`,
        before: { status: req.status, signerName: req.signerName },
        after: {
          status: 'sent',
          tokenId,
          channel: input.channel,
          ttlHours: input.ttlHours,
          expiresAt: expiresAt.toISOString(),
          signerName: name,
          representative,
          source: input.source,
          replacedTokens: replaced,
        },
        module: 'signatures',
        referenceDisplay: state.job.jobNumber,
      },
      tx,
    );
    return {
      requestId: req.id,
      tokenId,
      channel: input.channel,
      sentAt: now,
      linkExpiresAt: expiresAt,
      sentToEmailMasked: emailMasked,
      sentToMobileMasked: mobileMasked,
      replacedPrevious: replaced > 0,
    };
  }

  /** In-person handover (C16 "In-person signing", M17 "Hand over to customer"): pre-verified, short-lived, witnessed. */
  async startHandover(tx: Tx, actor: Actor, state: SignatureState, source: SigningTokenSource, requestId?: string): Promise<{ token: string; tokenId: string; requestId: string; expiresAt: Date }> {
    const req = this.customerRequest(state);
    if (requestId && requestId !== req.id) throw new ConflictError('DOCUMENT_CHANGED', 'This declaration was replaced. Reload to see the current version.');
    if (req.status === 'signed') throw new ConflictError('ALREADY_SIGNED', 'The customer has already signed this declaration.');
    this.assertUnlocked(state);
    const minutes = await readSetting<number>(tx, 'signing.handoverMinutes');
    const now = new Date();
    const replaced = await this.revokeLive(tx, actor.userId, req, 'resend', now, state.job.jobNumber);
    const raw = randomToken(32);
    const tokenId = randomUUID();
    const expiresAt = new Date(now.getTime() + minutes * 60 * 1000);
    await tx.insert(signingTokens).values({
      id: tokenId,
      companyId: state.job.companyId,
      signatureRequestId: req.id,
      tokenHash: sha256Hex(raw),
      mode: 'handover',
      channel: 'in_person',
      expiresAt,
      source,
      createdBy: actor.userId,
      witnessUserId: actor.userId,
      handoverDeviceId: actor.deviceId ?? null,
      verificationRequired: false,
    });
    await tx
      .update(signatureRequests)
      .set({
        status: req.status === 'pending' || req.status === 'expired' || req.status === 'declined' || req.status === 'sent' || req.status === 'viewed' ? 'requested' : req.status,
        channel: 'in_person',
        requestedBy: req.requestedBy ?? actor.userId,
        requestedAt: req.requestedAt ?? now,
        expiresAt: null,
        updatedAt: now,
        rowVersion: sql`${signatureRequests.rowVersion} + 1`,
      })
      .where(eq(signatureRequests.id, req.id));
    await this.audit.record(
      {
        action: 'signing.handover_started',
        entityType: 'signature_request',
        entityId: req.id,
        jobId: state.job.id,
        summary: `In-person signing started for ${state.job.jobNumber} (${req.signerName}), witnessed by ${actor.name}`,
        after: { tokenId, expiresAt: expiresAt.toISOString(), source, replacedTokens: replaced, deviceId: actor.deviceId ?? null },
        module: 'signatures',
        referenceDisplay: state.job.jobNumber,
      },
      tx,
    );
    return { token: raw, tokenId, requestId: req.id, expiresAt };
  }

  /** C43 "Preview signing page": a 30-minute preview token that renders M19 with a watermark and never signs. */
  async createPreview(tx: Tx, actor: Actor, state: SignatureState, channel: CustomerLinkChannel): Promise<{ url: string; expiresAt: Date }> {
    const req = this.customerRequest(state);
    const raw = randomToken(32);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await tx.insert(signingTokens).values({
      id: randomUUID(),
      companyId: state.job.companyId,
      signatureRequestId: req.id,
      tokenHash: sha256Hex(raw),
      mode: 'preview',
      channel,
      expiresAt,
      source: 'company_admin',
      createdBy: actor.userId,
      verificationRequired: false,
    });
    await this.audit.record(
      {
        action: 'signing.preview_opened',
        entityType: 'signature_request',
        entityId: req.id,
        jobId: state.job.id,
        summary: `Signing page preview opened for ${state.job.jobNumber}`,
        module: 'signatures',
        referenceDisplay: state.job.jobNumber,
      },
      tx,
    );
    return { url: `${config().SIGNING_BASE_URL.replace(/\/+$/, '')}/${raw}?mode=preview`, expiresAt };
  }

  /** C16 "Cancel link": revokes the live link; the request returns to "Not requested". */
  async cancelLink(tx: Tx, actor: Actor, state: SignatureState, req: RequestRow, reason: string | undefined): Promise<number> {
    const now = new Date();
    const revoked = await this.revokeLive(tx, actor.userId, req, 'cancelled', now, state.job.jobNumber, reason);
    if (!revoked) throw new BusinessRuleError('NO_ACTIVE_LINK', 'There is no active signing link to cancel.');
    if (req.status === 'sent' || req.status === 'viewed' || req.status === 'requested') {
      await tx
        .update(signatureRequests)
        .set({ status: 'pending', expiresAt: null, updatedAt: now, rowVersion: sql`${signatureRequests.rowVersion} + 1` })
        .where(eq(signatureRequests.id, req.id));
    }
    return revoked;
  }

  /** Revokes the request's live tokens (one at most by the unique index); returns how many. */
  async revokeLive(tx: Tx, actorUserId: string | null, req: RequestRow, reason: 'resend' | 'cancelled' | 'request_closed', now: Date, jobNumber: string, note?: string): Promise<number> {
    const live = await tx
      .select({ id: signingTokens.id, mode: signingTokens.mode })
      .from(signingTokens)
      .where(and(eq(signingTokens.signatureRequestId, req.id), isNull(signingTokens.usedAt), isNull(signingTokens.revokedAt), ne(signingTokens.mode, 'preview')));
    for (const t of live) {
      await tx.update(signingTokens).set({ revokedAt: now, revokedBy: actorUserId, revokedReason: reason, updatedAt: now }).where(eq(signingTokens.id, t.id));
      await this.audit.record(
        {
          action: 'signing.token_revoked',
          entityType: 'signing_token',
          entityId: t.id,
          jobId: req.jobId,
          summary: `Previous signing ${t.mode === 'handover' ? 'session' : 'link'} for ${jobNumber} ${reason === 'resend' ? 'replaced' : 'cancelled'}`,
          after: { reason, mode: t.mode },
          reason: note ?? null,
          module: 'signatures',
          referenceDisplay: jobNumber,
        },
        tx,
      );
    }
    return live.length;
  }
}

function wordingMissing(): BusinessRuleError {
  return new BusinessRuleError('WORDING_NOT_CONFIGURED', 'Declaration wording not configured. Signing is blocked until the platform publishes it.');
}
