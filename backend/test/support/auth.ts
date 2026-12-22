/**
 * Auth helpers for e2e suites (docs/contracts/auth.md). Identities are inserted directly in system scope
 * (fast, no invitation round trip); sign-in goes through the real HTTP API so tests exercise the same
 * sessions, cookies, guards and RLS scopes as the portals and the field app.
 *
 *   const t = await createTestApp();
 *   const { company, admin } = await createCompanyWithAdmin(t);
 *   const s = await signIn(t, admin, 'company');
 *   await t.http.get(`${API}/jobs`).set(authHeader(s)).expect(200);
 *
 *   const coordinator = await createMember(t, company.id, ['operations_coordinator']);
 *   const custom = await createMember(t, company.id, [{ permissions: ['jobs.read'], scope: 'assigned' }]);
 *   const installer = await createFieldUser(t, company.id);
 *   const field = await signIn(t, installer, 'field');          // field.refreshToken in the body
 *   const owner = await createPlatformAdmin(t);
 *   const platform = await signIn(t, owner, 'platform');        // platform.cookie = solara_rt_platform=...
 *   await stepUp(t, platform);                                   // for @RequireStepUp() routes
 *
 * Every helper request uses its own X-Forwarded-For address so suites never trip the per-IP sign-in limits.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { SEALED_VARIABLES_KEY, unsealVariables } from '../../src/core/notifications/message-secrets';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { encryptSecret, hashPassword } from '../../src/common/utils/crypto';
import { generateTotpSecret, totpAt } from '../../src/common/utils/totp';
import { rowsOf } from '../../src/database/rows';
import {
  companies,
  membershipRoles,
  memberships,
  mfaEnrolments,
  platformMemberships,
  rolePermissions,
  roles,
  users,
  type CompanyStatus,
  type MembershipStatus,
} from '../../src/database/schema';
import { InvitationsService, type IssueInvitationInput } from '../../src/modules/auth/invitations.service';
import { API, TestApp } from './test-app';

export type Surface = 'platform' | 'company' | 'field';

export interface TestDevice {
  installationId: string;
  platform: 'ios' | 'android';
  model?: string;
  osVersion?: string;
  appVersion?: string;
}

export interface TestUser {
  userId: string;
  email: string | null;
  mobile: string | null;
  firstName: string;
  lastName: string;
  /** Plain password (null for invited identities). */
  password: string | null;
  /** Base32 TOTP secret when MFA is enrolled. */
  totpSecret: string | null;
  /** Company membership created with the user (createMember / createFieldUser / createCompanyWithAdmin). */
  companyId?: string;
  membershipId?: string;
  /** Field installation used by signIn(t, user, 'field'). */
  device?: TestDevice;
}

export interface TestCompany {
  id: string;
  code: string;
  tradingName: string;
  status: CompanyStatus;
}

export interface SignedIn {
  surface: Surface;
  user: TestUser;
  accessToken: string;
  /** Web: "solara_rt_<surface>=<token>" for Cookie headers on /auth/refresh and /auth/logout. */
  cookie?: string;
  /** Field: refresh token returned in the body. */
  refreshToken?: string;
  sessionId: string;
  /** The `me` document returned with the session. */
  me: Record<string, any>;
}

/** A role to grant: a system role code (e.g. 'company_admin', 'installer') or an ad-hoc custom role. */
export type RoleSpec =
  | string
  | {
      name?: string;
      /** Permission codes, or [code, scope] pairs. */
      permissions: Array<string | [string, 'company' | 'assigned']>;
      /** Default scope for codes given without one. */
      scope?: 'company' | 'assigned';
      webAccess?: boolean;
      appAccess?: boolean;
    };

export interface UserOptions {
  email?: string | null;
  mobile?: string | null;
  firstName?: string;
  lastName?: string;
  password?: string;
  /** Enrol an active TOTP factor (default: true for web users, false for field-only users). */
  mfa?: boolean;
}

export interface MemberOptions extends UserOptions {
  webAccess?: boolean;
  appAccess?: boolean;
  status?: MembershipStatus;
  jobTitle?: string;
  /** Add the membership to an existing identity instead of creating a new one (multi-company users). */
  user?: TestUser;
  device?: Partial<TestDevice>;
}

let counter = 0;
function unique(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${randomBytes(3).toString('hex')}`;
}

let ipCounter = 0;
/** A fresh client address per request (X-Forwarded-For; the app trusts one proxy hop). */
export function uniqueIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

/** A strong password that passes the policy (length, not breached, no email name). */
export function strongPassword(): string {
  return `Harbour-${randomBytes(6).toString('hex')}-Lantern`;
}

/** Current TOTP code for a secret (optionally at another time). */
export function totpCode(secret: string, atMs = Date.now()): string {
  return totpAt(secret, atMs);
}

/**
 * A usable TOTP code for a test user. Clears the factor's replay marker first, so repeated sign-ins and
 * step-ups within one 30-second window work in tests.
 */
export async function otpFor(t: TestApp, user: TestUser): Promise<string> {
  if (!user.totpSecret) throw new Error(`Test user ${user.email ?? user.mobile} has no TOTP factor`);
  await t.db.systemTx((tx) => tx.update(mfaEnrolments).set({ lastUsedStep: null }).where(and(eq(mfaEnrolments.userId, user.userId), eq(mfaEnrolments.status, 'active'))));
  return totpCode(user.totpSecret);
}

export function authHeader(session: SignedIn | string): { Authorization: string } {
  return { Authorization: `Bearer ${typeof session === 'string' ? session : session.accessToken}` };
}

/** Inserts an active identity (or an invited one without a password when status is 'invited'). */
export async function createUser(t: TestApp, options: UserOptions & { status?: 'active' | 'invited' | 'disabled' } = {}): Promise<TestUser> {
  const id = unique();
  const status = options.status ?? 'active';
  const email = options.email === undefined ? `user-${id}@example.com.au` : options.email;
  const mobile = options.mobile ?? null;
  const password = status === 'invited' ? null : (options.password ?? strongPassword());
  const firstName = options.firstName ?? 'Test';
  const lastName = options.lastName ?? `User ${id.slice(-4)}`;
  const userId = randomUUID();
  const now = new Date();
  await t.db.systemTx(async (tx) => {
    await tx.insert(users).values({
      id: userId,
      email: email ? email.toLowerCase() : null,
      mobile,
      firstName,
      lastName,
      passwordHash: password ? await hashPassword(password) : null,
      passwordChangedAt: password ? now : null,
      status,
      activatedAt: status === 'invited' ? null : now,
      emailVerifiedAt: status === 'invited' || !email ? null : now,
      disabledAt: status === 'disabled' ? now : null,
      disabledReason: status === 'disabled' ? 'Test fixture' : null,
    });
  });
  const user: TestUser = { userId, email: email ? email.toLowerCase() : null, mobile, firstName, lastName, password, totpSecret: null };
  if (options.mfa && status !== 'invited') await enrolTotp(t, user);
  return user;
}

/** Gives a user an active TOTP factor (the secret is kept on the TestUser). */
export async function enrolTotp(t: TestApp, user: TestUser): Promise<string> {
  const secret = generateTotpSecret();
  await t.db.systemTx(async (tx) => {
    await tx
      .update(mfaEnrolments)
      .set({ status: 'retired', retiredAt: new Date(), retiredReason: 'replaced' })
      .where(and(eq(mfaEnrolments.userId, user.userId), eq(mfaEnrolments.status, 'active')));
    await tx.insert(mfaEnrolments).values({
      id: randomUUID(),
      userId: user.userId,
      method: 'totp',
      status: 'active',
      secretEnc: encryptSecret(secret),
      label: 'Authenticator app',
      verifiedAt: new Date(),
    });
  });
  user.totpSecret = secret;
  return secret;
}

async function roleIdByCode(t: TestApp, scope: 'company' | 'platform', code: string): Promise<string> {
  const [role] = await t.db.systemTx((tx) =>
    tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.scope, scope), eq(roles.kind, 'system'), eq(roles.code, code), isNull(roles.companyId)))
      .limit(1),
  );
  if (!role) throw new Error(`System ${scope} role "${code}" is not seeded`);
  return role.id;
}

/** A platform administrator (Super Admin user) with an active platform membership and TOTP. */
export async function createPlatformAdmin(t: TestApp, options: UserOptions & { role?: string } = {}): Promise<TestUser> {
  const user = await createUser(t, { ...options, mfa: options.mfa ?? true });
  const roleId = await roleIdByCode(t, 'platform', options.role ?? 'platform_owner');
  await t.db.systemTx((tx) =>
    tx.insert(platformMemberships).values({ id: randomUUID(), userId: user.userId, roleId, status: 'active', title: 'Administrator', activatedAt: new Date() }),
  );
  return user;
}

/** An installer company (tenant). */
export async function createCompany(t: TestApp, options: { status?: CompanyStatus; tradingName?: string; timezone?: string } = {}): Promise<TestCompany> {
  const id = randomUUID();
  const suffix = unique();
  const status = options.status ?? 'active';
  const code = `AU-${suffix.slice(-6).toUpperCase()}`;
  const tradingName = options.tradingName ?? `Test Solar ${suffix}`;
  const now = new Date();
  await t.db.systemTx((tx) =>
    tx.insert(companies).values({
      id,
      code,
      legalName: `${tradingName} Pty Ltd`,
      tradingName,
      status,
      timezone: options.timezone ?? 'Australia/Melbourne',
      state: 'VIC',
      activatedAt: status === 'invited' ? null : now,
      suspendedAt: status === 'suspended' ? now : null,
      suspendedReason: status === 'suspended' ? 'payment_overdue' : null,
      archivedAt: status === 'archived' ? now : null,
    }),
  );
  return { id, code, tradingName, status };
}

/** A company and its primary Company Admin (web + app access, TOTP enrolled). */
export async function createCompanyWithAdmin(
  t: TestApp,
  options: { status?: CompanyStatus; tradingName?: string; admin?: MemberOptions } = {},
): Promise<{ company: TestCompany; admin: TestUser }> {
  const company = await createCompany(t, { status: options.status, tradingName: options.tradingName });
  const admin = await createMember(t, company.id, ['company_admin'], { webAccess: true, appAccess: true, ...options.admin });
  await t.db.systemTx((tx) => tx.update(companies).set({ primaryAdminUserId: admin.userId }).where(eq(companies.id, company.id)));
  return { company, admin };
}

async function resolveRoles(t: TestApp, companyId: string, specs: RoleSpec[]): Promise<Array<{ id: string; webAccess: boolean; appAccess: boolean }>> {
  const out: Array<{ id: string; webAccess: boolean; appAccess: boolean }> = [];
  for (const spec of specs) {
    if (typeof spec === 'string') {
      const [role] = await t.db.systemTx((tx) =>
        tx
          .select({ id: roles.id, webAccess: roles.webAccess, appAccess: roles.appAccess })
          .from(roles)
          .where(and(eq(roles.scope, 'company'), eq(roles.kind, 'system'), eq(roles.code, spec), isNull(roles.companyId)))
          .limit(1),
      );
      if (!role) throw new Error(`System company role "${spec}" is not seeded`);
      out.push(role);
      continue;
    }
    const id = randomUUID();
    const webAccess = spec.webAccess ?? true;
    const appAccess = spec.appAccess ?? false;
    await t.db.systemTx(async (tx) => {
      await tx.insert(roles).values({ id, companyId, scope: 'company', kind: 'custom', name: spec.name ?? `Custom role ${unique()}`, webAccess, appAccess });
      if (spec.permissions.length) {
        await tx.insert(rolePermissions).values(
          spec.permissions.map((p) => {
            const [permission, scope] = Array.isArray(p) ? p : [p, spec.scope ?? 'company'];
            return { roleId: id, permission, scope, webAccess: true, appAccess: true };
          }),
        );
      }
    });
    out.push({ id, webAccess, appAccess });
  }
  return out;
}

/**
 * A company member holding the given roles. Login access defaults to the roles' access; web users get
 * TOTP (MFA is required on the web portals), field-only users do not.
 */
export async function createMember(t: TestApp, companyId: string, roleSpecs: RoleSpec[] = ['operations_coordinator'], options: MemberOptions = {}): Promise<TestUser> {
  const resolved = await resolveRoles(t, companyId, roleSpecs);
  const webAccess = options.webAccess ?? (resolved.some((r) => r.webAccess) || !resolved.length);
  const appAccess = options.appAccess ?? resolved.some((r) => r.appAccess);
  const status = options.status ?? 'active';
  const user =
    options.user ??
    (await createUser(t, {
      ...options,
      status: status === 'invited' ? 'invited' : 'active',
      mfa: options.mfa ?? (webAccess && status !== 'invited'),
    }));
  const membershipId = randomUUID();
  const now = new Date();
  await t.db.systemTx(async (tx) => {
    await tx.insert(memberships).values({
      id: membershipId,
      companyId,
      userId: user.userId,
      status,
      webAccess,
      appAccess: appAccess || !webAccess,
      jobTitle: options.jobTitle ?? null,
      invitedAt: now,
      activatedAt: status === 'invited' ? null : now,
      suspendedAt: status === 'suspended' ? now : null,
      suspensionSource: status === 'suspended' ? 'company' : null,
      suspendedReason: status === 'suspended' ? 'Test fixture' : null,
      removedAt: status === 'removed' ? now : null,
    });
    if (resolved.length) await tx.insert(membershipRoles).values(resolved.map((r) => ({ companyId, membershipId, roleId: r.id })));
  });
  const member: TestUser = { ...user, companyId, membershipId };
  if (appAccess || !webAccess) member.device = defaultDevice(options.device);
  return member;
}

function defaultDevice(partial?: Partial<TestDevice>): TestDevice {
  return { installationId: `inst-${unique()}`, platform: 'android', model: 'Pixel 8', osVersion: '15', appVersion: '1.0.0', ...partial };
}

/** A field-only member (app access, no web access, no MFA) with a device for signIn(t, user, 'field'). */
export async function createFieldUser(
  t: TestApp,
  companyId: string,
  options: MemberOptions & { roles?: RoleSpec[] } = {},
): Promise<TestUser & { device: TestDevice }> {
  const member = await createMember(t, companyId, options.roles ?? ['installer'], { webAccess: false, appAccess: true, mfa: false, ...options });
  member.device = defaultDevice(options.device);
  return member as TestUser & { device: TestDevice };
}

function refreshCookieFrom(setCookie: string | string[] | undefined, surface: Surface): string | undefined {
  const name = surface === 'platform' ? 'solara_rt_platform' : 'solara_rt_company';
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const match = list.find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`));
  return match?.split(';')[0];
}

/**
 * Signs a test user in through POST /auth/login (with a TOTP code when enrolled), selecting the
 * company when the user has several. Throws with the response body when sign-in fails.
 */
export async function signIn(
  t: TestApp,
  user: TestUser,
  surface: Surface,
  options: { companyId?: string; rememberMe?: boolean; device?: TestDevice } = {},
): Promise<SignedIn> {
  if (!user.password) throw new Error('signIn() needs a user with a password');
  const body: Record<string, unknown> = {
    login: user.email ?? user.mobile,
    password: user.password,
    surface,
  };
  if (surface === 'platform') body.clientApp = 'super-admin';
  if (surface === 'company') body.clientApp = 'company-admin';
  if (surface === 'field') {
    body.device = options.device ?? user.device ?? defaultDevice();
    if (options.rememberMe !== undefined) body.rememberMe = options.rememberMe;
  }
  if (options.companyId) body.companyId = options.companyId;
  if (user.totpSecret) body.otp = await otpFor(t, user);

  let res = await t.http.post(`${API}/auth/login`).set('X-Forwarded-For', uniqueIp()).send(body);
  if (res.status === 200 && res.body.status === 'select_company') {
    const companyId = options.companyId ?? user.companyId ?? res.body.companies[0].companyId;
    res = await t.http
      .post(`${API}/auth/select-company`)
      .set('X-Forwarded-For', uniqueIp())
      .send({ selectionToken: res.body.selectionToken, companyId });
  }
  if (res.status !== 200 || res.body.status !== 'authenticated') {
    throw new Error(`signIn(${surface}) failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    surface,
    user,
    accessToken: res.body.accessToken,
    cookie: surface === 'field' ? undefined : refreshCookieFrom(res.headers['set-cookie'], surface),
    refreshToken: res.body.refreshToken,
    sessionId: res.body.me.session.id,
    me: res.body.me,
  };
}

/** Confirms a step-up for the session (POST /auth/step-up) so @RequireStepUp() routes pass. */
export async function stepUp(t: TestApp, session: SignedIn): Promise<string> {
  const otp = await otpFor(t, session.user);
  const res = await t.http.post(`${API}/auth/step-up`).set(authHeader(session)).send({ otp });
  if (res.status !== 200) throw new Error(`stepUp failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.stepUpUntil;
}

export interface QueuedMessage {
  id: string;
  channel: 'email' | 'sms' | 'push';
  templateKey: string;
  to: { userId?: string; email?: string; mobile?: string; name?: string };
  variables: Record<string, string | number | null>;
  relatedEntityId: string | null;
  createdAt: Date;
}

/** Messages queued on the outbox (topic message.send), newest first; filter by template and recipient. */
export async function queuedMessages(t: TestApp, filter: { templateKey?: string; userId?: string; email?: string } = {}): Promise<QueuedMessage[]> {
  const rows = await t.db.systemTx(async (tx) =>
    rowsOf<{ id: string; payload: Record<string, any>; created_at: string | Date }>(
      await tx.execute(sql`select id, payload, created_at from outbox_events where topic = 'message.send' order by created_at desc, id desc`),
    ),
  );
  return rows
    .map((r) => ({
      id: r.id,
      channel: r.payload.channel,
      templateKey: r.payload.templateKey,
      to: r.payload.to ?? {},
      // Codes and token links are sealed at rest (core/notifications/message-secrets); tests read them decrypted.
      variables: unsealVariables(r.payload.variables, r.payload[SEALED_VARIABLES_KEY]) as Record<string, string | number | null>,
      relatedEntityId: r.payload.relatedEntityId ?? null,
      createdAt: new Date(r.created_at),
    }))
    .filter(
      (m) =>
        (!filter.templateKey || m.templateKey === filter.templateKey) &&
        (!filter.userId || m.to.userId === filter.userId) &&
        (!filter.email || m.to.email === filter.email),
    );
}

export interface IssuedTestInvitation {
  id: string;
  token: string;
  code: string;
  expiresAt: Date;
}

/** Extracts the link token from an invitation, reset or verification URL. */
export function tokenFromUrl(url: string): string {
  const query = /[?&]token=([^&]+)/.exec(url);
  if (query) return decodeURIComponent(query[1]);
  const path = /\/invitations\/([^/?#]+)/.exec(url);
  if (path) return decodeURIComponent(path[1]);
  throw new Error(`No token in ${url}`);
}

/** Issues an invitation through InvitationsService (system scope) and returns its link token and code. */
export async function issueInvitation(t: TestApp, input: IssueInvitationInput): Promise<IssuedTestInvitation> {
  const service = t.app.get(InvitationsService);
  const issued = await t.db.systemTx((tx) => service.issue(input, tx));
  const [message] = (await queuedMessages(t, { templateKey: 'auth.invitation' })).filter((m) => m.relatedEntityId === issued.id);
  if (!message) throw new Error('No invitation message was queued');
  const url = String(message.variables.webUrl ?? message.variables.appUrl);
  return { id: issued.id, token: tokenFromUrl(url), code: String(message.variables.code), expiresAt: issued.expiresAt };
}

/**
 * An invited company member (identity without a password + invited membership) with an issued
 * invitation, ready for POST /auth/invitations/accept.
 */
export async function createInvitedMember(
  t: TestApp,
  companyId: string,
  roleSpecs: RoleSpec[] = ['operations_coordinator'],
  options: MemberOptions & { primaryAdmin?: boolean } = {},
): Promise<{ user: TestUser; invitation: IssuedTestInvitation }> {
  const user = await createMember(t, companyId, roleSpecs, { ...options, status: 'invited', mfa: false });
  const invitation = await issueInvitation(t, { kind: 'company', userId: user.userId, membershipId: user.membershipId!, primaryAdmin: options.primaryAdmin });
  return { user, invitation };
}

/** An invited platform administrator with an issued invitation. */
export async function createInvitedPlatformAdmin(
  t: TestApp,
  options: UserOptions & { role?: string } = {},
): Promise<{ user: TestUser; invitation: IssuedTestInvitation }> {
  const user = await createUser(t, { ...options, status: 'invited' });
  const roleId = await roleIdByCode(t, 'platform', options.role ?? 'platform_admin');
  await t.db.systemTx((tx) => tx.insert(platformMemberships).values({ id: randomUUID(), userId: user.userId, roleId, status: 'invited', invitedAt: new Date() }));
  const invitation = await issueInvitation(t, { kind: 'platform', userId: user.userId });
  return { user, invitation };
}

/** Sets a platform setting (e.g. 'security.signInAttemptsPerMinute') for the rest of the suite. */
export async function setPlatformSetting(t: TestApp, key: string, value: unknown): Promise<void> {
  await t.db.systemTx((tx) => tx.execute(sql`update platform_settings set value = ${JSON.stringify(value)}::jsonb where key = ${key}`));
}

/** Audit actions recorded for an entity or actor, oldest first. */
export async function auditActions(t: TestApp, filter: { actorUserId?: string; entityId?: string; action?: string } = {}): Promise<Array<{ action: string; companyId: string | null; actorUserId: string | null; entityId: string | null }>> {
  const rows = await t.db.systemTx(async (tx) =>
    rowsOf<{ action: string; company_id: string | null; actor_user_id: string | null; entity_id: string | null }>(
      await tx.execute(sql`select action, company_id, actor_user_id, entity_id from audit_logs order by created_at asc`),
    ),
  );
  return rows
    .map((r) => ({ action: r.action, companyId: r.company_id, actorUserId: r.actor_user_id, entityId: r.entity_id }))
    .filter(
      (r) =>
        (!filter.actorUserId || r.actorUserId === filter.actorUserId) &&
        (!filter.entityId || r.entityId === filter.entityId) &&
        (!filter.action || r.action === filter.action),
    );
}
