/**
 * Users & access (UI-03): platform team and company administrator lists, invitations (step-up,
 * idempotent create, duplicate email), resend, role change (reason, optimistic concurrency, never on
 * yourself), MFA reset, session revocation, suspension and reactivation of platform users and of company
 * administrators, /platform/roles, /platform/users/approvers (two-person rule), 403 for platform users
 * without platform.users.manage and for company sessions, and audit entries.
 */
import { randomUUID } from 'node:crypto';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { PlatformUsersModule } from '../src/modules/platform-users/platform-users.module';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, queuedMessages, signIn, stepUp, type SignedIn, type TestUser } from './support/auth';
import { openSessions, platformRoleId } from './support/platform-users';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('platform users (UI-03)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let ownerB: TestUser;
  let adminUser: TestUser;
  let admin: SignedIn;
  let finance: SignedIn;
  let viewer: SignedIn;
  let companyAdminUser: TestUser;
  let companyAdmin: SignedIn;
  let companyId: string;
  let viewerRoleId: string;
  let adminRoleId: string;
  const reason = 'Security review by the platform owner';

  const get = (path: string, s: SignedIn = owner) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = owner) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = owner) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, PlatformUsersModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Ava', lastName: 'Cooper' }), 'platform');
    ownerB = await createPlatformAdmin(t, { role: 'platform_owner' });
    adminUser = await createPlatformAdmin(t, { role: 'platform_admin', firstName: 'Nina', lastName: 'Patel' });
    admin = await signIn(t, adminUser, 'platform');
    finance = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    const c = await createCompanyWithAdmin(t);
    companyId = c.company.id;
    companyAdminUser = c.admin;
    companyAdmin = await signIn(t, c.admin, 'company');
    viewerRoleId = await platformRoleId(t, 'platform_viewer');
    adminRoleId = await platformRoleId(t, 'platform_admin');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without platform.users.manage', async () => {
      await get('/platform/users', admin).expect(403);
      await get(`/platform/users/${ownerB.userId}`, admin).expect(403);
      await get('/platform/roles', admin).expect(403);
      await post('/platform/users/invitations', { firstName: 'A', lastName: 'B', email: 'x@example.com.au', platformRoleId: viewerRoleId }, admin).expect(403);
      await post(`/platform/users/${ownerB.userId}/suspend`, { reason }, admin).expect(403);
    });

    it('refuses company sessions', async () => {
      await get('/platform/users', companyAdmin).expect(403);
      await get('/platform/roles', companyAdmin).expect(403);
      await get('/platform/users/approvers?permission=platform.ledger.approve', companyAdmin).expect(403);
    });

    it('requires a recent step-up for changes', async () => {
      const res = await post('/platform/users/invitations', { firstName: 'Step', lastName: 'Up', email: `step-${randomUUID().slice(0, 6)}@example.com.au`, platformRoleId: viewerRoleId }).expect(403);
      expect(res.body.code).toBe('STEP_UP_REQUIRED');
    });
  });

  describe('lists and roles', () => {
    it('lists the platform team with counts and marks the caller', async () => {
      const res = await get('/platform/users?pageSize=100').expect(200);
      const me = res.body.items.find((i: { userId: string }) => i.userId === owner.user.userId);
      expect(me).toMatchObject({ fullName: 'Ava Cooper', roleCode: 'platform_owner', status: 'active', mfaEnrolled: true, isSelf: true });
      expect(res.body.counts.platform).toBeGreaterThanOrEqual(5);
      expect(res.body.counts.companyAdmins).toBeGreaterThanOrEqual(1);
      const filtered = await get(`/platform/users?roleId=${adminRoleId}&q=Patel`).expect(200);
      expect(filtered.body.items.map((i: { userId: string }) => i.userId)).toEqual([adminUser.userId]);
    });

    it('lists company administrators across companies', async () => {
      const res = await get(`/platform/users?tab=company-admins&companyId=${companyId}`).expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({ userId: companyAdminUser.userId, companyId, status: 'active', roleCode: 'company_admin' });
      expect(res.body.items[0].membershipId).toBeTruthy();
    });

    it('validates filters', async () => {
      await get('/platform/users?tab=everyone').expect(400);
      await get('/platform/users?sort=password:asc').expect(400);
    });

    it('lists platform roles with permissions', async () => {
      const res = await get('/platform/roles').expect(200);
      const ownerRole = res.body.find((r: { code: string }) => r.code === 'platform_owner');
      expect(ownerRole.permissions).toContain('platform.users.manage');
      expect(ownerRole.memberCount).toBeGreaterThanOrEqual(2);
    });

    it('shows detail and answers 404 for unknown people', async () => {
      const res = await get(`/platform/users/${adminUser.userId}`).expect(200);
      expect(res.body).toMatchObject({ fullName: 'Nina Patel', isSelf: false, mfa: { enrolled: true } });
      expect(res.body.platform).toMatchObject({ roleCode: 'platform_admin', status: 'active' });
      expect(res.body.activeSessions).toBeGreaterThanOrEqual(1);
      await get(`/platform/users/${randomUUID()}`).expect(404);
      await get('/platform/users/not-a-uuid').expect(404);
    });
  });

  describe('invitations', () => {
    const email = `jordan-${randomUUID().slice(0, 8)}@example.com.au`;
    let invitedId: string;

    beforeAll(async () => {
      await stepUp(t, owner);
    });

    it('validates the form', async () => {
      const res = await post('/platform/users/invitations', { firstName: '', lastName: 'Hale', email: 'nope', platformRoleId: 'x' }).expect(400);
      expect(Object.keys(res.body.fieldErrors ?? {})).toEqual(expect.arrayContaining(['email']));
      const company = await post('/platform/users/invitations', { firstName: 'J', lastName: 'H', email, platformRoleId: randomUUID() }).expect(400);
      expect(company.body.fieldErrors?.platformRoleId).toBeTruthy();
    });

    it('invites a platform user and queues the invitation', async () => {
      const res = await post('/platform/users/invitations', { firstName: 'Jordan', lastName: 'Hale', email: email.toUpperCase(), platformRoleId: viewerRoleId, title: 'Analyst', message: 'Welcome aboard' }).expect(201);
      invitedId = res.body.userId;
      expect(res.body).toMatchObject({ status: 'invited', channel: 'email' });
      expect(res.body.sentToEmail).not.toContain('jordan-');
      const messages = await queuedMessages(t, { email });
      expect(messages.some((m) => m.templateKey === 'auth.invitation')).toBe(true);
      const detail = await get(`/platform/users/${invitedId}`).expect(200);
      expect(detail.body.platform).toMatchObject({ status: 'invited', roleCode: 'platform_viewer', title: 'Analyst', invitedBy: { id: owner.user.userId, name: 'Ava Cooper' } });
      expect(detail.body.platform.invitation.status).toBe('pending');
      const invited = await get('/platform/users?status=invited&pageSize=100').expect(200);
      expect(invited.body.items.some((i: { userId: string }) => i.userId === invitedId)).toBe(true);
      expect(await auditActions(t, { entityId: invitedId, action: 'platform_user.invited' })).toHaveLength(1);
    });

    it('refuses a second invitation for the same person', async () => {
      const res = await post('/platform/users/invitations', { firstName: 'Jordan', lastName: 'Hale', email, platformRoleId: viewerRoleId }).expect(409);
      expect(res.body.code).toBe('EMAIL_IN_USE');
    });

    it('resends a pending invitation and refuses active people', async () => {
      const res = await post(`/platform/users/${invitedId}/invitations/resend`).expect(202);
      expect(res.body.status).toBe('invited');
      const active = await post(`/platform/users/${adminUser.userId}/invitations/resend`).expect(409);
      expect(active.body.code).toBe('ALREADY_ACTIVE');
    });
  });

  describe('role, MFA, sessions and suspension', () => {
    beforeAll(async () => {
      await stepUp(t, owner);
    });

    it('never changes the caller', async () => {
      const detail = await get(`/platform/users/${owner.user.userId}`).expect(200);
      const role = await patch(`/platform/users/${owner.user.userId}`, { platformRoleId: viewerRoleId, reason, rowVersion: detail.body.platform.rowVersion }).expect(403);
      expect(role.body.code).toBe('SELF_CHANGE');
      expect((await post(`/platform/users/${owner.user.userId}/suspend`, { reason })).status).toBe(403);
      expect((await post(`/platform/users/${owner.user.userId}/sessions/revoke`, { reason })).status).toBe(403);
      const mfa = await post(`/platform/users/${owner.user.userId}/mfa/reset`, { reason }).expect(403);
      expect(mfa.body.code).toBe('MFA_RESET_SELF');
    });

    it('changes a role with a reason and optimistic concurrency', async () => {
      const detail = await get(`/platform/users/${adminUser.userId}`).expect(200);
      const rowVersion = detail.body.platform.rowVersion;
      await patch(`/platform/users/${adminUser.userId}`, { platformRoleId: viewerRoleId, rowVersion }).expect(400);
      const res = await patch(`/platform/users/${adminUser.userId}`, { platformRoleId: viewerRoleId, reason, rowVersion }).expect(200);
      expect(res.body.platform).toMatchObject({ roleCode: 'platform_viewer', rowVersion: rowVersion + 1 });
      const stale = await patch(`/platform/users/${adminUser.userId}`, { platformRoleId: adminRoleId, reason, rowVersion }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      await patch(`/platform/users/${adminUser.userId}`, { platformRoleId: adminRoleId, reason, rowVersion: rowVersion + 1 }).expect(200);
      expect(await auditActions(t, { entityId: adminUser.userId, action: 'platform_user.role_changed' })).toHaveLength(2);
    });

    it('revokes every session of a person', async () => {
      admin = await signIn(t, adminUser, 'platform');
      const res = await post(`/platform/users/${adminUser.userId}/sessions/revoke`, { reason }).expect(200);
      expect(res.body.revoked).toBeGreaterThanOrEqual(1);
      expect(await openSessions(t, adminUser.userId)).toBe(0);
      await get('/auth/me', admin).expect(401);
    });

    it('resets MFA of another person', async () => {
      const res = await post(`/platform/users/${adminUser.userId}/mfa/reset`, { reason }).expect(200);
      expect(res.body.factorsRetired).toBe(1);
      const detail = await get(`/platform/users/${adminUser.userId}`).expect(200);
      expect(detail.body.mfa.enrolled).toBe(false);
    });

    it('suspends and reactivates platform access', async () => {
      const suspended = await post(`/platform/users/${ownerB.userId}/suspend`, { reason }).expect(200);
      expect(suspended.body.platform).toMatchObject({ status: 'suspended', suspendedReason: reason });
      const again = await post(`/platform/users/${ownerB.userId}/suspend`, { reason }).expect(409);
      expect(again.body.code).toBe('ALREADY_SUSPENDED');
      const refused = await t.http.post(`${API}/auth/login`).send({ login: ownerB.email, password: ownerB.password, surface: 'platform', clientApp: 'super-admin' });
      expect(refused.status).not.toBe(200);
      const back = await post(`/platform/users/${ownerB.userId}/reactivate`, { reason }).expect(200);
      expect(back.body.platform.status).toBe('active');
      await post(`/platform/users/${ownerB.userId}/reactivate`, { reason }).expect(409);
    });

    it('suspends and reactivates a company administrator (security)', async () => {
      const detail = await get(`/platform/users/${companyAdminUser.userId}`).expect(200);
      const membershipId = detail.body.companyAdminships[0].membershipId;
      const res = await post(`/platform/users/${companyAdminUser.userId}/suspend`, { reason, membershipId }).expect(200);
      expect(res.body.companyAdminships[0]).toMatchObject({ status: 'suspended', suspensionSource: 'platform' });
      await get('/auth/me', companyAdmin).expect(401);
      const listed = await get(`/platform/users?tab=company-admins&companyId=${companyId}&status=suspended`).expect(200);
      expect(listed.body.total).toBe(1);
      const back = await post(`/platform/users/${companyAdminUser.userId}/reactivate`, { reason, membershipId }).expect(200);
      expect(back.body.companyAdminships[0].status).toBe('active');
      const actions = await auditActions(t, { entityId: membershipId });
      expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(['company_admin.suspended', 'company_admin.reactivated']));
      expect(actions.every((a) => a.companyId === companyId)).toBe(true);
      await post(`/platform/users/${companyAdminUser.userId}/suspend`, { reason, membershipId: randomUUID() }).expect(404);
    });

    it('requires a reason', async () => {
      await post(`/platform/users/${ownerB.userId}/suspend`, { reason: '' }).expect(400);
    });
  });

  describe('approvers (two-person rule)', () => {
    it('lists other active holders of the approval permission', async () => {
      const res = await get('/platform/users/approvers?permission=platform.ledger.approve', finance).expect(200);
      const ids = res.body.map((a: { id: string }) => a.id);
      expect(ids).toContain(owner.user.userId);
      expect(ids).not.toContain(finance.user.userId);
      expect(ids).not.toContain(adminUser.userId);
    });

    it('refuses callers who cannot make the request and unknown permissions', async () => {
      await get('/platform/users/approvers?permission=platform.ledger.approve', viewer).expect(403);
      await get('/platform/users/approvers?permission=platform.rules.publish', finance).expect(403);
      await get('/platform/users/approvers?permission=platform.users.manage', owner).expect(400);
    });
  });
});
