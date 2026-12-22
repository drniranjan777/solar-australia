/**
 * Temporary support access (S20, S20-A, C51; BRD p4, p5; acceptance test T04 "unauthorised support
 * access is denied"). Platform support requests access, the company grants, declines or revokes it,
 * the requester reads the granted scope (logged, read-only, no files) and access ends on revocation,
 * expiry or early end. Another company's requests are invisible; missing permissions give 403.
 */
import { AuthModule } from '../src/modules/auth/auth.module';
import { SupportAccessModule } from '../src/modules/support-access/support-access.module';
import {
  auditActions,
  authHeader,
  createCompany,
  createCompanyWithAdmin,
  createMember,
  createPlatformAdmin,
  queuedMessages,
  signIn,
  type SignedIn,
  type TestCompany,
  type TestUser,
} from './support/auth';
import { accessEvents, expireGrant, grantRow, lapseRequest, platformInbox, supportRequestBody } from './support/support-access';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Support access (e2e)', () => {
  let t: TestApp;
  let support: SignedIn;
  let otherSupport: SignedIn;
  let viewer: SignedIn;
  let company: TestCompany;
  let admin: TestUser;
  let companyAdmin: SignedIn;
  let otherAdmin: SignedIn;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, SupportAccessModule] });
    support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
    otherSupport = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    ({ company, admin } = await createCompanyWithAdmin(t));
    companyAdmin = await signIn(t, admin, 'company');
    const other = await createCompanyWithAdmin(t);
    otherAdmin = await signIn(t, other.admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  async function request(overrides: Record<string, unknown> = {}): Promise<{ id: string; reference: string }> {
    const res = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(company.id, overrides)).expect(201);
    return res.body;
  }

  it('offers configured durations, scopes and eligible companies', async () => {
    const res = await t.http.get(`${API}/platform/support-access/options`).set(authHeader(support)).expect(200);
    expect(res.body.durations.map((d: { minutes: number }) => d.minutes)).toEqual([15, 20, 30, 45, 60]);
    expect(res.body.maxDurationMinutes).toBe(60);
    expect(res.body.scopes.find((s: { value: string }) => s.value === 'upload_event')).toMatchObject({ label: 'One upload event', requiresJob: true });
    expect(res.body.companies.map((c: { id: string }) => c.id)).toContain(company.id);
  });

  it('creates a pending request, notifies the company approvers and audits it', async () => {
    const body = supportRequestBody(company.id);
    const res = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(body).expect(201);
    expect(res.body).toMatchObject({ reference: body.ticket, status: 'pending', scopeLabel: 'User access check', durationMinutes: 30, company: { id: company.id } });
    const emails = await queuedMessages(t, { templateKey: 'support_access_request', userId: admin.userId });
    expect(emails[0].variables).toMatchObject({ 'support.reference': body.ticket, 'support.duration_minutes': 30 });
    expect(await auditActions(t, { entityId: res.body.id, action: 'support.requested' })).toHaveLength(1);

    const dup = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(company.id)).expect(409);
    expect(dup.body.code).toBe('DUPLICATE_SUPPORT_REQUEST');
    expect(dup.body.message).toContain(body.ticket);
    const ticket = await t.http
      .post(`${API}/platform/support-access/requests`)
      .set(authHeader(support))
      .send(supportRequestBody(company.id, { ticket: body.ticket, scopeType: 'invoice_check' }))
      .expect(409);
    expect(ticket.body.code).toBe('TICKET_IN_USE');

    const withdrawn = await t.http.post(`${API}/platform/support-access/requests/${res.body.id}/withdraw`).set(authHeader(support)).expect(200);
    expect(withdrawn.body.status).toBe('withdrawn');
    expect(await auditActions(t, { entityId: res.body.id, action: 'support.withdrawn' })).toHaveLength(1);
  });

  it('validates duration, ticket format, reason and job-scoped requests', async () => {
    const bad = await t.http
      .post(`${API}/platform/support-access/requests`)
      .set(authHeader(support))
      .send(supportRequestBody(company.id, { ticket: 'sup81', reason: 'short' }))
      .expect(400);
    expect(Object.keys(bad.body.fieldErrors)).toEqual(expect.arrayContaining(['reason']));
    const lowerTicket = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(company.id, { ticket: 'SUP81' })).expect(400);
    expect(lowerTicket.body.fieldErrors).toHaveProperty('ticket');
    const duration = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(company.id, { durationMinutes: 90 })).expect(400);
    expect(duration.body.fieldErrors).toHaveProperty('durationMinutes');
    const needsJob = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(company.id, { scopeType: 'job_record' })).expect(400);
    expect(needsJob.body.fieldErrors).toHaveProperty('jobRef');
    const noJob = await t.http
      .post(`${API}/platform/support-access/requests`)
      .set(authHeader(support))
      .send(supportRequestBody(company.id, { scopeType: 'upload_event', jobRef: 'SL-99999' }))
      .expect(400);
    expect(noJob.body.fieldErrors.jobRef[0]).toBe(`No job with this number in ${company.tradingName}.`);
    const archived = await createCompany(t, { status: 'archived' });
    const notEligible = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(archived.id)).expect(422);
    expect(notEligible.body.code).toBe('COMPANY_NOT_ELIGIBLE');
  });

  it('runs the full grant → scoped read → revoke cycle with every access logged (T04)', async () => {
    const created = await request();

    // Not yet granted: the scoped view is denied and the attempt is logged.
    const early = await t.http.get(`${API}/platform/support-access/requests/${created.id}/resource`).set(authHeader(support)).expect(403);
    expect(early.body.code).toBe('GRANT_NOT_ACTIVE');

    const list = await t.http.get(`${API}/support-requests`).set(authHeader(companyAdmin)).expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).toContain(created.id);
    const detail = await t.http.get(`${API}/support-requests/${created.id}`).set(authHeader(companyAdmin)).expect(200);
    expect(detail.body).toMatchObject({ number: created.reference, status: 'pending', requesterLabel: 'Platform support', reasonLabel: 'User access check', evidenceDownloadAllowed: false });

    const granted = await t.http.post(`${API}/support-requests/${created.id}/grant`).set(authHeader(companyAdmin)).expect(200);
    expect(granted.body.status).toBe('granted');
    const row = await grantRow(t, created.id);
    expect(row.status).toBe('active');
    expect(row.expiresAt!.getTime() - row.startsAt!.getTime()).toBe(30 * 60_000);
    expect(row.decidedBy).toBe(admin.userId);
    const again = await t.http.post(`${API}/support-requests/${created.id}/grant`).set(authHeader(companyAdmin)).expect(409);
    expect(again.body.code).toBe('NOT_PENDING');

    // The decision reaches the requester's platform inbox through the outbox.
    await t.drainOutbox();
    expect((await platformInbox(t, support.user.userId)).some((n) => n.type === 'support.granted' && n.company_id === null)).toBe(true);

    const view = await t.http.get(`${API}/platform/support-access/requests/${created.id}/resource`).set(authHeader(support)).expect(200);
    expect(view.body).toMatchObject({ scopeType: 'user_access', downloadsAllowed: false });
    expect(view.body.table.rows.map((r: { email: string }) => r.email)).toContain(admin.email);

    // Only the requester may use the grant.
    const notYours = await t.http.get(`${API}/platform/support-access/requests/${created.id}/resource`).set(authHeader(otherSupport)).expect(403);
    expect(notYours.body.code).toBe('GRANT_NOT_YOURS');
    // Platform users without platform.support.access cannot open scoped views at all.
    await t.http.get(`${API}/platform/support-access/requests/${created.id}/resource`).set(authHeader(viewer)).expect(403);

    const revoked = await t.http.post(`${API}/support-requests/${created.id}/revoke`).set(authHeader(companyAdmin)).send({ reason: 'Issue resolved' }).expect(200);
    expect(revoked.body.status).toBe('revoked');
    const after = await t.http.get(`${API}/platform/support-access/requests/${created.id}/resource`).set(authHeader(support)).expect(403);
    expect(after.body.code).toBe('GRANT_NOT_ACTIVE');

    const events = await accessEvents(t, created.id);
    expect(events.map((e) => `${e.result}:${e.denial_code ?? ''}`)).toEqual(['denied:GRANT_NOT_ACTIVE', 'allowed:', 'denied:GRANT_NOT_YOURS', 'denied:GRANT_NOT_ACTIVE']);
    const platformDetail = await t.http.get(`${API}/platform/support-access/requests/${created.id}`).set(authHeader(support)).expect(200);
    expect(platformDetail.body).toMatchObject({ status: 'revoked', canOpen: false, revokedReason: 'Issue resolved', decidedBy: { id: admin.userId } });
    expect(platformDetail.body.accessLog).toHaveLength(4);
    const audit = (await auditActions(t, { entityId: created.id })).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(['support.requested', 'support.access.granted', 'support.resource_viewed', 'support.access.revoked']));
  });

  it('declines with a reason, ends early, and expires or lapses automatically', async () => {
    const declined = await request({ scopeType: 'invoice_check' });
    const res = await t.http.post(`${API}/support-requests/${declined.id}/decline`).set(authHeader(companyAdmin)).send({ reason: 'Not needed' }).expect(200);
    expect(res.body.status).toBe('declined');
    expect((await grantRow(t, declined.id)).decisionNote).toBe('Not needed');

    const ended = await request({ scopeType: 'delivery_log' });
    await t.http.post(`${API}/support-requests/${ended.id}/grant`).set(authHeader(companyAdmin)).expect(200);
    const view = await t.http.get(`${API}/platform/support-access/requests/${ended.id}/resource`).set(authHeader(support)).expect(200);
    expect(view.body.table.columns.map((c: { key: string }) => c.key)).toContain('recipient');
    const end = await t.http.post(`${API}/platform/support-access/requests/${ended.id}/end`).set(authHeader(support)).send({ reason: 'Done' }).expect(200);
    expect(end.body.status).toBe('ended');
    expect(await auditActions(t, { entityId: ended.id, action: 'support.ended' })).toHaveLength(1);

    const expiring = await request({ scopeType: 'invoice_check' });
    await t.http.post(`${API}/support-requests/${expiring.id}/grant`).set(authHeader(companyAdmin)).expect(200);
    await expireGrant(t, expiring.id);
    const expired = await t.http.get(`${API}/platform/support-access/requests/${expiring.id}/resource`).set(authHeader(support)).expect(403);
    expect(expired.body.code).toBe('GRANT_NOT_ACTIVE');
    expect((await grantRow(t, expiring.id)).status).toBe('expired');

    const lapsing = await request({ scopeType: 'user_access' });
    await lapseRequest(t, lapsing.id);
    const late = await t.http.post(`${API}/support-requests/${lapsing.id}/grant`).set(authHeader(companyAdmin)).expect(409);
    expect(late.body.code).toBe('REQUEST_EXPIRED');
    const lapsedDetail = await t.http.get(`${API}/support-requests/${lapsing.id}`).set(authHeader(companyAdmin)).expect(200);
    expect(lapsedDetail.body).toMatchObject({ status: 'expired', expiredBeforeDecision: true });
    expect((await grantRow(t, lapsing.id)).status).toBe('lapsed');
  });

  it('keeps each company’s requests invisible to other companies', async () => {
    const created = await request({ scopeType: 'delivery_log' });
    await t.http.get(`${API}/support-requests/${created.id}`).set(authHeader(otherAdmin)).expect(404);
    await t.http.post(`${API}/support-requests/${created.id}/grant`).set(authHeader(otherAdmin)).expect(404);
    await t.http.post(`${API}/support-requests/${created.id}/decline`).set(authHeader(otherAdmin)).send({}).expect(404);
    await t.http.post(`${API}/support-requests/${created.id}/revoke`).set(authHeader(otherAdmin)).send({}).expect(404);
    const list = await t.http.get(`${API}/support-requests`).set(authHeader(otherAdmin)).expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(created.id);
    expect((await grantRow(t, created.id)).status).toBe('pending');
    await t.http.post(`${API}/platform/support-access/requests/${created.id}/withdraw`).set(authHeader(support)).expect(200);
  });

  it('summarises access limits per company: approver roles, the open request and the lapse window (S20)', async () => {
    const empty = await t.http.get(`${API}/platform/support-access/companies/${company.id}/summary`).set(authHeader(support)).expect(200);
    expect(empty.body).toMatchObject({ companyId: company.id, current: null, requestLapseHours: expect.any(Number) });
    expect(empty.body.approverRoles.length).toBeGreaterThan(0);
    expect(empty.body.approverLabel).toBe(empty.body.approverRoles.length === 1 ? empty.body.approverRoles[0] : expect.stringContaining(' or '));
    expect(empty.body.approverCount).toBeGreaterThanOrEqual(1);

    const created = await request({ scopeType: 'invoice_check' });
    const pending = await t.http.get(`${API}/platform/support-access/companies/${company.id}/summary`).set(authHeader(support)).expect(200);
    expect(pending.body.current).toMatchObject({ id: created.id, status: 'pending', company: { id: company.id } });
    const detail = await t.http.get(`${API}/platform/support-access/requests/${created.id}`).set(authHeader(support)).expect(200);
    expect(detail.body.approverLabel).toBe(pending.body.approverLabel);

    // Another company's open request never shows in this company's summary.
    const other = await createCompanyWithAdmin(t);
    const theirs = await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(support)).send(supportRequestBody(other.company.id)).expect(201);
    const again = await t.http.get(`${API}/platform/support-access/companies/${company.id}/summary`).set(authHeader(support)).expect(200);
    expect(again.body.current.id).toBe(created.id);
    const otherSummary = await t.http.get(`${API}/platform/support-access/companies/${other.company.id}/summary`).set(authHeader(support)).expect(200);
    expect(otherSummary.body.current.id).toBe(theirs.body.id);

    // Without platform.support.request: 403; a company user: 403; an unknown company: 404.
    await t.http.get(`${API}/platform/support-access/companies/${company.id}/summary`).set(authHeader(viewer)).expect(403);
    await t.http.get(`${API}/platform/support-access/companies/${company.id}/summary`).set(authHeader(companyAdmin)).expect(403);
    await t.http.get(`${API}/platform/support-access/companies/00000000-0000-4000-8000-000000000000/summary`).set(authHeader(support)).expect(404);

    await t.http.post(`${API}/platform/support-access/requests/${created.id}/withdraw`).set(authHeader(support)).expect(200);
    await t.http.post(`${API}/platform/support-access/requests/${theirs.body.id}/withdraw`).set(authHeader(support)).expect(200);
  });

  it('requires support.approve on the company side and platform permissions on the platform side', async () => {
    const coordinator = await signIn(t, await createMember(t, company.id, ['operations_coordinator']), 'company');
    await t.http.get(`${API}/support-requests`).set(authHeader(coordinator)).expect(403);
    await t.http.get(`${API}/platform/support-access/requests`).set(authHeader(viewer)).expect(403);
    await t.http.post(`${API}/platform/support-access/requests`).set(authHeader(viewer)).send(supportRequestBody(company.id)).expect(403);
    await t.http.get(`${API}/platform/support-access/requests`).set(authHeader(companyAdmin)).expect(403);
    await t.http.get(`${API}/support-requests`).set(authHeader(support)).expect(403);
  });
});
