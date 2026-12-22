/**
 * Roles & permissions (C26, C50; BRD p4, p4-06). Company Admins list system and custom roles, read the
 * company-grantable catalogue, create, edit and delete custom roles with step-up; system roles are
 * read-only; platform permissions and permissions the editor lacks are refused; edits re-check the role
 * combinations of every holder; other companies' roles are invisible (404) and members without the
 * permission are refused (403).
 */
import { AuthModule } from '../src/modules/auth/auth.module';
import { RolesModule } from '../src/modules/roles/roles.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, signIn, stepUp, type SignedIn, type TestCompany } from './support/auth';
import { roleBody, systemRoleId } from './support/roles';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Roles (e2e)', () => {
  let t: TestApp;
  let company: TestCompany;
  let admin: SignedIn;
  let otherAdmin: SignedIn;
  let reader: SignedIn;
  let outsider: SignedIn;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, RolesModule] });
    const a = await createCompanyWithAdmin(t);
    company = a.company;
    admin = await signIn(t, a.admin, 'company');
    await stepUp(t, admin);
    const b = await createCompanyWithAdmin(t);
    otherAdmin = await signIn(t, b.admin, 'company');
    await stepUp(t, otherAdmin);
    reader = await signIn(t, await createMember(t, company.id, [{ permissions: ['roles.read', 'dashboard.read'] }]), 'company');
    outsider = await signIn(t, await createMember(t, company.id, [{ permissions: ['dashboard.read'] }]), 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  function create(session: SignedIn, body: Record<string, unknown> = roleBody()) {
    return t.http.post(`${API}/roles`).set(authHeader(session)).send(body);
  }

  it('lists system roles first, then own custom roles with member counts; other companies are hidden', async () => {
    const mine = await create(admin, roleBody({ name: 'Alpha scheduler' }));
    expect(mine.status).toBe(201);
    const theirs = await create(otherAdmin, roleBody({ name: 'Other company role' }));
    expect(theirs.status).toBe(201);

    const res = await t.http.get(`${API}/roles`).set(authHeader(admin)).expect(200);
    const names = res.body.map((r: { name: string }) => r.name);
    expect(names).toContain('Company Admin');
    expect(names).toContain('Alpha scheduler');
    expect(names).not.toContain('Other company role');
    const firstCustom = res.body.findIndex((r: { isSystem: boolean }) => !r.isSystem);
    expect(res.body.slice(firstCustom).every((r: { isSystem: boolean }) => !r.isSystem)).toBe(true);
    const adminRole = res.body.find((r: { code: string }) => r.code === 'company_admin');
    expect(adminRole).toMatchObject({ isSystem: true, memberCount: 1, webAccess: true, regulated: true });

    // 404 (not 403) for another company's role id.
    await t.http.get(`${API}/roles/${theirs.body.id}`).set(authHeader(admin)).expect(404);
    await t.http.put(`${API}/roles/${theirs.body.id}`).set(authHeader(admin)).send({ ...roleBody(), rowVersion: 1 }).expect(404);
    await t.http.delete(`${API}/roles/${theirs.body.id}?rowVersion=1`).set(authHeader(admin)).expect(404);
    await t.http.get(`${API}/roles/not-a-uuid`).set(authHeader(admin)).expect(404);
  });

  it('serves the company catalogue without platform permissions, with grant rights', async () => {
    const res = await t.http.get(`${API}/permissions`).set(authHeader(admin)).expect(200);
    expect(res.body.some((p: { code: string }) => p.code.startsWith('platform.'))).toBe(false);
    const capture = res.body.find((p: { code: string }) => p.code === 'evidence.capture');
    expect(capture).toMatchObject({ supportsApp: true, supportsWeb: false, grantableByMe: true });
    const sign = res.body.find((p: { code: string }) => p.code === 'signatures.sign_installer');
    expect(sign).toMatchObject({ regulated: true, credentialTypes: ['cec_installer'] });

    const limited = await t.http.get(`${API}/permissions`).set(authHeader(reader)).expect(200);
    expect(limited.body.find((p: { code: string }) => p.code === 'billing.checkout')?.grantableByMe).toBe(false);
  });

  it('refuses readers and members without the permission (403)', async () => {
    const role = (await t.http.get(`${API}/roles`).set(authHeader(admin)).expect(200)).body[0];
    await t.http.get(`${API}/roles/${role.id}`).set(authHeader(reader)).expect(200);
    await create(reader).expect(403);
    await t.http.get(`${API}/roles/${role.id}`).set(authHeader(outsider)).expect(403);
    await t.http.get(`${API}/permissions`).set(authHeader(outsider)).expect(403);
    await t.http.get(`${API}/roles`).set(authHeader(outsider)).expect(403);
  });

  it('requires step-up to create a role', async () => {
    const fresh = await signIn(t, (await createCompanyWithAdmin(t)).admin, 'company');
    const res = await create(fresh);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('STEP_UP_REQUIRED');
  });

  it('creates a custom role, deny by default, and audits it', async () => {
    const res = await create(
      admin,
      roleBody({
        name: 'Site photographer',
        accessScope: 'assigned',
        webAccess: false,
        appAccess: true,
        grants: [
          { permission: 'jobs.read', web: false, app: true },
          { permission: 'evidence.capture', web: false, app: true },
        ],
      }),
    ).expect(201);
    expect(res.body).toMatchObject({ name: 'Site photographer', kind: 'custom', accessScope: 'assigned', webAccess: false, appAccess: true, canEdit: true, canDelete: true, rowVersion: 1 });
    expect(res.body.grants).toEqual([
      { permission: 'evidence.capture', scope: 'assigned', web: false, app: true },
      { permission: 'jobs.read', scope: 'assigned', web: false, app: true },
    ]);
    expect((await auditActions(t, { entityId: res.body.id })).map((a) => a.action)).toContain('role.created');
  });

  it('rejects duplicate names, platform permissions, unknown keys and unsupported channels', async () => {
    const dup = await create(admin, roleBody({ name: 'company admin' }));
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_ROLE_NAME');

    const bad = await create(
      admin,
      roleBody({
        grants: [
          { permission: 'platform.companies.manage', web: true, app: false },
          { permission: 'made.up', web: true, app: false },
          { permission: 'evidence.capture', web: true, app: false },
        ],
      }),
    );
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('PLATFORM_PERMISSION');
    expect(bad.body.details.problems.map((p: { code: string }) => p.code)).toEqual(['PLATFORM_PERMISSION', 'UNKNOWN_PERMISSION', 'UNSUPPORTED_CHANNEL']);

    const disabled = await create(admin, roleBody({ webAccess: false, appAccess: true, grants: [{ permission: 'jobs.read', web: true, app: false }] }));
    expect(disabled.status).toBe(422);
    expect(disabled.body.code).toBe('CHANNEL_DISABLED');

    const noChannel = await create(admin, roleBody({ webAccess: false, appAccess: false }));
    expect(noChannel.status).toBe(400);
  });

  it('never lets an editor grant permissions they do not hold (403 GRANT_EXCEEDS_OWN)', async () => {
    const manager = await signIn(t, await createMember(t, company.id, [{ permissions: ['roles.manage', 'roles.read', 'jobs.read'] }]), 'company');
    await stepUp(t, manager);
    const res = await create(manager, roleBody({ grants: [{ permission: 'jobs.read', web: true, app: false }, { permission: 'billing.checkout', web: true, app: false }] }));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('GRANT_EXCEEDS_OWN');
    expect(res.body.details.permissions).toEqual(['billing.checkout']);
    await create(manager, roleBody({ grants: [{ permission: 'jobs.read', web: true, app: false }] })).expect(201);
  });

  it('keeps system roles read-only and edits custom roles with optimistic concurrency', async () => {
    const installer = await systemRoleId(t, 'installer');
    const sys = await t.http.put(`${API}/roles/${installer}`).set(authHeader(admin)).send({ ...roleBody(), rowVersion: 1 });
    expect(sys.status).toBe(409);
    expect(sys.body.code).toBe('SYSTEM_ROLE');
    const detail = await t.http.get(`${API}/roles/${installer}`).set(authHeader(admin)).expect(200);
    expect(detail.body.canEdit).toBe(false);

    const role = (await create(admin, roleBody({ name: 'Editable role' })).expect(201)).body;
    const body = { ...roleBody({ name: 'Edited role', grants: [{ permission: 'jobs.read', web: true, app: false }] }), rowVersion: role.rowVersion };
    const saved = await t.http.put(`${API}/roles/${role.id}`).set(authHeader(admin)).send(body).expect(200);
    expect(saved.body).toMatchObject({ name: 'Edited role', rowVersion: role.rowVersion + 1, permissionCount: 1 });
    const stale = await t.http.put(`${API}/roles/${role.id}`).set(authHeader(admin)).send(body);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_VERSION');
  });

  it('re-checks separation of duties for every holder when a role changes (422)', async () => {
    const capture = (await create(admin, roleBody({ name: 'Capture only', webAccess: false, appAccess: true, accessScope: 'assigned', grants: [{ permission: 'evidence.capture', web: false, app: true }] })).expect(201)).body;
    const viewer = (await create(admin, roleBody({ name: 'Viewer role' })).expect(201)).body;
    // A member holding both roles (inserted directly; the team API applies the same rule).
    await createMember(t, company.id, [], { firstName: 'Dual' }).then(async (m) => {
      await t.db.systemTx(async (tx) => {
        const { membershipRoles } = await import('../src/database/schema');
        await tx.insert(membershipRoles).values([
          { companyId: company.id, membershipId: m.membershipId!, roleId: capture.id },
          { companyId: company.id, membershipId: m.membershipId!, roleId: viewer.id },
        ]);
      });
    });
    const res = await t.http
      .put(`${API}/roles/${viewer.id}`)
      .set(authHeader(admin))
      .send({ ...roleBody({ name: 'Viewer role', grants: [{ permission: 'jobs.read', web: true, app: false }, { permission: 'evidence.review', web: true, app: false }] }), rowVersion: viewer.rowVersion });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ROLE_COMBINATION_NOT_ALLOWED');
    expect(res.body.details.rule).toBe('separation_of_duties');
  });

  it('deletes only unused custom roles', async () => {
    const used = (await t.http.get(`${API}/roles`).set(authHeader(admin)).expect(200)).body.find((r: { name: string }) => r.name === 'Viewer role');
    const inUse = await t.http.delete(`${API}/roles/${used.id}?rowVersion=${used.rowVersion}`).set(authHeader(admin));
    expect(inUse.status).toBe(409);
    expect(inUse.body.code).toBe('ROLE_IN_USE');

    const spare = (await create(admin, roleBody({ name: 'Spare role' })).expect(201)).body;
    await t.http.delete(`${API}/roles/${spare.id}?rowVersion=${spare.rowVersion}`).set(authHeader(admin)).expect(204);
    await t.http.get(`${API}/roles/${spare.id}`).set(authHeader(admin)).expect(404);
    const sys = await t.http.delete(`${API}/roles/${await systemRoleId(t, 'finance')}?rowVersion=1`).set(authHeader(admin));
    expect(sys.body.code).toBe('SYSTEM_ROLE');
  });

  it('previews effective permissions, credential needs and combination problems', async () => {
    const installer = await systemRoleId(t, 'installer');
    const reviewer = await systemRoleId(t, 'reviewer');
    const one = await t.http.get(`${API}/roles/effective-permissions?roleIds=${installer}`).set(authHeader(admin)).expect(200);
    expect(one.body).toMatchObject({ appAvailable: true, requiredCredentialTypes: ['cec_installer'], combinationProblem: null });
    expect(one.body.groups.find((g: { module: string }) => g.module === 'Evidence')?.allowed).toBe(true);

    const both = await t.http.get(`${API}/roles/effective-permissions?roleIds=${installer},${reviewer}`).set(authHeader(admin)).expect(200);
    expect(both.body.combinationProblem).toEqual(expect.any(String));

    const webOnly = await t.http.get(`${API}/roles/${installer}/effective-permissions?app=false`).set(authHeader(admin)).expect(200);
    expect(webOnly.body.groups.find((g: { module: string }) => g.module === 'Evidence')?.allowed ?? false).toBe(false);

    const theirs = (await create(otherAdmin, roleBody({ name: 'Hidden role' })).expect(201)).body;
    await t.http.get(`${API}/roles/effective-permissions?roleIds=${theirs.id}`).set(authHeader(admin)).expect(404);
    await t.http.get(`${API}/roles/effective-permissions?roleIds=${installer}`).set(authHeader(outsider)).expect(403);
  });
});
