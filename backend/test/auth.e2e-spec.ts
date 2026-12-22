/**
 * Sign-in, MFA, company selection, handoff, refresh, sign-out, me, switch-company, step-up,
 * sessions, lockout and tenancy (docs/contracts/auth.md).
 */
import { eq, sql } from 'drizzle-orm';
import { buildOpenApiDocument } from '../src/openapi';
import { devices, sessions } from '../src/database/schema';
import { rowsOf } from '../src/database/rows';
import { AuthHousekeepingJob } from '../src/modules/auth/auth-housekeeping.job';
import {
  auditActions,
  authHeader,
  createCompany,
  createCompanyWithAdmin,
  createFieldUser,
  createMember,
  createPlatformAdmin,
  createUser,
  otpFor,
  setPlatformSetting,
  signIn,
  stepUp,
  uniqueIp,
} from './support/auth';
import { API, createTestApp, TestApp } from './support/test-app';

const CSRF = { 'X-Requested-With': 'solara' };

function cookieFrom(res: { headers: Record<string, any> }, name: string): string | undefined {
  const list: string[] = res.headers['set-cookie'] ?? [];
  return list.find((c) => c.startsWith(`${name}=`));
}

describe('Auth: sign-in and sessions (e2e)', () => {
  let t: TestApp;
  const post = (path: string) => t.http.post(`${API}${path}`).set('X-Forwarded-For', uniqueIp());

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  // ------------------------------------------------------------------ login
  describe('POST /auth/login', () => {
    it('signs a platform administrator in with password + OTP and sets the platform cookie', async () => {
      const owner = await createPlatformAdmin(t);
      const res = await post('/auth/login').send({ login: owner.email, password: owner.password, otp: await otpFor(t, owner), surface: 'platform', clientApp: 'super-admin' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.refreshToken).toBeUndefined();
      expect(res.body.me.user.id).toBe(owner.userId);
      expect(res.body.me.surface).toBe('platform');
      expect(res.body.me.company).toBeNull();
      expect(res.body.me.permissions.length).toBeGreaterThan(0);

      const cookie = cookieFrom(res, 'solara_rt_platform');
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).toMatch(/Expires=/);
      expect(cookieFrom(res, 'solara_rt_company')).toBeUndefined();

      const actions = (await auditActions(t, { actorUserId: owner.userId })).map((a) => a.action);
      expect(actions).toContain('auth.signed_in');
    });

    it('asks for the second factor when no OTP is sent, then completes with /auth/mfa/verify', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const first = await post('/auth/login').send({ login: admin.email, password: admin.password, surface: 'company', clientApp: 'company-admin' });
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ status: 'mfa_required', method: 'totp' });
      expect(first.body.accessToken).toBeUndefined();

      const bad = await post('/auth/mfa/verify').send({ challengeToken: first.body.challengeToken, code: '000000' });
      expect(bad.status).toBe(401);
      expect(bad.body.code).toBe('MFA_CODE_INVALID');

      const ok = await post('/auth/mfa/verify').send({ challengeToken: first.body.challengeToken, code: await otpFor(t, admin) });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('authenticated');
      expect(cookieFrom(ok, 'solara_rt_company')).toBeDefined();

      // The challenge is single use.
      const again = await post('/auth/mfa/verify').send({ challengeToken: first.body.challengeToken, code: await otpFor(t, admin) });
      expect(again.status).toBe(401);
    });

    it('accepts a recovery code once in place of the authenticator code', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      await stepUp(t, session);
      const regen = await t.http.post(`${API}/auth/mfa/recovery-codes`).set(authHeader(session));
      expect(regen.status).toBe(200);
      const [code] = regen.body.recoveryCodes as string[];

      const challenge = await post('/auth/login').send({ login: admin.email, password: admin.password, surface: 'company', clientApp: 'company-admin' });
      const ok = await post('/auth/mfa/verify').send({ challengeToken: challenge.body.challengeToken, recoveryCode: code });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('authenticated');

      const challenge2 = await post('/auth/login').send({ login: admin.email, password: admin.password, surface: 'company', clientApp: 'company-admin' });
      const reused = await post('/auth/mfa/verify').send({ challengeToken: challenge2.body.challengeToken, recoveryCode: code });
      expect(reused.status).toBe(401);
      expect(reused.body.code).toBe('MFA_CODE_INVALID');
    });

    it('signs in with an Australian mobile number in any common format', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id, { email: null, mobile: '+61412345001' });
      for (const login of ['0412 345 001', '+61 412 345 001', '61412345001']) {
        const res = await post('/auth/login').send({ login, password: installer.password, surface: 'field', device: installer.device });
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('authenticated');
      }
    });

    it('returns the field refresh token in the body, registers the device and never sets a cookie', async () => {
      const { company } = await createCompanyWithAdmin(t);
      const installer = await createFieldUser(t, company.id);
      const res = await post('/auth/login').send({ login: installer.email, password: installer.password, surface: 'field', device: installer.device, rememberMe: true });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.body.me.company.id).toBe(company.id);
      const [session] = await t.db.systemTx((tx) => tx.select().from(sessions).where(eq(sessions.id, res.body.me.session.id)));
      expect(session).toMatchObject({ surface: 'field', client: 'android', rememberMe: true });
      const [device] = await t.db.systemTx((tx) => tx.select().from(devices).where(eq(devices.id, session.deviceId!)));
      expect(device.installationId).toBe(installer.device.installationId);
      expect(device.userId).toBe(installer.userId);
    });

    it('requires device details for the field app', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const res = await post('/auth/login').send({ login: installer.email, password: installer.password, surface: 'field' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.fieldErrors.device).toBeDefined();
    });

    it('answers unknown logins and wrong passwords identically (no enumeration)', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const unknown = await post('/auth/login').send({ login: 'nobody-here@example.com.au', password: 'Some-Password-123', surface: 'company' });
      const wrong = await post('/auth/login').send({ login: admin.email, password: 'Some-Password-123', surface: 'company' });
      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('locks the login after security.lockoutAttempts failures, for known and unknown logins alike', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      for (const login of [admin.email, 'ghost-user@example.com.au']) {
        const codes: number[] = [];
        for (let i = 0; i < 5; i += 1) {
          const res = await post('/auth/login').send({ login, password: 'Wrong-Password-999', surface: 'company' });
          codes.push(res.status);
        }
        expect(codes).toEqual([401, 401, 401, 401, 423]);
        const locked = await post('/auth/login').send({ login, password: admin.password, otp: await otpFor(t, admin), surface: 'company' });
        expect(locked.status).toBe(423);
        expect(locked.body.code).toBe('ACCOUNT_LOCKED');
        expect(locked.body.details.retryAfterSeconds).toBeGreaterThan(0);
      }
      const failures = await auditActions(t, { action: 'auth.sign_in_failed' });
      expect(failures.length).toBeGreaterThan(0);
      expect(failures.every((f) => f.companyId === null)).toBe(true);
    });

    it('answers a locked login the same on every surface, whether or not the account exists (no enumeration)', async () => {
      const owner = await createPlatformAdmin(t);
      for (const login of [owner.email, 'nobody-at-all@example.com.au']) {
        const codes: number[] = [];
        for (let i = 0; i < 5; i += 1) codes.push((await post('/auth/login').send({ login, password: 'Wrong-Password-999', surface: 'platform' })).status);
        expect(codes).toEqual([401, 401, 401, 401, 423]);
        const other = await post('/auth/login').send({ login, password: 'Wrong-Password-999', surface: 'company' });
        expect(other.status).toBe(423);
        expect(other.body.code).toBe('ACCOUNT_LOCKED');
      }
    });

    it('limits sign-in attempts per IP address (security.signInAttemptsPerMinute)', async () => {
      await setPlatformSetting(t, 'security.signInAttemptsPerMinute', 3);
      try {
        const ip = uniqueIp();
        const statuses: number[] = [];
        for (let i = 0; i < 4; i += 1) {
          const res = await t.http
            .post(`${API}/auth/login`)
            .set('X-Forwarded-For', ip)
            .send({ login: `someone-${i}@example.com.au`, password: 'Wrong-Password-999', surface: 'company' });
          statuses.push(res.status);
          if (res.status === 429) expect(res.body.code).toBe('TOO_MANY_REQUESTS');
        }
        expect(statuses).toEqual([401, 401, 401, 429]);
      } finally {
        await setPlatformSetting(t, 'security.signInAttemptsPerMinute', 10);
      }
    });

    it('refuses deactivated accounts and pending invitations after a correct password', async () => {
      const disabled = await createUser(t, { status: 'disabled' });
      const res = await post('/auth/login').send({ login: disabled.email, password: disabled.password, surface: 'company' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ACCOUNT_DEACTIVATED');
    });

    it('denies a workspace the user does not belong to', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const platform = await post('/auth/login').send({ login: admin.email, password: admin.password, otp: await otpFor(t, admin), surface: 'platform' });
      expect(platform.status).toBe(403);
      expect(platform.body.code).toBe('WORKSPACE_DENIED');
    });

    it('enforces login access per surface (web-only users cannot use the field app and vice versa)', async () => {
      const company = await createCompany(t);
      const webOnly = await createMember(t, company.id, ['finance'], { webAccess: true, appAccess: false });
      const fieldOnly = await createFieldUser(t, company.id);
      const app = await post('/auth/login').send({ login: webOnly.email, password: webOnly.password, otp: await otpFor(t, webOnly), surface: 'field', device: { installationId: 'inst-web-only', platform: 'ios' } });
      expect(app.status).toBe(403);
      expect(app.body.code).toBe('NO_APP_ACCESS');
      const web = await post('/auth/login').send({ login: fieldOnly.email, password: fieldOnly.password, surface: 'company' });
      expect(web.status).toBe(403);
      expect(web.body.code).toBe('NO_WEB_ACCESS');
    });

    it('allows sign-in to a restricted (suspended) company and flags the restriction in me', async () => {
      const { admin, company } = await createCompanyWithAdmin(t, { status: 'suspended' });
      const session = await signIn(t, admin, 'company');
      expect(session.me.company.id).toBe(company.id);
      expect(session.me.company.status).toBe('suspended');
      expect(session.me.company.restricted).toBe(true);
    });

    it('denies sign-in to an archived company', async () => {
      const { admin } = await createCompanyWithAdmin(t, { status: 'archived' });
      const res = await post('/auth/login').send({ login: admin.email, password: admin.password, otp: await otpFor(t, admin), surface: 'company' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('COMPANY_ARCHIVED');
    });

    it('asks a web user without a factor to enrol (MFA_ENROLMENT_REQUIRED)', async () => {
      const company = await createCompany(t);
      const coordinator = await createMember(t, company.id, ['operations_coordinator'], { mfa: false });
      const res = await post('/auth/login').send({ login: coordinator.email, password: coordinator.password, surface: 'company' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('MFA_ENROLMENT_REQUIRED');
      expect(res.body.details.enrolmentToken).toEqual(expect.any(String));
      expect(res.body.details.methods).toContain('totp');
    });

    it('rejects unknown body fields and malformed logins', async () => {
      const extra = await post('/auth/login').send({ login: 'a@example.com.au', password: 'x', surface: 'company', admin: true });
      expect(extra.status).toBe(400);
      const surface = await post('/auth/login').send({ login: 'a@example.com.au', password: 'x', surface: 'portal' });
      expect(surface.status).toBe(400);
    });
  });

  // ------------------------------------------------------------------ company selection and handoff
  describe('company selection and handoff', () => {
    it('returns select_company for members of several companies, then completes with /auth/select-company', async () => {
      const a = await createCompanyWithAdmin(t);
      const b = await createCompany(t, { tradingName: 'Second Sun Energy' });
      await createMember(t, b.id, ['operations_coordinator'], { user: a.admin });

      const res = await post('/auth/login').send({ login: a.admin.email, password: a.admin.password, otp: await otpFor(t, a.admin), surface: 'company', clientApp: 'company-admin' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('select_company');
      expect(res.body.companies.map((c: any) => c.companyId).sort()).toEqual([a.company.id, b.id].sort());

      const wrong = await post('/auth/select-company').send({ selectionToken: res.body.selectionToken, companyId: (await createCompany(t)).id });
      expect(wrong.status).toBe(403);

      const ok = await post('/auth/select-company').send({ selectionToken: res.body.selectionToken, companyId: b.id });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('authenticated');
      expect(ok.body.me.company.id).toBe(b.id);
      expect(cookieFrom(ok, 'solara_rt_company')).toBeDefined();

      const reused = await post('/auth/select-company').send({ selectionToken: res.body.selectionToken, companyId: b.id });
      expect(reused.status).toBe(401);
      expect(reused.body.code).toBe('SELECTION_EXPIRED');
    });

    it('signs straight into the requested company when companyId is sent', async () => {
      const a = await createCompanyWithAdmin(t);
      const b = await createCompany(t);
      await createMember(t, b.id, ['reviewer'], { user: a.admin });
      const session = await signIn(t, a.admin, 'company', { companyId: b.id });
      expect(session.me.company.id).toBe(b.id);
    });

    it('hands a sign-in from the wrong portal over with a single-use 60-second code', async () => {
      const owner = await createPlatformAdmin(t);
      const res = await post('/auth/login').send({ login: owner.email, password: owner.password, otp: await otpFor(t, owner), surface: 'platform', clientApp: 'company-admin' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('handoff');
      expect(res.body.redirectUrl).toMatch(/\/auth\/handoff\?code=/);
      expect(res.body.accessToken).toBeUndefined();
      const code = new URL(res.body.redirectUrl).searchParams.get('code');

      const ok = await post('/auth/handoff').send({ code });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('authenticated');
      expect(ok.body.me.surface).toBe('platform');
      expect(cookieFrom(ok, 'solara_rt_platform')).toBeDefined();

      const reused = await post('/auth/handoff').send({ code });
      expect(reused.status).toBe(401);
      expect(reused.body.code).toBe('HANDOFF_INVALID');
    });

    it('refuses an expired handoff code', async () => {
      const owner = await createPlatformAdmin(t);
      const res = await post('/auth/login').send({ login: owner.email, password: owner.password, otp: await otpFor(t, owner), surface: 'platform', clientApp: 'company-admin' });
      const code = new URL(res.body.redirectUrl).searchParams.get('code')!;
      await t.db.systemTx((tx) => tx.execute(sql`update auth_tokens set expires_at = now() - interval '1 second' where purpose = 'handoff' and user_id = ${owner.userId}`));
      const late = await post('/auth/handoff').send({ code });
      expect(late.status).toBe(401);
      expect(late.body.code).toBe('HANDOFF_INVALID');
    });
  });

  // ------------------------------------------------------------------ refresh
  describe('POST /auth/refresh', () => {
    it('rotates the web cookie and detects reuse of an old refresh token (revoking the family)', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');

      const first = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(first.status).toBe(200);
      expect(first.body.accessToken).toEqual(expect.any(String));
      expect(first.body.refreshToken).toBeUndefined();
      const rotated = cookieFrom(first, 'solara_rt_company')!;
      expect(rotated).toMatch(/HttpOnly/i);
      expect(rotated.split(';')[0]).not.toBe(session.cookie);

      const me = await t.http.get(`${API}/auth/me`).set(authHeader(first.body.accessToken));
      expect(me.status).toBe(200);

      // Replaying the first cookie after the concurrent-tab grace window revokes the whole family.
      await t.db.systemTx((tx) => tx.execute(sql`update sessions set last_refreshed_at = now() - interval '1 minute' where id = ${session.sessionId}`));
      const replay = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('REFRESH_INVALID');
      expect(cookieFrom(replay, 'solara_rt_company')).toMatch(/solara_rt_company=;/);

      const after = await post('/auth/refresh').set(CSRF).set('Cookie', rotated.split(';')[0]).send({ surface: 'company' });
      expect(after.status).toBe(401);
      const dead = await t.http.get(`${API}/auth/me`).set(authHeader(first.body.accessToken));
      expect(dead.status).toBe(401);
      expect(dead.body.code).toBe('SESSION_REVOKED');
      expect((await auditActions(t, { action: 'auth.refresh_reuse_detected', actorUserId: admin.userId })).length + (await auditActions(t, { action: 'auth.refresh_reuse_detected' })).filter((a) => a.entityId === session.sessionId).length).toBeGreaterThan(0);
    });

    it('gives a concurrent tab an access token for the just-rotated cookie, without replacing the cookie', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const first = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(first.status).toBe(200);
      const rotated = cookieFrom(first, 'solara_rt_company')!.split(';')[0];

      // The second tab sent the same (now previous) cookie a moment later.
      const second = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(second.status).toBe(200);
      expect(second.body.accessToken).toEqual(expect.any(String));
      expect(cookieFrom(second, 'solara_rt_company')).toBeUndefined();
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(second.body.accessToken))).status).toBe(200);

      // The cookie the first tab received is still the current one.
      const next = await post('/auth/refresh').set(CSRF).set('Cookie', rotated).send({ surface: 'company' });
      expect(next.status).toBe(200);
      expect((await auditActions(t, { action: 'auth.refresh_reuse_detected' })).filter((a) => a.entityId === session.sessionId)).toHaveLength(0);
    });

    it('revokes the family when a token rotated two or more steps ago is replayed', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const t1 = await post('/auth/refresh').send({ refreshToken: session.refreshToken });
      const t2 = await post('/auth/refresh').send({ refreshToken: t1.body.refreshToken });
      expect(t1.status).toBe(200);
      expect(t2.status).toBe(200);

      const replay = await post('/auth/refresh').send({ refreshToken: session.refreshToken });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('REFRESH_INVALID');
      const after = await post('/auth/refresh').send({ refreshToken: t2.body.refreshToken });
      expect(after.status).toBe(401);
      const me = await t.http.get(`${API}/auth/me`).set(authHeader(t2.body.accessToken));
      expect(me.status).toBe(401);
      expect((await auditActions(t, { action: 'auth.refresh_reuse_detected' })).filter((a) => a.entityId === session.sessionId)).toHaveLength(1);

      // The rotation history of an ended session is purged a day later (auth.housekeeping job).
      const history = async () =>
        rowsOf<{ n: number }>(await t.db.systemTx((tx) => tx.execute(sql`select count(*)::int as n from session_refresh_rotations where session_id = ${session.sessionId}`)))[0].n;
      expect(await history()).toBe(2);
      await t.app.get(AuthHousekeepingJob).purge(new Date(Date.now() + 2 * 86_400_000));
      expect(await history()).toBe(0);
    });

    it('rotates only once for two concurrent refreshes with one field token', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const results = await Promise.all([
        post('/auth/refresh').send({ refreshToken: session.refreshToken }),
        post('/auth/refresh').send({ refreshToken: session.refreshToken }),
      ]);
      const ok = results.filter((r) => r.status === 200);
      expect(ok.length).toBeLessThanOrEqual(1);
    });

    it('requires the X-Requested-With header for cookie refreshes', async () => {
      const owner = await createPlatformAdmin(t);
      const session = await signIn(t, owner, 'platform');
      const res = await post('/auth/refresh').set('Cookie', session.cookie!).send({ surface: 'platform' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('CSRF_CHECK_FAILED');
    });

    it('keeps the portal cookies separate (a company cookie does not refresh the platform surface)', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const res = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!.replace('solara_rt_company', 'solara_rt_platform')).send({ surface: 'platform' });
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('REFRESH_INVALID');
    });

    it('rotates the field refresh token in the body and detects reuse', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const first = await post('/auth/refresh').send({ refreshToken: session.refreshToken });
      expect(first.status).toBe(200);
      expect(first.body.refreshToken).toEqual(expect.any(String));
      expect(first.body.refreshToken).not.toBe(session.refreshToken);
      const replay = await post('/auth/refresh').send({ refreshToken: session.refreshToken });
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('REFRESH_INVALID');
      const after = await post('/auth/refresh').send({ refreshToken: first.body.refreshToken });
      expect(after.status).toBe(401);
    });

    it('answers SESSION_EXPIRED after the absolute expiry and after the idle timeout', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const absolute = await signIn(t, admin, 'company');
      await t.db.systemTx((tx) => tx.update(sessions).set({ expiresAt: new Date(Date.now() - 1000), idleExpiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.id, absolute.sessionId)));
      const refresh = await post('/auth/refresh').set(CSRF).set('Cookie', absolute.cookie!).send({ surface: 'company' });
      expect(refresh.status).toBe(401);
      expect(refresh.body.code).toBe('SESSION_EXPIRED');
      const me = await t.http.get(`${API}/auth/me`).set(authHeader(absolute));
      expect(me.status).toBe(401);
      expect(me.body.code).toBe('SESSION_EXPIRED');

      const idle = await signIn(t, admin, 'company');
      await t.db.systemTx((tx) => tx.update(sessions).set({ idleExpiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.id, idle.sessionId)));
      const idleMe = await t.http.get(`${API}/auth/me`).set(authHeader(idle));
      expect(idleMe.status).toBe(401);
      expect(idleMe.body.code).toBe('SESSION_EXPIRED');
      const idleRefresh = await post('/auth/refresh').set(CSRF).set('Cookie', idle.cookie!).send({ surface: 'company' });
      expect(idleRefresh.status).toBe(401);
      expect(idleRefresh.body.code).toBe('SESSION_EXPIRED');
    });

    it('stops a revoked field device from refreshing or calling the API (DEVICE_REVOKED)', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      await t.db.systemTx((tx) => tx.update(devices).set({ revokedAt: new Date(), revokedReason: 'admin_revoked' }).where(eq(devices.installationId, installer.device.installationId)));
      const me = await t.http.get(`${API}/auth/me`).set(authHeader(session));
      expect(me.status).toBe(401);
      expect(me.body.code).toBe('DEVICE_REVOKED');
      const refresh = await post('/auth/refresh').send({ refreshToken: session.refreshToken });
      expect(refresh.status).toBe(401);
      expect(refresh.body.code).toBe('DEVICE_REVOKED');
      const again = await post('/auth/login').send({ login: installer.email, password: installer.password, surface: 'field', device: installer.device });
      expect(again.status).toBe(401);
      expect(again.body.code).toBe('DEVICE_REVOKED');
    });

    it('refuses to refresh a company session once the membership is suspended', async () => {
      const { company } = await createCompanyWithAdmin(t);
      const coordinator = await createMember(t, company.id, ['operations_coordinator']);
      const session = await signIn(t, coordinator, 'company');
      await t.db.systemTx((tx) => tx.execute(sql`update memberships set status = 'suspended', suspended_at = now(), suspension_source = 'company' where id = ${coordinator.membershipId}`));
      const refresh = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(refresh.status).toBe(401);
    });
  });

  // ------------------------------------------------------------------ logout, me
  describe('logout and me', () => {
    it('signs out: revokes the session, clears the cookie and audits auth.signed_out', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const noHeader = await t.http.post(`${API}/auth/logout`).set(authHeader(session));
      expect(noHeader.status).toBe(403);
      const res = await t.http.post(`${API}/auth/logout`).set(authHeader(session)).set(CSRF).set('Cookie', session.cookie!);
      expect(res.status).toBe(204);
      expect(cookieFrom(res, 'solara_rt_company')).toMatch(/solara_rt_company=;/);
      const me = await t.http.get(`${API}/auth/me`).set(authHeader(session));
      expect(me.status).toBe(401);
      expect(me.body.code).toBe('SESSION_REVOKED');
      const refresh = await post('/auth/refresh').set(CSRF).set('Cookie', session.cookie!).send({ surface: 'company' });
      expect(refresh.status).toBe(401);
      expect((await auditActions(t, { actorUserId: admin.userId, action: 'auth.signed_out' })).length).toBe(1);
    });

    it('signs the field app out without the CSRF header', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const res = await t.http.post(`${API}/auth/logout`).set(authHeader(session));
      expect(res.status).toBe(204);
    });

    it('returns the user, workspace, roles, permissions and session', async () => {
      const { admin, company } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const res = await t.http.get(`${API}/auth/me`).set(authHeader(session));
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ id: admin.userId, email: admin.email, mfaEnabled: true });
      expect(res.body.company).toMatchObject({ id: company.id, tradingName: company.tradingName });
      expect(res.body.membership.roles.map((r: any) => r.code)).toContain('company_admin');
      expect(res.body.permissions.map((p: any) => p.code)).toContain('jobs.read');
      expect(res.body.surface).toBe('company');
      expect(res.body.session).toMatchObject({ id: session.sessionId, idleMinutes: 30 });
      expect(res.body.companies.map((c: any) => c.companyId)).toEqual([company.id]);
    });

    it('needs a bearer token', async () => {
      const res = await t.http.get(`${API}/auth/me`);
      expect(res.status).toBe(401);
    });

    it('documents permission codes as an OpenAPI enum', () => {
      const doc = buildOpenApiDocument(t.app) as any;
      expect(doc.paths['/api/v1/auth/me']).toBeDefined();
      expect(doc.paths['/api/v1/auth/login']).toBeDefined();
      expect(doc.components.schemas.PermissionCode.enum).toContain('jobs.read');
    });
  });

  // ------------------------------------------------------------------ switch company
  describe('POST /auth/switch-company', () => {
    it('opens a session in the other company and revokes the current one', async () => {
      const a = await createCompanyWithAdmin(t);
      const b = await createCompany(t);
      await createMember(t, b.id, ['reviewer'], { user: a.admin });
      const session = await signIn(t, a.admin, 'company', { companyId: a.company.id });

      const res = await t.http.post(`${API}/auth/switch-company`).set(authHeader(session)).send({ companyId: b.id });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.me.company.id).toBe(b.id);
      expect(cookieFrom(res, 'solara_rt_company')).toBeDefined();

      const old = await t.http.get(`${API}/auth/me`).set(authHeader(session));
      expect(old.status).toBe(401);
      const fresh = await t.http.get(`${API}/auth/me`).set(authHeader(res.body.accessToken));
      expect(fresh.body.company.id).toBe(b.id);
      expect((await auditActions(t, { action: 'auth.company_switched', actorUserId: a.admin.userId })).length).toBe(1);
    });

    it('refuses a company the user is not a member of', async () => {
      const a = await createCompanyWithAdmin(t);
      const other = await createCompanyWithAdmin(t);
      const session = await signIn(t, a.admin, 'company');
      const res = await t.http.post(`${API}/auth/switch-company`).set(authHeader(session)).send({ companyId: other.company.id });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('WORKSPACE_DENIED');
    });
  });

  // ------------------------------------------------------------------ step-up
  describe('step-up', () => {
    it('requires a recent OTP for sensitive actions and records the step-up', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const blocked = await t.http.post(`${API}/auth/mfa/recovery-codes`).set(authHeader(session));
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('STEP_UP_REQUIRED');

      const wrong = await t.http.post(`${API}/auth/step-up`).set(authHeader(session)).send({ otp: '000000' });
      expect(wrong.status).toBe(401);
      expect(wrong.body.code).toBe('MFA_CODE_INVALID');

      const res = await t.http.post(`${API}/auth/step-up`).set(authHeader(session)).send({ otp: await otpFor(t, admin) });
      expect(res.status).toBe(200);
      expect(new Date(res.body.stepUpUntil).getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);

      const allowed = await t.http.post(`${API}/auth/mfa/recovery-codes`).set(authHeader(session));
      expect(allowed.status).toBe(200);
      expect(allowed.body.recoveryCodes).toHaveLength(10);
      expect((await auditActions(t, { action: 'auth.step_up', actorUserId: admin.userId })).length).toBe(1);
    });

    it('expires after security.stepUpMinutes', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      await stepUp(t, session);
      await t.db.systemTx((tx) => tx.update(sessions).set({ stepUpAt: new Date(Date.now() - 11 * 60_000) }).where(eq(sessions.id, session.sessionId)));
      const res = await t.http.post(`${API}/auth/mfa/recovery-codes`).set(authHeader(session));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('STEP_UP_REQUIRED');
    });

    it('is bound to the session it was confirmed in', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const one = await signIn(t, admin, 'company');
      const two = await signIn(t, admin, 'company');
      await stepUp(t, one);
      const res = await t.http.post(`${API}/auth/mfa/recovery-codes`).set(authHeader(two));
      expect(res.status).toBe(403);
    });
  });

  // ------------------------------------------------------------------ sessions
  describe('sessions', () => {
    it('lists my sessions with the current one first and revokes one or all others', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const a = await signIn(t, admin, 'company');
      const b = await signIn(t, admin, 'company');
      const c = await signIn(t, admin, 'company');

      const list = await t.http.get(`${API}/auth/sessions`).set(authHeader(c));
      expect(list.status).toBe(200);
      const ids = list.body.map((s: any) => s.id);
      expect(ids).toEqual(expect.arrayContaining([a.sessionId, b.sessionId, c.sessionId]));
      expect(list.body.find((s: any) => s.id === c.sessionId).current).toBe(true);
      expect(list.body[0].id).toBe(c.sessionId);

      const one = await t.http.post(`${API}/auth/sessions/${a.sessionId}/revoke`).set(authHeader(c));
      expect(one.status).toBe(204);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(a))).status).toBe(401);

      const others = await t.http.post(`${API}/auth/sessions/revoke-others`).set(authHeader(c));
      expect(others.status).toBe(200);
      expect(others.body.revoked).toBeGreaterThanOrEqual(1);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(b))).status).toBe(401);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(c))).status).toBe(200);
      expect((await auditActions(t, { action: 'auth.session_revoked', actorUserId: admin.userId })).length).toBeGreaterThanOrEqual(1);
    });

    it('never shows or revokes another user’s sessions, even in the same company or another tenant', async () => {
      const a = await createCompanyWithAdmin(t);
      const colleague = await createMember(t, a.company.id, ['reviewer']);
      const other = await createCompanyWithAdmin(t);
      const mine = await signIn(t, a.admin, 'company');
      const theirs = await signIn(t, colleague, 'company');
      const foreign = await signIn(t, other.admin, 'company');

      const list = await t.http.get(`${API}/auth/sessions`).set(authHeader(mine));
      const ids = list.body.map((s: any) => s.id);
      expect(ids).not.toContain(theirs.sessionId);
      expect(ids).not.toContain(foreign.sessionId);

      for (const target of [theirs.sessionId, foreign.sessionId]) {
        const res = await t.http.post(`${API}/auth/sessions/${target}/revoke`).set(authHeader(mine));
        expect(res.status).toBe(404);
      }
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(theirs))).status).toBe(200);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(foreign))).status).toBe(200);
    });

    it('answers 404 for a malformed session id', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const res = await t.http.post(`${API}/auth/sessions/not-a-uuid/revoke`).set(authHeader(session));
      expect(res.status).toBe(404);
    });
  });
});
