/**
 * Company settings (C28, UI-14; MODULES row 22) and partners/retailers (BRD-p18-06): profile, job
 * defaults, branding, notification policies and read-only integration health. settings.read shows,
 * settings.manage edits; another company's rows are invisible (404) and stale versions give 409.
 */
import { randomUUID } from 'node:crypto';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CompanySettingsModule } from '../src/modules/company-settings/company-settings.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, setPlatformSetting, signIn, type SignedIn, type TestCompany } from './support/auth';
import { companyRow, giveSubscription, NOT_AN_IMAGE, partnerRows, PNG_1X1, policyRow, setIntegration } from './support/company-settings';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('Company settings (e2e)', () => {
  let t: TestApp;
  let company: TestCompany;
  let other: TestCompany;
  let admin: SignedIn;
  let otherAdmin: SignedIn;
  let reader: SignedIn;
  let outsider: SignedIn;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, CompanySettingsModule] });
    const a = await createCompanyWithAdmin(t);
    company = a.company;
    admin = await signIn(t, a.admin, 'company');
    const b = await createCompanyWithAdmin(t);
    other = b.company;
    otherAdmin = await signIn(t, b.admin, 'company');
    reader = await signIn(t, await createMember(t, company.id, [{ permissions: ['settings.read'] }]), 'company');
    outsider = await signIn(t, await createMember(t, company.id, [{ permissions: ['jobs.read'] }]), 'company');
    await giveSubscription(t, company.id, { planName: 'Growth', pvRateCents: 40, batteryRateCents: 55, endsOn: '2027-12-31' });
    await setPlatformSetting(t, 'platform.supportEmail', 'support@example.test');
  });

  afterAll(async () => {
    await t?.close();
  });

  async function settings(session: SignedIn = admin) {
    return (await t.http.get(`${API}/company/settings`).set(authHeader(session)).expect(200)).body;
  }

  function profileBody(rowVersion: number, overrides: Record<string, unknown> = {}) {
    return {
      rowVersion,
      tradingName: company.tradingName,
      state: 'VIC',
      timezone: 'Australia/Melbourne',
      customerUpdateChannels: 'email_sms',
      ...overrides,
    };
  }

  describe('GET /company/settings', () => {
    it('returns the profile, subscription summary, AUD and options for a manager', async () => {
      const body = await settings();
      expect(body.profile).toMatchObject({ id: company.id, code: company.code, tradingName: company.tradingName, state: 'VIC', timezone: 'Australia/Melbourne' });
      expect(body.profile.legalName).toBe(`${company.tradingName} Pty Ltd`);
      expect(body.subscription).toMatchObject({ planName: 'Growth', status: 'active', endsOn: '2027-12-31', pvRateCents: 40, batteryRateCents: 55 });
      expect(body.currency).toBe('AUD');
      expect(body.platformSupportEmail).toBe('support@example.test');
      expect(body.canManage).toBe(true);
      expect(body.options.states).toContainEqual({ value: 'VIC', label: 'Victoria' });
      expect(body.options.timezones).toContain('Australia/Lord_Howe');
      expect(body.options.stateTimezones.WA).toBe('Australia/Perth');
      expect(body.options.customerUpdateChannels).toContainEqual({ value: 'email', label: 'Email only' });
      expect(body.branding).toMatchObject({ hasLogo: false, logoUrl: null });
      expect(body.defaults.platformCredentialExpiryWarningDays).toBeGreaterThan(0);
    });

    it('is read-only for settings.read and refused without it', async () => {
      const body = await settings(reader);
      expect(body.canManage).toBe(false);
      const res = await t.http.patch(`${API}/company/profile`).set(authHeader(reader)).send(profileBody(body.profile.rowVersion)).expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      await t.http.get(`${API}/company/settings`).set(authHeader(outsider)).expect(403);
      await t.http.get(`${API}/company/notification-policies`).set(authHeader(outsider)).expect(403);
      await t.http.get(`${API}/company/integration-status`).set(authHeader(outsider)).expect(403);
      await t.http.get(`${API}/company/partners`).set(authHeader(outsider)).expect(403);
    });

    it('gives any member the platform contact for model requests (C29)', async () => {
      const res = await t.http.get(`${API}/company/platform-contact`).set(authHeader(outsider)).expect(200);
      expect(res.body).toMatchObject({ supportEmail: 'support@example.test', companyName: company.tradingName });
      expect(typeof res.body.platformName).toBe('string');
    });

    it('shows each company only its own record', async () => {
      const mine = await settings();
      const theirs = await settings(otherAdmin);
      expect(theirs.profile.id).toBe(other.id);
      expect(theirs.profile.id).not.toBe(mine.profile.id);
      expect(theirs.subscription).toBeNull();
    });
  });

  describe('PATCH /company/profile', () => {
    it('saves business details, normalises the phone and audits before and after', async () => {
      const before = await settings();
      const res = await t.http
        .patch(`${API}/company/profile`)
        .set(authHeader(admin))
        .send(
          profileBody(before.profile.rowVersion, {
            tradingName: `${company.tradingName} Renewables`,
            state: 'NSW',
            timezone: 'Australia/Sydney',
            officeEmail: 'Office@Example.test',
            phone: '(02) 5550 0100',
            addressLine: '30 Bay Road',
            suburb: 'Brighton',
            postcode: '2216',
            customerUpdateChannels: 'email',
          }),
        )
        .expect(200);
      expect(res.body.profile).toMatchObject({
        tradingName: `${company.tradingName} Renewables`,
        state: 'NSW',
        timezone: 'Australia/Sydney',
        officeEmail: 'office@example.test',
        phoneE164: '+61255500100',
        officeAddress: '30 Bay Road, Brighton NSW 2216',
        customerUpdateChannels: 'email',
        rowVersion: before.profile.rowVersion + 1,
      });
      const row = await companyRow(t, company.id);
      expect(row.legalName).toBe(`${company.tradingName} Pty Ltd`);
      const audits = await auditActions(t, { entityId: company.id, action: 'company.profile_updated' });
      expect(audits).toHaveLength(1);
      expect(audits[0].companyId).toBe(company.id);
      company.tradingName = `${company.tradingName} Renewables`;
    });

    it('refuses a stale version with 409 and invalid input with 400', async () => {
      const current = await settings();
      const stale = await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion - 1)).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const tz = await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion, { timezone: 'Europe/London' })).expect(400);
      expect(tz.body.code).toBe('VALIDATION_FAILED');
      await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion, { tradingName: 'A' })).expect(400);
      await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion, { postcode: '12' })).expect(400);
      await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion, { phone: '555' })).expect(400);
    });

    it('refuses a trading name another company already uses', async () => {
      const current = await settings();
      const res = await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(current.profile.rowVersion, { tradingName: other.tradingName })).expect(409);
      expect(res.body.code).toBe('TRADING_NAME_IN_USE');
    });
  });

  describe('PATCH /company/defaults', () => {
    it('stores job defaults in the company settings and audits them', async () => {
      const current = await settings();
      const res = await t.http
        .patch(`${API}/company/defaults`)
        .set(authHeader(admin))
        .send({ rowVersion: current.profile.rowVersion, coesRequiredDefault: true, credentialExpiryWarningDays: 45, fieldShareTeamPhone: true })
        .expect(200);
      expect(res.body.defaults).toMatchObject({ coesRequiredDefault: true, credentialExpiryWarningDays: 45, fieldShareTeamPhone: true });
      expect((await companyRow(t, company.id)).settings).toMatchObject({ coesRequiredDefault: true, credentialExpiryWarningDays: 45 });
      expect(await auditActions(t, { entityId: company.id, action: 'company.defaults_updated' })).toHaveLength(1);
      const cleared = await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: res.body.profile.rowVersion, credentialExpiryWarningDays: null }).expect(200);
      expect(cleared.body.defaults.credentialExpiryWarningDays).toBeNull();
    });

    it('sets, validates and clears the business hours used by C07 and C31', async () => {
      const current = await settings();
      const bad = await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: current.profile.rowVersion, businessHoursStart: '16:00', businessHoursEnd: '08:00' }).expect(400);
      expect(bad.body.fieldErrors.businessHoursEnd).toBeDefined();
      await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: current.profile.rowVersion, businessHoursStart: '7:5', businessHoursEnd: '16:00' }).expect(400);
      await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: current.profile.rowVersion, businessHoursStart: '07:30', businessHoursEnd: null }).expect(400);
      const set = await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: current.profile.rowVersion, businessHoursStart: '07:30', businessHoursEnd: '15:30' }).expect(200);
      expect(set.body.defaults.businessHours).toEqual({ start: '07:30', end: '15:30' });
      expect((await companyRow(t, company.id)).settings).toMatchObject({ businessHours: { start: '07:30', end: '15:30' } });
      const cleared = await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: set.body.profile.rowVersion, businessHoursStart: null, businessHoursEnd: null }).expect(200);
      expect(cleared.body.defaults.businessHours).toBeNull();
    });

    it('validates the warning window and refuses a reader', async () => {
      const current = await settings();
      await t.http.patch(`${API}/company/defaults`).set(authHeader(admin)).send({ rowVersion: current.profile.rowVersion, credentialExpiryWarningDays: 0 }).expect(400);
      await t.http.patch(`${API}/company/defaults`).set(authHeader(reader)).send({ rowVersion: current.profile.rowVersion, coesRequiredDefault: false }).expect(403);
    });
  });

  describe('branding', () => {
    it('uploads a PNG logo, returns a signed link and removes it', async () => {
      const current = await settings();
      const up = await t.http
        .post(`${API}/company/branding/logo`)
        .set(authHeader(admin))
        .field('rowVersion', String(current.profile.rowVersion))
        .attach('file', PNG_1X1, { filename: 'logo.png', contentType: 'image/png' })
        .expect(201);
      expect(up.body.branding.hasLogo).toBe(true);
      expect(typeof up.body.branding.logoUrl).toBe('string');
      const row = await companyRow(t, company.id);
      expect(row.logoKey).toContain(`companies/${company.id}/branding/`);
      expect(row.logoSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(await auditActions(t, { entityId: company.id, action: 'company.logo_updated' })).toHaveLength(1);

      const removed = await t.http.delete(`${API}/company/branding/logo`).query({ rowVersion: up.body.profile.rowVersion }).set(authHeader(admin)).expect(200);
      expect(removed.body.branding.hasLogo).toBe(false);
      const again = await t.http.delete(`${API}/company/branding/logo`).query({ rowVersion: removed.body.profile.rowVersion }).set(authHeader(admin)).expect(409);
      expect(again.body.code).toBe('NO_LOGO');
    });

    it('refuses files that are not PNG or JPEG', async () => {
      const current = await settings();
      const res = await t.http
        .post(`${API}/company/branding/logo`)
        .set(authHeader(admin))
        .field('rowVersion', String(current.profile.rowVersion))
        .attach('file', NOT_AN_IMAGE, { filename: 'logo.png', contentType: 'image/png' })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('notification policies', () => {
    it('lists configurable rules with defaults and locked rules read-only', async () => {
      const res = await t.http.get(`${API}/company/notification-policies`).set(authHeader(reader)).expect(200);
      const due = res.body.items.find((i: { eventKey: string }) => i.eventKey === 'task_due');
      expect(due).toMatchObject({ label: 'Task due', enabled: true, channels: ['push'], supportsLeadTime: true, leadTimeMinutes: 60, leadTimeLabel: 'One hour before', locked: false, customised: false });
      const locked = res.body.items.find((i: { eventKey: string }) => i.eventKey === 'correction_request');
      expect(locked).toMatchObject({ locked: true, enabled: true });
      expect(res.body.items.find((i: { eventKey: string }) => i.eventKey === 'credit_adjustment_review')).toBeUndefined();
      expect(res.body.leadTimes.map((l: { value: string }) => l.value)).toEqual(['15', '30', '60', '120', '1440']);
    });

    it('saves a company choice, then requires its version, and keeps it per company', async () => {
      const first = await t.http
        .put(`${API}/company/notification-policies/task_due`)
        .set(authHeader(admin))
        .send({ enabled: true, channels: ['push', 'email'], leadTimeMinutes: 30 })
        .expect(200);
      expect(first.body).toMatchObject({ customised: true, channels: ['push', 'email'], leadTimeMinutes: 30, summary: 'Push and email • 30 minutes before', rowVersion: 1 });
      expect(await policyRow(t, company.id, 'task_due')).toMatchObject({ enabled: true, leadTimeMinutes: 30 });
      expect(await auditActions(t, { action: 'company.notification_policy_updated' })).toHaveLength(1);

      const stale = await t.http.put(`${API}/company/notification-policies/task_due`).set(authHeader(admin)).send({ enabled: false, channels: [] }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const off = await t.http.put(`${API}/company/notification-policies/task_due`).set(authHeader(admin)).send({ enabled: false, channels: [], rowVersion: 1 }).expect(200);
      expect(off.body).toMatchObject({ enabled: false, summary: 'Off', rowVersion: 2 });

      const theirs = await t.http.get(`${API}/company/notification-policies`).set(authHeader(otherAdmin)).expect(200);
      expect(theirs.body.items.find((i: { eventKey: string }) => i.eventKey === 'task_due')).toMatchObject({ customised: false, enabled: true, leadTimeMinutes: 60 });
      expect(await policyRow(t, other.id, 'task_due')).toBeUndefined();
    });

    it('refuses locked rules, unsupported channels, unknown keys and readers', async () => {
      const locked = await t.http.put(`${API}/company/notification-policies/correction_request`).set(authHeader(admin)).send({ enabled: false, channels: [] }).expect(409);
      expect(locked.body.code).toBe('POLICY_LOCKED');
      const sms = await t.http.put(`${API}/company/notification-policies/job_decision`).set(authHeader(admin)).send({ enabled: true, channels: ['sms'] }).expect(400);
      expect(sms.body.code).toBe('VALIDATION_FAILED');
      await t.http.put(`${API}/company/notification-policies/job_decision`).set(authHeader(admin)).send({ enabled: true, channels: [] }).expect(400);
      await t.http.put(`${API}/company/notification-policies/no_such_rule`).set(authHeader(admin)).send({ enabled: true, channels: ['email'] }).expect(404);
      await t.http.put(`${API}/company/notification-policies/credit_adjustment_review`).set(authHeader(admin)).send({ enabled: true, channels: ['email'] }).expect(404);
      await t.http.put(`${API}/company/notification-policies/job_decision`).set(authHeader(reader)).send({ enabled: true, channels: ['email'] }).expect(403);
    });
  });

  describe('GET /company/integration-status', () => {
    it('rolls platform integration health into the five company rows', async () => {
      const checkedAt = new Date('2026-12-18T23:00:00Z');
      await setIntegration(t, 'maps', { status: 'connected', health: 'healthy', checkedAt });
      await setIntegration(t, 'geocoding', { status: 'connected', health: 'healthy', checkedAt });
      await setIntegration(t, 'email', { status: 'connected', health: 'outage' });
      await setIntegration(t, 'sms', { status: 'connected', health: 'healthy' });
      await setIntegration(t, 'storage', { status: 'connected', health: 'degraded' });
      const res = await t.http.get(`${API}/company/integration-status`).set(authHeader(reader)).expect(200);
      const byKey = Object.fromEntries(res.body.items.map((i: { key: string }) => [i.key, i]));
      expect(res.body.items.map((i: { key: string }) => i.key)).toEqual(['maps_geocoding', 'email_sms', 'payment_gateway', 'file_storage', 'equipment_data']);
      expect(byKey.maps_geocoding).toMatchObject({ status: 'connected', checkedAt: checkedAt.toISOString(), message: null, sandbox: true });
      expect(byKey.email_sms.status).toBe('outage');
      expect(byKey.email_sms.message).toContain('Unavailable');
      expect(byKey.file_storage.status).toBe('degraded');
      expect(byKey.payment_gateway).toMatchObject({ status: 'not_connected', checkedAt: null });
      expect(res.body).not.toHaveProperty('items.0.provider');
      expect(res.body.timezone).toBe('Australia/Sydney');
    });
  });

  describe('partners and retailers (BRD-p18-06)', () => {
    let retailerId: string;
    let retailerVersion: number;

    it('adds a default retailer, audits it and offers it in the settings options', async () => {
      const res = await t.http
        .post(`${API}/company/partners`)
        .set(authHeader(admin))
        .set('Idempotency-Key', randomUUID())
        .send({ kind: 'retailer', name: 'Bay Energy Retail', abn: '51 824 753 556', contactEmail: 'Sales@Example.test', contactPhone: '0412 345 678', isDefault: true })
        .expect(201);
      expect(res.body).toMatchObject({ kind: 'retailer', kindLabel: 'Solar retailer', name: 'Bay Energy Retail', abn: '51 824 753 556', contactEmail: 'sales@example.test', contactPhone: '+61412345678', isDefault: true, status: 'active', jobCount: 0 });
      retailerId = res.body.id;
      retailerVersion = res.body.rowVersion;
      expect(await auditActions(t, { entityId: retailerId, action: 'company.partner_created' })).toHaveLength(1);
      const s = await settings();
      expect(s.profile.retailerId).toBe(retailerId);
      expect(s.options.retailers).toContainEqual({ id: retailerId, name: 'Bay Energy Retail', status: 'active', isDefault: true });
    });

    it('refuses duplicate names (ignoring case) and invalid ABNs', async () => {
      const dup = await t.http.post(`${API}/company/partners`).set(authHeader(admin)).set('Idempotency-Key', randomUUID()).send({ kind: 'retailer', name: 'bay energy retail' }).expect(409);
      expect(dup.body.code).toBe('NAME_IN_USE');
      await t.http.post(`${API}/company/partners`).set(authHeader(admin)).set('Idempotency-Key', randomUUID()).send({ kind: 'partner', name: 'Bad ABN Partners', abn: '12345678901' }).expect(400);
      // The same name is free in another company.
      await t.http.post(`${API}/company/partners`).set(authHeader(otherAdmin)).set('Idempotency-Key', randomUUID()).send({ kind: 'retailer', name: 'Bay Energy Retail' }).expect(201);
    });

    it('lists only the company’s own entries and hides others’ ids (404)', async () => {
      const mine = await t.http.get(`${API}/company/partners`).query({ kind: 'retailer' }).set(authHeader(reader)).expect(200);
      expect(mine.body.items.map((i: { id: string }) => i.id)).toEqual([retailerId]);
      const theirs = await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(otherAdmin)).send({ rowVersion: retailerVersion, name: 'Hijacked' }).expect(404);
      expect(theirs.body.code).toBe('NOT_FOUND');
      await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(reader)).send({ rowVersion: retailerVersion, name: 'Renamed' }).expect(403);
    });

    it('renames, deactivates (dropping the default) and reactivates with version checks', async () => {
      const renamed = await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(admin)).send({ rowVersion: retailerVersion, name: 'Bay Energy' }).expect(200);
      expect(renamed.body).toMatchObject({ name: 'Bay Energy', rowVersion: retailerVersion + 1 });
      const stale = await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(admin)).send({ rowVersion: retailerVersion, name: 'Again' }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');

      const off = await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(admin)).send({ rowVersion: renamed.body.rowVersion, status: 'inactive' }).expect(200);
      expect(off.body).toMatchObject({ status: 'inactive', isDefault: false });
      expect(off.body.deactivatedAt).toEqual(expect.any(String));
      expect(await auditActions(t, { entityId: retailerId, action: 'company.partner_deactivated' })).toHaveLength(1);

      const s = await settings();
      expect(s.profile.retailerId).toBeNull();
      const refused = await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(s.profile.rowVersion, { defaultRetailerId: retailerId })).expect(400);
      expect(refused.body.code).toBe('VALIDATION_FAILED');

      const on = await t.http.patch(`${API}/company/partners/${retailerId}`).set(authHeader(admin)).send({ rowVersion: off.body.rowVersion, status: 'active' }).expect(200);
      expect(on.body).toMatchObject({ status: 'active', deactivatedAt: null });
      expect(await auditActions(t, { entityId: retailerId, action: 'company.partner_reactivated' })).toHaveLength(1);
    });

    it('sets the default partner from the profile and keeps one default per kind', async () => {
      const a = await t.http.post(`${API}/company/partners`).set(authHeader(admin)).set('Idempotency-Key', randomUUID()).send({ kind: 'partner', name: 'Southern Partners', isDefault: true }).expect(201);
      const b = await t.http.post(`${API}/company/partners`).set(authHeader(admin)).set('Idempotency-Key', randomUUID()).send({ kind: 'partner', name: 'Northern Partners' }).expect(201);
      const s = await settings();
      expect(s.profile.defaultPartnerId).toBe(a.body.id);
      const saved = await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(s.profile.rowVersion, { state: 'NSW', timezone: 'Australia/Sydney', defaultPartnerId: b.body.id })).expect(200);
      expect(saved.body.profile.defaultPartnerId).toBe(b.body.id);
      const defaults = (await partnerRows(t, company.id)).filter((p) => p.kind === 'partner' && p.isDefault);
      expect(defaults.map((p) => p.id)).toEqual([b.body.id]);
      // Another company's partner id is not accepted as a default.
      const theirs = await t.http.post(`${API}/company/partners`).set(authHeader(otherAdmin)).set('Idempotency-Key', randomUUID()).send({ kind: 'partner', name: 'Their Partner' }).expect(201);
      await t.http.patch(`${API}/company/profile`).set(authHeader(admin)).send(profileBody(saved.body.profile.rowVersion, { state: 'NSW', timezone: 'Australia/Sydney', defaultPartnerId: theirs.body.id })).expect(400);
    });
  });
});
