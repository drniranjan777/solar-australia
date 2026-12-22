/**
 * Password reset and change, account security (C37), recovery email/link, MFA enrolment and
 * recovery codes, field device and consent (docs/contracts/auth.md).
 */
import { and, eq, sql } from 'drizzle-orm';
import { consentRecords, devices, mfaEnrolments, users } from '../src/database/schema';
import { generateTotpSecret } from '../src/common/utils/totp';
import { Actor, RequestContext } from '../src/common/context/request-context';
import { AccountService } from '../src/modules/auth/account.service';
import {
  auditActions,
  authHeader,
  createCompany,
  createCompanyWithAdmin,
  createFieldUser,
  createMember,
  createPlatformAdmin,
  enrolTotp,
  otpFor,
  queuedMessages,
  setPlatformSetting,
  signIn,
  type SignedIn,
  stepUp,
  strongPassword,
  tokenFromUrl,
  totpCode,
  uniqueIp,
} from './support/auth';
import { API, createTestApp, TestApp } from './support/test-app';

describe('Auth: account security (e2e)', () => {
  let t: TestApp;
  const post = (path: string) => t.http.post(`${API}${path}`).set('X-Forwarded-For', uniqueIp());

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  // ------------------------------------------------------------------ forgot / reset
  describe('password reset', () => {
    it('always answers 202 and only sends a link to a real account', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const before = (await queuedMessages(t, { templateKey: 'auth.password_reset_link' })).length;
      const known = await post('/auth/password/forgot').send({ login: admin.email, delivery: 'link', clientApp: 'company-admin' });
      const unknown = await post('/auth/password/forgot').send({ login: 'nobody-at-all@example.com.au', delivery: 'link' });
      expect(known.status).toBe(202);
      expect(unknown.status).toBe(202);
      expect(known.body).toEqual(unknown.body);
      const sent = await queuedMessages(t, { templateKey: 'auth.password_reset_link' });
      expect(sent.length).toBe(before + 1);
      expect(sent[0].to.userId).toBe(admin.userId);
      expect(String(sent[0].variables.resetUrl)).toContain('/reset-password?token=');
    });

    it('resets the password with the link, signs every session out and the link works once', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      await post('/auth/password/forgot').send({ login: admin.email, delivery: 'link' });
      const [message] = await queuedMessages(t, { templateKey: 'auth.password_reset_link', userId: admin.userId });
      const token = tokenFromUrl(String(message.variables.resetUrl));

      const weak = await post('/auth/password/reset').send({ token, newPassword: 'short' });
      expect(weak.status).toBe(400);
      expect(weak.body.code).toBe('PASSWORD_POLICY');
      expect(weak.body.fieldErrors.newPassword).toBeDefined();

      const newPassword = strongPassword();
      const ok = await post('/auth/password/reset').send({ token, newPassword });
      expect(ok.status).toBe(204);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(session))).status).toBe(401);

      const again = await post('/auth/password/reset').send({ token, newPassword: strongPassword() });
      expect(again.status).toBe(400);
      expect(again.body.code).toBe('RESET_INVALID');

      admin.password = newPassword;
      await signIn(t, admin, 'company');
      const actions = (await auditActions(t, { entityId: admin.userId })).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['auth.password_reset_requested', 'auth.password_reset']));
      expect((await queuedMessages(t, { templateKey: 'auth.security_change', userId: admin.userId })).length).toBeGreaterThan(0);
    });

    it('resets with a code sent by SMS and locks the code after too many wrong attempts', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id, { email: null, mobile: '+61412345101' });
      await post('/auth/password/forgot').send({ login: '0412 345 101', delivery: 'code' });
      const [message] = await queuedMessages(t, { templateKey: 'auth.password_reset_code', userId: installer.userId });
      expect(message.channel).toBe('sms');
      const code = String(message.variables.code);
      expect(code).toMatch(/^\d{6}$/);

      const wrong = await post('/auth/password/reset').send({ login: '0412345101', code: code === '000000' ? '111111' : '000000', newPassword: strongPassword() });
      expect(wrong.status).toBe(400);
      expect(wrong.body.code).toBe('RESET_INVALID');

      const newPassword = strongPassword();
      const ok = await post('/auth/password/reset').send({ login: '0412345101', code, newPassword });
      expect(ok.status).toBe(204);
      installer.password = newPassword;
      await signIn(t, installer, 'field');

      // A fresh code is locked after security.passwordResetCodeAttempts wrong answers.
      await post('/auth/password/forgot').send({ login: '0412345101', delivery: 'code' });
      const [second] = await queuedMessages(t, { templateKey: 'auth.password_reset_code', userId: installer.userId });
      const good = String(second.variables.code);
      const bad = good === '999999' ? '888888' : '999999';
      for (let i = 0; i < 5; i += 1) await post('/auth/password/reset').send({ login: '0412345101', code: bad, newPassword: strongPassword() });
      const locked = await post('/auth/password/reset').send({ login: '0412345101', code: good, newPassword: strongPassword() });
      expect(locked.status).toBe(400);
      expect(locked.body.code).toBe('RESET_INVALID');
    });

    it('refuses breached passwords and passwords containing the email name', async () => {
      const { admin } = await createCompanyWithAdmin(t, { admin: { email: 'harriet.sunshine@example.com.au' } });
      await post('/auth/password/forgot').send({ login: admin.email, delivery: 'link' });
      const [message] = await queuedMessages(t, { templateKey: 'auth.password_reset_link', userId: admin.userId });
      const token = tokenFromUrl(String(message.variables.resetUrl));
      for (const newPassword of ['password1234', 'Password123456', 'qwertyuiop12', 'aaaaaaaaaaaaaa', 'harriet.sunshine-2026!']) {
        const res = await post('/auth/password/reset').send({ token, newPassword });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('PASSWORD_POLICY');
      }
      expect((await post('/auth/password/reset').send({ token, newPassword: strongPassword() })).status).toBe(204);
    });
  });

  // ------------------------------------------------------------------ change
  describe('POST /auth/password/change', () => {
    it('checks the current password, keeps this session and signs the others out', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const keep = await signIn(t, admin, 'company');
      const other = await signIn(t, admin, 'company');

      const wrong = await t.http.post(`${API}/auth/password/change`).set(authHeader(keep)).send({ currentPassword: 'Not-The-Password-1', newPassword: strongPassword() });
      expect(wrong.status).toBe(400);
      expect(wrong.body.fieldErrors.currentPassword).toBeDefined();

      const weak = await t.http.post(`${API}/auth/password/change`).set(authHeader(keep)).send({ currentPassword: admin.password, newPassword: 'abc' });
      expect(weak.status).toBe(400);
      expect(weak.body.code).toBe('PASSWORD_POLICY');

      const newPassword = strongPassword();
      const ok = await t.http.post(`${API}/auth/password/change`).set(authHeader(keep)).send({ currentPassword: admin.password, newPassword });
      expect(ok.status).toBe(204);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(keep))).status).toBe(200);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(other))).status).toBe(401);
      expect((await auditActions(t, { action: 'auth.password_changed', actorUserId: admin.userId })).length).toBe(1);
    });

    it('locks the current-password check after five wrong answers and audits each one', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const res = await t.http.post(`${API}/auth/password/change`).set(authHeader(session)).send({ currentPassword: `Not-The-Password-${i}`, newPassword: strongPassword() });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([400, 400, 400, 400, 429, 429]);
      const correct = await t.http.post(`${API}/auth/password/change`).set(authHeader(session)).send({ currentPassword: admin.password, newPassword: strongPassword() });
      expect(correct.status).toBe(429);
      expect((await auditActions(t, { action: 'auth.credential_check_failed', entityId: admin.userId })).length).toBe(5);
    });
  });

  describe('POST /auth/password/confirm', () => {
    it('confirms the password without signing anything out, and locks after repeated wrong answers', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const other = await signIn(t, admin, 'company');
      const confirm = (password: string | null) => t.http.post(`${API}/auth/password/confirm`).set(authHeader(session)).send({ password });
      expect((await t.http.post(`${API}/auth/password/confirm`).send({ password: admin.password })).status).toBe(401);
      expect((await confirm(admin.password)).status).toBe(204);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(other))).status).toBe(200);
      const wrong = await confirm('Not-The-Password-1');
      expect(wrong.status).toBe(400);
      expect(wrong.body.fieldErrors.password).toBeDefined();
      for (let i = 0; i < 3; i += 1) await confirm(`Not-The-Password-${i}`);
      expect((await confirm('Not-The-Password-9')).status).toBe(429);
      expect((await confirm(admin.password)).status).toBe(429);
    });
  });

  // ------------------------------------------------------------------ security summary, recovery
  describe('security (C37)', () => {
    it('summarises MFA, recovery email and password age', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const res = await t.http.get(`${API}/auth/security`).set(authHeader(session));
      expect(res.status).toBe(200);
      expect(res.body.user.fullName).toBe(`${admin.firstName} ${admin.lastName}`);
      expect(res.body.mfa).toMatchObject({ method: 'totp', required: true });
      expect(res.body.passwordChangedAt).toEqual(expect.any(String));
    });

    it('changes the recovery email only after step-up and verification', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const blocked = await t.http.put(`${API}/auth/security/recovery-email`).set(authHeader(session)).send({ email: 'backup@example.com.au' });
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('STEP_UP_REQUIRED');

      await stepUp(t, session);
      const res = await t.http.put(`${API}/auth/security/recovery-email`).set(authHeader(session)).send({ email: 'backup@example.com.au' });
      expect(res.status).toBe(202);
      const [message] = await queuedMessages(t, { templateKey: 'auth.recovery_email_verify', email: 'backup@example.com.au' });
      const token = tokenFromUrl(String(message.variables.verifyUrl));

      const bad = await post('/auth/security/recovery-email/verify').send({ token: 'et_not-a-real-token' });
      expect(bad.status).toBe(400);
      const ok = await post('/auth/security/recovery-email/verify').send({ token });
      expect(ok.status).toBe(204);
      const summary = await t.http.get(`${API}/auth/security`).set(authHeader(session));
      expect(summary.body.recoveryEmailMasked).toMatch(/^b.*@example\.com\.au$/);
      expect((await auditActions(t, { action: 'auth.recovery_email_changed', entityId: admin.userId })).length).toBe(1);
    });

    it('emails a one-time recovery link', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const res = await t.http.post(`${API}/auth/security/recovery-link`).set(authHeader(session));
      expect(res.status).toBe(202);
      const [message] = await queuedMessages(t, { templateKey: 'auth.recovery_link', userId: admin.userId });
      expect(String(message.variables.recoveryUrl)).toContain('token=');
    });
  });

  // ------------------------------------------------------------------ MFA
  describe('MFA enrolment', () => {
    it('enrols a web user who signed in without a factor (enrolment token), then signs in', async () => {
      const company = await createCompany(t);
      const coordinator = await createMember(t, company.id, ['operations_coordinator'], { mfa: false });
      const denied = await post('/auth/login').send({ login: coordinator.email, password: coordinator.password, surface: 'company' });
      expect(denied.body.code).toBe('MFA_ENROLMENT_REQUIRED');
      const enrolmentToken = denied.body.details.enrolmentToken;

      const noAuth = await post('/auth/mfa/enrolments').send({ method: 'totp' });
      expect(noAuth.status).toBe(401);

      const start = await post('/auth/mfa/enrolments').send({ method: 'totp', enrolmentToken });
      expect(start.status).toBe(201);
      expect(start.body.secret).toEqual(expect.any(String));
      expect(start.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);

      const wrong = await post(`/auth/mfa/enrolments/${start.body.enrolmentId}/verify`).send({ code: '000000', enrolmentToken });
      expect(wrong.status).toBe(422);
      expect(wrong.body.code).toBe('INVALID_CODE');

      const verify = await post(`/auth/mfa/enrolments/${start.body.enrolmentId}/verify`).send({ code: totpCode(start.body.secret), enrolmentToken });
      expect(verify.status).toBe(200);
      expect(verify.body.recoveryCodes).toHaveLength(10);

      const reused = await post('/auth/mfa/enrolments').send({ method: 'totp', enrolmentToken });
      expect(reused.status).toBe(401);

      coordinator.totpSecret = start.body.secret;
      await signIn(t, coordinator, 'company');
      expect((await auditActions(t, { action: 'auth.mfa_enrolled', actorUserId: coordinator.userId })).length).toBe(1);
    });

    it('locks a pending enrolment after too many wrong codes', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const start = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(session)).send({ method: 'totp' });
      expect(start.status).toBe(201);
      const statuses: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const res = await t.http.post(`${API}/auth/mfa/enrolments/${start.body.enrolmentId}/verify`).set(authHeader(session)).send({ code: '000000' });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 4)).toEqual([422, 422, 422, 422]);
      expect(statuses[4]).toBe(423);
      const after = await t.http.post(`${API}/auth/mfa/enrolments/${start.body.enrolmentId}/verify`).set(authHeader(session)).send({ code: totpCode(start.body.secret) });
      expect(after.status).toBe(423);
    });

    it('needs step-up to replace an existing factor', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      const blocked = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(session)).send({ method: 'totp' });
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, session);
      const start = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(session)).send({ method: 'totp' });
      expect(start.status).toBe(201);
      const verify = await t.http.post(`${API}/auth/mfa/enrolments/${start.body.enrolmentId}/verify`).set(authHeader(session)).send({ code: totpCode(start.body.secret) });
      expect(verify.status).toBe(200);
      const active = await t.db.systemTx((tx) => tx.select().from(mfaEnrolments).where(and(eq(mfaEnrolments.userId, admin.userId), eq(mfaEnrolments.status, 'active'))));
      expect(active).toHaveLength(1);
      admin.totpSecret = start.body.secret;
      await signIn(t, admin, 'company');
    });

    it('refuses SMS enrolment while SMS MFA is turned off', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id, { mobile: '+61412345202' });
      const session = await signIn(t, installer, 'field');
      const res = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(session)).send({ method: 'sms' });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('SMS_MFA_DISABLED');
    });

    it('offers and accepts SMS codes only for field-only users while SMS MFA is on', async () => {
      await setPlatformSetting(t, 'security.smsMfaEnabled', true);
      try {
        const { company, admin } = await createCompanyWithAdmin(t);
        const web = await signIn(t, admin, 'company');
        const summary = await t.http.get(`${API}/auth/security`).set(authHeader(web));
        expect(summary.body.mfa.smsAvailable).toBe(false);
        await stepUp(t, web);
        const refused = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(web)).send({ method: 'sms' });
        expect(refused.status).toBe(422);
        expect(refused.body.code).toBe('SMS_MFA_DISABLED');

        const installer = await createFieldUser(t, company.id, { mobile: '+61412345203' });
        const field = await signIn(t, installer, 'field');
        const fieldSummary = await t.http.get(`${API}/auth/security`).set(authHeader(field));
        expect(fieldSummary.body.mfa.smsAvailable).toBe(true);
        const sms = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(field)).send({ method: 'sms' });
        expect(sms.status).toBe(201);
        expect(sms.body.method).toBe('sms');
      } finally {
        await setPlatformSetting(t, 'security.smsMfaEnabled', false);
      }
    });

    it('lets a field-only user turn MFA off, but never a web user', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      await enrolTotp(t, installer);
      const field = await signIn(t, installer, 'field');
      const wrong = await t.http.post(`${API}/auth/mfa/disable`).set(authHeader(field)).send({ password: 'Wrong-Password-123', otp: await otpFor(t, installer) });
      expect(wrong.status).toBe(400);
      const ok = await t.http.post(`${API}/auth/mfa/disable`).set(authHeader(field)).send({ password: installer.password, otp: await otpFor(t, installer) });
      expect(ok.status).toBe(204);
      expect((await auditActions(t, { action: 'auth.mfa_disabled', actorUserId: installer.userId })).length).toBe(1);

      const { admin } = await createCompanyWithAdmin(t);
      const web = await signIn(t, admin, 'company');
      const refused = await t.http.post(`${API}/auth/mfa/disable`).set(authHeader(web)).send({ password: admin.password, otp: await otpFor(t, admin) });
      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe('MFA_REQUIRED_BY_POLICY');
    });

    it('asks field users with a factor for their code at sign-in', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      await enrolTotp(t, installer);
      const res = await post('/auth/login').send({ login: installer.email, password: installer.password, surface: 'field', device: installer.device });
      expect(res.body.status).toBe('mfa_required');
    });

    it('rejects a replayed authenticator code', async () => {
      const owner = await createPlatformAdmin(t);
      const code = await otpFor(t, owner);
      const first = await post('/auth/login').send({ login: owner.email, password: owner.password, otp: code, surface: 'platform' });
      expect(first.status).toBe(200);
      const replay = await post('/auth/login').send({ login: owner.email, password: owner.password, otp: code, surface: 'platform' });
      expect(replay.status).toBe(401);
    });

    it('keeps TOTP secrets encrypted at rest', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const start = await t.http.post(`${API}/auth/mfa/enrolments`).set(authHeader(session)).send({ method: 'totp' });
      const [row] = await t.db.systemTx((tx) => tx.select().from(mfaEnrolments).where(eq(mfaEnrolments.id, start.body.enrolmentId)));
      expect(row.secretEnc).not.toContain(start.body.secret);
      expect(generateTotpSecret()).not.toBe(start.body.secret);
    });
  });

  // ------------------------------------------------------------------ device and consent
  describe('field device and consent', () => {
    it('updates the device push token, versions and permission states', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const res = await t.http
        .put(`${API}/auth/device`)
        .set(authHeader(session))
        .send({ pushToken: 'fcm-token-123', appVersion: '1.2.0', osVersion: '15', permissions: { camera: 'granted', location: 'granted', preciseLocation: 'granted', notifications: 'denied' } });
      expect(res.status).toBe(204);
      const [device] = await t.db.systemTx((tx) => tx.select().from(devices).where(eq(devices.installationId, installer.device.installationId)));
      expect(device).toMatchObject({ pushToken: 'fcm-token-123', appVersion: '1.2.0' });
      expect(device.permissions).toMatchObject({ camera: 'granted', notifications: 'denied' });

      const { admin } = await createCompanyWithAdmin(t);
      const web = await signIn(t, admin, 'company');
      const refused = await t.http.put(`${API}/auth/device`).set(authHeader(web)).send({ appVersion: '1.0.0' });
      expect(refused.status).toBe(403);
    });

    it('records the location notice consent once per client request id', async () => {
      const company = await createCompany(t);
      const installer = await createFieldUser(t, company.id);
      const session = await signIn(t, installer, 'field');
      const body = { type: 'location_notice', version: '1', outcome: 'accepted', clientRecordedAt: new Date().toISOString(), clientRequestId: `consent-${installer.userId}` };
      const first = await t.http.post(`${API}/auth/consents`).set(authHeader(session)).send(body);
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ type: 'location_notice', version: '1', outcome: 'accepted' });
      const second = await t.http.post(`${API}/auth/consents`).set(authHeader(session)).send(body);
      expect(second.body.id).toBe(first.body.id);
      const rows = await t.db.systemTx((tx) => tx.select().from(consentRecords).where(eq(consentRecords.userId, installer.userId)));
      expect(rows).toHaveLength(1);
      expect(rows[0].companyId).toBe(company.id);
      expect((await auditActions(t, { action: 'auth.consent_recorded', actorUserId: installer.userId })).length).toBe(1);
    });
  });

  // ------------------------------------------------------------------ administrator reset of a lost authenticator
  describe('AccountService.resetMfa (administrator reset)', () => {
    const actorOf = (session: SignedIn): Actor => ({
      userId: session.user.userId,
      sessionId: session.sessionId,
      surface: session.surface,
      email: session.user.email,
      name: `${session.user.firstName} ${session.user.lastName}`,
      companyId: session.me.company?.id,
      membershipId: session.me.membership?.id,
      permissions: new Map(),
    });
    const reset = (session: SignedIn, userId: string, reason = 'Lost phone') =>
      RequestContext.run({ actor: actorOf(session) }, () => t.app.get(AccountService).resetMfa({ userId, reason }));

    it('lets a company admin reset a member: the factor and sessions end and the next sign-in asks to enrol', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      const member = await createMember(t, company.id, ['operations_coordinator']);
      const memberSession = await signIn(t, member, 'company');
      const adminSession = await signIn(t, admin, 'company');

      const result = await reset(adminSession, member.userId);
      expect(result).toEqual({ factorsRetired: 1, sessionsRevoked: 1 });

      const factors = await t.db.systemTx((tx) => tx.select().from(mfaEnrolments).where(eq(mfaEnrolments.userId, member.userId)));
      expect(factors.every((f) => f.status === 'retired' && f.retiredReason === 'admin_reset')).toBe(true);
      expect((await t.http.get(`${API}/auth/me`).set(authHeader(memberSession))).status).toBe(401);

      const login = await post('/auth/login').send({ login: member.email, password: member.password, surface: 'company', clientApp: 'company-admin' });
      expect(login.status).toBe(409);
      expect(login.body.code).toBe('MFA_ENROLMENT_REQUIRED');
      expect(login.body.details.enrolmentToken).toEqual(expect.any(String));

      const audit = await auditActions(t, { action: 'auth.mfa_reset', entityId: member.userId });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actorUserId: admin.userId, companyId: company.id });
      const [notice] = await queuedMessages(t, { templateKey: 'auth.security_change', userId: member.userId });
      expect(String(notice.variables.change)).toContain('reset your two-step verification');
    });

    it('refuses a person who also belongs to another company, and the admin’s own factor', async () => {
      const first = await createCompanyWithAdmin(t);
      const second = await createCompany(t);
      const shared = await createMember(t, first.company.id, ['operations_coordinator']);
      await createMember(t, second.id, ['operations_coordinator'], { user: shared });
      const adminSession = await signIn(t, first.admin, 'company');
      await expect(reset(adminSession, shared.userId)).rejects.toMatchObject({ code: 'MFA_RESET_NOT_ALLOWED' });
      await expect(reset(adminSession, first.admin.userId)).rejects.toMatchObject({ code: 'MFA_RESET_SELF' });
      const active = await t.db.systemTx((tx) => tx.select().from(mfaEnrolments).where(and(eq(mfaEnrolments.userId, shared.userId), eq(mfaEnrolments.status, 'active'))));
      expect(active).toHaveLength(1);
    });

    it('lets a platform administrator reset another platform administrator', async () => {
      const owner = await createPlatformAdmin(t);
      const other = await createPlatformAdmin(t);
      const ownerSession = await signIn(t, owner, 'platform');
      const result = await reset(ownerSession, other.userId, 'Replaced handset');
      expect(result.factorsRetired).toBe(1);
      const login = await post('/auth/login').send({ login: other.email, password: other.password, surface: 'platform', clientApp: 'super-admin' });
      expect(login.body.code).toBe('MFA_ENROLMENT_REQUIRED');
    });
  });

  it('never exposes password hashes or secrets through me', async () => {
    const { admin } = await createCompanyWithAdmin(t);
    const session = await signIn(t, admin, 'company');
    const me = await t.http.get(`${API}/auth/me`).set(authHeader(session));
    const text = JSON.stringify(me.body);
    expect(text).not.toMatch(/passwordHash|secretEnc|scrypt/);
    const [row] = await t.db.systemTx((tx) => tx.execute(sql`select password_hash from users where id = ${admin.userId}`).then((r: any) => (r.rows ?? r) as any[]));
    expect(String(row.password_hash)).not.toContain(admin.password!);
    void users;
  });
});
