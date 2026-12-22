import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { StepUpService } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { type CredentialType, credentials, fileAccessLog } from '../../database/schema';
import { RoleRulesService } from '../roles/role-rules.service';
import { credentialDisplayStatus } from './credential-status';
import type { CredentialInputDto, UpdateCredentialDto } from './dto/team.dto';
import type { CredentialResponse, SignedLinkResponse } from './dto/team.response';
import { companyToday, loadMembers, type MemberRow, requiredTypesOf, warningDaysFor } from './team-members.query';
import { UploadsService } from './uploads.service';

type CredentialRow = typeof credentials.$inferSelect;

export const CREDENTIAL_TYPE_LABELS: Record<CredentialType, string> = {
  cec_installer: 'SAA installer accreditation',
  cec_designer: 'SAA designer accreditation',
  electrical_licence: 'Electrical licence',
  working_at_heights: 'Working at heights',
  white_card: 'White card',
  other: 'Other credential',
};

const SIGNED_LINK_SECONDS = 300;

/**
 * Member credentials (T04; BRD p4 "record licences and accreditations with expiry and verification
 * status"). Verification needs team.verify_credentials, a document that passed the security scan and an
 * expiry after today, and never on one's own credential. A renewal with a new number supersedes the
 * previous credential of the type (kept as history); the same number is updated in place.
 */
@Injectable()
export class CredentialsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly uploads: UploadsService,
    private readonly stepUp: StepUpService,
    private readonly rules: RoleRulesService,
  ) {}

  /** C25: current credentials of a member (history excluded), newest first per type. */
  async listFor(tx: Tx, member: MemberRow, today: string, warningDays: number, required: CredentialType[]): Promise<CredentialResponse[]> {
    const rows = rowsOf<CredentialSqlRow>(
      await tx.execute(sql`
        select c.*, btrim(v.first_name || ' ' || v.last_name) as verified_by_name
        from credentials c left join users v on v.id = c.verified_by
        where c.membership_id = ${member.id}::uuid and c.superseded_by_id is null and c.status <> 'revoked'
        order by c.type, c.created_at desc`),
    );
    return rows.map((r) => toResponse(r, today, warningDays, required));
  }

  /** Validates a credential entered on C25 (invite or add) and inserts it. Runs in the caller's transaction. */
  async create(tx: Tx, actor: Actor, member: Pick<MemberRow, 'id' | 'userId'>, input: CredentialInputDto, today: string): Promise<string> {
    this.validateFields(input.type as CredentialType, input.scope ?? null, input.state ?? null, 'credentials');
    const verified = input.status === 'verified';
    if (verified) {
      this.assertCanVerify(actor, member.userId, input.expiresOn, input.fileId ?? null, today);
      // Verifying is a sensitive action wherever it happens (invite, add credential or PATCH): step-up applies.
      await this.stepUp.assert(actor);
    }
    if (input.expiresOn < today) throw ValidationFailedError.field('expiresOn', 'This credential has already expired.');
    const companyId = actor.companyId!;
    const now = new Date();

    const [sameNumber] = await tx
      .select()
      .from(credentials)
      .where(
        and(
          eq(credentials.membershipId, member.id),
          eq(credentials.type, input.type as CredentialType),
          sql`lower(${credentials.number}) = lower(${input.number})`,
          isNull(credentials.supersededById),
          ne(credentials.status, 'revoked'),
        ),
      )
      .limit(1);
    const id = sameNumber?.id ?? randomUUID();
    const file = input.fileId ? await this.uploads.attach(tx, actor, input.fileId, id) : null;
    const values = {
      number: input.number,
      scope: (input.scope ?? null) as CredentialRow['scope'],
      state: (input.state ?? null) as CredentialRow['state'],
      licenceClass: input.licenceClass ?? null,
      issuer: input.issuer ?? null,
      label: CREDENTIAL_TYPE_LABELS[input.type as CredentialType],
      expiresOn: input.expiresOn,
      status: input.status,
      verifiedBy: verified ? actor.userId : null,
      verifiedAt: verified ? now : null,
      rejectedAt: null,
      rejectedBy: null,
      rejectedReason: null,
      expiryReminderSentAt: null,
      ...(file ?? {}),
    };
    if (sameNumber) {
      await tx.update(credentials).set({ ...values, updatedAt: now, rowVersion: sql`${credentials.rowVersion} + 1` }).where(eq(credentials.id, id));
    } else {
      await tx.insert(credentials).values({
        id,
        companyId,
        membershipId: member.id,
        userId: member.userId,
        type: input.type as CredentialType,
        createdBy: actor.userId,
        ...values,
      });
      // A renewal with a new number replaces the previous credential of the type.
      await tx
        .update(credentials)
        .set({ supersededById: id, supersededAt: now, updatedAt: now, rowVersion: sql`${credentials.rowVersion} + 1` })
        .where(and(eq(credentials.membershipId, member.id), eq(credentials.type, input.type as CredentialType), ne(credentials.id, id), isNull(credentials.supersededById)));
    }
    await this.audit.record(
      {
        action: sameNumber ? 'credential.updated' : 'credential.added',
        entityType: 'credential',
        entityId: id,
        summary: `${sameNumber ? 'Updated' : 'Added'} ${CREDENTIAL_TYPE_LABELS[input.type as CredentialType]} (${input.status})`,
        after: { membershipId: member.id, type: input.type, number: input.number, expiresOn: input.expiresOn, status: input.status, document: !!file },
      },
      tx,
    );
    return id;
  }

  /** POST /team/members/:memberId/credentials */
  async add(actor: Actor, memberId: string, input: CredentialInputDto): Promise<CredentialResponse> {
    return this.db.tx(async (tx) => {
      const member = await this.member(tx, actor, memberId);
      const { today, warningDays, required } = await this.context(tx, actor, member);
      const id = await this.create(tx, actor, member, input, today);
      return this.one(tx, member, id, today, warningDays, required);
    });
  }

  /** PATCH /team/members/:memberId/credentials/:credentialId (edit, verify, reject, revoke). */
  async update(actor: Actor, memberId: string, credentialId: string, dto: UpdateCredentialDto): Promise<CredentialResponse> {
    const status = dto.status;
    if (status === 'verified' || status === 'rejected') {
      if (!can(actor, 'team.verify_credentials')) throw new ForbiddenError('You don’t have permission to verify credentials.', 'PERMISSION_DENIED', { permission: 'team.verify_credentials' });
      await this.stepUp.assert(actor);
    }
    const edits = dto.number !== undefined || dto.scope !== undefined || dto.state !== undefined || dto.licenceClass !== undefined || dto.issuer !== undefined || dto.expiresOn !== undefined || dto.fileId !== undefined;
    if ((edits || status === 'revoked' || status === 'pending') && !can(actor, 'team.manage')) {
      throw new ForbiddenError('You don’t have permission to change credentials.', 'PERMISSION_DENIED', { permission: 'team.manage' });
    }
    if ((status === 'rejected' || status === 'revoked') && !dto.reason) throw ValidationFailedError.field('reason', 'Enter a reason.');

    return this.db.tx(async (tx) => {
      const member = await this.member(tx, actor, memberId);
      const { today, warningDays, required } = await this.context(tx, actor, member);
      const [row] = await tx
        .select()
        .from(credentials)
        .where(and(eq(credentials.id, credentialId), eq(credentials.membershipId, member.id), isNull(credentials.supersededById)))
        .limit(1);
      if (!row) throw new NotFoundError('Credential');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('credential');
      if (row.status === 'revoked') throw new ConflictError('CREDENTIAL_REVOKED', 'This credential was revoked. Add a new credential instead.');

      const type = row.type;
      const next = {
        number: dto.number ?? row.number,
        scope: (dto.scope === undefined ? row.scope : dto.scope) as CredentialRow['scope'],
        state: (dto.state === undefined ? row.state : dto.state) as CredentialRow['state'],
        expiresOn: dto.expiresOn ?? row.expiresOn,
      };
      this.validateFields(type, next.scope ?? null, next.state ?? null, '');
      const now = new Date();
      const file = dto.fileId ? await this.uploads.attach(tx, actor, dto.fileId, row.id) : null;
      const changedFacts = (dto.number !== undefined && dto.number !== row.number) || (dto.expiresOn !== undefined && dto.expiresOn !== row.expiresOn) || !!file ||
        (dto.scope !== undefined && dto.scope !== row.scope) || (dto.state !== undefined && dto.state !== row.state);
      let nextStatus = status ?? row.status;
      // Changed facts need a fresh check unless the same request verifies them.
      if (changedFacts && row.status === 'verified' && status !== 'verified') nextStatus = 'pending';
      if (nextStatus === 'verified' && (status === 'verified' || changedFacts)) {
        this.assertCanVerify(actor, member.userId, next.expiresOn ?? '', file ? 'new' : row.evidenceKey && row.evidenceScanStatus === 'clean' ? 'stored' : null, today);
      }
      if (dto.expiresOn !== undefined && dto.expiresOn < today && nextStatus !== 'revoked') {
        throw ValidationFailedError.field('expiresOn', 'This credential has already expired.');
      }

      const set: Record<string, unknown> = {
        number: next.number,
        scope: next.scope,
        state: next.state,
        licenceClass: dto.licenceClass === undefined ? row.licenceClass : dto.licenceClass,
        issuer: dto.issuer === undefined ? row.issuer : dto.issuer,
        expiresOn: next.expiresOn,
        status: nextStatus,
        updatedAt: now,
        rowVersion: sql`${credentials.rowVersion} + 1`,
        ...(file ?? {}),
      };
      if (next.expiresOn !== row.expiresOn) set.expiryReminderSentAt = null;
      if (nextStatus === 'verified' && (row.status !== 'verified' || changedFacts)) Object.assign(set, { verifiedBy: actor.userId, verifiedAt: now });
      if (nextStatus === 'pending') Object.assign(set, { verifiedBy: null, verifiedAt: null });
      if (nextStatus === 'rejected') Object.assign(set, { rejectedBy: actor.userId, rejectedAt: now, rejectedReason: dto.reason, verifiedBy: null, verifiedAt: null });
      if (nextStatus === 'revoked') Object.assign(set, { revokedBy: actor.userId, revokedAt: now, revokedReason: dto.reason });
      const updated = await tx
        .update(credentials)
        .set(set)
        .where(and(eq(credentials.id, row.id), eq(credentials.rowVersion, dto.rowVersion)))
        .returning({ id: credentials.id });
      if (!updated.length) throw ConflictError.stale('credential');

      const action = status === 'verified' ? 'credential.verified' : status === 'rejected' ? 'credential.rejected' : status === 'revoked' ? 'credential.revoked' : 'credential.updated';
      await this.audit.record(
        {
          action,
          entityType: 'credential',
          entityId: row.id,
          summary: `${action.split('.')[1].replace(/^./, (c) => c.toUpperCase())} ${CREDENTIAL_TYPE_LABELS[type]} of ${member.firstName} ${member.lastName}`,
          before: { number: row.number, expiresOn: row.expiresOn, status: row.status },
          after: { number: next.number, expiresOn: next.expiresOn, status: nextStatus, reason: dto.reason ?? null, newDocument: !!file },
        },
        tx,
      );
      return this.one(tx, member, row.id, today, warningDays, required);
    });
  }

  /** GET .../credentials/:credentialId/document: short-lived signed link, logged (BRD p13 file access). */
  async documentLink(actor: Actor, memberId: string, credentialId: string): Promise<SignedLinkResponse> {
    return this.db.tx(async (tx) => {
      const member = await this.member(tx, actor, memberId, true);
      const [row] = await tx
        .select()
        .from(credentials)
        .where(and(eq(credentials.id, credentialId), eq(credentials.membershipId, member.id)))
        .limit(1);
      if (!row) throw new NotFoundError('Credential');
      if (!row.evidenceKey || row.evidenceScanStatus !== 'clean') throw new NotFoundError('Credential document');
      const link = await this.storage.signedDownloadUrl(row.evidenceKey, {
        expiresInSeconds: SIGNED_LINK_SECONDS,
        disposition: 'inline',
        filename: row.evidenceFileName ?? 'credential',
        contentType: row.evidenceContentType ?? undefined,
      });
      const ctx = RequestContext.current();
      await tx.insert(fileAccessLog).values({
        companyId: actor.companyId!,
        userId: actor.userId,
        membershipId: actor.membershipId ?? null,
        actorType: actor.supportGrantId ? 'support' : 'user',
        resourceType: 'credential_file',
        resourceId: row.id,
        action: 'signed_url',
        outcome: 'allowed',
        purpose: 'credential_review',
        supportGrantId: actor.supportGrantId ?? null,
        signedUrlExpiresAt: link.expiresAt,
        correlationId: ctx?.requestId ?? null,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
      });
      return { url: link.url, expiresAt: link.expiresAt.toISOString() };
    });
  }

  // ------------------------------------------------------------------ helpers

  private async member(tx: Tx, actor: Actor, memberId: string, includeRemoved = false): Promise<MemberRow> {
    const [member] = await loadMembers(tx, actor.companyId!, { ids: [memberId], includeRemoved });
    if (!member) throw new NotFoundError('Member');
    return member;
  }

  private async context(tx: Tx, actor: Actor, member: MemberRow) {
    const settings = await this.rules.settings(tx);
    const { days, timezone } = await warningDaysFor(tx, actor.companyId!, settings.credentialExpiringSoonDays);
    return { today: companyToday(timezone), warningDays: days, required: requiredTypesOf(member, settings.credentialRequirements) };
  }

  private async one(tx: Tx, member: MemberRow, id: string, today: string, warningDays: number, required: CredentialType[]): Promise<CredentialResponse> {
    const [row] = rowsOf<CredentialSqlRow>(
      await tx.execute(sql`
        select c.*, btrim(v.first_name || ' ' || v.last_name) as verified_by_name
        from credentials c left join users v on v.id = c.verified_by
        where c.id = ${id}::uuid and c.membership_id = ${member.id}::uuid`),
    );
    if (!row) throw new NotFoundError('Credential');
    return toResponse(row, today, warningDays, required);
  }

  private validateFields(type: CredentialType, scope: string | null, state: string | null, prefix: string): void {
    const field = (name: string) => (prefix ? `${prefix}.${name}` : name);
    if ((type === 'cec_installer' || type === 'cec_designer') && !scope) {
      throw ValidationFailedError.field(field('scope'), 'Choose the accreditation scope (PV, battery or both).');
    }
    if (type === 'electrical_licence' && !state) throw ValidationFailedError.field(field('state'), 'Choose the state that issued the licence.');
  }

  /**
   * Verification rules: permission, not one's own credential, a clean document and an expiry after
   * today. `document` is the fileId of a new upload, 'stored'/'new' for an existing clean document.
   */
  private assertCanVerify(actor: Actor, subjectUserId: string, expiresOn: string, document: string | null, today: string): void {
    if (!can(actor, 'team.verify_credentials')) {
      throw new ForbiddenError('You don’t have permission to verify credentials. Save it as pending.', 'PERMISSION_DENIED', { permission: 'team.verify_credentials' });
    }
    if (subjectUserId === actor.userId) throw new ForbiddenError('Another administrator must verify your own credentials.', 'SELF_VERIFICATION');
    if (!document) throw new BusinessRuleError('DOCUMENT_REQUIRED', 'Upload the credential document before verifying it.', { field: 'fileId' });
    if (!expiresOn || expiresOn <= today) throw new BusinessRuleError('CREDENTIAL_EXPIRED', 'Only a credential that expires after today can be verified.', { field: 'expiresOn' });
  }
}

type CredentialSqlRow = Record<string, unknown>;

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const day = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

function toResponse(r: CredentialSqlRow, today: string, warningDays: number, required: CredentialType[]): CredentialResponse {
  const expiresOn = day(r.expires_on);
  const status = String(r.status) as CredentialRow['status'];
  return {
    id: String(r.id),
    type: String(r.type),
    number: String(r.number),
    scope: (r.scope as string | null) ?? null,
    state: (r.state as string | null) ?? null,
    licenceClass: (r.licence_class as string | null) ?? null,
    issuer: (r.issuer as string | null) ?? null,
    expiresOn,
    status,
    displayStatus: credentialDisplayStatus({ status, expiresOn }, today, warningDays),
    required: required.includes(r.type as CredentialType),
    document: r.evidence_key
      ? {
          fileName: String(r.evidence_file_name ?? 'credential'),
          contentType: String(r.evidence_content_type ?? 'application/octet-stream'),
          sizeBytes: Number(r.evidence_byte_size ?? 0),
          scanStatus: (r.evidence_scan_status as string | null) ?? null,
          uploadedAt: iso(r.evidence_uploaded_at),
        }
      : null,
    verifiedBy: r.verified_by ? { id: String(r.verified_by), name: String(r.verified_by_name ?? '') } : null,
    verifiedAt: iso(r.verified_at),
    rejectedReason: (r.rejected_reason as string | null) ?? null,
    createdAt: iso(r.created_at)!,
    rowVersion: Number(r.row_version),
  };
}
