/**
 * Activity log (S18, S18-A, UI-10, C30) and location access log (BRD p13 tamper evidence, p14 location
 * access): platform list/filters/detail/integrity/export, company activity scoped to the session's
 * tenant (other companies' rows are invisible), 403 for platform users without platform.audit.read and
 * for company sessions on platform routes, and AccessLogService entries in both views.
 */
import { randomUUID } from 'node:crypto';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, signIn, type SignedIn } from './support/auth';
import { createPlatformUserWithPermissions, insertAuditEvent, recordLocationAccess } from './support/audit';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('audit (S18, S18-A, C30, location access)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let noAudit: SignedIn;
  let adminA: SignedIn;
  let adminB: SignedIn;
  let companyA: string;
  let companyB: string;
  const marker = `m${randomUUID().slice(0, 8)}`;
  const ids: Record<string, string> = {};

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Ava', lastName: 'Cooper' }), 'platform');
    noAudit = await signIn(t, await createPlatformUserWithPermissions(t, ['platform.dashboard.read']), 'platform');
    const a = await createCompanyWithAdmin(t, { tradingName: `Bayline ${marker}` });
    const b = await createCompanyWithAdmin(t, { tradingName: `Other ${marker}` });
    companyA = a.company.id;
    companyB = b.company.id;
    adminA = await signIn(t, a.admin, 'company');
    adminB = await signIn(t, b.admin, 'company');

    ids.platformChange = await insertAuditEvent(t, {
      action: 'ledger.adjustment_approved',
      actorUserId: owner.user.userId,
      entityType: 'credit_adjustment',
      entityId: randomUUID(),
      companyId: companyA,
      summary: `Approved credit request ${marker}`,
      referenceDisplay: 'CS-1799',
      reason: 'Goodwill',
      before: { balance: 100, apiKey: '[redacted]' },
      after: { balance: 160, apiKey: '[redacted]' },
      correlationId: `corr-${marker}`,
    });
    ids.platformOnly = await insertAuditEvent(t, { action: 'stc_rule.published', actorUserId: owner.user.userId, entityType: 'stc_rule_version', summary: `Published rule ${marker}` });
    ids.companyAJob = await insertAuditEvent(t, { action: 'evidence.rejected', actorUserId: a.admin.userId, entityType: 'evidence_asset', entityId: randomUUID(), companyId: companyA, summary: `Rejected photo ${marker}` });
    ids.companyB = await insertAuditEvent(t, { action: 'evidence.rejected', actorUserId: b.admin.userId, entityType: 'evidence_asset', entityId: randomUUID(), companyId: companyB, summary: `Rejected photo B ${marker}` });
    ids.provider = await insertAuditEvent(t, { action: 'payment.webhook_failed', actorType: 'provider', actorLabel: 'Payment service', entityType: 'payment', companyId: null, summary: `Webhook failed ${marker}`, correlationId: `corr-${marker}` });

    await recordLocationAccess(t, { companyId: companyA, subjectType: 'evidence_asset', subjectId: randomUUID(), dataKinds: ['coordinates', 'distance'], purpose: `evidence_review_${marker}`, endpoint: 'GET /jobs/:jobId/evidence/:assetId' });
    await recordLocationAccess(t, { companyId: companyB, subjectType: 'site', itemCount: 4, dataKinds: ['map'], purpose: `job_list_${marker}` });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without platform.audit.read', async () => {
      await get('/platform/audit-events', noAudit).expect(403);
      await get(`/platform/audit-events/${ids.platformChange}`, noAudit).expect(403);
      await get('/platform/audit-events/export', noAudit).expect(403);
      await get('/platform/audit-events/integrity', noAudit).expect(403);
      await get('/platform/location-access', noAudit).expect(403);
    });

    it('refuses company sessions on platform routes and platform sessions on company routes', async () => {
      await get('/platform/audit-events', adminA).expect(403);
      await get('/platform/location-access', adminA).expect(403);
      await get('/activity', owner).expect(403);
    });

    it('refuses company members without activity.read (finance role)', async () => {
      const finance = await signIn(t, await createMember(t, companyA, ['finance']), 'company');
      await get('/activity', finance).expect(403);
      await get('/activity/location-access', finance).expect(403);
      await get('/activity/export', finance).expect(403);
    });
  });

  describe('S18 platform activity', () => {
    it('lists platform-concern events with derived module, result and actor', async () => {
      const res = await get(`/platform/audit-events?q=${marker}&pageSize=100`, owner).expect(200);
      const byId = new Map<string, Record<string, unknown>>(res.body.items.map((i: { id: string }) => [i.id, i]));
      expect(byId.get(ids.platformChange)).toMatchObject({
        module: 'ledger',
        result: 'approved',
        actorKind: 'platform_user',
        actorDisplay: 'Ava Cooper',
        reference: 'CS-1799',
        actionLabel: `Approved credit request ${marker}`,
        hasChanges: true,
      });
      expect(byId.get(ids.provider)).toMatchObject({ actorKind: 'provider', actorDisplay: 'Payment service', result: 'failed', source: 'provider_webhook' });
      expect(byId.has(ids.platformOnly)).toBe(true);
      // Tenant operational events (evidence review) stay in the company's own log.
      expect(byId.has(ids.companyAJob)).toBe(false);
      expect(byId.has(ids.companyB)).toBe(false);
      expect(res.body.timezone).toBe('Australia/Melbourne');
      expect(typeof res.body.failedDeliveriesTotal).toBe('number');
    });

    it('filters by module, result, actor type, reference and correlation id', async () => {
      const ledger = await get(`/platform/audit-events?q=${marker}&module=ledger`, owner).expect(200);
      expect(ledger.body.items.map((i: { id: string }) => i.id)).toEqual([ids.platformChange]);
      const failed = await get(`/platform/audit-events?q=${marker}&result=failed`, owner).expect(200);
      expect(failed.body.items.map((i: { id: string }) => i.id)).toEqual([ids.provider]);
      const providers = await get(`/platform/audit-events?q=${marker}&actorType=provider`, owner).expect(200);
      expect(providers.body.total).toBe(1);
      const ref = await get('/platform/audit-events?ref=cs-1799', owner).expect(200);
      expect(ref.body.items.some((i: { id: string }) => i.id === ids.platformChange)).toBe(true);
      const related = await get(`/platform/audit-events?correlationId=corr-${marker}`, owner).expect(200);
      expect(related.body.total).toBe(2);
    });

    it('filters by period in the platform time zone and validates dates', async () => {
      const future = await get(`/platform/audit-events?q=${marker}&from=2099-01-01`, owner).expect(200);
      expect(future.body.total).toBe(0);
      await get('/platform/audit-events?from=17/12/2026', owner).expect(400);
      await get('/platform/audit-events?from=2026-12-18&to=2026-12-17', owner).expect(400);
      await get('/platform/audit-events?module=nope', owner).expect(400);
      await get('/platform/audit-events?sort=action:asc', owner).expect(400);
    });

    it('shows S18-A detail with hidden secrets and a verified chain link', async () => {
      const res = await get(`/platform/audit-events/${ids.platformChange}`, owner).expect(200);
      // jsonb does not keep key order.
      expect(res.body.changes).toHaveLength(2);
      expect(res.body.changes).toEqual(
        expect.arrayContaining([
          { field: 'balance', previous: '100', new: '160', hidden: false },
          { field: 'apiKey', previous: null, new: null, hidden: true },
        ]),
      );
      expect(res.body).toMatchObject({ reason: 'Goodwill', relatedCount: 2, changesWithheld: false });
      expect(res.body.integrity).toMatchObject({ status: 'verified', hashMatches: true, linkMatches: true });
    });

    it('answers 404 for tenant operational events, unknown and malformed ids', async () => {
      await get(`/platform/audit-events/${ids.companyAJob}`, owner).expect(404);
      await get(`/platform/audit-events/${randomUUID()}`, owner).expect(404);
      await get('/platform/audit-events/not-a-uuid', owner).expect(404);
    });

    it('verifies the whole chain', async () => {
      const res = await get('/platform/audit-events/integrity', owner).expect(200);
      expect(res.body).toMatchObject({ status: 'verified', firstBrokenSeq: null });
      expect(res.body.entries).toBeGreaterThanOrEqual(5);
    });

    it('exports CSV with the same filters and audits the export', async () => {
      const res = await get(`/platform/audit-events/export?q=${marker}&module=ledger`, owner).expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      const text = res.text;
      expect(text).toContain('CS-1799');
      expect(text).not.toContain('Rejected photo');
      const actions = await auditActions(t, { actorUserId: owner.user.userId, action: 'audit.exported' });
      expect(actions.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('C30 company activity', () => {
    it('shows only the session company’s events', async () => {
      const a = await get(`/activity?q=${marker}`, adminA).expect(200);
      const idsA = a.body.items.map((i: { id: string }) => i.id);
      expect(idsA).toContain(ids.companyAJob);
      expect(idsA).toContain(ids.platformChange);
      expect(idsA).not.toContain(ids.companyB);
      expect(idsA).not.toContain(ids.platformOnly);
      expect(idsA).not.toContain(ids.provider);

      const b = await get(`/activity?q=${marker}`, adminB).expect(200);
      expect(b.body.items.map((i: { id: string }) => i.id)).toEqual([ids.companyB]);
    });

    it('filters by event type and keeps entity deep links inside the tenant', async () => {
      const field = await get(`/activity?q=${marker}&eventType=field_capture`, adminA).expect(200);
      expect(field.body.items.map((i: { id: string }) => i.id)).toEqual([ids.companyAJob]);
      const crossTenant = await get(`/activity?correlationId=corr-${marker}`, adminB).expect(200);
      expect(crossTenant.body.total).toBe(0);
      await get('/activity?eventType=unknown', adminA).expect(400);
    });

    it('exports only the company’s rows', async () => {
      const res = await get(`/activity/export?q=${marker}`, adminA).expect(200);
      expect(res.text).toContain(`Rejected photo ${marker}`);
      expect(res.text).not.toContain(`Rejected photo B ${marker}`);
    });
  });

  describe('location access log (BRD p14)', () => {
    it('shows every company’s reads to the platform with filters', async () => {
      const all = await get(`/platform/location-access?q=${marker}`, owner).expect(200);
      expect(all.body.total).toBe(2);
      const maps = await get(`/platform/location-access?q=${marker}&dataKind=map`, owner).expect(200);
      expect(maps.body.items).toHaveLength(1);
      expect(maps.body.items[0]).toMatchObject({ companyId: companyB, subjectType: 'site', itemCount: 4, dataKinds: ['map'], actorType: 'system', source: 'worker' });
      const byCompany = await get(`/platform/location-access?q=${marker}&companyId=${companyA}`, owner).expect(200);
      expect(byCompany.body.items[0]).toMatchObject({ dataKinds: ['coordinates', 'distance'], endpoint: 'GET /jobs/:jobId/evidence/:assetId' });
    });

    it('shows a company only its own entries', async () => {
      const a = await get(`/activity/location-access?q=${marker}`, adminA).expect(200);
      expect(a.body.items.map((i: { companyId: string }) => i.companyId)).toEqual([companyA]);
      const b = await get(`/activity/location-access?q=${marker}&companyId=${companyA}`, adminB).expect(200);
      expect(b.body.items.map((i: { companyId: string }) => i.companyId)).toEqual([companyB]);
    });

    it('rejects malformed log entries', async () => {
      await expect(recordLocationAccess(t, { companyId: companyA, subjectType: 'site', dataKinds: [], purpose: 'x' })).rejects.toThrow(/dataKinds/);
      await expect(recordLocationAccess(t, { companyId: companyA, subjectType: 'site', subjectId: randomUUID(), itemCount: 3, dataKinds: ['map'], purpose: 'x' })).rejects.toThrow(/exactly one/);
      await expect(recordLocationAccess(t, { subjectType: 'site', dataKinds: ['map'], purpose: 'x' })).rejects.toThrow(/company/);
    });
  });
});
