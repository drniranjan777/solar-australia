/*
 * Customers module (C32, UI-CA-03, C03 match, C04 pins and address lookup): directory filters, contact
 * detail visibility, edits with optimistic locking, masked matches, pin versions with the location
 * access log, the dataset geocoder and "not configured" fallback, tenant isolation and permissions.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { jobs, locationAccessLog, sitePinHistory } from '../src/database/schema';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { DatasetGeocoder } from '../src/modules/customers/geo/geocoding.provider';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, signIn, type SignedIn, type TestUser } from './support/auth';
import { DATASET_ENTRIES, insertCustomer, insertSite } from './support/customers';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('customers', () => {
  let t: TestApp;
  let adminA: SignedIn;
  let adminAUser: TestUser;
  let adminB: SignedIn;
  let readerA: SignedIn;
  let noContactA: SignedIn;
  let companyAId: string;
  let datasetDir: string;
  let amelia: { id: string };
  let ameliaSite: { id: string };

  const get = (path: string, s: SignedIn = adminA) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = adminA) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = adminA) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);

  beforeAll(async () => {
    datasetDir = mkdtempSync(join(tmpdir(), 'solara-geo-'));
    const datasetPath = join(datasetDir, 'addresses.json');
    writeFileSync(datasetPath, JSON.stringify(DATASET_ENTRIES));
    process.env.GEOCODER_DATASET = datasetPath;
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule] });
    const a = await createCompanyWithAdmin(t);
    companyAId = a.company.id;
    adminAUser = a.admin;
    adminA = await signIn(t, a.admin, 'company');
    readerA = await signIn(t, await createMember(t, a.company.id, [{ permissions: [['customers.read', 'company'], ['customers.contact_details', 'company']] }], { webAccess: true }), 'company');
    noContactA = await signIn(t, await createMember(t, a.company.id, [{ permissions: [['customers.read', 'company'], ['jobs.read', 'company']] }], { webAccess: true }), 'company');
    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    amelia = await insertCustomer(t, companyAId, { firstName: 'Amelia', lastName: 'Park', email: 'amelia.park@example.test', mobile: '+61491570006' });
    ameliaSite = await insertSite(t, companyAId, amelia.id);
    await insertCustomer(t, companyAId, { type: 'organisation', firstName: null, lastName: null, organisationName: 'Harbour Holdings', contactName: 'Noah Reed', mobile: null, missingChannelReasons: { mobile: { code: 'declined' } } });
  });

  afterAll(async () => {
    delete process.env.GEOCODER_DATASET;
    await t?.close();
    rmSync(datasetDir, { recursive: true, force: true });
  });

  describe('directory (C32)', () => {
    it('lists, searches and filters the tenant’s customers', async () => {
      const all = (await get('/customers').expect(200)).body;
      expect(all.total).toBe(2);
      expect(all.items[0]).toMatchObject({ displayName: 'Amelia Park', type: 'individual', mobile: '+61491570006', siteSummary: { suburb: 'Brighton', count: 1 } });
      const org = all.items.find((c: { type: string }) => c.type === 'organisation');
      expect(org).toMatchObject({ displayName: 'Harbour Holdings', mobile: null, mobileMissingReason: 'declined' });
      expect((await get('/customers?q=0491 570').expect(200)).body.items.map((c: { id: string }) => c.id)).toEqual([amelia.id]);
      expect((await get('/customers?q=brighton').expect(200)).body.total).toBe(1);
      expect((await get('/customers?type=organisation').expect(200)).body.total).toBe(1);
      expect((await get('/customers?suburbs=brighton').expect(200)).body.total).toBe(1);
      expect((await get('/customers?recent=none').expect(200)).body.total).toBe(2);
      expect((await get('/customers/suburbs').expect(200)).body.items).toEqual(['Brighton']);
      await get('/customers?sort=email:asc').expect(400);
      expect((await get('/customers', adminB).expect(200)).body.total).toBe(0);
    });

    it('withholds contact details without customers.contact_details', async () => {
      const page = (await get('/customers', noContactA).expect(200)).body;
      expect(page.contactDetailsVisible).toBe(false);
      expect(page.items.every((c: { email: string | null; mobile: string | null }) => c.email === null && c.mobile === null)).toBe(true);
      // Contact values are not searchable for this reader.
      expect((await get('/customers?q=amelia.park@', noContactA).expect(200)).body.total).toBe(0);
      const detail = (await get(`/customers/${amelia.id}`, noContactA).expect(200)).body;
      expect(detail.customer).toMatchObject({ email: null, mobile: null, contactDetailsVisible: false });
    });
  });

  describe('detail and edits (UI-CA-03)', () => {
    it('returns the customer with sites and jobs', async () => {
      const detail = (await get(`/customers/${amelia.id}`).expect(200)).body;
      expect(detail.customer).toMatchObject({ displayName: 'Amelia Park', email: 'amelia.park@example.test', jobCount: 0, rowVersion: 1 });
      expect(detail.sites).toEqual([expect.objectContaining({ id: ameliaSite.id, shortAddress: '18 Linden Road, Brighton', pinStatus: 'unconfirmed' })]);
      expect(detail.jobs).toEqual([]);
    });

    it('validates formats, keeps the stored type fields only and rejects stale edits', async () => {
      const bad = await patch(`/customers/${amelia.id}`, { rowVersion: 1, mobile: '1234', email: 'nope', abn: '123' }).expect(400);
      expect(Object.keys(bad.body.fieldErrors).sort()).toEqual(['email', 'mobile']);
      const ok = await patch(`/customers/${amelia.id}`, { rowVersion: 1, mobile: '0412 345 678', phone: '(03) 5550 0110', preferredChannel: 'sms' }).expect(200);
      expect(ok.body.customer).toMatchObject({ firstName: 'Amelia', lastName: 'Park', email: 'amelia.park@example.test', mobile: '+61412345678', phone: '+61355500110', preferredChannel: 'sms', rowVersion: 2 });
      const stale = await patch(`/customers/${amelia.id}`, { rowVersion: 1, firstName: 'Amy' }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const reason = await patch(`/customers/${amelia.id}`, { rowVersion: 2, email: null, missingChannelReasons: { email: { code: 'other' } } }).expect(400);
      expect(reason.body.fieldErrors['missingChannelReasons.email']).toBeDefined();
      const audit = await auditActions(t, { entityId: amelia.id });
      expect(audit.map((a) => a.action)).toContain('customer.updated');
      await patch(`/customers/${amelia.id}`, { rowVersion: 2, mobile: '0412 000 000' }, readerA).expect(403);
    });

    it('suggests existing customers by mobile or email with masked values', async () => {
      const res = (await post('/customers/match', { mobile: '0412 345 678' }).expect(200)).body;
      expect(res.matches).toEqual([expect.objectContaining({ id: amelia.id, displayName: 'Amelia Park', mobileMasked: '0412 ••• 678', matchedOn: ['mobile'] })]);
      expect(JSON.stringify(res)).not.toContain('+61412345678');
      expect((await post('/customers/match', { mobile: '0412 345 678' }, adminB).expect(200)).body.matches).toEqual([]);
      await post('/customers/match', { mobile: '0412 345 678' }, readerA).expect(403);
    });
  });

  describe('site pins and address lookup (C04)', () => {
    it('answers address searches only from the configured dataset', async () => {
      const found = (await get('/geo/address-suggestions?q=linden brighton').expect(200)).body;
      expect(found).toMatchObject({ available: true, provider: 'dataset' });
      expect(found.suggestions).toEqual([{ placeId: 'ds:18-linden-road-brighton', label: '18 Linden Road, Brighton VIC 3186' }]);
      expect((await get('/geo/address-suggestions?q=nowhere street').expect(200)).body.suggestions).toEqual([]);
      const details = (await get('/geo/address-details/ds:18-linden-road-brighton').expect(200)).body;
      expect(details).toMatchObject({ streetNumber: '18', streetName: 'Linden', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186', latitude: -37.9091, longitude: 144.9924 });
      await get('/geo/address-details/ds:unknown').expect(404);
      await get('/geo/address-suggestions?q=linden', readerA).expect(403);
    });

    it('reports "not configured" rather than inventing results when no dataset is set', async () => {
      const geocoder = new DatasetGeocoder(undefined);
      expect(await geocoder.suggest('18 Linden Road')).toMatchObject({ available: false, reason: 'not_configured' });
      expect(await geocoder.details('ds:18-linden-road-brighton')).toBe('not_configured');
    });

    it('confirms pin versions, warns on distance and logs location access', async () => {
      const first = (await post(`/sites/${ameliaSite.id}/pin`, { latitude: -37.9092, longitude: 144.9925, source: 'manual', expectedPinVersion: 0 }).expect(200)).body;
      expect(first).toMatchObject({ pinVersion: 1, pinStatus: 'confirmed', warning: null, afterAssignment: false });
      expect(first.distanceFromAddressM).toBeLessThan(50);
      const stale = await post(`/sites/${ameliaSite.id}/pin`, { latitude: -37.9, longitude: 144.99, source: 'manual', expectedPinVersion: 0 }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      await post(`/sites/${ameliaSite.id}/pin`, { latitude: 51.5, longitude: -0.12, source: 'manual', expectedPinVersion: 1 }).expect(400);
      const far = (await post(`/sites/${ameliaSite.id}/pin`, { latitude: -37.92, longitude: 144.9924, source: 'manual', expectedPinVersion: 1 }).expect(200)).body;
      expect(far.pinVersion).toBe(2);
      expect(far.warning).toMatch(/m from the address/);
      const history = (await get(`/sites/${ameliaSite.id}/pin-history`).expect(200)).body;
      expect(history.items.map((h: { versionNo: number }) => h.versionNo)).toEqual([2, 1]);
      const logs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.companyId, companyAId)));
      expect(logs.some((l) => l.subjectType === 'site_pin_history')).toBe(true);
      expect(logs.some((l) => l.subjectType === 'site' && l.subjectId === ameliaSite.id)).toBe(true);
      expect((await auditActions(t, { entityId: ameliaSite.id })).map((a) => a.action)).toContain('site.pin_confirmed');
    });

    it('requires a reason to move the pin of an assigned job’s site', async () => {
      const site = await insertSite(t, companyAId, amelia.id, { streetNumber: '20' });
      await post(`/sites/${site.id}/pin`, { latitude: -37.9091, longitude: 144.9924, source: 'manual', expectedPinVersion: 0 }).expect(200);
      const jobId = randomUUID();
      await t.db.systemTx(async (tx) => {
        await tx.insert(jobs).values({ id: jobId, companyId: companyAId, jobNumber: 'SL-9001', jobSequenceNo: 9001, jobType: 'PV', customerId: amelia.id, siteId: site.id });
      });
      // Status set directly: the assignments module owns the real flow.
      await t.db.systemTx((tx) =>
        tx.execute(
          sql`update jobs set status = 'assigned', installation_date = current_date, grid_connection = 'stand_alone', client_type = 'individual', assigned_at = now(), assigned_by = ${adminAUser.userId}, template_version_id = (select id from template_versions where status = 'published' limit 1) where id = ${jobId}`,
        ),
      );
      const refused = await post(`/sites/${site.id}/pin`, { latitude: -37.9093, longitude: 144.9926, source: 'manual', expectedPinVersion: 1 }).expect(400);
      expect(refused.body.fieldErrors.reason).toBeDefined();
      const moved = (await post(`/sites/${site.id}/pin`, { latitude: -37.9093, longitude: 144.9926, source: 'manual', expectedPinVersion: 1, reason: 'Installer reported the meter box at the rear.' }).expect(200)).body;
      expect(moved.afterAssignment).toBe(true);
      const [row] = await t.db.systemTx((tx) => tx.select().from(sitePinHistory).where(and(eq(sitePinHistory.siteId, site.id), eq(sitePinHistory.versionNo, 2))));
      expect(row).toMatchObject({ afterAssignment: true, jobId });
      const [job] = await t.db.systemTx((tx) => tx.select({ packageVersion: jobs.packageVersion }).from(jobs).where(eq(jobs.id, jobId)));
      expect(job!.packageVersion).toBe(2);
    });
  });

  describe('tenant isolation and permissions', () => {
    it('returns 404 for another company’s customers and sites', async () => {
      await get(`/customers/${amelia.id}`, adminB).expect(404);
      await patch(`/customers/${amelia.id}`, { rowVersion: 1, firstName: 'X' }, adminB).expect(404);
      await post(`/sites/${ameliaSite.id}/pin`, { latitude: -37.9, longitude: 144.99, source: 'manual', expectedPinVersion: 2 }, adminB).expect(404);
      await get(`/sites/${ameliaSite.id}/pin-history`, adminB).expect(404);
      await get(`/customers/${randomUUID()}`).expect(404);
    });

    it('refuses members without customer permissions', async () => {
      const field = await signIn(t, await createMember(t, companyAId, [{ permissions: [['jobs.read', 'assigned']] }], { webAccess: true }), 'company');
      await get('/customers', field).expect(403);
      await get(`/customers/${amelia.id}`, field).expect(403);
      await get('/customers/suburbs', field).expect(403);
      await post(`/sites/${ameliaSite.id}/pin`, { latitude: -37.9, longitude: 144.99, source: 'manual', expectedPinVersion: 2 }, field).expect(403);
      await get(`/sites/${ameliaSite.id}/pin-history`, readerA).expect(403);
    });
  });
});
