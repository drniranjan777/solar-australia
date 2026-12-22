import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { readStepUpState } from '../../common/auth/step-up';
import { ACTOR_RESOLVER, ActorResolver } from '../../common/auth/tokens';
import { Actor } from '../../common/context/request-context';
import { RESTRICTED_COMPANY_STATUSES } from '../../common/auth/permissions';
import { config } from '../../config/env';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { companies, companySubscriptions, membershipRoles, memberships, mfaEnrolments, platformMemberships, platformSettings, roles, sessions, users, type SessionSurface } from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { AuthSettingsService } from './auth-settings.service';
import { initialsOf } from './auth.util';
import type { CompanyChoiceResponse, MeResponse } from './responses/me.response';
import { SIGN_IN_COMPANY_STATUSES, SessionRow, SessionService } from './session.service';
import { blockingTerms, outstandingTerms } from './terms-acceptance.service';

export interface EligibleMembership {
  membershipId: string;
  companyId: string;
  code: string;
  tradingName: string;
  status: string;
  roleNames: string[];
}

/** Why no workspace of a surface is available (login, select-company and switch-company errors). */
export type WorkspaceDenial =
  | 'WORKSPACE_DENIED'
  | 'NO_WEB_ACCESS'
  | 'NO_APP_ACCESS'
  | 'COMPANY_ARCHIVED'
  | 'USER_SUSPENDED'
  | 'INVITATION_PENDING';

export function workspaceError(denial: WorkspaceDenial): Error {
  switch (denial) {
    case 'NO_WEB_ACCESS':
      return AuthErrors.noWebAccess();
    case 'NO_APP_ACCESS':
      return AuthErrors.noAppAccess();
    case 'COMPANY_ARCHIVED':
      return AuthErrors.companyArchived();
    case 'USER_SUSPENDED':
      return AuthErrors.userSuspended();
    case 'INVITATION_PENDING':
      return AuthErrors.invitationPending();
    default:
      return AuthErrors.workspaceDenied();
  }
}

/**
 * Builds the `Me` document (docs/contracts/auth.md) and resolves which workspaces a user may enter on a
 * surface. A person's memberships span tenants, so these self-reads use system scope with every query
 * filtered by the signed-in user's own id.
 */
@Injectable()
export class MeService {
  constructor(
    private readonly db: DbService,
    private readonly settings: AuthSettingsService,
    private readonly sessionsService: SessionService,
    @Inject(ACTOR_RESOLVER) private readonly actors: ActorResolver,
  ) {}

  /** Company memberships usable on a company or field surface. */
  async eligibleMemberships(tx: Tx, userId: string, surface: 'company' | 'field'): Promise<EligibleMembership[]> {
    const access = surface === 'company' ? memberships.webAccess : memberships.appAccess;
    const rows = await tx
      .select({
        membershipId: memberships.id,
        companyId: companies.id,
        code: companies.code,
        tradingName: companies.tradingName,
        status: companies.status,
      })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.status, 'active'),
          eq(access, true),
          inArray(companies.status, [...SIGN_IN_COMPANY_STATUSES]),
        ),
      )
      .orderBy(asc(companies.tradingName));
    const roleNames = await this.roleNamesByMembership(tx, rows.map((r) => r.membershipId));
    return rows.map((r) => ({ ...r, roleNames: roleNames.get(r.membershipId) ?? [] }));
  }

  async roleNamesByMembership(tx: Tx, membershipIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (!membershipIds.length) return out;
    const rows = await tx
      .select({ membershipId: membershipRoles.membershipId, name: roles.name })
      .from(membershipRoles)
      .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
      .where(and(inArray(membershipRoles.membershipId, membershipIds), isNull(roles.archivedAt)))
      .orderBy(asc(roles.name));
    for (const r of rows) out.set(r.membershipId, [...(out.get(r.membershipId) ?? []), r.name]);
    return out;
  }

  /** The most specific reason a user has no usable workspace on a surface (optionally for one company). */
  async denialFor(tx: Tx, userId: string, surface: SessionSurface, companyId?: string): Promise<WorkspaceDenial> {
    if (surface === 'platform') {
      const [pm] = await tx.select({ status: platformMemberships.status }).from(platformMemberships).where(eq(platformMemberships.userId, userId)).limit(1);
      if (pm?.status === 'suspended') return 'USER_SUSPENDED';
      if (pm?.status === 'invited') return 'INVITATION_PENDING';
      return 'WORKSPACE_DENIED';
    }
    const conditions = [eq(memberships.userId, userId), ne(memberships.status, 'removed')];
    if (companyId) conditions.push(eq(memberships.companyId, companyId));
    const rows = await tx
      .select({ status: memberships.status, webAccess: memberships.webAccess, appAccess: memberships.appAccess, companyStatus: companies.status })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .where(and(...conditions));
    const withAccess = rows.filter((r) => (surface === 'company' ? r.webAccess : r.appAccess));
    if (withAccess.some((r) => r.companyStatus === 'archived')) return 'COMPANY_ARCHIVED';
    if (withAccess.some((r) => r.status === 'suspended')) return 'USER_SUSPENDED';
    if (withAccess.some((r) => r.status === 'invited')) return 'INVITATION_PENDING';
    if (rows.some((r) => r.status === 'active' && r.companyStatus !== 'archived')) return surface === 'company' ? 'NO_WEB_ACCESS' : 'NO_APP_ACCESS';
    return 'WORKSPACE_DENIED';
  }

  /** Resolves a just-created session into an actor (same checks as every request). */
  async actorForSession(session: SessionRow): Promise<Actor> {
    const actor = await this.actors.resolve({ ...this.sessionsService.claimsOf(session), typ: 'access' });
    if (!actor) throw AuthErrors.sessionRevoked();
    return actor;
  }

  /** GET /auth/me and the `me` of every AuthResult. */
  async build(actor: Actor): Promise<MeResponse> {
    return this.db.systemTx(async (tx) => {
      const settings = await this.settings.load(tx);
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      const [factor] = await tx
        .select({ id: mfaEnrolments.id })
        .from(mfaEnrolments)
        .where(and(eq(mfaEnrolments.userId, user.id), eq(mfaEnrolments.status, 'active')))
        .limit(1);
      const [session] = await tx.select().from(sessions).where(eq(sessions.id, actor.sessionId)).limit(1);
      const stepUp = await readStepUpState(tx, actor.sessionId);

      let company: MeResponse['company'] = null;
      let membership: MeResponse['membership'] = null;
      let platformRole: MeResponse['platformRole'] = null;
      let choices: CompanyChoiceResponse[] = [];

      if (actor.surface === 'platform') {
        const [pm] = await tx
          .select({ code: roles.code, name: roles.name })
          .from(platformMemberships)
          .innerJoin(roles, eq(roles.id, platformMemberships.roleId))
          .where(and(eq(platformMemberships.userId, user.id), eq(platformMemberships.status, 'active')))
          .limit(1);
        platformRole = pm ? { code: pm.code ?? '', name: pm.name } : null;
      } else if (actor.companyId && actor.membershipId) {
        const [c] = await tx.select().from(companies).where(eq(companies.id, actor.companyId)).limit(1);
        if (c) {
          // Restricted-mode banner: "Your subscription ended on {date}" (company-admin-1 §0.6).
          let subscriptionEndedOn: string | null = null;
          if (c.status === 'expired') {
            const [latest] = await tx
              .select({ endsOn: companySubscriptions.endsOn })
              .from(companySubscriptions)
              .where(and(eq(companySubscriptions.companyId, c.id), inArray(companySubscriptions.status, ['active', 'expired', 'superseded'])))
              .orderBy(desc(companySubscriptions.endsOn))
              .limit(1);
            subscriptionEndedOn = latest?.endsOn ?? null;
          }
          company = {
            id: c.id,
            code: c.code,
            tradingName: c.tradingName,
            legalName: c.legalName,
            status: c.status,
            timezone: c.timezone,
            restricted: RESTRICTED_COMPANY_STATUSES.has(c.status),
            subscriptionEndedOn,
          };
        }
        const [m] = await tx.select().from(memberships).where(eq(memberships.id, actor.membershipId)).limit(1);
        const roleRows = await tx
          .select({ id: roles.id, code: roles.code, name: roles.name })
          .from(membershipRoles)
          .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
          .where(and(eq(membershipRoles.membershipId, actor.membershipId), isNull(roles.archivedAt)))
          .orderBy(asc(roles.name));
        membership = m ? { id: m.id, jobTitle: m.jobTitle ?? null, roles: roleRows.map((r) => ({ id: r.id, code: r.code ?? null, name: r.name })) } : null;
        const eligible = await this.eligibleMemberships(tx, user.id, actor.surface === 'field' ? 'field' : 'company');
        choices = eligible.map((e) => ({ companyId: e.companyId, code: e.code, tradingName: e.tradingName, status: e.status }));
      }

      // BRD p2-52: terms the session must accept before the shells allow anything else.
      const outstanding = await outstandingTerms(tx, user.id, actor.surface);
      const blocking = blockingTerms(outstanding, actor.surface, session?.createdAt ?? new Date());

      const permissions = [...actor.permissions.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, scope]) => ({ code, scope }));

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          initials: initialsOf(user.firstName, user.lastName),
          mobile: user.mobile,
          mfaEnabled: !!factor,
        },
        surface: actor.surface,
        company,
        membership,
        platformRole,
        permissions,
        companies: choices,
        session: {
          id: actor.sessionId,
          expiresAt: (session?.expiresAt ?? new Date()).toISOString(),
          stepUpUntil: stepUp.stepUpUntil ? stepUp.stepUpUntil.toISOString() : null,
          idleMinutes: settings.sessionIdleMinutes,
          webMfaEnabled: config().WEB_MFA_ENABLED,
        },
        terms: { required: blocking.length > 0, pending: blocking.map((d) => ({ id: d.id, kind: d.kind, title: d.title, versionNo: d.versionNo })) },
        environment: environmentName(),
        timezone: company?.timezone ?? (await this.platformTimezone(tx)),
      } as MeResponse;
    });
  }

  /** Platform time zone setting (platform.timezone, seeded Australia/Melbourne) for platform sessions (super-admin-1 §0.4). */
  private async platformTimezone(tx: Tx): Promise<string> {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.timezone')).limit(1);
    return typeof row?.value === 'string' && row.value.startsWith('Australia/') ? row.value : 'Australia/Melbourne';
  }
}

export function environmentName(): 'development' | 'staging' | 'production' {
  const env = config().APP_ENV;
  return env === 'production' ? 'production' : env === 'staging' ? 'staging' : 'development';
}
