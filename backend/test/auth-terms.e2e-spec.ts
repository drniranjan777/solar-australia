/**
 * Terms of use acceptance (BRD p2-52; docs/contracts/auth.md "Terms of use"). Web sessions started after
 * a version became effective must accept it before anything else (403 TERMS_ACCEPTANCE_REQUIRED), the
 * invitation page accepts it with the invitation (422 until accepted), acceptances record the version,
 * hash, surface and tenant context and are audited, and the field app can read and record acceptance
 * without being blocked (enforcement ships with Phase 4).
 */
import { and, eq } from 'drizzle-orm';
import { termsAcceptances, termsDocuments } from '../src/database/schema';
import { sha256Hex } from '../src/common/utils/crypto';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CompanySettingsModule } from '../src/modules/company-settings/company-settings.module';
import {
  auditActions,
  authHeader,
  createCompanyWithAdmin,
  createFieldUser,
  createMember,
  createPlatformAdmin,
  issueInvitation,
  signIn,
  strongPassword,
  totpCode,
  uniqueIp,
  type SignedIn,
  type TestCompany,
  type TestUser,
} from './support/auth';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Terms of use acceptance (e2e)', () => {
  let t: TestApp;
  let company: TestCompany;
  let admin: TestUser;
  let author: TestUser;
  let early: SignedIn;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, CompanySettingsModule] });
    ({ company, admin } = await createCompanyWithAdmin(t));
    author = await createPlatformAdmin(t, { role: 'platform_owner' });
  });

  afterAll(async () => {
    await t?.close();
  });

  /** Publishes a version directly (the S21 publication flow is covered by platform-settings). */
  async function publish(input: { audience?: 'all' | 'platform_staff' | 'company_users' | 'field_users'; body: string; requiresReacceptance?: boolean; effectiveFrom?: Date }): Promise<{ id: string; sha: string }> {
    const audience = input.audience ?? 'all';
    const sha = sha256Hex(input.body);
    const now = new Date();
    const id = await t.db.systemTx(async (tx) => {
      const [previous] = await tx
        .select()
        .from(termsDocuments)
        .where(and(eq(termsDocuments.kind, 'terms_of_use'), eq(termsDocuments.audience, audience), eq(termsDocuments.status, 'published')));
      const versions = await tx.select({ n: termsDocuments.versionNo }).from(termsDocuments).where(and(eq(termsDocuments.kind, 'terms_of_use'), eq(termsDocuments.audience, audience)));
      if (previous) {
        await tx.update(termsDocuments).set({ status: 'superseded', supersededAt: now, rowVersion: previous.rowVersion + 1 }).where(eq(termsDocuments.id, previous.id));
      }
      const [row] = await tx
        .insert(termsDocuments)
        .values({
          kind: 'terms_of_use',
          audience,
          versionNo: Math.max(0, ...versions.map((v) => v.n)) + 1,
          status: 'published',
          title: 'Solara terms of use',
          body: input.body,
          bodySha256: sha,
          changeNote: 'Test publication',
          requiresReacceptance: input.requiresReacceptance ?? true,
          effectiveFrom: input.effectiveFrom ?? new Date(),
          createdBy: author.userId,
          publishedBy: author.userId,
          publishedAt: now,
        })
        .returning({ id: termsDocuments.id });
      return row.id;
    });
    return { id, sha };
  }

  async function acceptances(userId: string) {
    return t.db.systemTx((tx) => tx.select().from(termsAcceptances).where(eq(termsAcceptances.userId, userId)));
  }

  const settings = (s: SignedIn) => t.http.get(`${API}/company/settings`).set(authHeader(s));
  const termsStatus = (s: SignedIn) => t.http.get(`${API}/auth/terms`).set(authHeader(s));
  const accept = (s: SignedIn, documents: Array<{ documentId: string; bodySha256: string }>, extra: Record<string, unknown> = {}) =>
    t.http.post(`${API}/auth/terms/accept`).set(authHeader(s)).send({ documents, ...extra });

  it('requires nothing while no terms are published', async () => {
    early = await signIn(t, admin, 'company');
    expect(early.me.terms).toEqual({ required: false, pending: [] });
    const res = await termsStatus(early).expect(200);
    expect(res.body).toEqual({ required: false, enforced: true, documents: [] });
    await settings(early).expect(200);
  });

  let v1: { id: string; sha: string };

  it('does not interrupt a session that started before the version took effect', async () => {
    v1 = await publish({ body: 'Version one of the Solara terms of use.' });
    await settings(early).expect(200);
    const me = await t.http.get(`${API}/auth/me`).set(authHeader(early)).expect(200);
    expect(me.body.terms.required).toBe(false);
    const status = await termsStatus(early).expect(200);
    expect(status.body.required).toBe(false);
    expect(status.body.documents).toEqual([expect.objectContaining({ id: v1.id, accepted: false, acceptedAt: null, bodySha256: v1.sha, kindLabel: 'Terms of use', versionNo: 1 })]);
  });

  it('blocks a new company session until it accepts, then records and audits the acceptance', async () => {
    const session = await signIn(t, admin, 'company');
    expect(session.me.terms).toEqual({ required: true, pending: [{ id: v1.id, kind: 'terms_of_use', title: 'Solara terms of use', versionNo: 1 }] });

    const blocked = await settings(session).expect(403);
    expect(blocked.body.code).toBe('TERMS_ACCEPTANCE_REQUIRED');
    expect(blocked.body.details.documents).toEqual([{ id: v1.id, kind: 'terms_of_use', title: 'Solara terms of use', versionNo: 1 }]);
    // Exempt: me, terms, sign-out and account security stay reachable.
    await t.http.get(`${API}/auth/me`).set(authHeader(session)).expect(200);
    const status = await termsStatus(session).expect(200);
    expect(status.body).toMatchObject({ required: true, enforced: true });
    expect(status.body.documents[0].body).toBe('Version one of the Solara terms of use.');

    const stale = await accept(session, [{ documentId: v1.id, bodySha256: 'a'.repeat(64) }]).expect(409);
    expect(stale.body.code).toBe('TERMS_CHANGED');
    await accept(session, []).expect(400);

    const ok = await accept(session, [{ documentId: v1.id, bodySha256: v1.sha }]).expect(200);
    expect(ok.body.required).toBe(false);
    expect(ok.body.documents[0]).toMatchObject({ id: v1.id, accepted: true, acceptedAt: expect.any(String) });
    await settings(session).expect(200);

    const rows = await acceptances(admin.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ termsDocumentId: v1.id, surface: 'company', companyId: company.id, membershipId: admin.membershipId, bodySha256: v1.sha });
    expect(rows[0].ip).toBeTruthy();
    const audits = await auditActions(t, { entityId: v1.id, action: 'auth.terms_accepted' });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ companyId: company.id, actorUserId: admin.userId });

    // Idempotent: accepting again writes nothing new.
    await accept(session, [{ documentId: v1.id, bodySha256: v1.sha }]).expect(200);
    expect(await acceptances(admin.userId)).toHaveLength(1);
    // The next sign-in is not asked again.
    const next = await signIn(t, admin, 'company');
    expect(next.me.terms.required).toBe(false);
  });

  it('applies to platform staff too, recording no company', async () => {
    const staff = await createPlatformAdmin(t, { role: 'platform_admin' });
    const session = await signIn(t, staff, 'platform');
    expect(session.me.terms.required).toBe(true);
    await accept(session, [{ documentId: v1.id, bodySha256: v1.sha }]).expect(200);
    const [row] = await acceptances(staff.userId);
    expect(row).toMatchObject({ surface: 'platform', companyId: null, membershipId: null });
  });

  it('scopes documents to their audience', async () => {
    const companyOnly = await publish({ audience: 'company_users', body: 'Company user terms, version one.' });
    const staff = await createPlatformAdmin(t, { role: 'platform_admin' });
    const platformSession = await signIn(t, staff, 'platform');
    expect(platformSession.me.terms.pending.map((p: { id: string }) => p.id)).toEqual([v1.id]);
    const refused = await accept(platformSession, [{ documentId: companyOnly.id, bodySha256: companyOnly.sha }]).expect(404);
    expect(refused.body.code).toBe('NOT_FOUND');

    const member = await createMember(t, company.id, ['operations_coordinator']);
    const companySession = await signIn(t, member, 'company');
    expect(companySession.me.terms.pending.map((p: { id: string }) => p.id).sort()).toEqual([v1.id, companyOnly.id].sort());
    await accept(companySession, [{ documentId: v1.id, bodySha256: v1.sha }]).expect(200);
    // Still blocked until every pending document is accepted.
    expect((await settings(companySession)).status).toBe(403);
    const done = await accept(companySession, [{ documentId: companyOnly.id, bodySha256: companyOnly.sha }]).expect(200);
    expect(done.body.required).toBe(false);
  });

  it('asks again only when a new version requires re-acceptance', async () => {
    const minor = await publish({ body: 'Version two: a typo corrected.', requiresReacceptance: false });
    const again = await signIn(t, admin, 'company');
    expect(again.me.terms.pending.map((p: { id: string }) => p.id)).not.toContain(minor.id);
    const status = await termsStatus(again).expect(200);
    expect(status.body.documents.find((d: { id: string }) => d.id === minor.id)).toMatchObject({ accepted: true, acceptedAt: null });
    // The superseded version can no longer be accepted.
    const old = await accept(again, [{ documentId: v1.id, bodySha256: v1.sha }]).expect(409);
    expect(old.body.code).toBe('TERMS_CHANGED');

    const major = await publish({ body: 'Version three: new data handling terms.', requiresReacceptance: true });
    const after = await signIn(t, admin, 'company');
    expect(after.me.terms.pending.map((p: { id: string }) => p.id)).toContain(major.id);
    v1 = major;
  });

  it('lets the field app read and record acceptance without blocking it yet', async () => {
    const field = await createFieldUser(t, company.id);
    const session = await signIn(t, field, 'field');
    expect(session.me.terms.required).toBe(false);
    const status = await termsStatus(session).expect(200);
    expect(status.body).toMatchObject({ required: false, enforced: false });
    expect(status.body.documents.map((d: { id: string }) => d.id)).toContain(v1.id);
    const recordedAt = new Date(Date.now() - 60_000).toISOString();
    await accept(session, [{ documentId: v1.id, bodySha256: v1.sha }], { clientRecordedAt: recordedAt, clientRequestId: 'offline-1' }).expect(200);
    const [row] = await acceptances(field.userId);
    expect(row).toMatchObject({ surface: 'field', companyId: company.id, membershipId: field.membershipId });
    expect(row.deviceId).toBeTruthy();
    expect(row.clientRecordedAt?.toISOString()).toBe(recordedAt);
  });

  describe('invitations', () => {
    const post = (path: string) => t.http.post(`${API}${path}`).set('X-Forwarded-For', uniqueIp());

    it('lists the terms on the invitation and refuses web activation until they are accepted', async () => {
      const invitee = await createMember(t, company.id, ['operations_coordinator'], { status: 'invited', mfa: false });
      const invitation = await issueInvitation(t, { kind: 'company', userId: invitee.userId, membershipId: invitee.membershipId! });
      const summary = await t.http.get(`${API}/auth/invitations/${invitation.token}`).set('X-Forwarded-For', uniqueIp()).expect(200);
      expect(summary.body.terms.required).toBe(true);
      const ids = summary.body.terms.documents.map((d: { id: string }) => d.id);
      expect(ids).toContain(v1.id);

      const mfaStart = await post(`/auth/invitations/${encodeURIComponent(invitation.token)}/mfa`).expect(201);
      const password = strongPassword();
      const base = { token: invitation.token, code: invitation.code, password, surface: 'company', clientApp: 'company-admin' };
      const refused = await post('/auth/invitations/accept').send({ ...base, mfa: { enrolmentId: mfaStart.body.enrolmentId, code: totpCode(mfaStart.body.secret) } }).expect(422);
      expect(refused.body.code).toBe('TERMS_ACCEPTANCE_REQUIRED');
      expect(refused.body.details.documents.map((d: { id: string }) => d.id).sort()).toEqual([...ids].sort());

      const acceptTerms = summary.body.terms.documents.map((d: { id: string; bodySha256: string }) => ({ documentId: d.id, bodySha256: d.bodySha256 }));
      const res = await post('/auth/invitations/accept')
        .send({ ...base, acceptTerms, mfa: { enrolmentId: mfaStart.body.enrolmentId, code: totpCode(mfaStart.body.secret) } })
        .expect(201);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.me.terms.required).toBe(false);
      const rows = await acceptances(invitee.userId);
      expect(rows.map((r) => r.termsDocumentId).sort()).toEqual([...ids].sort());
      expect(rows.every((r) => r.surface === 'company' && r.companyId === company.id && r.membershipId === invitee.membershipId)).toBe(true);
      const session = { accessToken: res.body.accessToken } as SignedIn;
      const after = await settings(session);
      expect(after.body.code).not.toBe('TERMS_ACCEPTANCE_REQUIRED');
    });
  });
});
