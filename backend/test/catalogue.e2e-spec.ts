/**
 * Equipment catalogue (S08, S09, S10, S24; UI-CA-05; BRD p6, p15, T02, BRD-p17-12): product create /
 * revise / verify (second person) / retire (step-up), filters, counts and export; CSV imports (mapping,
 * row validation, corrected uploads, publish once, replay, stale catalogue, licence gate); model requests
 * (company create, tenant isolation, platform review, notifications); the company read-only catalogue
 * (drafts invisible); and permissions (403 for platform users without catalogue permissions and for
 * company sessions on platform routes).
 */
import { and, eq } from 'drizzle-orm';
import { catalogueImports, modelRequests, notifications, productVersions, products } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CatalogueModule } from '../src/modules/catalogue/catalogue.module';
import { CatalogueService } from '../src/modules/catalogue/catalogue.service';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { csvFile, insertActiveLicence, productBody, uniq, uploadCsv } from './support/catalogue';
import { addDays, platformToday } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('catalogue (S08, S09, S10, S24, UI-CA-05)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let admin: SignedIn;
  let viewer: SignedIn;
  let finance: SignedIn;
  let companyA: SignedIn;
  let companyB: SignedIn;
  let reviewerA: SignedIn;
  let companyAId: string;
  const today = platformToday();

  const get = (path: string, s: SignedIn = owner) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = owner) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const put = (path: string, body: unknown, s: SignedIn = owner) => t.http.put(`${API}${path}`).set(authHeader(s)).send(body as object);

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, CatalogueModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    admin = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    finance = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    const a = await createCompanyWithAdmin(t);
    companyAId = a.company.id;
    companyA = await signIn(t, a.admin, 'company');
    reviewerA = await signIn(t, await createMember(t, a.company.id, ['reviewer'], { webAccess: true }), 'company');
    const b = await createCompanyWithAdmin(t);
    companyB = await signIn(t, b.admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without catalogue permissions', async () => {
      await get('/platform/catalogue/products', finance).expect(403);
      await get('/platform/catalogue/imports', finance).expect(403);
      await get('/platform/catalogue/model-requests', finance).expect(403);
    });

    it('lets read-only platform users browse but not change', async () => {
      await get('/platform/catalogue/products', viewer).expect(200);
      await post('/platform/catalogue/products', productBody(), viewer).expect(403);
      await uploadCsv(t, viewer, csvFile([])).expect(403);
    });

    it('refuses company sessions on platform routes and platform sessions on company routes', async () => {
      await get('/platform/catalogue/products', companyA).expect(403);
      await post('/platform/catalogue/products', productBody(), companyA).expect(403);
      await get('/catalogue/products', owner).expect(403);
    });
  });

  describe('products (S08, S09)', () => {
    let productId: string;
    let rowVersion: number;
    let model: string;

    it('creates a draft product at revision 1 and audits it', async () => {
      model = uniq('AX-');
      const res = await post('/platform/catalogue/products', productBody({ model, variant: 'AX5' })).expect(201);
      productId = res.body.id;
      rowVersion = res.body.rowVersion;
      expect(res.body).toMatchObject({ status: 'draft', displayStatus: 'draft', verificationStatus: 'unverified', usedOnJobs: 0 });
      expect(res.body.currentRevision).toMatchObject({ revisionNo: 1, panelW: '440.00', model, variant: 'AX5' });
      expect((await auditActions(t, { entityId: productId })).map((x) => x.action)).toContain('catalogue.product.created');
    });

    it('rejects duplicates of the candidate key and of the listing ID', async () => {
      const dup = await post('/platform/catalogue/products', productBody({ model: model.toLowerCase(), variant: 'ax5', manufacturer: ' test works ' })).expect(409);
      expect(dup.body.code).toBe('CANDIDATE_KEY_EXISTS');
      const listed = await post('/platform/catalogue/products', productBody({ listingId: `L-${model}`, source: 'product_register', approvedOn: '2025-01-01', expiresOn: '2029-01-01' })).expect(201);
      const clash = await post('/platform/catalogue/products', productBody({ listingId: `L-${model}` })).expect(409);
      expect(clash.body).toMatchObject({ code: 'LISTING_ID_IN_USE' });
      expect(listed.body.id).toBeDefined();
    });

    it('validates type-specific rules', async () => {
      const battery = await post('/platform/catalogue/products', productBody({ category: 'battery', panelW: undefined, nominalKwh: 5, usableKwh: 6, serialUnit: 'module' })).expect(400);
      expect(battery.body.fieldErrors.usableKwh).toBeDefined();
      const active = await post('/platform/catalogue/products', productBody({ publication: 'active' })).expect(400);
      expect(Object.keys(active.body.fieldErrors)).toEqual(expect.arrayContaining(['listingId', 'approvedOn', 'expiresOn']));
    });

    it('publishes a revision, marks listing changes pending verification and refuses stale or empty saves', async () => {
      const body = productBody({
        model,
        variant: 'AX5',
        listingId: `DEMO-${model}`,
        source: 'product_register',
        approvedOn: '2025-06-03',
        expiresOn: '2028-06-03',
        publication: 'active',
        changeNote: 'Listing confirmed.',
        rowVersion,
      });
      const res = await post(`/platform/catalogue/products/${productId}/revisions`, body).expect(201);
      expect(res.body).toMatchObject({ status: 'active', verificationStatus: 'pending_verification', displayStatus: 'pending_verification' });
      expect(res.body.currentRevision.revisionNo).toBe(2);
      expect(res.body.currentRevision.changedFields).toEqual(expect.arrayContaining(['listing_id', 'status', 'source']));
      await post(`/platform/catalogue/products/${productId}/revisions`, body).expect(409);
      const same = await post(`/platform/catalogue/products/${productId}/revisions`, { ...body, rowVersion: res.body.rowVersion }).expect(422);
      expect(same.body.code).toBe('NO_CHANGES');
      rowVersion = res.body.rowVersion;
      const revisions = await get(`/platform/catalogue/products/${productId}/revisions`).expect(200);
      expect(revisions.body.items.map((r: { revisionNo: number; status: string }) => [r.revisionNo, r.status])).toEqual([
        [2, 'active'],
        [1, 'superseded'],
      ]);
    });

    it('needs a second person to verify the listing', async () => {
      const mine = await get(`/platform/catalogue/products/${productId}`).expect(200);
      expect(mine.body.verificationBlockedReason).toContain('Another administrator');
      const body = { outcome: 'verified', verifiedOn: today, sourceReference: 'Product register extract 2026-12', rowVersion };
      const refused = await post(`/platform/catalogue/products/${productId}/verify`, body).expect(403);
      expect(refused.body.code).toBe('VERIFIER_NOT_INDEPENDENT');
      const ok = await post(`/platform/catalogue/products/${productId}/verify`, body, admin).expect(200);
      expect(ok.body).toMatchObject({ verificationStatus: 'verified', lastVerifiedOn: today, displayStatus: 'active' });
      expect(ok.body.lastVerification).toMatchObject({ outcome: 'verified', revisionNo: 2 });
      rowVersion = ok.body.rowVersion;
    });

    it('lists with counts, filters and exports the template columns', async () => {
      const list = await get(`/platform/catalogue/products?q=${encodeURIComponent(model)}&category=panel`).expect(200);
      // The search also matches listing IDs ("L-{model}" belongs to the second product).
      expect(list.body.items.map((p: { model: string }) => p.model)).toContain(model);
      expect(list.body.counts.panel).toBeGreaterThanOrEqual(1);
      const filtered = await get(`/platform/catalogue/products?q=${encodeURIComponent(model)}&listingStatus=draft`).expect(200);
      expect(filtered.body.items.map((p: { id: string }) => p.id)).not.toContain(productId);
      expect(filtered.body.items.every((p: { displayStatus: string }) => p.displayStatus === 'draft')).toBe(true);
      const manufacturers = await get('/platform/catalogue/manufacturers').expect(200);
      expect(manufacturers.body.items.map((m: { name: string }) => m.name)).toContain('Test Works');
      const csv = await get(`/platform/catalogue/products/export?q=${encodeURIComponent(model)}`).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      const lines = csv.text.replace(/^﻿/, '').trim().split(/\r?\n/);
      expect(lines[0].startsWith('category,manufacturer,brand,series,model,variant,listing_id')).toBe(true);
      expect(lines[1]).toContain(`DEMO-${model}`);
      expect((await auditActions(t, { action: 'catalogue.exported' })).length).toBeGreaterThan(0);
    });

    it('shows published products to companies but never drafts', async () => {
      const draft = await post('/platform/catalogue/products', productBody()).expect(201);
      const list = await get(`/catalogue/products?q=${encodeURIComponent(model)}`, companyA).expect(200);
      expect(list.body.items.map((p: { id: string }) => p.id)).toContain(productId);
      await get(`/catalogue/products/${draft.body.id}`, companyA).expect(404);
      const all = await get('/catalogue/products?pageSize=100&listingStatus=active&listingStatus=pending_verification&listingStatus=expiring', companyA).expect(200);
      expect(all.body.items.map((p: { id: string }) => p.id)).not.toContain(draft.body.id);
      const detail = await get(`/catalogue/products/${productId}`, companyA).expect(200);
      expect(detail.body).toMatchObject({ status: 'active', usedOnCompanyJobs: 0, revisionNo: 2 });
      // Real (non-demo) data needs a usage licence before selection (BRD-p17-12).
      expect(detail.body.selectability).toMatchObject({ selectable: false, state: 'licence_required' });
      const counts = await get('/catalogue/counts', companyA).expect(200);
      expect(counts.body).toMatchObject({ selectionEnabled: false });
    });

    it('exposes revisions and snapshots to other modules', async () => {
      const catalogue = t.app.get(CatalogueService);
      const current = await catalogue.currentRevision(productId);
      const snapshot = await catalogue.snapshot(current.version.id);
      expect(snapshot).toMatchObject({ productId, versionNo: 2, model, listingId: `DEMO-${model}`, panelW: '440.00' });
    });

    it('replaces the image as a new revision and serves a signed link', async () => {
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
      const notImage = await t.http
        .post(`${API}/platform/catalogue/products/${productId}/image`)
        .set(authHeader(owner))
        .field('rowVersion', String(rowVersion))
        .attach('file', Buffer.from('hello'), { filename: 'x.png', contentType: 'image/png' })
        .expect(400);
      expect(notImage.body.fieldErrors.file).toBeDefined();
      const res = await t.http
        .post(`${API}/platform/catalogue/products/${productId}/image`)
        .set(authHeader(owner))
        .field('rowVersion', String(rowVersion))
        .attach('file', png, { filename: 'panel.png', contentType: 'image/png' })
        .expect(201);
      expect(res.body.currentRevision).toMatchObject({ revisionNo: 3, hasImage: true, changedFields: ['image'] });
      rowVersion = res.body.rowVersion;
      const link = await get(`/platform/catalogue/products/${productId}/image`).expect(200);
      expect(link.body.url).toBeTruthy();
      await get(`/platform/catalogue/products/${productId}/image`, finance).expect(403);
    });

    it('retires with a reason after step-up', async () => {
      const body = { reason: 'Listing withdrawn by the manufacturer.', rowVersion };
      const noStep = await post(`/platform/catalogue/products/${productId}/retire`, body).expect(403);
      expect(noStep.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, owner);
      const res = await post(`/platform/catalogue/products/${productId}/retire`, body).expect(200);
      expect(res.body).toMatchObject({ status: 'retired', displayStatus: 'retired', retiredReason: body.reason });
      const [v] = await t.db.systemTx((tx) => tx.select().from(productVersions).where(eq(productVersions.productId, productId)).orderBy(productVersions.versionNo));
      expect(v.status).toBe('superseded');
      const companyView = await get(`/catalogue/products/${productId}?validOn=${today}`, companyA).expect(200);
      expect(companyView.body.selectability.state).toBe('retired');
    });
  });

  describe('model requests', () => {
    let requestId: string;
    const model = uniq('KP-');

    it('lets a company request a missing model, once', async () => {
      const res = await post('/catalogue/model-requests', { category: 'inverter', brand: 'Kindred Power', model, notes: 'Quoted for a customer.' }, companyA)
        .set('Idempotency-Key', crypto.randomUUID())
        .expect(201);
      requestId = res.body.id;
      expect(res.body).toMatchObject({ status: 'open', kind: 'missing', company: null });
      expect(res.body.reference).toMatch(/^MR-\d{4}$/);
      const dup = await post('/catalogue/model-requests', { category: 'inverter', brand: 'kindred power', model: model.toLowerCase() }, companyA).expect(409);
      expect(dup.body.code).toBe('REQUEST_EXISTS');
      expect((await auditActions(t, { entityId: requestId })).map((a) => a.action)).toContain('catalogue.model_requested');
    });

    it('refuses requests for models already in the catalogue and from users without the permission', async () => {
      const existing = await post(
        '/platform/catalogue/products',
        productBody({ model: uniq('EX-'), listingId: uniq('LST-'), source: 'demo_only', approvedOn: '2025-01-01', expiresOn: '2030-01-01', publication: 'active' }),
      ).expect(201);
      const exists = await post('/catalogue/model-requests', { category: 'panel', brand: 'Test Works', model: existing.body.model }, companyA).expect(409);
      expect(exists.body).toMatchObject({ code: 'PRODUCT_EXISTS' });
      await post('/catalogue/model-requests', { category: 'panel', brand: 'Test Works', model: uniq('NP-') }, reviewerA).expect(403);
      await get('/catalogue/model-requests', reviewerA).expect(200);
      const badJob = await post('/catalogue/model-requests', { category: 'panel', brand: 'Test Works', model: uniq('NJ-'), jobId: crypto.randomUUID() }, companyA).expect(400);
      expect(badJob.body.fieldErrors.jobId).toBeDefined();
    });

    it('keeps requests private to the requesting company', async () => {
      const mine = await get('/catalogue/model-requests', companyA).expect(200);
      expect(mine.body.items.map((r: { id: string }) => r.id)).toContain(requestId);
      const theirs = await get('/catalogue/model-requests', companyB).expect(200);
      expect(theirs.body.items.map((r: { id: string }) => r.id)).not.toContain(requestId);
      await get(`/catalogue/model-requests/${requestId}`, companyB).expect(404);
      const countsB = await get('/catalogue/counts', companyB).expect(200);
      expect(countsB.body.requests).toBe(0);
      // Row-level security, not only the service filter: a company-scoped read of another tenant's row is empty.
      const rows = await t.db.tenantTx(companyB.user.companyId!, (tx) => tx.select().from(modelRequests).where(eq(modelRequests.id, requestId)));
      expect(rows).toHaveLength(0);
    });

    it('notifies platform catalogue managers and lets them review and decline', async () => {
      await t.drainOutbox();
      const inbox = await t.db.systemTx((tx) =>
        tx
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, owner.user.userId), eq(notifications.entityId, requestId))),
      );
      expect(inbox).toHaveLength(1);
      expect(inbox[0]).toMatchObject({ category: 'catalogue', audiencePermission: 'platform.catalogue.manage' });
      const list = await get('/platform/catalogue/model-requests?status=pending').expect(200);
      const item = list.body.items.find((r: { id: string }) => r.id === requestId);
      expect(item.company).toMatchObject({ id: companyAId });
      expect(list.body.counts.open).toBeGreaterThanOrEqual(1);
      await post(`/platform/catalogue/model-requests/${requestId}/decline`, { reason: 'Nope', rowVersion: item.rowVersion }, viewer).expect(403);
      const review = await post(`/platform/catalogue/model-requests/${requestId}/start-review`, { rowVersion: item.rowVersion }).expect(200);
      const declined = await post(`/platform/catalogue/model-requests/${requestId}/decline`, { reason: 'Not on the approved product register.', rowVersion: review.body.rowVersion }).expect(200);
      expect(declined.body).toMatchObject({ status: 'rejected', resolutionNote: 'Not on the approved product register.' });
      const note = await t.db.systemTx((tx) =>
        tx
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, companyA.user.userId), eq(notifications.entityId, requestId))),
      );
      expect(note).toHaveLength(1);
      expect(note[0].companyId).toBe(companyAId);
    });

    it('resolves a request when the product is created from it', async () => {
      const req = await post('/catalogue/model-requests', { category: 'panel', brand: 'Test Works', model: uniq('RQ-') }, companyA).expect(201);
      const created = await post(
        '/platform/catalogue/products',
        productBody({ model: req.body.model, listingId: uniq('RQL-'), approvedOn: '2025-01-01', expiresOn: '2030-01-01', publication: 'active', modelRequestId: req.body.id }),
      ).expect(201);
      const after = await get(`/catalogue/model-requests/${req.body.id}`, companyA).expect(200);
      expect(after.body).toMatchObject({ status: 'added', productId: created.body.id });
    });
  });

  describe('imports (S10, S24)', () => {
    const okRows = () => {
      const m = uniq('IM-');
      return {
        m,
        rows: [
          `Panel,Import Works,Import Works,IW,${m}-P,,${m}-L1,410,,,,,panel,2025-01-01,2030-01-01,Demo only,,Active,`,
          `Battery,Import Works,Import Works,IW,${m}-B,,${m}-L2,,,,5.2,5,module,2025-01-01,2030-01-01,Demo only,,Draft,`,
        ],
      };
    };

    it('serves the CSV template', async () => {
      const res = await get('/platform/catalogue/imports/template').expect(200);
      expect(res.text.replace(/^﻿/, '').split(/\r?\n/)[0]).toContain('category,manufacturer,brand');
    });

    it('validates a clean file and publishes it once after step-up', async () => {
      const { m, rows } = okRows();
      const file = csvFile(rows);
      const up = await uploadCsv(t, owner, file, 'clean.csv').expect(201);
      expect(up.body).toMatchObject({ status: 'validated', totalRows: 2, productTypeCount: 2, counts: { new: 2, revisions: 0, unchanged: 0, blocked: 0 }, columnsMatched: true });
      expect(up.body.reference).toMatch(/^EQ-\d{3,}$/);
      expect(up.body.licence).toMatchObject({ required: false });
      const issues = await get(`/platform/catalogue/imports/${up.body.id}/issues`).expect(200);
      expect(issues.body.items.every((i: { severity: string }) => i.severity === 'warning')).toBe(true);
      const changes = await get(`/platform/catalogue/imports/${up.body.id}/changes`).expect(200);
      expect(changes.body.items.map((c: { changeKind: string; columnName: string; newValue: string }) => [c.changeKind, c.columnName])).toEqual([
        ['new_product', 'listing_id'],
        ['new_product', 'listing_id'],
      ]);

      const key = crypto.randomUUID();
      const fresh = await signIn(t, owner.user, 'platform');
      const noStep = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion }, fresh).set('Idempotency-Key', key).expect(403);
      expect(noStep.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, fresh);
      const done = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion }, fresh).set('Idempotency-Key', key).expect(200);
      expect(done.body).toMatchObject({ newProducts: 2, revisions: 0, reference: up.body.reference });
      const replay = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion }, fresh).set('Idempotency-Key', key).expect(200);
      expect(replay.body).toEqual(done.body);
      const again = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion + 1 }, fresh).set('Idempotency-Key', crypto.randomUUID()).expect(422);
      expect(again.body.code).toBe('IMPORT_ALREADY_PUBLISHED');

      const published = await t.db.systemTx((tx) => tx.select().from(products).where(eq(products.listingId, `${m}-L1`)));
      expect(published).toHaveLength(1);
      expect(published[0]).toMatchObject({ status: 'active', verificationStatus: 'unverified', currentVersionNo: 1 });
      const dup = await uploadCsv(t, owner, file, 'clean-again.csv').expect(409);
      expect(dup.body).toMatchObject({ code: 'DUPLICATE_SOURCE' });
      expect((await auditActions(t, { entityId: up.body.id })).map((a) => a.action)).toEqual(expect.arrayContaining(['catalogue.import.uploaded', 'catalogue.import.committed']));
    });

    it('blocks bad rows, exports errors and supersedes the batch with a corrected upload', async () => {
      const { m, rows } = okRows();
      const bad = [...rows, `Battery,Import Works,Import Works,IW,${m}-X,,${m}-L3,,,,5,6,module,2025-01-01,2030-01-01,Demo only,,Draft,`, rows[0]];
      const up = await uploadCsv(t, owner, csvFile(bad), 'bad.csv').expect(201);
      expect(up.body).toMatchObject({ status: 'blocked', counts: { new: 2, blocked: 2 } });
      const issues = await get(`/platform/catalogue/imports/${up.body.id}/issues?severity=errors`).expect(200);
      expect(issues.body.items.map((i: { rowNo: number; problem: string }) => [i.rowNo, i.problem])).toEqual([
        [4, 'Value exceeds nominal'],
        [5, 'Duplicate entry'],
      ]);
      const errors = await get(`/platform/catalogue/imports/${up.body.id}/errors/export`).expect(200);
      expect(errors.text).toContain('Value exceeds nominal');
      await stepUp(t, owner);
      const blocked = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion }).expect(422);
      expect(blocked.body.code).toBe('IMPORT_BLOCKED');

      const corrected = await uploadCsv(t, owner, csvFile(rows), 'corrected.csv', up.body.id).expect(201);
      expect(corrected.body).toMatchObject({ status: 'validated', supersedes: { id: up.body.id } });
      const old = await get(`/platform/catalogue/imports/${up.body.id}`).expect(200);
      expect(old.body).toMatchObject({ status: 'superseded', supersededBy: { id: corrected.body.id } });
      const cancelled = await t.http.delete(`${API}/platform/catalogue/imports/${corrected.body.id}`).set(authHeader(owner)).expect(200);
      expect(cancelled.body.status).toBe('cancelled');
    });

    it('asks for a column mapping when headers differ from the template', async () => {
      const header = 'Product type,Maker,Brand,Model code,Rated W,Listing,Approved,Expires,Source,Status';
      const m = uniq('MP-');
      const up = await uploadCsv(t, owner, csvFile([`Panel,Map Works,Map Works,${m},420,${m}-L,2025-01-01,2030-01-01,Demo only,Draft`], header), 'mapped.csv').expect(201);
      expect(up.body.status).toBe('mapping_required');
      expect(up.body.unrecognisedColumns.length).toBeGreaterThan(0);
      expect(up.body.mapping.find((r: { header: string }) => r.header === 'Model code').sample).toBe(m);
      const columns = {
        'Product type': 'category',
        Maker: 'manufacturer',
        Brand: 'brand',
        'Model code': 'model',
        'Rated W': 'panel_w',
        Listing: 'listing_id',
        Approved: 'approved_on',
        Expires: 'expires_on',
        Source: 'source',
        Status: 'status',
      };
      const twice = await put(`/platform/catalogue/imports/${up.body.id}/mapping`, { columns: { ...columns, Maker: 'model' }, rowVersion: up.body.rowVersion }).expect(400);
      expect(Object.keys(twice.body.fieldErrors).length).toBeGreaterThan(0);
      const mapped = await put(`/platform/catalogue/imports/${up.body.id}/mapping`, { columns, rowVersion: up.body.rowVersion }).expect(200);
      expect(mapped.body).toMatchObject({ status: 'validated', columnsMatched: true, counts: { new: 1 } });
    });

    it('records unreadable files as failed batches', async () => {
      const up = await uploadCsv(t, owner, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01, 0x02]), 'catalogue.xlsx').expect(201);
      expect(up.body).toMatchObject({ status: 'failed', failureReason: 'Save it as a UTF-8 CSV with a header row.' });
    });

    it('refuses to publish after the catalogue changed (IMPORT_STALE) until validated again', async () => {
      const { rows } = okRows();
      const up = await uploadCsv(t, owner, csvFile(rows), 'stale.csv').expect(201);
      await post('/platform/catalogue/products', productBody()).expect(201);
      const detail = await get(`/platform/catalogue/imports/${up.body.id}`).expect(200);
      expect(detail.body.stale).toBe(true);
      await stepUp(t, owner);
      const stale = await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: up.body.rowVersion }).expect(409);
      expect(stale.body.code).toBe('IMPORT_STALE');
      const again = await post(`/platform/catalogue/imports/${up.body.id}/revalidate`, { rowVersion: up.body.rowVersion }).expect(200);
      expect(again.body.stale).toBe(false);
      await post(`/platform/catalogue/imports/${up.body.id}/commit`, { rowVersion: again.body.rowVersion }).expect(200);
    });

    it('revises matched products and needs a product data licence for live data (BRD-p17-12)', async () => {
      const m = uniq('LV-');
      const first = await uploadCsv(t, owner, csvFile([`Inverter,Live Power,Live Power,LP,${m},,${m}-L,,5,2,,,inverter,2025-01-01,2030-01-01,Product register,2026-12-01,Active,`]), 'live.csv').expect(201);
      expect(first.body.licence).toMatchObject({ required: true, active: false });
      await stepUp(t, owner);
      const refused = await post(`/platform/catalogue/imports/${first.body.id}/commit`, { rowVersion: first.body.rowVersion }).expect(422);
      expect(refused.body.code).toBe('PRODUCT_DATA_LICENCE_REQUIRED');
      await insertActiveLicence(t, owner.user.userId, { update: true, usage: true }, addDays(today, -1));
      const ok = await post(`/platform/catalogue/imports/${first.body.id}/commit`, { rowVersion: first.body.rowVersion }).expect(200);
      expect(ok.body.newProducts).toBe(1);
      const [p] = await t.db.systemTx((tx) => tx.select().from(products).where(eq(products.listingId, `${m}-L`)));
      // The file's verified_on is a claim: the committer cannot verify their own revision (S09 second person).
      expect(p).toMatchObject({ verificationStatus: 'pending_verification', lastVerifiedOn: null });
      const verifyBody = { outcome: 'verified', verifiedOn: '2026-12-01', sourceReference: 'Product register extract', rowVersion: p.rowVersion };
      const self = await post(`/platform/catalogue/products/${p.id}/verify`, verifyBody).expect(403);
      expect(self.body.code).toBe('VERIFIER_NOT_INDEPENDENT');
      const independent = await post(`/platform/catalogue/products/${p.id}/verify`, verifyBody, admin).expect(200);
      expect(independent.body).toMatchObject({ verificationStatus: 'verified', lastVerifiedOn: '2026-12-01' });

      const second = await uploadCsv(t, owner, csvFile([`Inverter,Live Power,Live Power,LP,${m},,${m}-L,,6,2,,,inverter,2025-01-01,2030-01-01,Product register,2026-12-10,Active,1`]), 'live-v2.csv').expect(201);
      expect(second.body.counts).toMatchObject({ new: 0, revisions: 1 });
      const changes = await get(`/platform/catalogue/imports/${second.body.id}/changes`).expect(200);
      expect(changes.body.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ productLabel: m, columnName: 'nominal_ac_kw', previousValue: '5', newValue: '6' })]),
      );
      await post(`/platform/catalogue/imports/${second.body.id}/commit`, { rowVersion: second.body.rowVersion }).expect(200);
      const [after] = await t.db.systemTx((tx) => tx.select().from(products).where(eq(products.id, p.id)));
      expect(after.currentVersionNo).toBe(2);
      const batches = await t.db.systemTx((tx) => tx.select().from(catalogueImports).where(eq(catalogueImports.id, second.body.id)));
      expect(batches[0].status).toBe('committed');
      const company = await get(`/catalogue/products/${p.id}`, companyA).expect(200);
      expect(company.body.selectability).toMatchObject({ selectable: true });
    });
  });
});
