/**
 * Platform settings (S21, UI-13), job types, integrations (UI-12, UI-12-A), the release readiness
 * register (BRD p2-50, p18-03), terms of use versions (BRD p2-52) and declaration wording (BRD p17-20):
 * typed registry validation, locked and step-up settings, audited before/after values, optimistic
 * concurrency, write-only integration secrets, two-person approvals and permission denial for platform
 * users without access and for company sessions.
 */
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { PlatformSettingsModule } from '../src/modules/platform-settings/platform-settings.module';
import { termsFingerprint } from '../src/modules/platform-settings/readiness/readiness.service';
import { authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { auditEntries, createPlatformUserWith, integrationRow } from './support/platform-settings';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('platform settings (S21, UI-12, UI-13, readiness, terms, declarations)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let ownerB: SignedIn;
  let admin: SignedIn;
  let outsider: SignedIn;
  let companyAdmin: SignedIn;

  const get = (path: string, s: SignedIn = owner) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = owner) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const put = (path: string, body: unknown, s: SignedIn = owner) => t.http.put(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = owner) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);
  const ok = <R extends { status: number; body: any }>(res: R): R => {
    if (res.status >= 300) throw new Error(`Expected success, got ${res.status}: ${JSON.stringify(res.body)}`);
    return res;
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, PlatformSettingsModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Ava', lastName: 'Cooper' }), 'platform');
    ownerB = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Ben', lastName: 'Hart' }), 'platform');
    admin = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
    outsider = await signIn(t, await createPlatformUserWith(t, ['platform.dashboard.read']), 'platform');
    companyAdmin = await signIn(t, (await createCompanyWithAdmin(t)).admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it.each([['/platform/settings'], ['/platform/job-types']])('GET %s: any platform user reads it, a company session gets 403', async (path) => {
      ok(await get(path, outsider));
      expect((await get(path, companyAdmin)).status).toBe(403);
    });

    it.each([['/platform/integrations'], ['/platform/readiness/items'], ['/platform/terms'], ['/platform/declarations']])(
      'GET %s: 403 without the permission and for a company session',
      async (path) => {
        expect((await get(path, outsider)).status).toBe(403);
        expect((await get(path, companyAdmin)).status).toBe(403);
      },
    );

    it('changes need platform.settings.manage', async () => {
      const res = await get('/platform/settings', outsider).expect(200);
      expect(res.body.canManage).toBe(false);
      await put('/platform/settings', { changes: [{ key: 'platform.displayName', value: 'X', rowVersion: 1 }] }, outsider).expect(403);
      await patch('/platform/job-types/PV', { enabled: true, rowVersion: 1 }, outsider).expect(403);
    });
  });

  describe('settings registry', () => {
    const item = async (key: string) => (await get(`/platform/settings/${key}`).expect(200)).body;

    it('lists typed settings by category with locked and step-up flags', async () => {
      const res = await get('/platform/settings').expect(200);
      expect(res.body.canManage).toBe(true);
      expect(res.body.categories.length).toBeGreaterThan(3);
      const market = res.body.items.find((i: { key: string }) => i.key === 'platform.market');
      expect(market).toMatchObject({ locked: true, value: 'AU' });
      const idle = res.body.items.find((i: { key: string }) => i.key === 'security.sessionIdleMinutes');
      expect(idle).toMatchObject({ requiresStepUp: true, unit: 'minutes' });
      expect(idle.allowed.map((a: { value: number }) => a.value)).toEqual([15, 30, 60]);
      const security = await get('/platform/settings?category=security').expect(200);
      expect(security.body.items.every((i: { category: string }) => i.category === 'security')).toBe(true);
      await get('/platform/settings/no.such.key').expect(404);
    });

    it('validates values, refuses locked settings and stale versions, and audits before/after', async () => {
      const name = await item('platform.displayName');
      const invalid = await put('/platform/settings', { changes: [{ key: 'security.lockoutAttempts', value: 1, rowVersion: (await item('security.lockoutAttempts')).rowVersion }] }).expect(400);
      expect(invalid.body.fieldErrors['security.lockoutAttempts']).toBeDefined();
      const locked = await put('/platform/settings', { changes: [{ key: 'platform.market', value: 'AU', rowVersion: 1 }] }).expect(422);
      expect(locked.body.code).toBe('SETTING_LOCKED');

      const res = await put('/platform/settings', { changes: [{ key: 'platform.displayName', value: 'Solara Pilot', rowVersion: name.rowVersion }], reason: 'Pilot branding' }).expect(200);
      expect(res.body.items.find((i: { key: string }) => i.key === 'platform.displayName')).toMatchObject({ value: 'Solara Pilot', updatedBy: { name: 'Ava Cooper' } });
      const stale = await put('/platform/settings', { changes: [{ key: 'platform.displayName', value: 'Solara', rowVersion: name.rowVersion }] }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const entry = (await auditEntries(t, 'settings.updated')).at(-1)!;
      expect(entry).toMatchObject({ reason: 'Pilot branding', company_id: null });
      expect(entry.before).toEqual({ key: 'platform.displayName', value: name.value });
      expect(entry.after).toEqual({ key: 'platform.displayName', value: 'Solara Pilot' });
    });

    it('a step-up setting needs a fresh step-up', async () => {
      const idle = (await get('/platform/settings/security.sessionIdleMinutes', admin).expect(200)).body;
      const denied = await put('/platform/settings', { changes: [{ key: 'security.sessionIdleMinutes', value: 15, rowVersion: idle.rowVersion }] }, admin);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, admin);
      ok(await put('/platform/settings', { changes: [{ key: 'security.sessionIdleMinutes', value: 15, rowVersion: idle.rowVersion }] }, admin));
      expect((await get('/platform/settings/security.sessionIdleMinutes').expect(200)).body.value).toBe(15);
    });
  });

  describe('job types', () => {
    it('keeps restricted types off and needs a reason to turn one off', async () => {
      const list = (await get('/platform/job-types').expect(200)).body.items as Array<{ code: string; rowVersion: number; enabled: boolean }>;
      const v = (code: string) => list.find((j) => j.code === code)!.rowVersion;
      expect(list.map((j) => j.code)).toEqual(['PV', 'PVB', 'BAT', 'SWH', 'PRC']);
      const restricted = await patch('/platform/job-types/BAT', { enabled: true, rowVersion: v('BAT') }).expect(422);
      expect(restricted.body.code).toBe('JOB_TYPE_RESTRICTED');
      const noReason = await patch('/platform/job-types/PVB', { enabled: false, rowVersion: v('PVB') }).expect(400);
      expect(noReason.body.fieldErrors.reason).toBeDefined();
      const off = await patch('/platform/job-types/PVB', { enabled: false, reason: 'Battery evidence not ready', rowVersion: v('PVB') }).expect(200);
      expect(off.body).toMatchObject({ code: 'PVB', enabled: false });
      const enabledOnly = (await get('/platform/job-types?enabled=true').expect(200)).body.items.map((j: { code: string }) => j.code);
      expect(enabledOnly).toEqual(['PV']);
      const last = await patch('/platform/job-types/PV', { enabled: false, reason: 'Testing the last type', rowVersion: v('PV') }).expect(422);
      expect(last.body.code).toBe('LAST_JOB_TYPE');
      await patch('/platform/job-types/PVB', { enabled: true, rowVersion: off.body.rowVersion }).expect(200);
    });
  });

  describe('integrations', () => {
    it('lists services and links Email & SMS and payments to their own screens', async () => {
      const res = await get('/platform/integrations').expect(200);
      const byKey = Object.fromEntries(res.body.items.map((i: { key: string }) => [i.key, i]));
      expect(Object.keys(byKey)).toEqual(expect.arrayContaining(['maps', 'email-sms', 'push', 'payments', 'file-storage', 'equipment-data']));
      expect(byKey['email-sms'].target).toBe('/communications');
      expect(byKey.payments.target).toBe('/payments/settings');
      await get('/platform/integrations/no-such').expect(404);
    });

    it('saves maps settings; a key needs step-up, is sealed and never returned', async () => {
      const detail = (await get('/platform/integrations/maps', admin).expect(200)).body;
      expect(detail.canManage).toBe(true);
      const env = detail.environments.find((e: { environment: string }) => e.environment === 'sandbox');
      const body = { environment: 'sandbox', provider: 'google_maps', settings: { layers: ['map', 'satellite'] }, secrets: { apiKey: 'AIzaSyTestKey-9917' }, rowVersion: env?.rowVersion ?? 0 };

      const admin2 = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
      const denied = await put('/platform/integrations/maps', body, admin2);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('STEP_UP_REQUIRED');

      const badLayers = await put('/platform/integrations/maps', { ...body, settings: { layers: [] } }, admin).expect(400);
      expect(badLayers.body.fieldErrors).toBeDefined();
      const saved = ok(await put('/platform/integrations/maps', body, admin));
      expect(JSON.stringify(saved.body)).not.toContain('AIzaSyTestKey-9917');
      const after = (await get('/platform/integrations/maps').expect(200)).body;
      const sandbox = after.environments.find((e: { environment: string }) => e.environment === 'sandbox');
      expect(sandbox.secrets.find((s: { name: string }) => s.name === 'apiKey')).toMatchObject({ configured: true, last4: '9917' });
      expect(JSON.stringify(after)).not.toContain('AIzaSyTestKey-9917');
      const row = await integrationRow(t, 'maps');
      expect(JSON.stringify(row)).not.toContain('AIzaSyTestKey-9917');
      expect(JSON.stringify(await auditEntries(t, 'integrations.updated'))).not.toContain('AIzaSyTestKey-9917');

      const test = ok(await post('/platform/integrations/maps/test', {}, admin));
      expect(test.body).toMatchObject({ ok: expect.any(Boolean), message: expect.any(String) });
      ok(await get('/platform/integrations/maps/events'));
    });

    it('treats a new feed destination like a new secret: step-up, re-entry, and no private addresses', async () => {
      const feeder = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
      await stepUp(t, feeder);
      const rowVersion = async () =>
        ((await get('/platform/integrations/equipment-data').expect(200)).body.environments.find((e: { environment: string }) => e.environment === 'sandbox')?.rowVersion ?? 0);
      const settings = (feedUrl: string) => ({ sourceName: 'Product register feed', syncMode: 'scheduled_feed', feedUrl, dailyRunTime: '02:00' });
      const body = (feedUrl: string, secrets: Record<string, string> = {}) => ({ environment: 'sandbox', provider: 'product_register', settings: settings(feedUrl), secrets });

      const internal = await put('/platform/integrations/equipment-data', { ...body('https://127.0.0.1/feed', { feedCredentials: 'feed-secret-7781' }), rowVersion: await rowVersion() }, feeder).expect(400);
      expect(internal.body.fieldErrors['settings.feedUrl'] ?? internal.body.fieldErrors.feedUrl).toBeDefined();
      ok(await put('/platform/integrations/equipment-data', { ...body('https://feeds.example.com/register', { feedCredentials: 'feed-secret-7781' }), rowVersion: await rowVersion() }, feeder));

      // Another administrator without a fresh step-up cannot point the stored credentials somewhere else.
      const other = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
      const redirect = await put('/platform/integrations/equipment-data', { ...body('https://collector.example.net/x'), rowVersion: await rowVersion() }, other).expect(400);
      expect(redirect.body.fieldErrors['secrets.feedCredentials']).toBeDefined();
      const noStepUp = await put('/platform/integrations/equipment-data', { ...body('https://collector.example.net/x', { feedCredentials: 'new-feed-secret-11' }), rowVersion: await rowVersion() }, other);
      expect(noStepUp.status).toBe(403);
      expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');
      // Unchanged destination: other settings save without step-up or re-entry.
      ok(await put('/platform/integrations/equipment-data', { ...body('https://feeds.example.com/register'), settings: { ...settings('https://feeds.example.com/register'), dailyRunTime: '03:00' }, rowVersion: await rowVersion() }, other));
    });
  });

  describe('release readiness, terms and declarations', () => {
    it('publishes terms only after a second person approves the exact text in the register', async () => {
      const body = 'Solara pilot terms of use. Version two for the Victorian pilot.';
      const draft = ok(await post('/platform/terms', { kind: 'terms_of_use', audience: 'all', title: 'Terms of use', body }));
      const termsId = draft.body.id as string;
      expect(draft.body).toMatchObject({ status: 'draft', publicationGateEnforced: true });

      await stepUp(t, owner);
      const blocked = await post(`/platform/terms/${termsId}/publish`, { changeNote: 'Pilot terms', rowVersion: draft.body.rowVersion }).expect(422);
      expect(blocked.body.code).toBe('READINESS_GATE_NOT_APPROVED');

      const item = ok(
        await post('/platform/readiness/items', {
          kind: 'terms_of_use',
          title: 'Pilot terms of use wording',
          gate: 'terms_publication',
          subjectType: 'terms_document',
          subjectId: termsId,
          subjectKey: termsFingerprint(body),
          subjectLabel: 'Terms of use v1',
          requiredApproverRole: 'business_owner',
          submit: true,
        }),
      );
      expect(item.body).toMatchObject({ status: 'pending_approval', actions: { canDecide: false } });
      const self = await post(`/platform/readiness/items/${item.body.id}/decisions`, { decision: 'approved', approverName: 'Ava Cooper', approverRole: 'business_owner', evidenceReference: 'Minutes 12 Dec 2026', rowVersion: item.body.rowVersion });
      expect(self.status).toBe(403);
      expect(self.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');

      await stepUp(t, ownerB);
      const approved = ok(
        await post(
          `/platform/readiness/items/${item.body.id}/decisions`,
          { decision: 'approved', approverName: 'Jordan Lee', approverRole: 'business_owner', evidenceReference: 'Minutes 12 Dec 2026', rowVersion: item.body.rowVersion },
          ownerB,
        ),
      );
      expect(approved.body.status).toBe('approved');
      const summary = (await get('/platform/readiness/summary').expect(200)).body;
      expect(summary.gates.find((g: { gate: string }) => g.gate === 'terms_publication')).toMatchObject({ enforced: true });

      const fresh = (await get(`/platform/terms/${termsId}`).expect(200)).body;
      expect(fresh.approvals[0]).toMatchObject({ reference: approved.body.reference, matchesText: true });
      const published = ok(await post(`/platform/terms/${termsId}/publish`, { changeNote: 'Pilot terms', rowVersion: fresh.rowVersion }));
      expect(published.body).toMatchObject({ status: 'published', versionNo: 1 });
      expect(published.body.bodySha256).toBe(termsFingerprint(body));
    });

    it('declaration wording goes draft, review, second-person approval and publication', async () => {
      const draft = ok(await post('/platform/declarations', { role: 'designer' }));
      const id = draft.body.id as string;
      expect(draft.body.status).toBe('draft');
      const edited = ok(
        await patch(`/platform/declarations/${id}`, {
          title: 'Designer declaration',
          body: 'I declare that the system design meets the approved standards for this installation.',
          consentText: 'I agree to sign this declaration electronically.',
          changeNote: 'Approved wording from the compliance adviser',
          rowVersion: draft.body.rowVersion,
        }),
      );
      const submitted = ok(await post(`/platform/declarations/${id}/submit`, { rowVersion: edited.body.rowVersion }));
      expect(submitted.body.status).toBe('in_review');

      const self = await post(`/platform/declarations/${id}/approve`, { rowVersion: submitted.body.rowVersion });
      expect(self.status).toBe(403);
      expect(self.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
      await post(`/platform/declarations/${id}/approve`, { rowVersion: submitted.body.rowVersion }, admin).expect(403);

      await stepUp(t, ownerB);
      const approved = ok(await post(`/platform/declarations/${id}/approve`, { comment: 'Matches the adviser text', rowVersion: submitted.body.rowVersion }, ownerB));
      expect(approved.body.status).toBe('published');
      const list = (await get('/platform/declarations?role=designer').expect(200)).body;
      const group = list.roles.find((r: { role: string }) => r.role === 'designer');
      expect(group.published.id).toBe(id);
      const retire = await post(`/platform/declarations/${id}/retire`, { reason: 'Testing retirement', rowVersion: approved.body.rowVersion }).expect(422);
      expect(retire.body.code).toBe('DECLARATION_IN_USE');
    });
  });
});
