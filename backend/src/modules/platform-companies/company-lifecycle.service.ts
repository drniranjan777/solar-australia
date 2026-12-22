import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { timezoneOffsetMinutes } from '../../common/utils/dates';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { affectedRows, rowsOf } from '../../database/rows';
import {
  authTokens,
  companies,
  companyStatusHistory,
  companySubscriptions,
  membershipRoles,
  memberships,
  platformMemberships,
  roles,
  sessions,
  users,
  type CompanyStatus,
} from '../../database/schema';
import type { AuState } from '../../common/validation/au';
import { STATE_DEFAULT_TIMEZONES } from '../company-settings/company-settings.constants';
import { InvitationsService } from '../auth/invitations.service';
import { CompaniesService } from './companies.service';
import {
  addIsoDays,
  addIsoMonths,
  CHANGE_REASON_LABELS,
  displayStatusOf,
  platformToday,
  SUSPENSION_REASON_LABELS,
  type CompanySettings,
} from './company-status';
import type {
  ArchiveCompanyDto,
  ChangeReasonDto,
  CreateCompanyDto,
  ReactivateCompanyDto,
  RenewCompanyDto,
  SuspendCompanyDto,
  UpdateCompanyDto,
} from './dto/companies.dto';
import type { CompanyStatusChanged, CreatedCompany, ResentInvitation } from './dto/companies.response';

type CompanyRow = typeof companies.$inferSelect;

export const COMPANY_REVIEW_DUE_TOPIC = 'platform_companies.review_due';

/** Splits "Marcus Lee" into first and last name (the last word is the last name). */
export function splitFullName(fullName: string): { firstName: string; lastName: string } | null {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

function reasonText(reason: { code: string; note?: string }): string {
  return reason.note?.trim() || CHANGE_REASON_LABELS[reason.code] || reason.code;
}

function requireNoteForOther(field: string, reason: { code: string; note?: string } | undefined): void {
  if (reason?.code === 'other' && !reason.note?.trim()) throw ValidationFailedError.field(field, 'Add a note when the reason is Other.');
}

/**
 * Write side of the platform company register: create and invite (S22), edit (S04), suspend (S23),
 * reactivate, renew and archive (S04 lifecycle). Every status change writes company_status_history,
 * an audit entry and notifications in the same transaction (BRD p5, p13, p15).
 */
@Injectable()
export class CompanyLifecycleService {
  constructor(
    private readonly db: DbService,
    private readonly read: CompaniesService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly references: ReferenceService,
    private readonly invitations: InvitationsService,
    private readonly outbox: OutboxService,
  ) {}

  private actor(): Actor {
    return RequestContext.requireActor();
  }

  // ------------------------------------------------------------------ create (S22)

  async create(dto: CreateCompanyDto): Promise<CreatedCompany> {
    const actor = this.actor();
    requireNoteForOther('reasonNote', { code: dto.reasonCode, note: dto.reasonNote });
    const name = splitFullName(dto.admin.fullName);
    if (!name) throw ValidationFailedError.field('admin.fullName', 'Enter the administrator’s first and last name.');

    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const today = platformToday(settings);
      if (dto.validFrom > addIsoMonths(today, 12)) throw ValidationFailedError.field('validFrom', 'Valid from can be at most 12 months ahead.');
      if (dto.validUntil < dto.validFrom) throw ValidationFailedError.field('validUntil', 'Valid until must be on or after Valid from.');
      const [plan] = await this.read.planOptionsOn(tx, dto.validFrom, dto.planId);
      if (!plan) throw ValidationFailedError.field('planId', 'This plan has no version in effect on the Valid from date.');

      const existingUserId = await this.userIdByEmail(tx, dto.admin.email);
      if (existingUserId) {
        const [platformUser] = await tx.select({ id: platformMemberships.id }).from(platformMemberships).where(eq(platformMemberships.userId, existingUserId)).limit(1);
        if (platformUser) throw ValidationFailedError.field('admin.email', 'This email belongs to a platform user. Use the company’s own work email.');
      }
      await this.assertUniqueIdentity(tx, { abn: dto.abn, tradingName: dto.tradingName });
      if (!dto.confirmDuplicate) await this.assertNoLikelyDuplicate(tx, dto, existingUserId);

      const id = randomUUID();
      const code = await this.nextCode(tx);
      const reason = dto.reasonNote?.trim() || CHANGE_REASON_LABELS[dto.reasonCode];
      await tx.insert(companies).values({
        id,
        code,
        legalName: dto.legalName,
        tradingName: dto.tradingName,
        abn: dto.abn ?? null,
        status: 'invited',
        timezone: dto.timezone,
        state: dto.state as CompanyRow['state'],
        startsOn: dto.validFrom,
        endsOn: dto.validUntil,
        createdBy: actor.userId,
      });
      const scheduled = dto.validFrom > today;
      await tx.insert(companySubscriptions).values({
        companyId: id,
        planId: plan.planId,
        planVersionId: plan.versionId,
        status: scheduled ? 'scheduled' : 'active',
        startsOn: dto.validFrom,
        endsOn: dto.validUntil,
        seatLimit: plan.userLimit,
        unitsAllowance: plan.includedUnits,
        changeReasonCode: dto.reasonCode,
        changeNote: dto.reasonNote?.trim() || null,
        activatedAt: scheduled ? null : new Date(),
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });

      const { membershipId, userId } = await this.inviteAdminMembership(tx, id, dto.admin.email, name, existingUserId, actor);
      await tx.insert(companyStatusHistory).values({
        companyId: id,
        fromStatus: null,
        toStatus: 'invited',
        reasonCode: dto.reasonCode,
        reason,
        actorType: 'user',
        actorUserId: actor.userId,
        correlationId: RequestContext.requestId() ?? null,
      });
      const issued = await this.invitations.issue({ kind: 'company', userId, membershipId, primaryAdmin: true }, tx);
      await this.audit.record(
        {
          action: 'company.created',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Created ${code} ${dto.tradingName} and invited ${dto.admin.email}`,
          after: {
            code,
            legalName: dto.legalName,
            tradingName: dto.tradingName,
            state: dto.state,
            timezone: dto.timezone,
            planId: plan.planId,
            planVersionId: plan.versionId,
            validFrom: dto.validFrom,
            validUntil: dto.validUntil,
            adminEmail: dto.admin.email,
            reasonCode: dto.reasonCode,
            duplicateConfirmed: !!dto.confirmDuplicate,
          },
          reason,
        },
        tx,
      );
      return { id, code, status: 'invited', tradingName: dto.tradingName, invitationSentTo: dto.admin.email, invitationExpiresAt: issued.expiresAt.toISOString() };
    });
  }

  /**
   * Creates an active company and its first administrator from a confirmed website sign-up. No plan is
   * assigned: billing reports "no active plan" until a Super Admin sets one (S04). System scope only.
   */
  async createFromSignup(
    tx: Tx,
    input: {
      id: string;
      legalName: string;
      tradingName: string;
      abn: string;
      addressLine: string;
      suburb: string;
      state: string;
      postcode: string;
      firstName: string;
      lastName: string;
      email: string;
      mobile: string;
      passwordHash: string;
    },
  ): Promise<{ companyId: string; userId: string; membershipId: string; code: string }> {
    const [role] = await tx
      .select({ id: roles.id, appAccess: roles.appAccess })
      .from(roles)
      .where(and(eq(roles.code, 'company_admin'), isNull(roles.companyId), eq(roles.scope, 'company')))
      .limit(1);
    if (!role) throw new Error('The company_admin system role is not seeded');
    const now = new Date();
    const companyId = randomUUID();
    const userId = randomUUID();
    const membershipId = randomUUID();
    const code = await this.nextCode(tx);
    const state = input.state as AuState;
    await tx.insert(companies).values({
      id: companyId,
      code,
      legalName: input.legalName,
      tradingName: input.tradingName,
      abn: input.abn,
      status: 'active',
      activatedAt: now,
      timezone: STATE_DEFAULT_TIMEZONES[state],
      state,
      addressLine: input.addressLine,
      suburb: input.suburb,
      postcode: input.postcode,
      contactName: `${input.firstName} ${input.lastName}`.trim(),
      contactEmail: input.email,
      contactPhone: input.mobile,
    });
    await tx.insert(users).values({
      id: userId,
      email: input.email,
      emailVerifiedAt: now,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash: input.passwordHash,
      passwordChangedAt: now,
      status: 'active',
      activatedAt: now,
    });
    await tx.insert(memberships).values({
      id: membershipId,
      companyId,
      userId,
      status: 'active',
      webAccess: true,
      appAccess: role.appAccess,
      activatedAt: now,
    });
    await tx.insert(membershipRoles).values({ companyId, membershipId, roleId: role.id });
    await tx.update(companies).set({ primaryAdminUserId: userId }).where(eq(companies.id, companyId));
    await tx.insert(companyStatusHistory).values({
      companyId,
      fromStatus: null,
      toStatus: 'active',
      reasonCode: 'new_company',
      reason: 'The company signed up on the website and confirmed its email.',
      actorType: 'user',
      actorUserId: userId,
      correlationId: RequestContext.requestId() ?? null,
    });
    await this.audit.record(
      {
        action: 'company.created',
        entityType: 'company',
        entityId: companyId,
        companyId,
        actorType: 'user',
        actorUserId: userId,
        actorLabel: `${input.firstName} ${input.lastName}`.trim(),
        summary: `${code} ${input.tradingName} signed up on the website`,
        after: { code, legalName: input.legalName, tradingName: input.tradingName, state, source: 'website', signupId: input.id },
      },
      tx,
    );
    return { companyId, userId, membershipId, code };
  }

  private async userIdByEmail(tx: Tx, email: string): Promise<string | null> {
    const [row] = rowsOf<{ id: string | null }>(await tx.execute(sql`select find_user_id_by_email(${email.toLowerCase()}) as id`));
    return row?.id ?? null;
  }

  /** Creates (or reuses) the identity and an invited membership holding the Company Admin role. */
  private async inviteAdminMembership(
    tx: Tx,
    companyId: string,
    email: string,
    name: { firstName: string; lastName: string },
    existingUserId: string | null,
    actor: Actor,
  ): Promise<{ userId: string; membershipId: string }> {
    let userId = existingUserId;
    if (!userId) {
      userId = randomUUID();
      // No RETURNING: the users read policy admits rows only once a membership links them.
      await tx.insert(users).values({ id: userId, email: email.toLowerCase(), firstName: name.firstName, lastName: name.lastName, status: 'invited' });
    }
    const [role] = await tx
      .select({ id: roles.id, webAccess: roles.webAccess, appAccess: roles.appAccess })
      .from(roles)
      .where(and(eq(roles.code, 'company_admin'), isNull(roles.companyId), eq(roles.scope, 'company')))
      .limit(1);
    if (!role) throw new Error('The company_admin system role is not seeded');
    const [existing] = await tx
      .select({ id: memberships.id, status: memberships.status })
      .from(memberships)
      .where(and(eq(memberships.companyId, companyId), eq(memberships.userId, userId)))
      .limit(1);
    let membershipId = existing?.id;
    if (existing && existing.status !== 'invited') {
      throw ValidationFailedError.field('primaryAdmin.email', 'This person is already a member of the company. Choose another email.');
    }
    if (!membershipId) {
      membershipId = randomUUID();
      await tx.insert(memberships).values({
        id: membershipId,
        companyId,
        userId,
        status: 'invited',
        webAccess: true,
        appAccess: role.appAccess,
        invitedBy: actor.userId,
        invitedAt: new Date(),
      });
      await tx.insert(membershipRoles).values({ companyId, membershipId, roleId: role.id, assignedBy: actor.userId });
    }
    return { userId, membershipId };
  }

  private async nextCode(tx: Tx): Promise<string> {
    const [row] = rowsOf<{ max: number | string | null }>(
      await tx.execute(sql`select max((substring(code from '^AU-([0-9]{1,6})$'))::int) as max from companies`),
    );
    const start = Number(row?.max ?? 0) + 1;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = await this.references.next('company', 'AU', { pad: 3, start }, tx);
      const [taken] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.code, code)).limit(1);
      if (!taken) return code;
    }
    throw new ConflictError('CODE_UNAVAILABLE', 'Could not allocate a company code. Try again.');
  }

  /** 409 ABN_IN_USE / TRADING_NAME_IN_USE among non-archived companies. */
  async assertUniqueIdentity(tx: Tx, input: { abn?: string | null; tradingName: string }, exceptId?: string): Promise<void> {
    const notSelf = exceptId ? ne(companies.id, exceptId) : undefined;
    if (input.abn) {
      const [holder] = await tx
        .select({ code: companies.code, tradingName: companies.tradingName })
        .from(companies)
        .where(and(eq(companies.abn, input.abn), ne(companies.status, 'archived'), notSelf))
        .limit(1);
      if (holder) throw new ConflictError('ABN_IN_USE', `${holder.code} ${holder.tradingName} already uses this ABN.`, { field: 'abn' });
    }
    const [same] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(sql`lower(${companies.tradingName}) = lower(${input.tradingName})`, ne(companies.status, 'archived'), notSelf))
      .limit(1);
    if (same) throw new ConflictError('TRADING_NAME_IN_USE', 'Another company already uses this trading name.', { field: 'tradingName' });
  }

  /** 409 POSSIBLE_DUPLICATE: same legal name, or the admin already administers another company. */
  private async assertNoLikelyDuplicate(tx: Tx, dto: CreateCompanyDto, existingUserId: string | null): Promise<void> {
    const conditions = [ilike(companies.legalName, dto.legalName.replace(/[\\%_]/g, (c) => `\\${c}`))];
    if (existingUserId) conditions.push(eq(companies.primaryAdminUserId, existingUserId));
    const matches = await tx
      .select({ id: companies.id, code: companies.code, tradingName: companies.tradingName })
      .from(companies)
      .where(and(ne(companies.status, 'archived'), or(...conditions)))
      .limit(5);
    if (matches.length) {
      throw new ConflictError(
        'POSSIBLE_DUPLICATE',
        `${matches.map((m) => `${m.code} ${m.tradingName}`).join(', ')} looks similar. Check before creating another company.`,
        { matches },
      );
    }
  }

  // ------------------------------------------------------------------ edit (S04)

  async update(id: string, dto: UpdateCompanyDto): Promise<{ id: string; tradingName: string; rowVersion: number }> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const today = platformToday(settings);
      const company = await this.read.load(tx, id);
      if (company.status === 'archived') throw new BusinessRuleError('COMPANY_ARCHIVED', 'Archived companies are read-only.');
      if (company.rowVersion !== dto.rowVersion) throw ConflictError.stale('company');
      const c = dto.company;
      await this.assertUniqueIdentity(tx, { abn: c.abn ?? null, tradingName: c.tradingName }, id);

      const sub = await this.read.currentSubscription(tx, id);
      const admin = await this.read.primaryAdmin(tx, company);
      const subscriptionChanged =
        !!dto.subscription &&
        (!sub || sub.planId !== dto.subscription.planId || sub.startsOn !== dto.subscription.validFrom || sub.endsOn !== dto.subscription.validUntil);
      const adminEmailChanged = !!dto.primaryAdmin && (admin?.user.email ?? '').toLowerCase() !== dto.primaryAdmin.email;
      const adminNameChanged = !!dto.primaryAdmin && !!admin && `${admin.user.firstName} ${admin.user.lastName}`.trim() !== dto.primaryAdmin.fullName;
      const needsReason = subscriptionChanged || adminEmailChanged || adminNameChanged;
      if (needsReason && !dto.reason) throw ValidationFailedError.field('reason', 'Choose a reason for changing the administrator, plan or dates.');
      requireNoteForOther('reason.note', dto.reason);
      const reason = dto.reason ? reasonText(dto.reason) : null;

      const before = { legalName: company.legalName, tradingName: company.tradingName, abn: company.abn, state: company.state, timezone: company.timezone, startsOn: company.startsOn, endsOn: company.endsOn };
      const patch: Partial<typeof companies.$inferInsert> = {
        legalName: c.legalName,
        tradingName: c.tradingName,
        abn: c.abn ?? null,
        state: c.state as CompanyRow['state'],
        timezone: c.timezone,
      };

      let statusChange: { from: CompanyStatus; to: CompanyStatus } | null = null;
      if (subscriptionChanged && dto.subscription) {
        const s = dto.subscription;
        if (s.validUntil < s.validFrom) throw ValidationFailedError.field('subscription.validUntil', 'Valid until must be on or after Valid from.');
        const [plan] = await this.read.planOptionsOn(tx, s.validFrom, s.planId);
        if (!plan) throw ValidationFailedError.field('subscription.planId', 'This plan has no version in effect on the Valid from date.');
        if (plan.userLimit !== null) {
          const { activeUsers } = await this.read.impactCounts(tx, id);
          if (activeUsers > plan.userLimit) {
            throw new BusinessRuleError('SEAT_LIMIT_EXCEEDED', `${company.tradingName} has ${activeUsers} active users; ${plan.planName} allows ${plan.userLimit}.`, {
              field: 'subscription.planId',
            });
          }
        }
        const status = s.validFrom > today ? 'scheduled' : s.validUntil < today ? 'expired' : 'active';
        if (sub) {
          const result = await tx
            .update(companySubscriptions)
            .set({
              planId: plan.planId,
              planVersionId: plan.versionId,
              startsOn: s.validFrom,
              endsOn: s.validUntil,
              status,
              seatLimit: plan.userLimit,
              unitsAllowance: Math.max(plan.includedUnits, 0),
              changeReasonCode: dto.reason!.code,
              changeNote: dto.reason!.note?.trim() || null,
              activatedAt: status === 'active' ? new Date() : null,
              updatedBy: actor.userId,
              updatedAt: new Date(),
              rowVersion: sql`${companySubscriptions.rowVersion} + 1`,
            })
            .where(and(eq(companySubscriptions.id, sub.id), eq(companySubscriptions.rowVersion, sub.rowVersion)));
          assertUpdated(result);
        } else {
          await tx.insert(companySubscriptions).values({
            companyId: id,
            planId: plan.planId,
            planVersionId: plan.versionId,
            status,
            startsOn: s.validFrom,
            endsOn: s.validUntil,
            seatLimit: plan.userLimit,
            unitsAllowance: plan.includedUnits,
            changeReasonCode: dto.reason!.code,
            changeNote: dto.reason!.note?.trim() || null,
            activatedAt: status === 'active' ? new Date() : null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          });
        }
        patch.startsOn = s.validFrom;
        patch.endsOn = s.validUntil;
        if (company.status === 'expired' && s.validUntil >= today) statusChange = { from: 'expired', to: company.activatedAt ? 'active' : 'invited' };
        if (company.status === 'active' && s.validUntil < today) statusChange = { from: 'active', to: 'expired' };
      }

      if (dto.primaryAdmin && (adminEmailChanged || adminNameChanged)) {
        await this.changePrimaryAdmin(tx, company, admin, dto.primaryAdmin, adminEmailChanged, actor);
      }

      if (statusChange) {
        patch.status = statusChange.to;
        patch.statusChangedAt = new Date();
      }
      const result = await tx
        .update(companies)
        .set({ ...patch, updatedAt: new Date(), rowVersion: sql`${companies.rowVersion} + 1` })
        .where(and(eq(companies.id, id), eq(companies.rowVersion, dto.rowVersion)));
      assertUpdated(result);

      if (statusChange || subscriptionChanged || adminEmailChanged) {
        await tx.insert(companyStatusHistory).values({
          companyId: id,
          fromStatus: company.status,
          toStatus: statusChange?.to ?? company.status,
          reasonCode: dto.reason?.code ?? 'correction',
          reason: reason ?? 'Company details corrected.',
          actorType: 'user',
          actorUserId: actor.userId,
          correlationId: RequestContext.requestId() ?? null,
        });
      }
      await this.audit.recordChange(
        {
          action: 'company.updated',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Updated ${company.code} ${c.tradingName}`,
          reason,
        },
        { ...before, planId: sub?.planId ?? null, adminEmail: admin?.user.email ?? null },
        {
          legalName: c.legalName,
          tradingName: c.tradingName,
          abn: c.abn ?? null,
          state: c.state,
          timezone: c.timezone,
          startsOn: patch.startsOn ?? company.startsOn,
          endsOn: patch.endsOn ?? company.endsOn,
          planId: dto.subscription?.planId ?? sub?.planId ?? null,
          adminEmail: dto.primaryAdmin?.email ?? admin?.user.email ?? null,
        },
        tx,
      );
      return { id, tradingName: c.tradingName, rowVersion: company.rowVersion + 1 };
    });
  }

  /**
   * S04 administrator change. An invitee who has not activated yet can be corrected (name, or a new
   * email: the open invitation is withdrawn and a new one sent). An activated administrator keeps their
   * own name; a different email invites a new primary administrator, who takes over on activation.
   */
  private async changePrimaryAdmin(
    tx: Tx,
    company: CompanyRow,
    current: Awaited<ReturnType<CompaniesService['primaryAdmin']>>,
    input: { fullName: string; email: string },
    emailChanged: boolean,
    actor: Actor,
  ): Promise<void> {
    const name = splitFullName(input.fullName);
    if (!name) throw ValidationFailedError.field('primaryAdmin.fullName', 'Enter the administrator’s first and last name.');
    const activated = !!current && company.primaryAdminUserId === current.user.id && current.user.status === 'active';
    if (!emailChanged) {
      if (activated) throw ValidationFailedError.field('primaryAdmin.fullName', 'An activated administrator updates their own name from their profile.');
      if (current) await tx.update(users).set({ firstName: name.firstName, lastName: name.lastName, updatedAt: new Date() }).where(eq(users.id, current.user.id));
      return;
    }
    const existingUserId = await this.userIdByEmail(tx, input.email);
    if (existingUserId) {
      const [platformUser] = await tx.select({ id: platformMemberships.id }).from(platformMemberships).where(eq(platformMemberships.userId, existingUserId)).limit(1);
      if (platformUser) throw ValidationFailedError.field('primaryAdmin.email', 'This email belongs to a platform user. Use the company’s own work email.');
    }
    // The previous invitee's open invitation stops working.
    if (current?.membership && !activated) {
      await this.invitations.revoke({ kind: 'company', membershipId: current.membership.id }, 'superseded', tx);
      if (current.membership.status === 'invited' && current.user.status === 'invited' && !existingUserId) {
        // Same unactivated person with a corrected email address.
        await tx.update(users).set({ email: input.email, firstName: name.firstName, lastName: name.lastName, updatedAt: new Date() }).where(eq(users.id, current.user.id));
        await this.invitations.issue({ kind: 'company', userId: current.user.id, membershipId: current.membership.id, primaryAdmin: true }, tx);
        return;
      }
    }
    const { userId, membershipId } = await this.inviteAdminMembership(tx, company.id, input.email, name, existingUserId, actor);
    await this.invitations.issue({ kind: 'company', userId, membershipId, primaryAdmin: true }, tx);
  }

  // ------------------------------------------------------------------ lifecycle

  private async writeHistory(
    tx: Tx,
    entry: Omit<typeof companyStatusHistory.$inferInsert, 'actorType' | 'actorUserId' | 'correlationId'>,
  ): Promise<void> {
    await tx.insert(companyStatusHistory).values({
      ...entry,
      actorType: 'user',
      actorUserId: this.actor().userId,
      correlationId: RequestContext.requestId() ?? null,
    });
  }

  private async revokeSessions(tx: Tx, companyId: string, reason: 'company_suspended' | 'company_archived'): Promise<number> {
    return affectedRows(
      await tx
        .update(sessions)
        .set({ revokedAt: new Date(), revokedBy: this.actor().userId, revokedReason: reason })
        .where(and(eq(sessions.companyId, companyId), isNull(sessions.revokedAt))),
    );
  }

  /** In-app item (and optional email) to the company's active Company Admins. */
  private async notifyAdmins(
    tx: Tx,
    company: CompanyRow,
    input: { type: string; title: string; body: string; severity?: 'info' | 'warning' | 'critical' | 'success'; templateKey?: string; variables?: Record<string, string> },
  ): Promise<void> {
    const admins = await this.read.adminUserIds(tx, company.id);
    if (!admins.length) return;
    await this.notifier.notify(
      {
        userIds: admins.map((a) => a.userId),
        companyId: company.id,
        type: input.type,
        title: input.title,
        body: input.body,
        severity: input.severity ?? 'info',
        entityType: 'company',
        entityId: company.id,
        ...(input.templateKey ? { channels: ['email'] as const, templateKey: input.templateKey, variables: input.variables } : {}),
      } as Parameters<NotifierService['notify']>[0],
      tx,
    );
  }

  private async changed(tx: Tx, id: string, sessionsRevoked: number): Promise<CompanyStatusChanged> {
    const settings: CompanySettings = await this.read.settings(tx);
    const company = await this.read.load(tx, id);
    return {
      id,
      status: displayStatusOf(company, platformToday(settings), settings.expiringStatusDays),
      lifecycleStatus: company.status,
      tradingName: company.tradingName,
      sessionsRevoked,
    };
  }

  async suspend(id: string, dto: SuspendCompanyDto): Promise<CompanyStatusChanged> {
    const actor = this.actor();
    if (dto.reason === 'other' && !dto.note?.trim()) throw ValidationFailedError.field('note', 'Add an internal note when the reason is Other.');
    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const today = platformToday(settings);
      if (dto.reviewOn && dto.reviewOn <= today) throw ValidationFailedError.field('reviewOn', 'Review on must be after today.');
      const company = await this.read.load(tx, id);
      if (company.status === 'archived') throw new BusinessRuleError('COMPANY_ARCHIVED', `${company.tradingName} is archived.`);
      if (company.status === 'suspended') {
        throw new ConflictError('ALREADY_SUSPENDED', `${company.tradingName} is already suspended.`, { suspendedAt: company.suspendedAt?.toISOString() ?? null });
      }
      const impact = await this.read.impactCounts(tx, id);
      const revoke = dto.reason === 'security_incident' ? dto.revokeSessions !== false : false;
      const now = new Date();
      const result = await tx
        .update(companies)
        .set({
          status: 'suspended',
          statusChangedAt: now,
          suspendedAt: now,
          suspendedBy: actor.userId,
          suspendedReason: dto.reason,
          reviewOn: dto.reviewOn ?? null,
          updatedAt: now,
          rowVersion: sql`${companies.rowVersion} + 1`,
        })
        .where(and(eq(companies.id, id), eq(companies.rowVersion, company.rowVersion)));
      assertUpdated(result);
      const revoked = revoke ? await this.revokeSessions(tx, id, 'company_suspended') : 0;
      const label = SUSPENSION_REASON_LABELS[dto.reason];
      await this.writeHistory(tx, {
        companyId: id,
        fromStatus: company.status,
        toStatus: 'suspended',
        reasonCode: dto.reason,
        reason: label,
        internalNote: dto.note?.trim() || null,
        reviewOn: dto.reviewOn ?? null,
        sessionsRevoked: revoke,
        impact,
      });
      if (dto.reviewOn) await this.scheduleReview(tx, id, dto.reviewOn, settings.timezone);
      await this.audit.record(
        {
          action: 'company.suspended',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Suspended ${company.code} ${company.tradingName} (${label})`,
          before: { status: company.status },
          after: { status: 'suspended', reasonCode: dto.reason, reviewOn: dto.reviewOn ?? null, sessionsRevoked: revoked, impact },
          reason: label,
        },
        tx,
      );
      await this.notifyAdmins(tx, company, {
        type: 'company.suspended',
        title: `${company.tradingName} is in restricted mode`,
        body: `Reason: ${label}. Field capture keeps working; new assignments, payments and reports are paused.`,
        severity: 'critical',
        templateKey: 'company_suspended',
        variables: { 'company.name': company.tradingName, 'suspension.reason': label },
      });
      return this.changed(tx, id, revoked);
    });
  }

  /** S23 "Review on": an inbox reminder for the person who suspended the company, at 09:00 on that date. */
  private async scheduleReview(tx: Tx, companyId: string, reviewOn: string, timeZone: string): Promise<void> {
    const guess = new Date(`${reviewOn}T09:00:00Z`);
    const due = guess.getTime() - timezoneOffsetMinutes(guess, timeZone) * 60_000;
    const delaySeconds = Math.max(0, Math.round((due - Date.now()) / 1000));
    await this.outbox.enqueue(
      COMPANY_REVIEW_DUE_TOPIC,
      { companyId, reviewOn, userId: this.actor().userId },
      { companyId: null, delaySeconds, dedupeKey: `${COMPANY_REVIEW_DUE_TOPIC}:${companyId}:${reviewOn}` },
      tx,
    );
  }

  /** Delivers the review reminder when the company is still suspended for that review date. */
  async reviewDue(payload: { companyId: string; reviewOn: string; userId: string }): Promise<void> {
    await this.db.systemTx(async (tx) => {
      const [company] = await tx.select().from(companies).where(eq(companies.id, payload.companyId)).limit(1);
      if (!company || company.status !== 'suspended' || company.reviewOn !== payload.reviewOn) return;
      await this.notifier.notify(
        {
          userIds: [payload.userId],
          companyId: null,
          type: 'company.review_due',
          title: `Review ${company.tradingName} suspension`,
          body: `${company.code} has been suspended since ${company.suspendedAt?.toISOString().slice(0, 10) ?? ''}. Reactivate it or set a new review date.`,
          severity: 'warning',
          link: `/companies/${company.id}`,
          entityType: 'company',
          entityId: company.id,
          requiresAction: 'response',
        },
        tx,
      );
    });
  }

  async reactivate(id: string, dto: ReactivateCompanyDto): Promise<CompanyStatusChanged> {
    requireNoteForOther('reason.note', dto.reason);
    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const today = platformToday(settings);
      const company = await this.read.load(tx, id);
      if (company.status !== 'suspended') throw new ConflictError('NOT_SUSPENDED', `${company.tradingName} is not suspended.`);
      const to: CompanyStatus = !company.activatedAt ? 'invited' : company.endsOn && company.endsOn < today ? 'expired' : 'active';
      const now = new Date();
      const result = await tx
        .update(companies)
        .set({
          status: to,
          statusChangedAt: now,
          suspendedAt: null,
          suspendedBy: null,
          suspendedReason: null,
          reviewOn: null,
          updatedAt: now,
          rowVersion: sql`${companies.rowVersion} + 1`,
        })
        .where(and(eq(companies.id, id), eq(companies.rowVersion, company.rowVersion)));
      assertUpdated(result);
      const reason = reasonText(dto.reason);
      await this.writeHistory(tx, { companyId: id, fromStatus: 'suspended', toStatus: to, reasonCode: dto.reason.code, reason });
      await this.audit.record(
        {
          action: 'company.reactivated',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Reactivated ${company.code} ${company.tradingName}`,
          before: { status: 'suspended', suspendedReason: company.suspendedReason },
          after: { status: to, reasonCode: dto.reason.code },
          reason,
        },
        tx,
      );
      await this.notifyAdmins(tx, company, {
        type: 'company.reactivated',
        title: `${company.tradingName} access restored`,
        body: to === 'expired' ? 'Access is restored, but the subscription has ended. Contact the platform to renew.' : 'Full access is restored.',
        severity: 'success',
        templateKey: 'company_reactivated',
        variables: {
          'company.name': company.tradingName,
          'reactivation.note': to === 'expired' ? 'The subscription has ended. Contact the platform to renew.' : 'Full access is restored.',
        },
      });
      return this.changed(tx, id, 0);
    });
  }

  async renew(id: string, dto: RenewCompanyDto): Promise<CompanyStatusChanged> {
    const actor = this.actor();
    requireNoteForOther('reason.note', dto.reason);
    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const today = platformToday(settings);
      const company = await this.read.load(tx, id);
      if (company.status === 'archived') throw new BusinessRuleError('COMPANY_ARCHIVED', `${company.tradingName} is archived.`);
      const current = await this.read.currentSubscription(tx, id);
      // The renewal starts the day after the current period, or today when it has already ended.
      const validFrom = current && current.endsOn >= today ? addIsoDays(current.endsOn, 1) : today;
      if (dto.validUntil < validFrom) throw ValidationFailedError.field('validUntil', `Valid until must be on or after ${validFrom}.`);
      const [plan] = await this.read.planOptionsOn(tx, validFrom, dto.planId);
      if (!plan) throw ValidationFailedError.field('planId', 'This plan has no version in effect on the renewal start date.');
      if (plan.userLimit !== null) {
        const { activeUsers } = await this.read.impactCounts(tx, id);
        if (activeUsers > plan.userLimit) {
          throw new BusinessRuleError('SEAT_LIMIT_EXCEEDED', `${company.tradingName} has ${activeUsers} active users; ${plan.planName} allows ${plan.userLimit}.`, { field: 'planId' });
        }
      }
      const now = new Date();
      const startsNow = validFrom <= today;
      if (current && current.status === 'active' && startsNow) {
        await tx
          .update(companySubscriptions)
          .set({ status: 'expired', endedAt: now, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${companySubscriptions.rowVersion} + 1` })
          .where(eq(companySubscriptions.id, current.id));
      }
      const [created] = await tx
        .insert(companySubscriptions)
        .values({
          companyId: id,
          planId: plan.planId,
          planVersionId: plan.versionId,
          status: startsNow ? 'active' : 'scheduled',
          startsOn: validFrom,
          endsOn: dto.validUntil,
          seatLimit: plan.userLimit,
          unitsAllowance: plan.includedUnits,
          changeReasonCode: dto.reason.code,
          changeNote: dto.reason.note?.trim() || null,
          previousSubscriptionId: current?.id ?? null,
          activatedAt: startsNow ? now : null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: companySubscriptions.id });
      const to: CompanyStatus = company.status === 'expired' ? (company.activatedAt ? 'active' : 'invited') : company.status;
      const result = await tx
        .update(companies)
        .set({
          endsOn: dto.validUntil,
          startsOn: company.startsOn ?? validFrom,
          ...(to !== company.status ? { status: to, statusChangedAt: now } : {}),
          updatedAt: now,
          rowVersion: sql`${companies.rowVersion} + 1`,
        })
        .where(and(eq(companies.id, id), eq(companies.rowVersion, company.rowVersion)));
      assertUpdated(result);
      const reason = reasonText(dto.reason);
      await this.writeHistory(tx, { companyId: id, fromStatus: company.status, toStatus: to, reasonCode: dto.reason.code, reason });
      await this.audit.record(
        {
          action: 'company.renewed',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Renewed ${company.code} ${company.tradingName} on ${plan.planName} until ${dto.validUntil}`,
          before: { endsOn: company.endsOn, planId: current?.planId ?? null, status: company.status },
          after: { endsOn: dto.validUntil, validFrom, planId: plan.planId, planVersionId: plan.versionId, subscriptionId: created?.id ?? null, status: to },
          reason,
        },
        tx,
      );
      await this.notifyAdmins(tx, company, {
        type: 'company.renewed',
        title: `${company.tradingName} subscription renewed`,
        body: `${plan.planName} plan, valid until ${dto.validUntil}.`,
        severity: 'success',
        templateKey: 'company_renewed',
        variables: { 'company.name': company.tradingName, 'plan.name': plan.planName, 'subscription.ends_on': formatAuDate(dto.validUntil) },
      });
      return this.changed(tx, id, 0);
    });
  }

  async archive(id: string, dto: ArchiveCompanyDto): Promise<CompanyStatusChanged> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      const settings = await this.read.settings(tx);
      const company = await this.read.load(tx, id);
      if (company.status === 'archived') throw new ConflictError('ALREADY_ARCHIVED', `${company.tradingName} is already archived.`);
      const display = displayStatusOf(company, platformToday(settings), settings.expiringStatusDays);
      if (display !== 'suspended' && display !== 'expired') {
        throw new BusinessRuleError('ARCHIVE_NOT_ALLOWED', 'Only suspended or expired companies can be archived.');
      }
      const work = await this.read.openWork(tx, id);
      if (work.openJobs || work.pendingPayments) {
        throw new BusinessRuleError('ARCHIVE_BLOCKED', 'Close open jobs and pending payments first.', work);
      }
      const now = new Date();
      const result = await tx
        .update(companies)
        .set({ status: 'archived', statusChangedAt: now, archivedAt: now, archivedBy: actor.userId, updatedAt: now, rowVersion: sql`${companies.rowVersion} + 1` })
        .where(and(eq(companies.id, id), eq(companies.rowVersion, company.rowVersion)));
      assertUpdated(result);
      const revoked = await this.revokeSessions(tx, id, 'company_archived');
      // Open invitations of the company stop working.
      await tx
        .update(authTokens)
        .set({ revokedAt: now, revokedBy: actor.userId, revokedReason: 'cancelled' })
        .where(and(eq(authTokens.companyId, id), eq(authTokens.purpose, 'invitation'), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)));
      await this.writeHistory(tx, { companyId: id, fromStatus: company.status, toStatus: 'archived', reasonCode: 'other', reason: dto.reason, sessionsRevoked: revoked > 0 });
      await this.audit.record(
        {
          action: 'company.archived',
          entityType: 'company',
          entityId: id,
          companyId: id,
          summary: `Archived ${company.code} ${company.tradingName}`,
          before: { status: company.status },
          after: { status: 'archived', sessionsRevoked: revoked },
          reason: dto.reason,
        },
        tx,
      );
      await this.notifyAdmins(tx, company, {
        type: 'company.archived',
        title: `${company.tradingName} has been archived`,
        body: 'Sign-in and open invitations no longer work.',
        severity: 'warning',
        templateKey: 'company_archived',
        variables: { 'company.name': company.tradingName },
      });
      return this.changed(tx, id, revoked);
    });
  }

  /** S04 "Resend invitation" for a primary administrator who has not activated yet. */
  async resendInvitation(id: string): Promise<ResentInvitation> {
    return this.db.tx(async (tx) => {
      const company = await this.read.load(tx, id);
      if (company.status === 'archived') throw new BusinessRuleError('COMPANY_ARCHIVED', `${company.tradingName} is archived.`);
      const admin = await this.read.primaryAdmin(tx, company);
      if (!admin?.membership) throw new NotFoundError('Invitation');
      if (admin.membership.status !== 'invited') throw new ConflictError('ALREADY_ACTIVE', 'The administrator has already activated their account.');
      const issued = await this.invitations.resend({ kind: 'company', membershipId: admin.membership.id }, tx);
      return { sentTo: admin.user.email ?? issued.sentTo.email ?? '', expiresAt: issued.expiresAt.toISOString(), sentAt: new Date().toISOString() };
    });
  }
}

/** "2027-06-30" → "30/06/2027" (en-AU) for message variables. */
function formatAuDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}
