/**
 * Platform company register (S03, S04, S22, S23): list, quick-find and export; create and invite with a
 * recorded reason (BRD-p15-23) and a Valid from date (BRD-p18-45); edit with optimistic concurrency;
 * suspend (step-up), reactivate, renew and archive with status history, audit and notifications.
 * Platform permissions are enforced (403 without them) and company sessions cannot reach /platform/*.
 */
import { eq, sql } from 'drizzle-orm';
import { rowsOf } from '../src/database/rows';
import { sessions } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { PlatformCompaniesModule } from '../src/modules/platform-companies/platform-companies.module';
import {
  auditActions,
  authHeader,
  createCompany,
  createCompanyWithAdmin,
  createMember,
  createPlatformAdmin,
  queuedMessages,
  signIn,
  stepUp,
  type SignedIn,
} from './support/auth';
import { companyRow, createTestPlan, isoDaysFromToday, statusHistory, subscribe, testAbn, type TestPlan } from './support/platform-companies';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Platform companies (e2e)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let viewer: SignedIn;
  let plan: TestPlan;
  let small: TestPlan;
  let n = 0;

  const unique = () => `${Date.now().toString(36)}${(n += 1)}`;

  function createBody(overrides: Record<string, unknown> = {}) {
    const u = unique();
    return {
      legalName: `Harbour Light ${u} Pty Ltd`,
      tradingName: `Harbour Light ${u}`,
      abn: testAbn(Number.parseInt(u.slice(-6), 36) + n),
      state: 'NSW',
      timezone: 'Australia/Sydney',
      admin: { fullName: 'Priya Natarajan', email: `priya.${u}@harbour.example` },
      planId: plan.planId,
      validFrom: isoDaysFromToday(0),
      validUntil: isoDaysFromToday(364),
      reasonCode: 'new_company',
      ...overrides,
    };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, PlatformCompaniesModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    plan = await createTestPlan(t, { name: `Growth ${unique()}`, userLimit: 25 });
    small = await createTestPlan(t, { name: `Starter ${unique()}`, userLimit: 1 });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('create (S22)', () => {
    it('creates an invited company, its subscription and history, and invites the primary admin', async () => {
      const body = createBody();
      const res = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(body).expect(201);
      expect(res.body).toMatchObject({ status: 'invited', tradingName: body.tradingName, invitationSentTo: body.admin.email });
      expect(res.body.code).toMatch(/^AU-\d{3,}$/);

      const company = await companyRow(t, res.body.id);
      expect(company).toMatchObject({ status: 'invited', startsOn: body.validFrom, endsOn: body.validUntil, abn: body.abn });
      const history = await statusHistory(t, res.body.id);
      expect(history).toEqual([expect.objectContaining({ from_status: null, to_status: 'invited', reason_code: 'new_company', reason: 'New company' })]);
      expect((await queuedMessages(t, { templateKey: 'auth.invitation' })).some((m) => m.to.userId || m.to.email)).toBe(true);
      expect(await auditActions(t, { entityId: res.body.id, action: 'company.created' })).toHaveLength(1);

      const detail = await t.http.get(`${API}/platform/companies/${res.body.id}`).set(authHeader(viewer)).expect(200);
      expect(detail.body).toMatchObject({
        status: 'invited',
        primaryAdmin: { fullName: 'Priya Natarajan', email: body.admin.email, activated: false, invitation: { status: 'pending' } },
        subscription: { planId: plan.planId, validFrom: body.validFrom, validUntil: body.validUntil, seatLimit: 25 },
      });
    });

    it('requires a reason note for Other and validates the period', async () => {
      const other = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ reasonCode: 'other' })).expect(400);
      expect(other.body.fieldErrors).toHaveProperty('reasonNote');
      const missing = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ reasonCode: undefined })).expect(400);
      expect(missing.body.fieldErrors).toHaveProperty('reasonCode');
      const far = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ validFrom: isoDaysFromToday(400), validUntil: isoDaysFromToday(800) })).expect(400);
      expect(far.body.fieldErrors).toHaveProperty('validFrom');
      const backwards = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ validUntil: isoDaysFromToday(-5) })).expect(400);
      expect(backwards.body.fieldErrors).toHaveProperty('validUntil');
    });

    it('rejects a reused ABN and flags a possible duplicate until confirmed', async () => {
      const first = createBody();
      await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(first).expect(201);
      const abn = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ abn: first.abn })).expect(409);
      expect(abn.body.code).toBe('ABN_IN_USE');
      const sameTrading = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ tradingName: first.tradingName.toUpperCase() })).expect(409);
      expect(sameTrading.body.code).toBe('TRADING_NAME_IN_USE');
      const dup = createBody({ legalName: first.legalName });
      const res = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(dup).expect(409);
      expect(res.body.code).toBe('POSSIBLE_DUPLICATE');
      await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send({ ...dup, confirmDuplicate: true }).expect(201);
    });

    it('refuses a platform user’s email as the company admin', async () => {
      const staff = await createPlatformAdmin(t, { role: 'platform_viewer' });
      const res = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody({ admin: { fullName: 'Staff Person', email: staff.email } })).expect(400);
      expect(res.body.fieldErrors).toHaveProperty(['admin.email']);
    });

    it('needs platform.companies.manage', async () => {
      const res = await t.http.post(`${API}/platform/companies`).set(authHeader(viewer)).send(createBody()).expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('list, quick-find and export (S03)', () => {
    it('lists with display status, filters, search and the active count; archived only on request', async () => {
      const active = await createCompany(t, { tradingName: `Sunrise ${unique()}` });
      await subscribe(t, active.id, plan, { startsOn: isoDaysFromToday(-30), endsOn: isoDaysFromToday(200) });
      const expiring = await createCompany(t, { tradingName: `Dusk ${unique()}` });
      await subscribe(t, expiring.id, plan, { startsOn: isoDaysFromToday(-300), endsOn: isoDaysFromToday(3) });
      const archived = await createCompany(t, { status: 'archived', tradingName: `Gone ${unique()}` });

      const all = await t.http.get(`${API}/platform/companies`).query({ pageSize: 100 }).set(authHeader(viewer)).expect(200);
      const byId = new Map(all.body.items.map((i: { id: string }) => [i.id, i]));
      expect(byId.get(active.id)).toMatchObject({ status: 'active', displayStatus: 'active', plan: { id: plan.planId } });
      expect(byId.get(expiring.id)).toMatchObject({ status: 'expiring' });
      expect(byId.has(archived.id)).toBe(false);
      expect(all.body.activeCount).toBeGreaterThanOrEqual(2);

      const onlyArchived = await t.http.get(`${API}/platform/companies`).query({ status: 'archived' }).set(authHeader(viewer)).expect(200);
      expect(onlyArchived.body.items.map((i: { id: string }) => i.id)).toContain(archived.id);

      const found = await t.http.get(`${API}/platform/companies`).query({ q: active.tradingName.slice(0, 12), pageSize: 8 }).set(authHeader(viewer)).expect(200);
      expect(found.body.items[0]).toMatchObject({ id: active.id, companyId: active.id, code: active.code, tradingName: active.tradingName });

      const byPlan = await t.http.get(`${API}/platform/companies`).query({ plan: small.planId }).set(authHeader(viewer)).expect(200);
      expect(byPlan.body.items.every((i: { plan: { id: string } | null }) => i.plan?.id === small.planId)).toBe(true);

      await t.http.get(`${API}/platform/companies`).query({ status: 'nonsense' }).set(authHeader(viewer)).expect(400);
    });

    it('exports CSV and records company.exported', async () => {
      const res = await t.http.get(`${API}/platform/companies/export`).set(authHeader(viewer)).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('code,legal_name,trading_name,abn_last3,state,plan,valid_from,valid_until,paid_stcs_mtd,service_fees_mtd_aud,status');
      expect((await auditActions(t, { actorUserId: viewer.user.userId, action: 'company.exported' })).length).toBeGreaterThanOrEqual(1);
    });

    it('is closed to company sessions and to platform users without a companies permission', async () => {
      const { admin } = await createCompanyWithAdmin(t);
      const company = await signIn(t, admin, 'company');
      await t.http.get(`${API}/platform/companies`).set(authHeader(company)).expect(403);
      const support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
      await t.http.post(`${API}/platform/companies/${admin.companyId}/renew`).set(authHeader(support)).send({}).expect(403);
    });
  });

  describe('detail, usage, history and edit (S04)', () => {
    it('returns usage with estimated (not billed) units and the admins', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      await subscribe(t, company.id, plan, { startsOn: isoDaysFromToday(-30), endsOn: isoDaysFromToday(300) });
      const usage = await t.http.get(`${API}/platform/companies/${company.id}/usage`).query({ month: isoDaysFromToday(0).slice(0, 7) }).set(authHeader(viewer)).expect(200);
      expect(usage.body).toMatchObject({ paidStcs: 0, serviceFeesCents: 0, activeSeats: 1, userLimit: 25, estimatedUnbilledStcs: 0, usageRate: { pvCents: 70, batteryCents: 50 } });
      const admins = await t.http.get(`${API}/platform/companies/${company.id}/admins`).set(authHeader(viewer)).expect(200);
      expect(admins.body.items).toEqual([expect.objectContaining({ userId: admin.userId, primary: true, status: 'active' })]);
      await t.http.get(`${API}/platform/companies/00000000-0000-4000-8000-000000000000`).set(authHeader(viewer)).expect(404);
    });

    it('saves profile changes, requires a reason for plan changes, enforces seat limits and rejects stale versions', async () => {
      const { company } = await createCompanyWithAdmin(t);
      await subscribe(t, company.id, plan, { startsOn: isoDaysFromToday(-30), endsOn: isoDaysFromToday(300) });
      const detail = (await t.http.get(`${API}/platform/companies/${company.id}`).set(authHeader(owner)).expect(200)).body;
      const profile = { legalName: `${company.tradingName} Holdings Pty Ltd`, tradingName: company.tradingName, state: 'VIC', timezone: 'Australia/Melbourne' };
      const saved = await t.http.patch(`${API}/platform/companies/${company.id}`).set(authHeader(owner)).send({ company: profile, rowVersion: detail.rowVersion }).expect(200);
      expect(saved.body.rowVersion).toBe(detail.rowVersion + 1);

      const stale = await t.http.patch(`${API}/platform/companies/${company.id}`).set(authHeader(owner)).send({ company: profile, rowVersion: detail.rowVersion }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');

      const subscription = { planId: plan.planId, validFrom: isoDaysFromToday(-30), validUntil: isoDaysFromToday(330) };
      const noReason = await t.http.patch(`${API}/platform/companies/${company.id}`).set(authHeader(owner)).send({ company: profile, subscription, rowVersion: saved.body.rowVersion }).expect(400);
      expect(noReason.body.fieldErrors).toHaveProperty('reason');

      await createMember(t, company.id, ['installer']);
      const limit = await t.http
        .patch(`${API}/platform/companies/${company.id}`)
        .set(authHeader(owner))
        .send({ company: profile, subscription: { ...subscription, planId: small.planId }, reason: { code: 'plan_change' }, rowVersion: saved.body.rowVersion })
        .expect(422);
      expect(limit.body.code).toBe('SEAT_LIMIT_EXCEEDED');
      expect(limit.body.message).toContain('has 2 active users');

      const ok = await t.http
        .patch(`${API}/platform/companies/${company.id}`)
        .set(authHeader(owner))
        .send({ company: profile, subscription, reason: { code: 'renewal' }, rowVersion: saved.body.rowVersion })
        .expect(200);
      expect((await companyRow(t, company.id)).endsOn).toBe(subscription.validUntil);
      expect((await statusHistory(t, company.id)).map((h) => h.reason_code)).toEqual(expect.arrayContaining(['renewal']));
      expect(ok.body.tradingName).toBe(company.tradingName);
      expect((await auditActions(t, { entityId: company.id, action: 'company.updated' })).length).toBeGreaterThanOrEqual(2);
    });

    it('resends a pending primary admin invitation', async () => {
      const created = await t.http.post(`${API}/platform/companies`).set(authHeader(owner)).send(createBody()).expect(201);
      const res = await t.http.post(`${API}/platform/companies/${created.body.id}/invitations/resend`).set(authHeader(owner)).expect(200);
      expect(res.body.sentTo).toContain('@harbour.example');
      const { company } = await createCompanyWithAdmin(t);
      await t.http.post(`${API}/platform/companies/${company.id}/invitations/resend`).set(authHeader(owner)).expect(409);
    });
  });

  describe('lifecycle (S23, S04)', () => {
    it('suspends with step-up, keeps sign-in in restricted mode, records history and notifies admins', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      await subscribe(t, company.id, plan, { startsOn: isoDaysFromToday(-30), endsOn: isoDaysFromToday(300) });
      const body = { reason: 'payment_overdue', note: 'Invoice INV-204 unpaid for 45 days', reviewOn: isoDaysFromToday(14) };

      const impact = await t.http.get(`${API}/platform/companies/${company.id}/suspension-impact`).set(authHeader(owner)).expect(200);
      expect(impact.body).toMatchObject({ activeUsers: 1, openJobs: 0, unsyncedDevices: 0, currentStatus: 'active', recoveryContact: { id: admin.userId } });

      const noStepUp = await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send(body).expect(403);
      expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');

      await stepUp(t, owner);
      const pastReview = await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send({ ...body, reviewOn: isoDaysFromToday(-1) }).expect(400);
      expect(pastReview.body.fieldErrors).toHaveProperty('reviewOn');

      const res = await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send(body).expect(200);
      expect(res.body).toMatchObject({ status: 'suspended', lifecycleStatus: 'suspended', sessionsRevoked: 0 });
      const history = await statusHistory(t, company.id);
      expect(history[history.length - 1]).toMatchObject({ from_status: 'active', to_status: 'suspended', reason_code: 'payment_overdue', internal_note: body.note });
      const emails = await queuedMessages(t, { templateKey: 'company_suspended', userId: admin.userId });
      expect(emails).toHaveLength(1);
      expect(emails[0].variables).toMatchObject({ 'suspension.reason': 'Payment overdue' });
      expect(JSON.stringify(emails[0].variables)).not.toContain('INV-204');

      // Review on: an inbox reminder is queued for that date and delivered while the company stays suspended.
      const reminders = await t.db.systemTx(async (tx) =>
        rowsOf<{ id: string; available_at: string }>(
          await tx.execute(sql`select id, available_at from outbox_events where topic = 'platform_companies.review_due' and payload->>'companyId' = ${company.id}`),
        ),
      );
      expect(reminders).toHaveLength(1);
      expect(new Date(reminders[0].available_at).getTime()).toBeGreaterThan(Date.now() + 12 * 86_400_000);
      await t.db.systemTx((tx) => tx.execute(sql`update outbox_events set available_at = now() where id = ${reminders[0].id}`));
      await t.drainOutbox();
      const inbox = await t.db.systemTx(async (tx) =>
        rowsOf<{ type: string }>(await tx.execute(sql`select type from notifications where user_id = ${owner.user.userId} and company_id is null`)),
      );
      expect(inbox.map((i) => i.type)).toContain('company.review_due');

      // Restricted mode: the company admin still signs in.
      const session = await signIn(t, admin, 'company');
      expect(session.me).toBeDefined();

      const again = await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send(body).expect(409);
      expect(again.body.code).toBe('ALREADY_SUSPENDED');

      const reactivated = await t.http.post(`${API}/platform/companies/${company.id}/reactivate`).set(authHeader(owner)).send({ reason: { code: 'customer_request' } }).expect(200);
      expect(reactivated.body.status).toBe('active');
      expect(await auditActions(t, { entityId: company.id, action: 'company.reactivated' })).toHaveLength(1);
    });

    it('revokes sessions for a security incident', async () => {
      const { company, admin } = await createCompanyWithAdmin(t);
      const session = await signIn(t, admin, 'company');
      await stepUp(t, owner);
      const res = await t.http
        .post(`${API}/platform/companies/${company.id}/suspend`)
        .set(authHeader(owner))
        .send({ reason: 'security_incident', note: 'Credential stuffing detected' })
        .expect(200);
      expect(res.body.sessionsRevoked).toBeGreaterThanOrEqual(1);
      const [row] = await t.db.systemTx((tx) => tx.select().from(sessions).where(eq(sessions.id, session.sessionId)));
      expect(row.revokedReason).toBe('company_suspended');
    });

    it('renews an expired company and archives only suspended or expired companies without open work', async () => {
      const { company } = await createCompanyWithAdmin(t);
      await subscribe(t, company.id, plan, { startsOn: isoDaysFromToday(-400), endsOn: isoDaysFromToday(-20) });
      const before = await t.http.get(`${API}/platform/companies/${company.id}`).set(authHeader(owner)).expect(200);
      expect(before.body.status).toBe('expired');
      expect(before.body.lifecycle).toMatchObject({ canArchive: true, openJobs: 0, pendingPayments: 0 });

      const renewed = await t.http
        .post(`${API}/platform/companies/${company.id}/renew`)
        .set(authHeader(owner))
        .send({ planId: plan.planId, validUntil: isoDaysFromToday(360), reason: { code: 'renewal' } })
        .expect(200);
      expect(renewed.body.status).toBe('active');
      expect((await companyRow(t, company.id)).endsOn).toBe(isoDaysFromToday(360));

      await stepUp(t, owner);
      const notAllowed = await t.http.post(`${API}/platform/companies/${company.id}/archive`).set(authHeader(owner)).send({ reason: 'Contract ended' }).expect(422);
      expect(notAllowed.body.code).toBe('ARCHIVE_NOT_ALLOWED');

      await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send({ reason: 'contract_ended' }).expect(200);
      const archived = await t.http.post(`${API}/platform/companies/${company.id}/archive`).set(authHeader(owner)).send({ reason: 'Contract ended' }).expect(200);
      expect(archived.body.status).toBe('archived');
      const suspendArchived = await t.http.post(`${API}/platform/companies/${company.id}/suspend`).set(authHeader(owner)).send({ reason: 'contract_ended' }).expect(422);
      expect(suspendArchived.body.code).toBe('COMPANY_ARCHIVED');
      const statuses = (await statusHistory(t, company.id)).map((h) => h.to_status);
      expect(statuses.slice(-3)).toEqual(['active', 'suspended', 'archived']);
      const [{ n }] = await t.db.systemTx(async (tx) =>
        rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from company_subscriptions where company_id = ${company.id}`)),
      );
      expect(n).toBe(2);
    });

    it('lets plan options and renewals use only effective plan versions', async () => {
      const res = await t.http.get(`${API}/platform/companies/plan-options`).set(authHeader(viewer)).expect(200);
      expect(res.body.items.map((p: { planId: string }) => p.planId)).toEqual(expect.arrayContaining([plan.planId, small.planId]));
      expect(res.body.items.find((p: { planId: string }) => p.planId === plan.planId)).toMatchObject({ userLimit: 25, pvRateCents: 70, validityMonths: 12 });
    });
  });
});
