import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { StepUpService } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { offsetOf } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { devices, membershipRoles, memberships, sessions, users } from '../../database/schema';
import { maskEmail, maskMobile } from '../auth/auth.util';
import { AccountService } from '../auth/account.service';
import { InvitationsService } from '../auth/invitations.service';
import { grantsBeyond, type HeldPermissions, roleRequiredCredentialTypes, rolesRequiredCredentialTypes } from '../roles/role-catalogue';
import { type CompanyRoleRow, RoleRulesService } from '../roles/role-rules.service';
import { channelsOf, loginAccessOf } from './credential-status';
import { CREDENTIAL_TYPE_LABELS, CredentialsService } from './credentials.service';
import type { InviteMemberDto, LoginAccess, TeamMembersQueryDto, UpdateMemberDto } from './dto/team.dto';
import type {
  TeamInvitationSentResponse,
  InviteOptionsResponse,
  MemberAccessChangeResponse,
  MfaResetResult,
  OpenAssignmentsResponse,
  TeamMemberDetail,
  TeamMemberItem,
  TeamMemberPage,
} from './dto/team.response';
import { openJobCounts, openWork } from './open-work';
import {
  activeAdminIds,
  COMPANY_ADMIN_CODE,
  companyToday,
  loadMembers,
  lockCompanyAccess,
  type MemberContext,
  memberInvitationStatus,
  type MemberRow,
  requiredTypesOf,
  seatUsage,
  toItem,
  warningDaysFor,
} from './team-members.query';

/**
 * Company team management (C24, C25; BRD p4, p5): list and filter members, invite, edit roles and login
 * access, suspend, reactivate, remove, reset two-step verification and manage invitations. Rules:
 * - a member never changes their own roles, login access or status (403 SELF_CHANGE);
 * - roles are assigned only by someone who holds every permission they grant, and a member whose
 *   access exceeds the caller's can't be changed by them (403 GRANT_EXCEEDS_OWN / MEMBER_OUTRANKS);
 * - role combinations follow the platform settings (422 ROLE_COMBINATION_NOT_ALLOWED, BRD p4-06);
 * - the company always keeps an active Company Admin (409 LAST_COMPANY_ADMIN);
 * - removal is blocked while the member holds open assignments (409 OPEN_ASSIGNMENTS);
 * - active and invited members are limited by the plan's user limit (409 SEAT_LIMIT).
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly rules: RoleRulesService,
    private readonly invitations: InvitationsService,
    private readonly account: AccountService,
    private readonly stepUp: StepUpService,
    private readonly credentials: CredentialsService,
  ) {}

  // ------------------------------------------------------------------ C24

  async list(actor: Actor, query: TeamMembersQueryDto): Promise<TeamMemberPage> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      const ctx = await this.context(tx, actor);
      const all = await loadMembers(tx, companyId);
      ctx.openJobs = await openJobCounts(tx, companyId, all.map((m) => m.id));
      let items = all.map((m) => toItem(m, ctx));

      // Credential alerts cover the whole team, not just the filtered page (C24 banner).
      const alerts = items
        .filter((i) => i.credentialExpiresOn && (i.credentialStatus === 'expired' || i.credentialStatus === 'expiring') && i.status !== 'invited')
        .sort((a, b) => a.credentialExpiresOn!.localeCompare(b.credentialExpiresOn!))
        .map((i) => ({ memberId: i.id, firstName: i.firstName, kind: i.credentialStatus, expiresOn: i.credentialExpiresOn! }));

      const q = query.q?.trim().toLowerCase();
      if (q) {
        const digits = q.replace(/\D/g, '');
        const numbers = new Map(all.map((m) => [m.id, m.credentials.map((c) => c.number.toLowerCase())]));
        items = items.filter(
          (i) =>
            i.fullName.toLowerCase().includes(q) ||
            (numbers.get(i.id) ?? []).some((n) => n.includes(q)) ||
            (i.email ?? '').toLowerCase().includes(q) ||
            (i.jobTitle ?? '').toLowerCase().includes(q) ||
            (digits.length >= 3 && (i.mobile ?? '').replace(/\D/g, '').replace(/^61/, '0').includes(digits.replace(/^61/, '0'))),
        );
      }
      if (query.roleId) items = items.filter((i) => i.roles.some((r) => r.id === query.roleId));
      if (query.access) items = items.filter((i) => i.loginAccess === query.access);
      if (query.credential) items = items.filter((i) => i.credentialStatus === query.credential);
      if (query.status) items = items.filter((i) => i.status === query.status);
      items = sortItems(items, query.sort);

      const { limit, offset } = offsetOf(query);
      return {
        items: items.slice(offset, offset + limit),
        total: items.length,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        meta: {
          seats: await seatUsage(tx, companyId),
          credentialAlerts: alerts.slice(0, 3),
          credentialAlertsMore: Math.max(0, alerts.length - 3),
          credentialExpiringSoonDays: ctx.warningDays,
        },
      };
    });
  }

  /** C25 form data: assignable roles with their channels and credential needs, seats and blockers. */
  async inviteOptions(actor: Actor): Promise<InviteOptionsResponse> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      const settings = await this.rules.settings(tx);
      const held = await this.rules.heldPermissions(tx, actor);
      const roles = await this.rules.companyRoles(tx, companyId);
      const seats = await seatUsage(tx, companyId);
      const { timezone } = await warningDaysFor(tx, companyId, settings.credentialExpiringSoonDays);
      const blockers: InviteOptionsResponse['blockers'] = [];
      if (seats.limit !== null && seats.used >= seats.limit) {
        blockers.push({ code: 'SEAT_LIMIT', message: `All ${seats.limit} user seats are in use. Remove a member or ask the platform operator to raise the limit.` });
      }
      if (actor.companyStatus === 'suspended') {
        blockers.push({ code: 'COMPANY_RESTRICTED', message: SUSPENDED_INVITATIONS_MESSAGE });
      }
      return {
        roles: roles.map((r) => ({
          id: r.id,
          name: r.name,
          code: r.code,
          kind: r.kind,
          webAccess: r.webAccess,
          appAccess: r.appAccess,
          requiredCredentialTypes: roleRequiredCredentialTypes({ kind: r.kind, code: r.code, permissions: r.grants.map((g) => g.permission) }, settings.credentialRequirements),
          grantableByMe: grantsBeyond(held, r.grants).length === 0,
        })),
        seats,
        canVerifyCredentials: can(actor, 'team.verify_credentials'),
        maxRolesPerMember: settings.maxRolesPerMember,
        blockers,
        today: companyToday(timezone),
      };
    });
  }

  // ------------------------------------------------------------------ C25 edit mode

  async detail(actor: Actor, memberId: string): Promise<TeamMemberDetail> {
    return this.db.tx((tx) => this.detailIn(tx, actor, memberId));
  }

  private async detailIn(tx: Tx, actor: Actor, memberId: string): Promise<TeamMemberDetail> {
    const companyId = actor.companyId!;
    const member = await this.member(tx, companyId, memberId);
    const ctx = await this.context(tx, actor);
    ctx.openJobs = await openJobCounts(tx, companyId, [member.id]);
    const required = requiredTypesOf(member, ctx.requirements);
    const work = await openWork(tx, companyId, [member.id]);
    const state = member.invitation ? await this.invitations.state({ kind: 'company', membershipId: member.id }, tx) : null;
    const [shared] = rowsOf<{ ok: boolean }>(await tx.execute(sql`select tenant_may_manage_identity(${member.userId}::uuid) as ok`));
    return {
      ...toItem(member, ctx),
      invitedBy: member.invitedBy,
      activatedAt: member.activatedAt?.toISOString() ?? null,
      suspendedAt: member.suspendedAt?.toISOString() ?? null,
      suspendedReason: member.suspendedReason,
      suspensionSource: member.suspensionSource,
      invitation:
        state && member.status === 'invited'
          ? {
              id: state.id,
              status: memberInvitationStatus(member) ?? state.status,
              channel: state.channel,
              sentAt: state.sentAt.toISOString(),
              expiresAt: state.expiresAt.toISOString(),
              resendsLeftToday: state.resendsLeftToday,
            }
          : null,
      credentials: await this.credentials.listFor(tx, member, ctx.today, ctx.warningDays, required),
      requiredCredentialTypes: required,
      openAssignments: work.length,
      canResetMfa: member.status === 'active' && member.userId !== actor.userId && Boolean(shared?.ok),
      isCompanyAdmin: member.roles.some((r) => r.kind === 'system' && r.code === COMPANY_ADMIN_CODE),
      rowVersion: member.rowVersion,
    };
  }

  /** PATCH /team/members/:memberId (C25 "Save changes"). */
  async update(actor: Actor, memberId: string, dto: UpdateMemberDto): Promise<TeamMemberDetail> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await lockCompanyAccess(tx, companyId);
      const member = await this.member(tx, companyId, memberId);
      if (member.rowVersion !== dto.rowVersion) throw ConflictError.stale('member');
      const isSelf = member.userId === actor.userId;
      const currentRoleIds = member.roles.map((r) => r.id);
      const roleIds = dto.roleIds ? [...new Set(dto.roleIds)] : currentRoleIds;
      const rolesChanged = !!dto.roleIds && (roleIds.length !== currentRoleIds.length || roleIds.some((id) => !currentRoleIds.includes(id)) || roleIds[0] !== currentRoleIds[0]);
      const access = dto.loginAccess ?? loginAccessOf(member.webAccess, member.appAccess);
      const channels = channelsOf(access);
      const accessChanged = channels.webAccess !== member.webAccess || channels.appAccess !== member.appAccess;

      if ((rolesChanged || accessChanged) && isSelf) {
        throw new ForbiddenError('You can’t change your own roles or login access. Ask another administrator.', 'SELF_CHANGE');
      }
      if (member.status === 'suspended' && member.suspensionSource === 'platform' && (rolesChanged || accessChanged)) {
        throw new BusinessRuleError('PLATFORM_SUSPENSION', 'The platform operator suspended this member. Contact support to change their access.');
      }

      const before = { roles: member.roles.map((r) => r.name), loginAccess: loginAccessOf(member.webAccess, member.appAccess), jobTitle: member.jobTitle, email: member.email, mobile: member.mobile, firstName: member.firstName, lastName: member.lastName };

      // Identity fields (name, email, mobile) live on the global users row. They can be corrected only while the
      // person is an invitee whose identity this company alone manages (tenant_may_manage_identity); afterwards the
      // person changes them in their own profile. Changing them needs step-up and the same outranks rule as access
      // changes, so a lower-privileged manager can't redirect a more powerful invitation to themselves.
      const nameChanged = (dto.firstName !== undefined && dto.firstName !== member.firstName) || (dto.lastName !== undefined && dto.lastName !== member.lastName);
      const emailChanged = dto.email !== undefined && (dto.email ?? null) !== member.email;
      const mobileChanged = dto.mobile !== undefined && (dto.mobile ?? null) !== member.mobile;
      const identityChanged = nameChanged || emailChanged || mobileChanged;
      if (identityChanged) {
        if (member.status !== 'invited' || member.userStatus !== 'invited') {
          throw new BusinessRuleError('IDENTITY_LOCKED', 'Name, email and mobile can only be changed before the invitation is accepted. The person changes them in their own profile.');
        }
        const [mine] = rowsOf<{ ok: boolean }>(await tx.execute(sql`select tenant_may_manage_identity(${member.userId}::uuid) as ok`));
        if (!mine?.ok) throw new ConflictError('IDENTITY_SHARED', 'This person also belongs to another organisation, so only they can change their name and contact details.');
      }

      let held: HeldPermissions | null = null;
      if (rolesChanged || accessChanged || identityChanged) {
        await this.stepUp.assert(actor);
        held = await this.rules.heldPermissions(tx, actor);
        this.assertMayManage(held, member);
      }

      let sessionsRevoked = 0;
      if (rolesChanged || accessChanged) {
        const roles = await this.roles(tx, companyId, roleIds);
        const added = roles.filter((r) => !currentRoleIds.includes(r.id));
        await this.rules.assertGrantable(tx, actor, added.flatMap((r) => r.grants), held!);
        const settings = await this.rules.settings(tx);
        this.rules.assertCombination(roles, settings);
        this.assertChannels(roles, access, dto.email === undefined ? member.email : dto.email);
        await this.assertNotLastAdmin(tx, companyId, member, roles.some((r) => r.kind === 'system' && r.code === COMPANY_ADMIN_CODE) && channels.webAccess);
        if (rolesChanged) {
          await tx.delete(membershipRoles).where(eq(membershipRoles.membershipId, member.id));
          await tx.insert(membershipRoles).values(roleIds.map((roleId) => ({ companyId, membershipId: member.id, roleId, assignedBy: actor.userId })));
        }
        if (accessChanged) sessionsRevoked = await this.revokeAccess(tx, actor, member, { web: member.webAccess && !channels.webAccess, app: member.appAccess && !channels.appAccess }, 'admin_revoked');
      }

      // Contact details of an invitee can be corrected while the invitation is open (BRD p4); checked above.
      const identity: Partial<typeof users.$inferInsert> = {};
      if (dto.firstName !== undefined && dto.firstName !== member.firstName) identity.firstName = dto.firstName;
      if (dto.lastName !== undefined && dto.lastName !== member.lastName) identity.lastName = dto.lastName;
      if (emailChanged || mobileChanged) {
        if (emailChanged && dto.email) await this.assertContactFree(tx, 'email', dto.email, member.userId);
        if (mobileChanged && dto.mobile) await this.assertContactFree(tx, 'mobile', dto.mobile, member.userId);
        const email = emailChanged ? (dto.email ?? null) : member.email;
        const mobile = mobileChanged ? (dto.mobile ?? null) : member.mobile;
        if (!email && !mobile) throw ValidationFailedError.field('email', 'Enter an email address or mobile number.');
        if (channels.webAccess && !email) throw ValidationFailedError.field('email', 'Web access needs an email address.');
        if (emailChanged) identity.email = email;
        if (mobileChanged) identity.mobile = mobile;
      }
      if (Object.keys(identity).length) {
        await tx.update(users).set({ ...identity, updatedAt: new Date(), rowVersion: sql`${users.rowVersion} + 1` }).where(eq(users.id, member.userId));
      }

      const updated = await tx
        .update(memberships)
        .set({
          jobTitle: dto.jobTitle === undefined ? member.jobTitle : dto.jobTitle,
          webAccess: channels.webAccess,
          appAccess: channels.appAccess,
          updatedAt: new Date(),
          rowVersion: sql`${memberships.rowVersion} + 1`,
        })
        .where(and(eq(memberships.id, member.id), eq(memberships.rowVersion, dto.rowVersion)))
        .returning({ id: memberships.id });
      if (!updated.length) throw ConflictError.stale('member');

      // A corrected address gets a fresh invitation; the old link went to the wrong place.
      if ((emailChanged || mobileChanged || accessChanged) && member.status === 'invited' && memberInvitationStatus(member) !== 'accepted') {
        await this.invitations.issue({ kind: 'company', userId: member.userId, membershipId: member.id }, tx);
      }

      const after = await this.member(tx, companyId, member.id);
      await this.audit.record(
        {
          action: rolesChanged || accessChanged ? 'member.access_changed' : 'member.updated',
          entityType: 'membership',
          entityId: member.id,
          summary: `Updated ${after.firstName} ${after.lastName}${rolesChanged ? ` (roles: ${after.roles.map((r) => r.name).join(', ')})` : ''}`,
          before,
          after: { roles: after.roles.map((r) => r.name), loginAccess: loginAccessOf(after.webAccess, after.appAccess), jobTitle: after.jobTitle, email: after.email, mobile: after.mobile, firstName: after.firstName, lastName: after.lastName, sessionsRevoked },
        },
        tx,
      );
      return this.detailIn(tx, actor, member.id);
    });
  }

  // ------------------------------------------------------------------ status changes

  async suspend(actor: Actor, memberId: string, reason: string): Promise<MemberAccessChangeResponse> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await lockCompanyAccess(tx, companyId);
      const member = await this.member(tx, companyId, memberId);
      this.assertNotSelf(actor, member, 'suspend');
      if (member.status === 'suspended') throw new ConflictError('ALREADY_SUSPENDED', `${member.firstName} is already suspended.`);
      if (member.status !== 'active') throw new ConflictError('NOT_ACTIVE', 'Only active members can be suspended. Withdraw the invitation instead.');
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      await this.assertNotLastAdmin(tx, companyId, member, false);
      const now = new Date();
      await tx
        .update(memberships)
        .set({ status: 'suspended', suspendedAt: now, suspendedBy: actor.userId, suspendedReason: reason, suspensionSource: 'company', updatedAt: now, rowVersion: sql`${memberships.rowVersion} + 1` })
        .where(eq(memberships.id, member.id));
      const sessionsRevoked = await this.revokeAccess(tx, actor, member, { web: true, app: true }, 'member_suspended');
      const work = await openWork(tx, companyId, [member.id]);
      await this.audit.record(
        {
          action: 'member.suspended',
          entityType: 'membership',
          entityId: member.id,
          summary: `Suspended ${member.firstName} ${member.lastName}`,
          after: { reason, sessionsRevoked, openAssignments: work.length },
        },
        tx,
      );
      return { member: await this.detailIn(tx, actor, member.id), sessionsRevoked, openAssignments: work.length };
    });
  }

  async reactivate(actor: Actor, memberId: string, reason: string | null): Promise<MemberAccessChangeResponse> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await lockCompanyAccess(tx, companyId);
      const member = await this.member(tx, companyId, memberId);
      this.assertNotSelf(actor, member, 'reactivate');
      if (member.status !== 'suspended') throw new ConflictError('NOT_SUSPENDED', `${member.firstName} is not suspended.`);
      if (member.suspensionSource === 'platform') {
        throw new BusinessRuleError('PLATFORM_SUSPENSION', 'The platform operator suspended this member. Contact support to restore their access.');
      }
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      const seats = await seatUsage(tx, companyId);
      if (seats.limit !== null && seats.used >= seats.limit) {
        throw new ConflictError('SEAT_LIMIT', `All ${seats.limit} user seats are in use. Remove a member or ask the platform operator to raise the limit.`, seats);
      }
      const now = new Date();
      await tx
        .update(memberships)
        .set({ status: 'active', suspendedAt: null, suspendedBy: null, suspendedReason: null, suspensionSource: null, updatedAt: now, rowVersion: sql`${memberships.rowVersion} + 1` })
        .where(eq(memberships.id, member.id));
      await this.audit.record(
        { action: 'member.reactivated', entityType: 'membership', entityId: member.id, summary: `Reactivated ${member.firstName} ${member.lastName}`, after: { reason } },
        tx,
      );
      return { member: await this.detailIn(tx, actor, member.id), sessionsRevoked: 0, openAssignments: (await openWork(tx, companyId, [member.id])).length };
    });
  }

  /** Removes the member from the company. Their history (evidence, signatures, credentials) stays. */
  async remove(actor: Actor, memberId: string, reason: string): Promise<{ sessionsRevoked: number }> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await lockCompanyAccess(tx, companyId);
      const member = await this.member(tx, companyId, memberId);
      this.assertNotSelf(actor, member, 'remove');
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      await this.assertNotLastAdmin(tx, companyId, member, false);
      const work = await openWork(tx, companyId, [member.id]);
      if (work.length) {
        throw new ConflictError(
          'OPEN_ASSIGNMENTS',
          `${member.firstName} has ${work.length} open assignment${work.length === 1 ? '' : 's'} on ${new Set(work.map((w) => w.jobId)).size} job${new Set(work.map((w) => w.jobId)).size === 1 ? '' : 's'}. Reassign them from each job’s team tab first.`,
          { openAssignments: work.length, jobs: [...new Set(work.map((w) => w.jobNumber))] },
        );
      }
      const now = new Date();
      const sessionsRevoked = await this.revokeAccess(tx, actor, member, { web: true, app: true }, 'member_removed');
      await this.invitations.revoke({ kind: 'company', membershipId: member.id }, 'member_removed', tx);
      await tx.delete(membershipRoles).where(eq(membershipRoles.membershipId, member.id));
      await tx
        .update(memberships)
        .set({ status: 'removed', removedAt: now, removedBy: actor.userId, removedReason: reason, updatedAt: now, rowVersion: sql`${memberships.rowVersion} + 1` })
        .where(eq(memberships.id, member.id));
      await this.audit.record(
        {
          action: 'member.removed',
          entityType: 'membership',
          entityId: member.id,
          summary: `Removed ${member.firstName} ${member.lastName} from the team`,
          before: { status: member.status, roles: member.roles.map((r) => r.name) },
          after: { reason, sessionsRevoked },
        },
        tx,
      );
      return { sessionsRevoked };
    });
  }

  async openAssignments(actor: Actor, memberId: string): Promise<OpenAssignmentsResponse> {
    return this.db.tx(async (tx) => {
      const member = await this.member(tx, actor.companyId!, memberId);
      const work = await openWork(tx, actor.companyId!, [member.id]);
      return {
        items: work.map((w) => ({ assignmentId: w.assignmentId, kind: w.kind, jobId: w.jobId, jobNumber: w.jobNumber, jobStatus: w.jobStatus, label: w.label, dueAt: w.dueAt?.toISOString() ?? null })),
        jobs: new Set(work.map((w) => w.jobId)).size,
      };
    });
  }

  /** C25 "Reset authenticator" (step-up; AccountService refuses self and shared identities). */
  async resetMfa(actor: Actor, memberId: string, reason: string): Promise<MfaResetResult> {
    return this.db.tx(async (tx) => {
      const member = await this.member(tx, actor.companyId!, memberId);
      if (member.status !== 'active') throw new ConflictError('NOT_ACTIVE', 'Two-step verification can be reset for active members only.');
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      return this.account.resetMfa({ userId: member.userId, reason }, tx);
    });
  }

  // ------------------------------------------------------------------ invitations

  /** POST /team/invitations (C25 "Send invitation"). */
  async invite(actor: Actor, dto: InviteMemberDto): Promise<TeamInvitationSentResponse> {
    const email = dto.email ?? null;
    const mobile = dto.mobile ?? null;
    const channels = channelsOf(dto.loginAccess);
    if (!email && !mobile) throw ValidationFailedError.field('email', 'Enter an email address or mobile number.');
    if (channels.webAccess && !email) throw ValidationFailedError.field('email', 'Web access needs an email address.');
    if (channels.appAccess && !email && !mobile) throw ValidationFailedError.field('mobile', 'Enter a mobile number for the field app.');
    assertInvitationsOpen(actor);

    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await lockCompanyAccess(tx, companyId);
      const settings = await this.rules.settings(tx);
      const roleIds = [...new Set(dto.roleIds)];
      const roles = await this.roles(tx, companyId, roleIds);
      await this.rules.assertGrantable(tx, actor, roles.flatMap((r) => r.grants));
      this.rules.assertCombination(roles, settings);
      this.assertChannels(roles, dto.loginAccess, email);

      const seats = await seatUsage(tx, companyId);
      if (seats.limit !== null && seats.used >= seats.limit) {
        throw new ConflictError('SEAT_LIMIT', `All ${seats.limit} user seats are in use. Remove a member or ask the platform operator to raise the limit.`, seats);
      }

      // Required credentials for regulated roles (BRD p4: installer, designer, electrician).
      const required = rolesRequiredCredentialTypes(roles.map((r) => ({ kind: r.kind, code: r.code, permissions: r.grants.map((g) => g.permission) })), settings.credentialRequirements);
      const given = dto.credentials ?? [];
      const missing = required.filter((t) => !given.some((c) => c.type === t));
      if (missing.length) {
        throw new BusinessRuleError('CREDENTIAL_REQUIRED', `Add the ${missing.map((t) => CREDENTIAL_TYPE_LABELS[t]).join(' and ')} for this role.`, { types: missing });
      }
      const dupType = given.find((c, i) => given.findIndex((x) => x.type === c.type) !== i);
      if (dupType) throw ValidationFailedError.field('credentials', `Enter one ${CREDENTIAL_TYPE_LABELS[dupType.type as keyof typeof CREDENTIAL_TYPE_LABELS]} only.`);

      // Find or create the identity (an email or mobile already registered is linked, never copied).
      const byEmail = email ? await this.findUser(tx, 'email', email) : null;
      const byMobile = mobile ? await this.findUser(tx, 'mobile', mobile) : null;
      if (byEmail && byMobile && byEmail !== byMobile) {
        throw new ConflictError('IDENTITY_CONFLICT', 'This email and mobile belong to different people. Check the details.', { fields: ['email', 'mobile'] });
      }
      let userId = byEmail ?? byMobile;
      let membershipId: string;
      if (userId) {
        const [platform] = rowsOf<{ yes: boolean }>(await tx.execute(sql`select user_has_platform_membership(${userId}::uuid) as yes`));
        if (platform?.yes) throw new ConflictError('CANNOT_INVITE', 'This person can’t be invited to a company. Use a different email address.');
        const [existing] = await tx.select().from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.userId, userId))).limit(1);
        if (existing && existing.status !== 'removed') {
          throw new ConflictError('ALREADY_MEMBER', existing.status === 'invited' ? 'This person already has an open invitation. Resend it from their profile.' : 'This person is already in your team.', {
            memberId: existing.id,
          });
        }
        if (existing) {
          membershipId = existing.id;
          await tx
            .update(memberships)
            .set({
              status: 'invited',
              webAccess: channels.webAccess,
              appAccess: channels.appAccess,
              jobTitle: dto.jobTitle ?? null,
              invitedBy: actor.userId,
              invitedAt: new Date(),
              activatedAt: existing.activatedAt,
              removedAt: null,
              removedBy: null,
              removedReason: null,
              suspendedAt: null,
              suspendedBy: null,
              suspendedReason: null,
              suspensionSource: null,
              updatedAt: new Date(),
              rowVersion: sql`${memberships.rowVersion} + 1`,
            })
            .where(eq(memberships.id, existing.id));
        } else {
          membershipId = randomUUID();
          await tx.insert(memberships).values({ id: membershipId, companyId, userId, status: 'invited', webAccess: channels.webAccess, appAccess: channels.appAccess, jobTitle: dto.jobTitle ?? null, invitedBy: actor.userId, invitedAt: new Date() });
        }
      } else {
        userId = randomUUID();
        // users_insert admits an invited identity without credentials; no RETURNING (not yet visible to the tenant).
        await tx.insert(users).values({ id: userId, firstName: dto.firstName, lastName: dto.lastName, email, mobile, status: 'invited' });
        membershipId = randomUUID();
        await tx.insert(memberships).values({ id: membershipId, companyId, userId, status: 'invited', webAccess: channels.webAccess, appAccess: channels.appAccess, jobTitle: dto.jobTitle ?? null, invitedBy: actor.userId, invitedAt: new Date() });
      }
      await tx.insert(membershipRoles).values(roleIds.map((roleId) => ({ companyId, membershipId, roleId, assignedBy: actor.userId })));

      const { timezone } = await warningDaysFor(tx, companyId, settings.credentialExpiringSoonDays);
      const today = companyToday(timezone);
      for (const c of given) await this.credentials.create(tx, actor, { id: membershipId, userId }, c, today);

      const issued = await this.invitations.issue({ kind: 'company', userId, membershipId }, tx);
      await this.audit.record(
        {
          action: 'member.invited',
          entityType: 'membership',
          entityId: membershipId,
          summary: `Invited ${dto.firstName} ${dto.lastName} as ${roles.map((r) => r.name).join(', ')}`,
          after: { roles: roles.map((r) => r.name), loginAccess: dto.loginAccess, email: maskEmail(email), mobile: maskMobile(mobile), credentials: given.map((c) => `${c.type}:${c.status}`) },
        },
        tx,
      );
      return {
        memberId: membershipId,
        invitationId: issued.id,
        expiresAt: issued.expiresAt.toISOString(),
        channel: issued.channel,
        sentToEmail: maskEmail(issued.sentTo.email),
        sentToMobile: maskMobile(issued.sentTo.mobile),
      };
    });
  }

  async resendInvitation(actor: Actor, invitationId: string): Promise<TeamInvitationSentResponse> {
    assertInvitationsOpen(actor);
    return this.db.tx(async (tx) => {
      const member = await this.memberByInvitation(tx, actor.companyId!, invitationId);
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      const issued = await this.invitations.resend({ kind: 'company', membershipId: member.id }, tx);
      return {
        memberId: member.id,
        invitationId: issued.id,
        expiresAt: issued.expiresAt.toISOString(),
        channel: issued.channel,
        sentToEmail: maskEmail(issued.sentTo.email),
        sentToMobile: maskMobile(issued.sentTo.mobile),
      };
    });
  }

  /** Withdraws the open invitation; the member stays listed as invited (expired) until resent or removed. */
  async revokeInvitation(actor: Actor, invitationId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const member = await this.memberByInvitation(tx, actor.companyId!, invitationId);
      this.assertMayManage(await this.rules.heldPermissions(tx, actor), member);
      const count = await this.invitations.revoke({ kind: 'company', membershipId: member.id }, 'cancelled', tx);
      if (!count) throw new ConflictError('INVITATION_CLOSED', 'This invitation is no longer open.');
    });
  }

  // ------------------------------------------------------------------ helpers

  private async context(tx: Tx, actor: Actor): Promise<MemberContext> {
    const settings = await this.rules.settings(tx);
    const { days, timezone } = await warningDaysFor(tx, actor.companyId!, settings.credentialExpiringSoonDays);
    return { today: companyToday(timezone), warningDays: days, requirements: settings.credentialRequirements, openJobs: new Map(), selfMembershipId: actor.membershipId };
  }

  private async member(tx: Tx, companyId: string, memberId: string): Promise<MemberRow> {
    const [member] = await loadMembers(tx, companyId, { ids: [memberId] });
    if (!member) throw new NotFoundError('Member');
    return member;
  }

  private async memberByInvitation(tx: Tx, companyId: string, invitationId: string): Promise<MemberRow> {
    const [row] = rowsOf<{ membership_id: string }>(
      await tx.execute(sql`select t.membership_id from auth_tokens t where t.id = ${invitationId}::uuid and t.purpose = 'invitation' and t.company_id = ${companyId}::uuid`),
    );
    if (!row?.membership_id) throw new NotFoundError('Invitation');
    const member = await this.member(tx, companyId, row.membership_id);
    if (member.status !== 'invited') throw new ConflictError('ALREADY_ACTIVE', `${member.firstName} has already accepted the invitation.`);
    return member;
  }

  private async roles(tx: Tx, companyId: string, roleIds: string[]): Promise<CompanyRoleRow[]> {
    const found = await this.rules.companyRoles(tx, companyId, roleIds);
    if (found.length !== roleIds.length) throw new BusinessRuleError('ROLE_NOT_FOUND', 'One of the chosen roles no longer exists. Reload and choose again.', { field: 'roleIds' });
    // Keep the caller's order: the first role is the primary role.
    return roleIds.map((id) => found.find((r) => r.id === id)!);
  }

  /** The chosen login access must be allowed by at least one role (C50 "Web access" / "Mobile login"). */
  private assertChannels(roles: CompanyRoleRow[], access: LoginAccess, email: string | null): void {
    const { webAccess, appAccess } = channelsOf(access);
    if (webAccess && !roles.some((r) => r.webAccess)) {
      throw new BusinessRuleError('ACCESS_NOT_ALLOWED_BY_ROLES', 'None of the chosen roles allows the web portal. Choose “Mobile app only” or another role.', { field: 'loginAccess' });
    }
    if (appAccess && !roles.some((r) => r.appAccess)) {
      throw new BusinessRuleError('ACCESS_NOT_ALLOWED_BY_ROLES', 'None of the chosen roles allows the field app. Choose “Web portal only” or another role.', { field: 'loginAccess' });
    }
    if (webAccess && !email) throw ValidationFailedError.field('email', 'Web access needs an email address.');
  }

  private assertNotSelf(actor: Actor, member: MemberRow, verb: string): void {
    if (member.userId === actor.userId) throw new ForbiddenError(`You can’t ${verb} yourself. Ask another administrator.`, 'SELF_CHANGE');
  }

  /** A member whose access goes beyond the caller's can only be changed by someone holding at least as much. */
  private assertMayManage(held: HeldPermissions, member: MemberRow): void {
    const beyond = grantsBeyond(held, [...member.grants].map(([permission, scope]) => ({ permission, scope })));
    if (beyond.length) {
      throw new ForbiddenError(`${member.firstName} has access you don’t hold, so you can’t change it.`, 'MEMBER_OUTRANKS', { permissions: beyond });
    }
  }

  /** 409 LAST_COMPANY_ADMIN when the change would leave no active Company Admin with web access. */
  private async assertNotLastAdmin(tx: Tx, companyId: string, member: MemberRow, staysAdmin: boolean): Promise<void> {
    if (staysAdmin || member.status !== 'active') return;
    const isAdmin = member.roles.some((r) => r.kind === 'system' && r.code === COMPANY_ADMIN_CODE);
    if (!isAdmin) return;
    const admins = await activeAdminIds(tx, companyId);
    if (admins.filter((id) => id !== member.id).length === 0) {
      throw new ConflictError('LAST_COMPANY_ADMIN', 'Your company needs at least one active Company Admin. Make someone else an admin first.');
    }
  }

  private async findUser(tx: Tx, kind: 'email' | 'mobile', value: string): Promise<string | null> {
    const [row] = rowsOf<{ id: string | null }>(
      await tx.execute(kind === 'email' ? sql`select find_user_id_by_email(${value}) as id` : sql`select find_user_id_by_mobile(${value}) as id`),
    );
    return row?.id ?? null;
  }

  private async assertContactFree(tx: Tx, kind: 'email' | 'mobile', value: string, userId: string): Promise<void> {
    const other = await this.findUser(tx, kind, value);
    if (other && other !== userId) {
      throw new ConflictError('IDENTITY_CONFLICT', kind === 'email' ? 'This email address is already used by someone else.' : 'This mobile number is already used by someone else.', { field: kind });
    }
  }

  /** Signs the member out of the channels they lose in this company; app devices are revoked too. */
  private async revokeAccess(tx: Tx, actor: Actor, member: MemberRow, lose: { web: boolean; app: boolean }, reason: 'admin_revoked' | 'member_suspended' | 'member_removed'): Promise<number> {
    const surfaces = [...(lose.web ? ['company' as const] : []), ...(lose.app ? ['field' as const] : [])];
    if (!surfaces.length) return 0;
    const now = new Date();
    const revoked = await tx
      .update(sessions)
      .set({ revokedAt: now, revokedBy: actor.userId, revokedReason: reason })
      .where(and(eq(sessions.membershipId, member.id), isNull(sessions.revokedAt), inArray(sessions.surface, surfaces)))
      .returning({ id: sessions.id });
    if (lose.app) {
      await tx
        .update(devices)
        .set({ revokedAt: now, revokedBy: actor.userId, revokedReason: reason })
        .where(and(eq(devices.membershipId, member.id), isNull(devices.revokedAt)));
    }
    return revoked.length;
  }
}

function sortItems(items: TeamMemberItem[], sort: string | undefined): TeamMemberItem[] {
  const [field, dir] = (sort ?? 'name:asc').split(':');
  const sign = dir === 'desc' ? -1 : 1;
  const byName = (a: TeamMemberItem, b: TeamMemberItem) =>
    a.lastName.localeCompare(b.lastName, 'en-AU', { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, 'en-AU', { sensitivity: 'base' });
  const compare: Record<string, (a: TeamMemberItem, b: TeamMemberItem) => number> = {
    name: (a, b) => sign * byName(a, b),
    credentialExpiry: (a, b) => {
      if (!a.credentialExpiresOn && !b.credentialExpiresOn) return byName(a, b);
      if (!a.credentialExpiresOn) return 1;
      if (!b.credentialExpiresOn) return -1;
      return sign * a.credentialExpiresOn.localeCompare(b.credentialExpiresOn) || byName(a, b);
    },
    openJobs: (a, b) => sign * (a.openJobs - b.openJobs) || byName(a, b),
    status: (a, b) => sign * a.displayStatus.localeCompare(b.displayStatus) || byName(a, b),
  };
  const fn = compare[field];
  if (!fn) throw ValidationFailedError.field('sort', `Sorting by "${field}" is not supported.`);
  return [...items].sort(fn);
}


const SUSPENDED_INVITATIONS_MESSAGE = 'Your company account is suspended, so new invitations are paused.';

/**
 * C24: "Suspended company: the page is read-only. In a restricted company, invitations are still allowed."
 * The guard no longer lists team.invite in RESTRICTED_MODE_BLOCKED, so an expired (restricted) company can still
 * invite; a suspended one is refused here.
 */
function assertInvitationsOpen(actor: Actor): void {
  if (actor.companyStatus === 'suspended') throw new ForbiddenError(SUSPENDED_INVITATIONS_MESSAGE, 'COMPANY_RESTRICTED');
}
