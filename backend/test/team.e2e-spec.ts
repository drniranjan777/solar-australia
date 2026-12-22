/**
 * Team members, invitations and credentials (C24, C25, UI-CA-04, T04; BRD p4, p5, p4-06). Covers the
 * list with filters, seats and credential alerts; invitations with role, channel, seat and credential
 * rules; credential documents through /files/uploads with the content scan; edits with step-up, own
 * access, grant rights and the last Company Admin; suspend, reactivate and remove with open
 * assignments; MFA reset; tenant isolation (404) and missing permissions (403).
 */
import * as crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { companies, credentials, fileAccessLog, notifications, sessions } from '../src/database/schema';
import { COMPANY_PERMISSIONS } from '../src/common/auth/permissions';
import { AuthModule } from '../src/modules/auth/auth.module';
import { TeamJobs } from '../src/modules/team/team.jobs';
import { TeamModule } from '../src/modules/team/team.module';
import {
  auditActions,
  authHeader,
  createCompanyWithAdmin,
  createFieldUser,
  createMember,
  queuedMessages,
  signIn,
  stepUp,
  type SignedIn,
  type TestCompany,
  type TestUser,
} from './support/auth';
import { createActivePlan, subscribe } from './support/plans';
import { systemRoleId } from './support/roles';
import { assignToOpenJob, closeAssignments, credentialRows, eicarPdf, inFuture, inviteBody, membershipRow, pdfFile, sha256, uploadDocument } from './support/team';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Team (e2e)', () => {
  let t: TestApp;
  let company: TestCompany;
  let adminUser: TestUser;
  let admin: SignedIn;
  let other: { company: TestCompany; admin: SignedIn; memberId: string };
  let viewer: SignedIn;
  let outsider: SignedIn;
  let roles: Record<string, string>;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, TeamModule] });
    const a = await createCompanyWithAdmin(t);
    company = a.company;
    adminUser = a.admin;
    admin = await signIn(t, adminUser, 'company');
    await stepUp(t, admin);
    const b = await createCompanyWithAdmin(t);
    other = { company: b.company, admin: await signIn(t, b.admin, 'company'), memberId: b.admin.membershipId! };
    viewer = await signIn(t, await createMember(t, company.id, [{ permissions: ['team.read', 'dashboard.read'] }], { firstName: 'Vera' }), 'company');
    outsider = await signIn(t, await createMember(t, company.id, [{ permissions: ['dashboard.read'] }]), 'company');
    roles = {};
    for (const code of ['company_admin', 'operations_coordinator', 'reviewer', 'installer', 'designer', 'finance']) roles[code] = await systemRoleId(t, code);
  });

  afterAll(async () => {
    await t?.close();
  });

  const invite = (session: SignedIn, body: Record<string, unknown>) => t.http.post(`${API}/team/invitations`).set(authHeader(session)).send(body);

  // ---------------------------------------------------------------- list and detail

  it('lists the company’s members with roles, access, seats and filters; other companies are hidden', async () => {
    const field = await createFieldUser(t, company.id, { firstName: 'Fergus', lastName: 'Fielding' });
    const res = await t.http.get(`${API}/team/members`).set(authHeader(admin)).expect(200);
    const ids = res.body.items.map((m: { id: string }) => m.id);
    expect(ids).toContain(adminUser.membershipId);
    expect(ids).toContain(field.membershipId);
    expect(ids).not.toContain(other.memberId);
    expect(res.body.meta.seats).toMatchObject({ used: expect.any(Number), limit: null });
    const fergus = res.body.items.find((m: { id: string }) => m.id === field.membershipId);
    expect(fergus).toMatchObject({ loginAccess: 'mobile', credentialStatus: 'missing', status: 'active', initials: 'FF' });
    expect(res.body.items.find((m: { id: string }) => m.id === adminUser.membershipId)).toMatchObject({ isSelf: true, credentialStatus: 'not_applicable' });

    const filtered = await t.http.get(`${API}/team/members?roleId=${roles.installer}&access=mobile&credential=missing`).set(authHeader(viewer)).expect(200);
    expect(filtered.body.items.map((m: { id: string }) => m.id)).toEqual([field.membershipId]);
    const searched = await t.http.get(`${API}/team/members?q=fergus`).set(authHeader(admin)).expect(200);
    expect(searched.body.total).toBe(1);
    const bad = await t.http.get(`${API}/team/members?sort=salary:asc`).set(authHeader(admin));
    expect(bad.status).toBe(400);

    await t.http.get(`${API}/team/members`).set(authHeader(outsider)).expect(403);
  });

  it('shows member detail to readers and hides other companies’ members (404)', async () => {
    const res = await t.http.get(`${API}/team/members/${adminUser.membershipId}`).set(authHeader(viewer)).expect(200);
    expect(res.body).toMatchObject({ isCompanyAdmin: true, rowVersion: expect.any(Number), credentials: [], invitation: null });
    await t.http.get(`${API}/team/members/${other.memberId}`).set(authHeader(admin)).expect(404);
    await t.http.patch(`${API}/team/members/${other.memberId}`).set(authHeader(admin)).send({ rowVersion: 1, jobTitle: 'x' }).expect(404);
    await t.http.post(`${API}/team/members/${other.memberId}/suspend`).set(authHeader(admin)).send({ reason: 'Not ours' }).expect(404);
    await t.http.get(`${API}/team/members/${other.memberId}/open-assignments`).set(authHeader(admin)).expect(404);
    await t.http.get(`${API}/team/members/${adminUser.membershipId}`).set(authHeader(outsider)).expect(403);
  });

  // ---------------------------------------------------------------- invitations

  it('keeps invitations open in a restricted (expired) company but pauses them while suspended (C24)', async () => {
    const c = await createCompanyWithAdmin(t);
    const setStatus = (status: 'active' | 'expired' | 'suspended') =>
      t.db.systemTx((tx) =>
        tx
          .update(companies)
          .set({ status, suspendedAt: status === 'suspended' ? new Date() : null, suspendedReason: status === 'suspended' ? 'payment_overdue' : null })
          .where(eq(companies.id, c.company.id)),
      );
    const coordinator = roles.operations_coordinator;
    try {
      await setStatus('expired');
      const expired = await signIn(t, c.admin, 'company');
      const options = await t.http.get(`${API}/team/invite-options`).set(authHeader(expired)).expect(200);
      expect(options.body.blockers.map((b: { code: string }) => b.code)).not.toContain('COMPANY_RESTRICTED');
      await invite(expired, inviteBody([coordinator])).expect(201);

      await setStatus('suspended');
      const suspended = await signIn(t, c.admin, 'company');
      const paused = await t.http.get(`${API}/team/invite-options`).set(authHeader(suspended)).expect(200);
      expect(paused.body.blockers.map((b: { code: string }) => b.code)).toContain('COMPANY_RESTRICTED');
      const refused = await invite(suspended, inviteBody([coordinator])).expect(403);
      expect(refused.body.code).toBe('COMPANY_RESTRICTED');
    } finally {
      await setStatus('active');
    }
  });

  it('invites a web member, queues the invitation and blocks a second invitation', async () => {
    const body = inviteBody([roles.operations_coordinator]);
    const res = await invite(admin, body).expect(201);
    expect(res.body).toMatchObject({ memberId: expect.any(String), invitationId: expect.any(String), channel: 'email', sentToMobile: null });
    expect(res.body.sentToEmail).not.toBe(body.email);
    const messages = await queuedMessages(t, { templateKey: 'auth.invitation', email: String(body.email) });
    expect(messages.length).toBe(1);

    const detail = await t.http.get(`${API}/team/members/${res.body.memberId}`).set(authHeader(admin)).expect(200);
    expect(detail.body).toMatchObject({ status: 'invited', displayStatus: 'invited', loginAccess: 'web', jobTitle: 'Coordinator' });
    expect(detail.body.invitation).toMatchObject({ id: res.body.invitationId, status: 'pending' });
    expect((await auditActions(t, { entityId: res.body.memberId })).map((a) => a.action)).toContain('member.invited');

    const again = await invite(admin, { ...body });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_MEMBER');

    // Resend and withdraw; another company can't reach the invitation (404).
    await t.http.post(`${API}/team/invitations/${res.body.invitationId}/resend`).set(authHeader(other.admin)).expect(404);
    const resent = await t.http.post(`${API}/team/invitations/${res.body.invitationId}/resend`).set(authHeader(admin)).expect(200);
    expect(resent.body.invitationId).not.toBe(res.body.invitationId);
    await t.http.delete(`${API}/team/invitations/${resent.body.invitationId}`).set(authHeader(admin)).expect(204);
    const closed = await t.http.delete(`${API}/team/invitations/${resent.body.invitationId}`).set(authHeader(admin));
    expect(closed.body.code).toBe('INVITATION_CLOSED');
  });

  it('validates contact details and the roles’ channels', async () => {
    const noEmail = await invite(admin, inviteBody([roles.operations_coordinator], { email: null, mobile: '0491 570 156' }));
    expect(noEmail.status).toBe(400);
    const webInstaller = await invite(admin, inviteBody([roles.installer], { loginAccess: 'web' }));
    expect(webInstaller.status).toBe(422);
    expect(webInstaller.body.code).toBe('ACCESS_NOT_ALLOWED_BY_ROLES');
    const badMobile = await invite(admin, inviteBody([roles.operations_coordinator], { mobile: '12345' }));
    expect(badMobile.status).toBe(400);
  });

  it('refuses role combinations outside the settings (422 ROLE_COMBINATION_NOT_ALLOWED)', async () => {
    const res = await invite(admin, inviteBody([roles.operations_coordinator, roles.reviewer]));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('ROLE_COMBINATION_NOT_ALLOWED');
  });

  it('never lets an inviter grant more than they hold (403 GRANT_EXCEEDS_OWN)', async () => {
    const inviter = await signIn(t, await createMember(t, company.id, [{ permissions: ['team.invite', 'team.read', 'jobs.read'] }]), 'company');
    const res = await invite(inviter, inviteBody([roles.finance]));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('GRANT_EXCEEDS_OWN');
    const options = await t.http.get(`${API}/team/invite-options`).set(authHeader(inviter)).expect(200);
    expect(options.body.roles.find((r: { id: string }) => r.id === roles.finance).grantableByMe).toBe(false);
    expect(options.body.canVerifyCredentials).toBe(false);
    await t.http.get(`${API}/team/invite-options`).set(authHeader(viewer)).expect(403);
    await invite(viewer, inviteBody([roles.operations_coordinator])).expect(403);
  });

  it('requires the installer credential and verifies it only with a clean document', async () => {
    const mobile = `+614915${String(Date.now()).slice(-5)}`;
    const base = { loginAccess: 'mobile', email: null, mobile };
    const missing = await invite(admin, inviteBody([roles.installer], base));
    expect(missing.status).toBe(422);
    expect(missing.body.code).toBe('CREDENTIAL_REQUIRED');
    expect(missing.body.details.types).toEqual(['cec_installer']);

    const credential = { type: 'cec_installer', number: 'DEMO-4401', scope: 'pv_battery', expiresOn: inFuture(400), status: 'verified' };
    const noDoc = await invite(admin, inviteBody([roles.installer], { ...base, credentials: [credential] }));
    expect(noDoc.status).toBe(422);
    expect(noDoc.body.code).toBe('DOCUMENT_REQUIRED');

    const infected = await uploadDocument(t, admin, eicarPdf());
    expect(infected).toMatchObject({ status: 'failed', scanStatus: 'rejected' });
    const rejected = await invite(admin, inviteBody([roles.installer], { ...base, credentials: [{ ...credential, fileId: infected.fileId }] }));
    expect(rejected.body.code).toBe('UPLOAD_NOT_READY');

    const clean = await uploadDocument(t, admin, pdfFile());
    expect(clean).toMatchObject({ status: 'verified', scanStatus: 'clean' });
    const ok = await invite(admin, inviteBody([roles.installer], { ...base, credentials: [{ ...credential, fileId: clean.fileId }] })).expect(201);
    expect(ok.body.channel).toBe('sms');
    const [row] = await credentialRows(t, ok.body.memberId);
    expect(row).toMatchObject({ status: 'verified', verifiedBy: adminUser.userId, evidenceScanStatus: 'clean', number: 'DEMO-4401' });

    // The same upload can't be attached twice.
    const reuse = await invite(admin, inviteBody([roles.installer], { ...base, mobile: `+614916${String(Date.now()).slice(-5)}`, credentials: [{ ...credential, number: 'DEMO-4402', fileId: clean.fileId }] }));
    expect(reuse.body.code).toBe('UPLOAD_NOT_READY');

    const detail = await t.http.get(`${API}/team/members/${ok.body.memberId}`).set(authHeader(admin)).expect(200);
    expect(detail.body.requiredCredentialTypes).toEqual(['cec_installer']);
    expect(detail.body.credentials[0]).toMatchObject({ displayStatus: 'verified', required: true, document: { scanStatus: 'clean' } });

    // Signed document link, logged in file_access_log; another company gets 404.
    const link = await t.http.get(`${API}/team/members/${ok.body.memberId}/credentials/${row.id}/document`).set(authHeader(viewer)).expect(200);
    expect(link.body).toMatchObject({ url: expect.any(String), expiresAt: expect.any(String) });
    const logged = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(and(eq(fileAccessLog.resourceId, row.id), eq(fileAccessLog.resourceType, 'credential_file'))));
    expect(logged.length).toBe(1);
    await t.http.get(`${API}/team/members/${ok.body.memberId}/credentials/${row.id}/document`).set(authHeader(other.admin)).expect(404);
  });

  it('checks upload size, checksum, type and ownership', async () => {
    const file = pdfFile();
    const tooBig = await t.http.post(`${API}/files/uploads`).set(authHeader(admin)).send({ purpose: 'credential_document', fileName: 'a.pdf', contentType: 'application/pdf', sizeBytes: 11 * 1024 * 1024, sha256: sha256(file) });
    expect(tooBig.body.code).toBe('FILE_TOO_LARGE');
    const exe = await t.http.post(`${API}/files/uploads`).set(authHeader(admin)).send({ purpose: 'credential_document', fileName: 'a.exe', contentType: 'application/x-msdownload', sizeBytes: 10, sha256: sha256(file) });
    expect(exe.body.code).toBe('CONTENT_TYPE_REJECTED');

    const created = await t.http.post(`${API}/files/uploads`).set(authHeader(admin)).send({ purpose: 'credential_document', fileName: 'a.pdf', contentType: 'application/pdf', sizeBytes: file.length, sha256: '0'.repeat(64) }).expect(201);
    await t.http.put(`${API}/files/uploads/${created.body.fileId}/content`).set(authHeader(other.admin)).attach('file', file, 'a.pdf').expect(404);
    const sent = await t.http.put(`${API}/files/uploads/${created.body.fileId}/content`).set(authHeader(admin)).attach('file', file, 'a.pdf').expect(200);
    expect(sent.body).toMatchObject({ status: 'failed', scanStatus: 'rejected' });

    const png = await uploadDocument(t, admin, pdfFile(), { contentType: 'image/png', fileName: 'fake.png' });
    expect(png).toMatchObject({ status: 'failed', failureReason: expect.stringContaining('do not match') });
    await t.http.post(`${API}/files/uploads`).set(authHeader(viewer)).send({ purpose: 'credential_document', fileName: 'a.pdf', contentType: 'application/pdf', sizeBytes: 10, sha256: sha256(file) }).expect(403);
  });

  it('enforces the plan user limit for invitations and reactivation', async () => {
    const c = await createCompanyWithAdmin(t);
    const s = await signIn(t, c.admin, 'company');
    await stepUp(t, s);
    const plan = await createActivePlan(t, { userLimit: 50 });
    await subscribe(t, c.company.id, plan, { seatLimit: 2 });
    const suspended = await createMember(t, c.company.id, ['operations_coordinator'], { status: 'suspended' });
    await invite(s, inviteBody([roles.operations_coordinator])).expect(201);
    const full = await invite(s, inviteBody([roles.operations_coordinator]));
    expect(full.status).toBe(409);
    expect(full.body.code).toBe('SEAT_LIMIT');
    const options = await t.http.get(`${API}/team/invite-options`).set(authHeader(s)).expect(200);
    expect(options.body.seats).toEqual({ used: 2, limit: 2 });
    expect(options.body.blockers.map((b: { code: string }) => b.code)).toContain('SEAT_LIMIT');
    const reactivate = await t.http.post(`${API}/team/members/${suspended.membershipId}/reactivate`).set(authHeader(s)).send({});
    expect(reactivate.body.code).toBe('SEAT_LIMIT');
  });

  // ---------------------------------------------------------------- edits

  it('edits roles and access with step-up, never one’s own, and revokes the lost channel’s sessions', async () => {
    const self = await t.http.patch(`${API}/team/members/${adminUser.membershipId}`).set(authHeader(admin)).send({ rowVersion: 1, roleIds: [roles.finance] });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_CHANGE');

    const designerUser = await createMember(t, company.id, ['designer'], { webAccess: true, appAccess: true });
    const designer = await signIn(t, designerUser, 'company');
    const before = await t.http.get(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(admin)).expect(200);

    const fresh = await signIn(t, adminUser, 'company');
    const needsStepUp = await t.http.patch(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(fresh)).send({ rowVersion: before.body.rowVersion, loginAccess: 'mobile' });
    expect(needsStepUp.body.code).toBe('STEP_UP_REQUIRED');

    const saved = await t.http
      .patch(`${API}/team/members/${designerUser.membershipId}`)
      .set(authHeader(admin))
      .send({ rowVersion: before.body.rowVersion, loginAccess: 'mobile', jobTitle: 'System designer' })
      .expect(200);
    expect(saved.body).toMatchObject({ loginAccess: 'mobile', jobTitle: 'System designer', rowVersion: before.body.rowVersion + 1 });
    const [session] = await t.db.systemTx((tx) => tx.select().from(sessions).where(eq(sessions.id, designer.sessionId)));
    expect(session.revokedReason).toBe('admin_revoked');
    await t.http.get(`${API}/team/members`).set(authHeader(designer)).expect(401);

    const stale = await t.http.patch(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(admin)).send({ rowVersion: before.body.rowVersion, jobTitle: 'Again' });
    expect(stale.body.code).toBe('STALE_VERSION');

    const combo = await t.http.patch(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(admin)).send({ rowVersion: saved.body.rowVersion, roleIds: [roles.designer, roles.reviewer] });
    expect(combo.body.code).toBe('ROLE_COMBINATION_NOT_ALLOWED');

    const locked = await t.http.patch(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(admin)).send({ rowVersion: saved.body.rowVersion, email: 'new.address@example.test' });
    expect(locked.body.code).toBe('IDENTITY_LOCKED');

    await t.http.patch(`${API}/team/members/${designerUser.membershipId}`).set(authHeader(viewer)).send({ rowVersion: saved.body.rowVersion, jobTitle: 'x' }).expect(403);
  });

  it('keeps an active Company Admin and refuses changes to members who outrank the caller', async () => {
    const c = await createCompanyWithAdmin(t);
    // A manager holding every company permission through a custom role (not the Company Admin role).
    const everything = COMPANY_PERMISSIONS.map((p) => [p.code, p.scopes.includes('company') ? 'company' : 'assigned'] as [string, 'company' | 'assigned']);
    const manager = await signIn(t, await createMember(t, c.company.id, [{ permissions: everything }]), 'company');
    await stepUp(t, manager);
    const last = await t.http.post(`${API}/team/members/${c.admin.membershipId}/suspend`).set(authHeader(manager)).send({ reason: 'Testing the rule' });
    expect(last.status).toBe(409);
    expect(last.body.code).toBe('LAST_COMPANY_ADMIN');

    const limited = await signIn(t, await createMember(t, c.company.id, [{ permissions: ['team.manage', 'team.read'] }]), 'company');
    await stepUp(t, limited);
    const outranked = await t.http.post(`${API}/team/members/${c.admin.membershipId}/suspend`).set(authHeader(limited)).send({ reason: 'Testing the rule' });
    expect(outranked.body.code).toBe('MEMBER_OUTRANKS');
  });

  it('guards invitee identity edits, resend and withdraw with step-up and the outranks rule (review fix)', async () => {
    const c = await createCompanyWithAdmin(t);
    const owner = await signIn(t, c.admin, 'company');
    await stepUp(t, owner);
    const pending = await invite(owner, inviteBody([roles.company_admin])).expect(201);
    const detail = await t.http.get(`${API}/team/members/${pending.body.memberId}`).set(authHeader(owner)).expect(200);

    // A lower-privileged manager can't redirect a Company Admin invitation to their own address.
    const limited = await signIn(t, await createMember(t, c.company.id, [{ permissions: ['team.read', 'team.manage', 'team.invite'] }]), 'company');
    const noStepUp = await t.http.patch(`${API}/team/members/${pending.body.memberId}`).set(authHeader(limited)).send({ rowVersion: detail.body.rowVersion, email: 'attacker@example.test' });
    expect(noStepUp.status).toBe(403);
    expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');
    await stepUp(t, limited);
    const outranked = await t.http.patch(`${API}/team/members/${pending.body.memberId}`).set(authHeader(limited)).send({ rowVersion: detail.body.rowVersion, email: 'attacker@example.test' });
    expect(outranked.status).toBe(403);
    expect(outranked.body.code).toBe('MEMBER_OUTRANKS');
    const renamed = await t.http.patch(`${API}/team/members/${pending.body.memberId}`).set(authHeader(limited)).send({ rowVersion: detail.body.rowVersion, firstName: 'Mallory' });
    expect(renamed.body.code).toBe('MEMBER_OUTRANKS');
    expect(await queuedMessages(t, { templateKey: 'auth.invitation', email: 'attacker@example.test' })).toHaveLength(0);
    const resend = await t.http.post(`${API}/team/invitations/${pending.body.invitationId}/resend`).set(authHeader(limited));
    expect(resend.body.code).toBe('MEMBER_OUTRANKS');
    const withdraw = await t.http.delete(`${API}/team/invitations/${pending.body.invitationId}`).set(authHeader(limited));
    expect(withdraw.body.code).toBe('MEMBER_OUTRANKS');

    // The owner (stepped up, holding everything) can still correct the invitee's details.
    const fixed = await t.http.patch(`${API}/team/members/${pending.body.memberId}`).set(authHeader(owner)).send({ rowVersion: detail.body.rowVersion, firstName: 'Corrected', email: `corrected.${Date.now()}@example.test` }).expect(200);
    expect(fixed.body.firstName).toBe('Corrected');

    // Names of an active member are the person's own: no company can rename them.
    const active = await createMember(t, c.company.id, ['operations_coordinator']);
    const activeDetail = await t.http.get(`${API}/team/members/${active.membershipId}`).set(authHeader(owner)).expect(200);
    const locked = await t.http.patch(`${API}/team/members/${active.membershipId}`).set(authHeader(owner)).send({ rowVersion: activeDetail.body.rowVersion, firstName: 'Renamed' });
    expect(locked.status).toBe(422);
    expect(locked.body.code).toBe('IDENTITY_LOCKED');
  });

  it('never lets one company rename a person who also belongs to another company (IDENTITY_SHARED)', async () => {
    const a = await createCompanyWithAdmin(t);
    const b = await createCompanyWithAdmin(t);
    const adminA = await signIn(t, a.admin, 'company');
    const adminB = await signIn(t, b.admin, 'company');
    await stepUp(t, adminB);
    const person = await createMember(t, a.company.id, ['operations_coordinator'], { firstName: 'Shared', status: 'invited' });
    const inB = await createMember(t, b.company.id, ['operations_coordinator'], { user: person, status: 'invited' });
    const detailB = await t.http.get(`${API}/team/members/${inB.membershipId}`).set(authHeader(adminB)).expect(200);
    const res = await t.http.patch(`${API}/team/members/${inB.membershipId}`).set(authHeader(adminB)).send({ rowVersion: detailB.body.rowVersion, firstName: 'Renamed', lastName: 'ByB' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('IDENTITY_SHARED');
    const seenByA = await t.http.get(`${API}/team/members/${person.membershipId}`).set(authHeader(adminA)).expect(200);
    expect(seenByA.body.firstName).toBe('Shared');
  });

  it('needs step-up to create a credential that is already verified (invite and add credential)', async () => {
    const fresh = await signIn(t, adminUser, 'company');
    const installer = await createFieldUser(t, company.id, { firstName: 'Iris' });
    const doc = await uploadDocument(t, admin);
    const add = await t.http
      .post(`${API}/team/members/${installer.membershipId}/credentials`)
      .set(authHeader(fresh))
      .send({ type: 'white_card', number: 'WC-SU1', expiresOn: inFuture(300), status: 'verified', fileId: doc.fileId });
    expect(add.status).toBe(403);
    expect(add.body.code).toBe('STEP_UP_REQUIRED');
    // Adding it as pending needs no step-up.
    const doc2 = await uploadDocument(t, admin);
    await t.http
      .post(`${API}/team/members/${installer.membershipId}/credentials`)
      .set(authHeader(fresh))
      .send({ type: 'white_card', number: 'WC-SU2', expiresOn: inFuture(300), status: 'pending', fileId: doc2.fileId })
      .expect(201);

    const doc3 = await uploadDocument(t, admin);
    const credential = { type: 'cec_installer', number: 'DEMO-4499', scope: 'pv', expiresOn: inFuture(400), status: 'verified', fileId: doc3.fileId };
    const invited = await invite(fresh, inviteBody([roles.installer], { loginAccess: 'mobile', email: null, mobile: `+614917${String(Date.now()).slice(-5)}`, credentials: [credential] }));
    expect(invited.status).toBe(403);
    expect(invited.body.code).toBe('STEP_UP_REQUIRED');
  });

  it('suspends (signing out), reactivates, and removes only once open assignments are reassigned', async () => {
    const memberUser = await createMember(t, company.id, ['operations_coordinator'], { firstName: 'Olive' });
    const member = await signIn(t, memberUser, 'company');
    const suspended = await t.http.post(`${API}/team/members/${memberUser.membershipId}/suspend`).set(authHeader(admin)).send({ reason: 'Extended leave' }).expect(200);
    expect(suspended.body).toMatchObject({ sessionsRevoked: 1, member: { status: 'suspended', displayStatus: 'suspended', suspendedReason: 'Extended leave' } });
    await t.http.get(`${API}/team/members`).set(authHeader(member)).expect(401);
    const twice = await t.http.post(`${API}/team/members/${memberUser.membershipId}/suspend`).set(authHeader(admin)).send({ reason: 'Again please' });
    expect(twice.body.code).toBe('ALREADY_SUSPENDED');
    await t.http.post(`${API}/team/members/${memberUser.membershipId}/reactivate`).set(authHeader(admin)).send({}).expect(200);

    const job = await assignToOpenJob(t, company.id, memberUser);
    const open = await t.http.get(`${API}/team/members/${memberUser.membershipId}/open-assignments`).set(authHeader(viewer)).expect(200);
    expect(open.body).toMatchObject({ jobs: 1, items: [{ kind: 'job_team', jobNumber: job.jobNumber }] });
    const list = await t.http.get(`${API}/team/members?q=olive`).set(authHeader(admin)).expect(200);
    expect(list.body.items[0].openJobs).toBe(1);

    const blocked = await t.http.post(`${API}/team/members/${memberUser.membershipId}/remove`).set(authHeader(admin)).send({ reason: 'Left the business' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('OPEN_ASSIGNMENTS');
    expect(blocked.body.details.jobs).toEqual([job.jobNumber]);

    await closeAssignments(t, memberUser.membershipId!);
    await t.http.post(`${API}/team/members/${memberUser.membershipId}/remove`).set(authHeader(admin)).send({ reason: 'Left the business' }).expect(204);
    expect(await membershipRow(t, memberUser.membershipId!)).toMatchObject({ status: 'removed', removedReason: 'Left the business' });
    await t.http.get(`${API}/team/members/${memberUser.membershipId}`).set(authHeader(admin)).expect(404);
    const self = await t.http.post(`${API}/team/members/${adminUser.membershipId}/remove`).set(authHeader(admin)).send({ reason: 'Leaving myself' });
    expect(self.body.code).toBe('SELF_CHANGE');

    // A removed person can be invited again.
    const again = await invite(admin, inviteBody([roles.operations_coordinator], { email: memberUser.email })).expect(201);
    expect(again.body.memberId).toBe(memberUser.membershipId);
  });

  it('resets another member’s two-step verification with step-up, never one’s own', async () => {
    const memberUser = await createMember(t, company.id, ['finance']);
    const res = await t.http.post(`${API}/team/members/${memberUser.membershipId}/mfa/reset`).set(authHeader(admin)).send({ reason: 'Lost phone' }).expect(200);
    expect(res.body.factorsRetired).toBe(1);
    const self = await t.http.post(`${API}/team/members/${adminUser.membershipId}/mfa/reset`).set(authHeader(admin)).send({ reason: 'Lost phone' });
    expect(self.status).toBe(403);
    await t.http.post(`${API}/team/members/${memberUser.membershipId}/mfa/reset`).set(authHeader(viewer)).send({ reason: 'Lost phone' }).expect(403);
  });

  it('adds, verifies and revokes credentials; members never verify their own', async () => {
    const installer = await createFieldUser(t, company.id, { firstName: 'Ike' });
    const clean = await uploadDocument(t, admin);
    const added = await t.http
      .post(`${API}/team/members/${installer.membershipId}/credentials`)
      .set(authHeader(admin))
      .send({ type: 'cec_installer', number: 'DEMO-5501', scope: 'pv', expiresOn: inFuture(20), status: 'pending', fileId: clean.fileId })
      .expect(201);
    expect(added.body).toMatchObject({ status: 'pending', displayStatus: 'pending', required: true });

    const verified = await t.http
      .patch(`${API}/team/members/${installer.membershipId}/credentials/${added.body.id}`)
      .set(authHeader(admin))
      .send({ rowVersion: added.body.rowVersion, status: 'verified' })
      .expect(200);
    expect(verified.body).toMatchObject({ status: 'verified', displayStatus: 'expiring', verifiedBy: { id: adminUser.userId } });
    const list = await t.http.get(`${API}/team/members?credential=expiring`).set(authHeader(admin)).expect(200);
    expect(list.body.items.map((m: { id: string }) => m.id)).toContain(installer.membershipId);
    expect(list.body.meta.credentialAlerts.some((a: { memberId: string }) => a.memberId === installer.membershipId)).toBe(true);

    const noReason = await t.http.patch(`${API}/team/members/${installer.membershipId}/credentials/${added.body.id}`).set(authHeader(admin)).send({ rowVersion: verified.body.rowVersion, status: 'revoked' });
    expect(noReason.status).toBe(400);
    const revoked = await t.http
      .patch(`${API}/team/members/${installer.membershipId}/credentials/${added.body.id}`)
      .set(authHeader(admin))
      .send({ rowVersion: verified.body.rowVersion, status: 'revoked', reason: 'Accreditation cancelled' })
      .expect(200);
    expect(revoked.body.status).toBe('revoked');

    // Own credential: another administrator must verify it.
    const selfDoc = await uploadDocument(t, admin);
    const own = await t.http
      .post(`${API}/team/members/${adminUser.membershipId}/credentials`)
      .set(authHeader(admin))
      .send({ type: 'white_card', number: 'WC-1', expiresOn: inFuture(300), status: 'verified', fileId: selfDoc.fileId });
    expect(own.status).toBe(403);
    expect(own.body.code).toBe('SELF_VERIFICATION');

    await t.http.post(`${API}/team/members/${other.memberId}/credentials`).set(authHeader(admin)).send({ type: 'white_card', number: 'WC-2', expiresOn: inFuture(300), status: 'pending' }).expect(404);
    await t.http.post(`${API}/team/members/${installer.membershipId}/credentials`).set(authHeader(viewer)).send({ type: 'white_card', number: 'WC-3', expiresOn: inFuture(300), status: 'pending' }).expect(403);
  });

  it('expires lapsed credentials and reminds managers once before expiry (daily sweep)', async () => {
    const ivy = await createFieldUser(t, company.id, { firstName: 'Ivy' });
    const day = (n: number) => inFuture(n);
    const [lapsed, soon] = [crypto.randomUUID(), crypto.randomUUID()];
    await t.db.systemTx((tx) =>
      tx.insert(credentials).values([
        { id: lapsed, companyId: company.id, membershipId: ivy.membershipId!, userId: ivy.userId, type: 'white_card', number: 'WC-OLD', expiresOn: day(-2), status: 'verified', verifiedBy: adminUser.userId, verifiedAt: new Date() },
        { id: soon, companyId: company.id, membershipId: ivy.membershipId!, userId: ivy.userId, type: 'cec_installer', number: 'DEMO-7781', scope: 'pv', expiresOn: day(10), status: 'verified', verifiedBy: adminUser.userId, verifiedAt: new Date() },
      ]),
    );
    const jobs = t.app.get(TeamJobs);
    const first = await jobs.sweep();
    expect(first.expired).toBeGreaterThanOrEqual(1);
    expect(first.reminded).toBeGreaterThanOrEqual(1);
    const rows = await credentialRows(t, ivy.membershipId!);
    expect(rows.find((r) => r.id === lapsed)?.status).toBe('expired');
    expect(rows.find((r) => r.id === soon)?.expiryReminderSentAt).toBeInstanceOf(Date);
    const inbox = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, adminUser.userId), eq(notifications.entityId, ivy.membershipId!))));
    expect(inbox.length).toBe(1);
    await jobs.sweep();
    const again = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, adminUser.userId), eq(notifications.entityId, ivy.membershipId!))));
    expect(again.length).toBe(1);
  });
});
