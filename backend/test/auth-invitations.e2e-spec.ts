/**
 * Invitations (docs/contracts/auth.md "Invitations"): public look-up, MFA set-up, acceptance in link and
 * manual mode, code attempts and lock, expiry, resend/revoke semantics through InvitationsService,
 * existing-account acceptance, primary-admin hand-over and the password policy.
 */
import { and, eq, sql } from 'drizzle-orm';
import { authTokens, companies, devices, memberships, platformMemberships, users } from '../src/database/schema';
import { InvitationsService } from '../src/modules/auth/invitations.service';
import { OutboxPurgeJob } from '../src/core/outbox/outbox-purge.job';
import { rowsOf } from '../src/database/rows';
import {
  auditActions,
  authHeader,
  createCompany,
  createCompanyWithAdmin,
  createInvitedMember,
  createInvitedPlatformAdmin,
  createMember,
  issueInvitation,
  otpFor,
  queuedMessages,
  setPlatformSetting,
  signIn,
  strongPassword,
  totpCode,
  uniqueIp,
} from './support/auth';
import { API, createTestApp, TestApp } from './support/test-app';

describe('Auth: invitations (e2e)', () => {
  let t: TestApp;
  const post = (path: string, ip = uniqueIp()) => t.http.post(`${API}${path}`).set('X-Forwarded-For', ip);
  const get = (path: string, ip = uniqueIp()) => t.http.get(`${API}${path}`).set('X-Forwarded-For', ip);
  const service = () => t.app.get(InvitationsService);
  const device = () => ({ installationId: `inst-${Math.random().toString(36).slice(2)}`, platform: 'android', model: 'Pixel 8', osVersion: '15', appVersion: '1.0.0' });

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  /** A web-access invitee: starts the authenticator set-up and returns the code to send with accept. */
  async function startMfa(token: string): Promise<{ enrolmentId: string; code: string }> {
    const res = await post(`/auth/invitations/${encodeURIComponent(token)}/mfa`);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ enrolmentId: expect.any(String), secret: expect.any(String), otpauthUri: expect.stringMatching(/^otpauth:\/\/totp\//) });
    return { enrolmentId: res.body.enrolmentId, code: totpCode(res.body.secret) };
  }

  // ------------------------------------------------------------------ GET /auth/invitations/:token
  describe('GET /auth/invitations/:token', () => {
    it('summarises the invitation without revealing the email or mobile', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      const invitee = await createMember(t, company.id, ['operations_coordinator'], { status: 'invited', mfa: false, mobile: '+61412000111' });
      await t.db.systemTx((tx) => tx.update(memberships).set({ invitedBy: admin.userId }).where(eq(memberships.id, invitee.membershipId!)));
      const invitation = await issueInvitation(t, { kind: 'company', userId: invitee.userId, membershipId: invitee.membershipId! });

      const res = await get(`/auth/invitations/${invitation.token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        kind: 'company',
        firstName: invitee.firstName,
        lastName: invitee.lastName,
        companyName: company.tradingName,
        roleNames: ['Operations coordinator'],
        invitedByName: `${admin.firstName} ${admin.lastName}`,
        expiresAt: invitation.expiresAt.toISOString(),
        loginAccess: expect.stringMatching(/^(web|web_and_mobile)$/),
        codeChannel: 'email',
        requiresMfa: true,
        webMfaEnabled: true,
        existingAccount: false,
      });
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain(invitee.email!);
      expect(raw).not.toContain('412000111');
    });

    it('queues the invitation email with the code and the portal link, hashing both at rest', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id);
      const [message] = await queuedMessages(t, { templateKey: 'auth.invitation', userId: user.userId });
      expect(message.channel).toBe('email');
      expect(String(message.variables.webUrl)).toContain(`/invitations/${encodeURIComponent(invitation.token)}`);
      expect(message.variables.code).toMatch(/^\d{6}$/);
      expect(message.variables.companyName).toBe(company.tradingName);

      const [row] = await t.db.systemTx((tx) => tx.select().from(authTokens).where(eq(authTokens.id, invitation.id)));
      expect(row.tokenHash).not.toContain(invitation.token);
      expect(row.codeHash).not.toBe(invitation.code);
      expect(JSON.stringify(row)).not.toContain(invitation.token);
      // 72 hours (security.invitationTtlHours).
      expect(Math.round((invitation.expiresAt.getTime() - row.createdAt.getTime()) / 3_600_000)).toBe(72);
    });

    it('answers 404 for an unknown token', async () => {
      const res = await get('/auth/invitations/not-a-real-token');
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('INVITATION_NOT_FOUND');
    });

    it('answers 410 INVITATION_EXPIRED after the expiry', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id);
      await t.db.systemTx((tx) => tx.update(authTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(authTokens.id, invitation.id)));
      const res = await get(`/auth/invitations/${invitation.token}`);
      expect(res.status).toBe(410);
      expect(res.body.code).toBe('INVITATION_EXPIRED');
      const accept = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'company' });
      expect(accept.status).toBe(410);
      expect(accept.body.code).toBe('INVITATION_EXPIRED');
    });

    it('refuses invitations to an archived company', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id);
      await t.db.systemTx((tx) => tx.update(companies).set({ status: 'archived', archivedAt: new Date() }).where(eq(companies.id, company.id)));
      const res = await get(`/auth/invitations/${invitation.token}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('COMPANY_ARCHIVED');
    });

    it('limits look-ups per IP address (security.invitationAttemptsPerHour)', async () => {
      const ip = uniqueIp();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await get(`/auth/invitations/missing-${i}`, ip)).status);
      expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
      expect(statuses[10]).toBe(429);
      // Another address is unaffected.
      expect((await get('/auth/invitations/missing-x')).status).toBe(404);
    });
  });

  // ------------------------------------------------------------------ web activation
  describe('POST /auth/invitations/accept (web)', () => {
    it('activates a company member with a password and an authenticator, signs in and notifies the inviter', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      const invitee = await createMember(t, company.id, ['operations_coordinator'], { status: 'invited', mfa: false });
      await t.db.systemTx((tx) => tx.update(memberships).set({ invitedBy: admin.userId }).where(eq(memberships.id, invitee.membershipId!)));
      const invitation = await issueInvitation(t, { kind: 'company', userId: invitee.userId, membershipId: invitee.membershipId! });

      // Without the factor the API asks for the set-up first.
      const password = strongPassword();
      const missing = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password, surface: 'company', clientApp: 'company-admin' });
      expect(missing.status).toBe(409);
      expect(missing.body.code).toBe('MFA_ENROLMENT_REQUIRED');

      const mfa = await startMfa(invitation.token);
      const res = await post('/auth/invitations/accept').send({
        token: invitation.token,
        code: invitation.code,
        password,
        firstName: 'Priya',
        surface: 'company',
        clientApp: 'company-admin',
        mfa,
      });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.refreshToken).toBeUndefined();
      expect(res.body.recoveryCodes).toHaveLength(10);
      expect(res.body.me.company.id).toBe(company.id);
      expect(res.body.me.user.firstName).toBe('Priya');
      const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      expect(setCookie.find((c) => c.startsWith('solara_rt_company=') && /HttpOnly/i.test(c))).toBeDefined();

      const [user] = await t.db.systemTx((tx) => tx.select().from(users).where(eq(users.id, invitee.userId)));
      expect(user.status).toBe('active');
      expect(user.passwordHash).toBeTruthy();
      expect(user.emailVerifiedAt).not.toBeNull();
      const [membership] = await t.db.systemTx((tx) => tx.select().from(memberships).where(eq(memberships.id, invitee.membershipId!)));
      expect(membership.status).toBe('active');

      const actions = (await auditActions(t, { actorUserId: invitee.userId })).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['auth.invitation_accepted', 'auth.mfa_enrolled', 'auth.signed_in']));

      const inbox = await t.db.systemTx(async (tx) =>
        rowsOf<{ type: string }>(await tx.execute(sql`select type from notifications where user_id = ${admin.userId}`)),
      );
      expect(inbox.map((n) => n.type)).toContain('auth.invitation_accepted');
      const emails = await queuedMessages(t, { templateKey: 'auth.invitation_accepted', userId: admin.userId });
      expect(emails[0]?.variables.companyName).toBe(company.tradingName);

      // Single use: the link now reports the account as active.
      const again = await get(`/auth/invitations/${invitation.token}`);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('ALREADY_ACTIVE');
      const reuse = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password, surface: 'company' });
      expect(reuse.status).toBe(409);
      expect(reuse.body.code).toBe('ALREADY_ACTIVE');

      // The new account signs in with its password; the enrolled authenticator is asked for next.
      const login = await post('/auth/login').send({ login: invitee.email, password, surface: 'company', clientApp: 'company-admin' });
      expect(login.status).toBe(200);
      expect(login.body.status).toBe('mfa_required');
    });

    it('counts wrong codes, reports the attempts left and locks the invitation after the fifth', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id);
      const wrong = invitation.code === '000000' ? '111111' : '000000';
      const password = strongPassword();
      for (let left = 4; left >= 1; left -= 1) {
        const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: wrong, password, surface: 'company' });
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('INVALID_CODE');
        expect(res.body.details.attemptsLeft).toBe(left);
      }
      const fifth = await post('/auth/invitations/accept').send({ token: invitation.token, code: wrong, password, surface: 'company' });
      expect(fifth.status).toBe(423);
      expect(fifth.body.code).toBe('INVITATION_LOCKED');

      // Locked: even the right code is refused, and the look-up says so.
      const right = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password, surface: 'company' });
      expect(right.status).toBe(423);
      expect((await get(`/auth/invitations/${invitation.token}`)).body.code).toBe('INVITATION_LOCKED');
      const state = await t.db.systemTx((tx) => service().state({ kind: 'company', membershipId: user.membershipId! }, tx));
      expect(state?.status).toBe('locked');
    });

    it('enforces the password policy with field errors', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id, ['operations_coordinator'], { email: 'marlo.brightwater@example.com.au' });
      const cases: Array<[string, string]> = [
        ['Short-pass1', 'Use at least 12 characters.'],
        ['marlo.brightwater-Rooftop', "Don't include your email name in your password."],
        ['password1234', 'This password has appeared in a data breach. Choose another.'],
      ];
      for (const [password, message] of cases) {
        const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password, surface: 'company' });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('PASSWORD_POLICY');
        expect(res.body.fieldErrors.password).toContain(message);
      }
      // Policy failures are not code attempts.
      const [row] = await t.db.systemTx((tx) => tx.select().from(authTokens).where(eq(authTokens.id, invitation.id)));
      expect(row.attempts).toBe(0);
    });

    it('refuses the web portal for an app-only membership and the field app for a web-only one', async () => {
      const company = await createCompany(t);
      const appOnly = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true });
      const web = await post('/auth/invitations/accept').send({ token: appOnly.invitation.token, code: appOnly.invitation.code, password: strongPassword(), surface: 'company' });
      expect(web.status).toBe(403);
      expect(web.body.code).toBe('NO_WEB_ACCESS');

      const webOnly = await createInvitedMember(t, company.id, ['operations_coordinator'], { webAccess: true, appAccess: false });
      const field = await post('/auth/invitations/accept').send({
        token: webOnly.invitation.token,
        code: webOnly.invitation.code,
        password: strongPassword(),
        surface: 'field',
        device: device(),
      });
      expect(field.status).toBe(403);
      expect(field.body.code).toBe('NO_APP_ACCESS');

      const platform = await post('/auth/invitations/accept').send({ token: webOnly.invitation.token, code: webOnly.invitation.code, password: strongPassword(), surface: 'platform' });
      expect(platform.status).toBe(403);
      expect(platform.body.code).toBe('WORKSPACE_DENIED');
    });

    it('rejects malformed bodies', async () => {
      const missingCode = await post('/auth/invitations/accept').send({ token: 'x', password: strongPassword(), surface: 'company' });
      expect(missingCode.status).toBe(400);
      const unknownField = await post('/auth/invitations/accept').send({ token: 'x', code: '123456', surface: 'company', role: 'company_admin' });
      expect(unknownField.status).toBe(400);
      const neither = await post('/auth/invitations/accept').send({ code: '123456', password: strongPassword(), surface: 'company' });
      expect(neither.status).toBe(400);
      expect(neither.body.fieldErrors.token).toBeDefined();
    });
  });

  // ------------------------------------------------------------------ existing accounts
  describe('existing accounts (mode: accept)', () => {
    it('accepts an invitation to a second company with the current password and authenticator code', async () => {
      const first = await createCompanyWithAdmin(t);
      const second = await createCompany(t);
      const existing = first.admin;
      const invited = await createMember(t, second.id, ['operations_coordinator'], { user: existing, status: 'invited' });
      const invitation = await issueInvitation(t, { kind: 'company', userId: existing.userId, membershipId: invited.membershipId! });

      const summary = await get(`/auth/invitations/${invitation.token}`);
      expect(summary.status).toBe(200);
      expect(summary.body.existingAccount).toBe(true);
      expect(summary.body.requiresMfa).toBe(false);

      const activate = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'company' });
      expect(activate.status).toBe(409);
      expect(activate.body.code).toBe('ACCOUNT_EXISTS');

      const wrongPassword = await post('/auth/invitations/accept').send({
        token: invitation.token,
        code: invitation.code,
        mode: 'accept',
        password: strongPassword(),
        mfa: { code: await otpFor(t, existing) },
        surface: 'company',
      });
      expect(wrongPassword.status).toBe(401);
      expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');

      const res = await post('/auth/invitations/accept').send({
        token: invitation.token,
        code: invitation.code,
        mode: 'accept',
        password: existing.password,
        mfa: { code: await otpFor(t, existing) },
        surface: 'company',
        clientApp: 'company-admin',
      });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.me.company.id).toBe(second.id);
      expect(res.body.me.companies.map((c: { companyId: string }) => c.companyId).sort()).toEqual([first.company.id, second.id].sort());

      // The original password still works (accept mode never changes it).
      const again = await signIn(t, existing, 'company', { companyId: first.company.id });
      expect(again.me.company.id).toBe(first.company.id);
    });
  });

  // ------------------------------------------------------------------ field activation (M32)
  describe('field app activation (M32)', () => {
    it('activates in manual mode with login + code, registers the device and returns firstRun', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true, mobile: '+61413222333' });
      const [sms] = await queuedMessages(t, { templateKey: 'auth.invitation', userId: user.userId }).then((m) => m.filter((x) => x.channel === 'sms'));
      expect(sms).toBeDefined();
      expect(String(sms.variables.appUrl)).toMatch(/\/activate\?token=/);
      expect(sms.variables.webUrl).toBeNull();

      const dev = device();
      const password = strongPassword();
      const wrong = invitation.code === '999999' ? '888888' : '999999';
      const bad = await post('/auth/invitations/accept').send({ login: '0413 222 333', code: wrong, password, surface: 'field', device: dev });
      const unknown = await post('/auth/invitations/accept').send({ login: '0499 999 999', code: wrong, password, surface: 'field', device: dev });
      expect(bad.status).toBe(422);
      expect(bad.body.code).toBe('INVALID_DETAILS');
      expect(unknown.status).toBe(422);
      const strip = (b: Record<string, unknown>) => ({ ...b, requestId: undefined });
      expect(strip(bad.body)).toEqual(strip(unknown.body));

      const res = await post('/auth/invitations/accept').send({ login: '0413 222 333', code: invitation.code, password, surface: 'field', device: dev });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.firstRun).toBe(true);
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(res.headers['set-cookie']).toBeUndefined();

      const registered = await t.db.systemTx((tx) => tx.select().from(devices).where(and(eq(devices.userId, user.userId), eq(devices.installationId, dev.installationId))));
      expect(registered).toHaveLength(1);
      const [row] = await t.db.systemTx((tx) => tx.select().from(authTokens).where(eq(authTokens.id, invitation.id)));
      expect(row.usedAt).not.toBeNull();
      expect(row.acceptedDeviceId).toBe(registered[0].id);

      const me = await t.http.get(`${API}/auth/me`).set(authHeader(res.body.accessToken));
      expect(me.status).toBe(200);
      expect(me.body.surface).toBe('field');
    });

    it('locks every open invitation of the login after five wrong manual codes', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true, mobile: '+61413444555' });
      const wrong = invitation.code === '123123' ? '321321' : '123123';
      for (let i = 0; i < 5; i += 1) {
        const res = await post('/auth/invitations/accept').send({ login: '+61413444555', code: wrong, password: strongPassword(), surface: 'field', device: device() });
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('INVALID_DETAILS');
      }
      const right = await post('/auth/invitations/accept').send({ login: '+61413444555', code: invitation.code, password: strongPassword(), surface: 'field', device: device() });
      expect(right.status).toBe(422);
      expect(right.body.code).toBe('INVALID_DETAILS');
      expect((await get(`/auth/invitations/${invitation.token}`)).body.code).toBe('INVITATION_LOCKED');
    });

    it('requires device details for the field surface', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true });
      const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'field' });
      expect(res.status).toBe(400);
      expect(res.body.fieldErrors.device).toBeDefined();
    });
  });

  // ------------------------------------------------------------------ resend / revoke (InvitationsService)
  describe('InvitationsService resend and revoke', () => {
    it('resend replaces the link and code; the old ones stop working', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true });
      const resent = await t.db.systemTx((tx) => service().resend({ kind: 'company', membershipId: user.membershipId! }, tx));
      expect(resent.id).not.toBe(invitation.id);

      const old = await get(`/auth/invitations/${invitation.token}`);
      expect(old.status).toBe(410);
      expect(old.body.code).toBe('INVITATION_REVOKED');
      const oldAccept = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'field', device: device() });
      expect(oldAccept.status).toBe(410);

      const [message] = (await queuedMessages(t, { templateKey: 'auth.invitation', userId: user.userId })).filter((m) => m.relatedEntityId === resent.id);
      const token = decodeURIComponent(/token=([^&]+)/.exec(String(message.variables.appUrl))![1]);
      const res = await post('/auth/invitations/accept').send({ token, code: String(message.variables.code), password: strongPassword(), surface: 'field', device: device() });
      expect(res.status).toBe(201);
      expect((await auditActions(t, { entityId: user.membershipId })).map((a) => a.action)).toEqual(
        expect.arrayContaining(['auth.invitation_issued', 'auth.invitation_resent', 'auth.invitation_accepted']),
      );

      // Accepted invitations cannot be resent.
      await expect(t.db.systemTx((tx) => service().resend({ kind: 'company', membershipId: user.membershipId! }, tx))).rejects.toMatchObject({ code: 'ALREADY_ACTIVE' });
    });

    it('allows security.invitationResendsPerDay resends in 24 hours', async () => {
      const company = await createCompany(t);
      const { user } = await createInvitedMember(t, company.id);
      const ref = { kind: 'company' as const, membershipId: user.membershipId! };
      for (let i = 0; i < 5; i += 1) await t.db.systemTx((tx) => service().resend(ref, tx));
      await expect(t.db.systemTx((tx) => service().resend(ref, tx))).rejects.toMatchObject({ code: 'RESEND_LIMIT_REACHED' });
      const state = await t.db.systemTx((tx) => service().state(ref, tx));
      expect(state).toMatchObject({ status: 'pending', sentToday: 6, resendsLeftToday: 0 });
    });

    it('revoke withdraws the open invitation', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id);
      const count = await t.db.systemTx((tx) => service().revoke({ kind: 'company', membershipId: user.membershipId! }, 'cancelled', tx));
      expect(count).toBe(1);
      const res = await get(`/auth/invitations/${invitation.token}`);
      expect(res.status).toBe(410);
      expect(res.body.code).toBe('INVITATION_REVOKED');
      expect((await auditActions(t, { entityId: user.membershipId, action: 'auth.invitation_revoked' })).length).toBe(1);
    });
  });

  // ------------------------------------------------------------------ platform and primary admin
  describe('platform and primary-administrator invitations', () => {
    it('activates a platform administrator on the platform surface only', async () => {
      const { user, invitation } = await createInvitedPlatformAdmin(t);
      const summary = await get(`/auth/invitations/${invitation.token}`);
      expect(summary.status).toBe(200);
      expect(summary.body.kind).toBe('platform');
      expect(summary.body.requiresMfa).toBe(true);

      const wrongSurface = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'company' });
      expect(wrongSurface.status).toBe(403);
      expect(wrongSurface.body.code).toBe('WORKSPACE_DENIED');

      const mfa = await startMfa(invitation.token);
      const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'platform', clientApp: 'super-admin', mfa });
      expect(res.status).toBe(201);
      expect(res.body.me.surface).toBe('platform');
      expect(res.body.me.platformRole).not.toBeNull();
      const [pm] = await t.db.systemTx((tx) => tx.select().from(platformMemberships).where(eq(platformMemberships.userId, user.userId)));
      expect(pm.status).toBe('active');
    });

    it('hands an invited company over to its primary administrator and activates it', async () => {
      const company = await createCompany(t, { status: 'invited' });
      const { user, invitation } = await createInvitedMember(t, company.id, ['company_admin'], { primaryAdmin: true });
      const mfa = await startMfa(invitation.token);
      const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'company', clientApp: 'company-admin', mfa });
      expect(res.status).toBe(201);
      const [row] = await t.db.systemTx((tx) => tx.select().from(companies).where(eq(companies.id, company.id)));
      expect(row.status).toBe('active');
      expect(row.primaryAdminUserId).toBe(user.userId);
    });

    it('does not offer an authenticator set-up when MFA is not required for the invitation', async () => {
      await setPlatformSetting(t, 'security.adminMfaRequired', false);
      try {
        const company = await createCompany(t);
        const { invitation } = await createInvitedMember(t, company.id);
        expect((await get(`/auth/invitations/${invitation.token}`)).body.requiresMfa).toBe(false);
        const res = await post(`/auth/invitations/${invitation.token}/mfa`);
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('MFA_NOT_REQUIRED');
      } finally {
        await setPlatformSetting(t, 'security.adminMfaRequired', true);
      }
    });
  });
  // ------------------------------------------------------------------ review fixes (throttles, verification, secrets at rest)
  describe('hardening', () => {
    it('limits attempts per IP even when every call sends a new installation id', async () => {
      const ip = uniqueIp();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) {
        const res = await post('/auth/invitations/accept', ip).send({ login: `0499 000 ${String(100 + i)}`, code: '123456', password: strongPassword(), surface: 'field', device: device() });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
      expect(statuses[10]).toBe(429);
    });

    it('limits attempts per installation id across IP addresses', async () => {
      const dev = device();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) {
        const res = await post('/auth/invitations/accept').send({ login: `0499 001 ${String(100 + i)}`, code: '123456', password: strongPassword(), surface: 'field', device: dev });
        statuses.push(res.status);
      }
      expect(statuses[10]).toBe(429);
    });

    it('never marks a mobile number entered at activation as verified', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true, mobile: '+61413777111' });
      const res = await post('/auth/invitations/accept').send({
        token: invitation.token,
        code: invitation.code,
        password: strongPassword(),
        mobile: '0499 888 777',
        surface: 'field',
        device: device(),
      });
      expect(res.status).toBe(201);
      const [row] = await t.db.systemTx((tx) => tx.select({ mobile: users.mobile, verified: users.mobileVerifiedAt }).from(users).where(eq(users.id, user.userId)));
      expect(row.mobile).toBe('+61499888777');
      expect(row.verified).toBeNull();
    });

    it('verifies the invited mobile when it is kept', async () => {
      const company = await createCompany(t);
      const { user, invitation } = await createInvitedMember(t, company.id, ['installer'], { webAccess: false, appAccess: true, mobile: '+61413777222' });
      const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, password: strongPassword(), surface: 'field', device: device() });
      expect(res.status).toBe(201);
      const [row] = await t.db.systemTx((tx) => tx.select({ verified: users.mobileVerifiedAt }).from(users).where(eq(users.id, user.userId)));
      expect(row.verified).not.toBeNull();
    });

    it('counts wrong current passwords in accept mode and locks the check', async () => {
      const first = await createCompanyWithAdmin(t);
      const second = await createCompany(t);
      const existing = first.admin;
      const invited = await createMember(t, second.id, ['operations_coordinator'], { user: existing, status: 'invited' });
      const invitation = await issueInvitation(t, { kind: 'company', userId: existing.userId, membershipId: invited.membershipId! });
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const res = await post('/auth/invitations/accept').send({ token: invitation.token, code: invitation.code, mode: 'accept', password: strongPassword(), surface: 'company' });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 401, 401, 429, 429]);
      const correct = await post('/auth/invitations/accept').send({
        token: invitation.token,
        code: invitation.code,
        mode: 'accept',
        password: existing.password,
        mfa: { code: await otpFor(t, existing) },
        surface: 'company',
      });
      expect(correct.status).toBe(429);
      expect((await auditActions(t, { action: 'auth.credential_check_failed', entityId: existing.userId })).length).toBe(5);
    });

    it('keeps the invitation code and link sealed in the outbox and drops them once delivered', async () => {
      const company = await createCompany(t);
      const { invitation } = await createInvitedMember(t, company.id);
      const raw = await t.db.systemTx(async (tx) =>
        rowsOf<{ id: string; payload: Record<string, any>; status: string }>(
          await tx.execute(sql`select id, payload, status from outbox_events where topic = 'message.send' and payload->>'relatedEntityId' = ${invitation.id}`),
        ),
      );
      expect(raw.length).toBeGreaterThan(0);
      for (const row of raw) {
        const text = JSON.stringify(row.payload);
        expect(text).not.toContain(invitation.code);
        expect(text).not.toContain(invitation.token);
        expect(row.payload.variables.code).toBeUndefined();
        expect(row.payload.sealedVariables).toEqual(expect.any(String));
      }
      await t.drainOutbox();
      const delivered = await t.db.systemTx(async (tx) =>
        rowsOf<{ payload: Record<string, any>; status: string }>(
          await tx.execute(sql`select payload, status from outbox_events where id in (${sql.join(raw.map((r) => sql`${r.id}`), sql`, `)})`),
        ),
      );
      for (const row of delivered) {
        expect(row.status).toBe('done');
        expect(row.payload.sealedVariables).toBeUndefined();
        expect(row.payload.sealedPurged).toBe(true);
      }
      // Delivered events are deleted once older than OUTBOX_RETENTION_DAYS (hourly outbox.purge job).
      const purged = await t.app.get(OutboxPurgeJob).purge(new Date(Date.now() + 15 * 86_400_000));
      expect(purged.deleted).toBeGreaterThanOrEqual(raw.length);
      const left = await t.db.systemTx(async (tx) =>
        rowsOf<{ id: string }>(await tx.execute(sql`select id from outbox_events where id in (${sql.join(raw.map((r) => sql`${r.id}`), sql`, `)})`)),
      );
      expect(left).toHaveLength(0);
    });
  });
});
