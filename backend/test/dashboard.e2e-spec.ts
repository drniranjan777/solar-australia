/*
 * Dashboard module (company-admin-1 C01 / UI-CA-01 and the header command palette): KPI summary with
 * C02 count parity, the jobs-created series in the company time zone, "Needs attention" ordering and
 * limits, global search by permission and scope, range validation, permission refusals and tenant
 * isolation (another company's jobs never appear in counts, lists or search).
 */
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { DashboardModule } from '../src/modules/dashboard/dashboard.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { authHeader, createCompanyWithAdmin, createMember, signIn, type SignedIn, type TestUser } from './support/auth';
import { seedBlocker, seedJob, seedQueueItem, seedReturn, seedTask, type SeededJob } from './support/dashboard';
import { API, createTestApp, type TestApp } from './support/test-app';

const NOV = 'from=2026-11-01&to=2026-11-30';

describe('dashboard (C01) and global search', () => {
  let t: TestApp;
  let companyId: string;
  let admin: SignedIn;
  let adminUser: TestUser;
  let assignedReader: SignedIn;
  let jobsOnly: SignedIn;
  let customersOnly: SignedIn;
  let noAccess: SignedIn;
  let adminB: SignedIn;
  const j: Record<string, SeededJob> = {};
  let jobB: SeededJob;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, DashboardModule] });
    const a = await createCompanyWithAdmin(t);
    companyId = a.company.id;
    adminUser = a.admin;
    admin = await signIn(t, a.admin, 'company');
    const leo = await createMember(t, companyId, ['installer'], { firstName: 'Leo', lastName: 'Chen' });
    const maya = await createMember(t, companyId, ['installer'], { firstName: 'Maya', lastName: 'Ross' });
    const readerUser = await createMember(t, companyId, [{ permissions: [['dashboard.read', 'company'], ['jobs.read', 'assigned']] }], { webAccess: true });
    assignedReader = await signIn(t, readerUser, 'company');
    jobsOnly = await signIn(t, await createMember(t, companyId, [{ permissions: [['jobs.read', 'company']] }], { webAccess: true }), 'company');
    customersOnly = await signIn(t, await createMember(t, companyId, [{ permissions: [['customers.read', 'company']] }], { webAccess: true }), 'company');
    noAccess = await signIn(t, await createMember(t, companyId, [{ permissions: [['settings.read', 'company']] }], { webAccess: true }), 'company');
    const uid = adminUser.userId;

    j.inProgressPv = await seedJob(t, companyId, uid, {
      status: 'in_progress',
      lead: leo,
      estimate: { pv: 100, battery: 50 },
      createdAt: new Date('2026-11-03T01:00:00Z'),
      installationDate: '2026-11-12',
      customer: { firstName: 'Amelia', lastName: 'Zephyrine', email: 'amelia.zephyrine@example.test' },
      name: 'Linden Road solar',
    });
    j.inProgressPvb = await seedJob(t, companyId, uid, {
      status: 'in_progress',
      jobType: 'PVB',
      lead: maya,
      team: [readerUser],
      estimate: 'unavailable',
      createdAt: new Date('2026-11-03T02:00:00Z'),
      installationDate: '2026-11-13',
    });
    j.inReview = await seedJob(t, companyId, uid, { status: 'in_review', lead: leo, submitted: true, estimate: { pv: 30, battery: 0 }, createdAt: new Date('2026-11-05T01:00:00Z') });
    j.correction = await seedJob(t, companyId, uid, { status: 'correction', submitted: true, createdAt: new Date('2026-11-05T02:00:00Z') });
    j.exported = await seedJob(t, companyId, uid, { status: 'exported', lead: leo, submitted: true, estimate: { pv: 10, battery: 0 } });
    j.draft = await seedJob(t, companyId, uid, { status: 'draft', installationDate: null, createdAt: new Date('2026-11-07T01:00:00Z') });
    j.discarded = await seedJob(t, companyId, uid, { status: 'cancelled', cancelReasonCode: 'draft_discarded', installationDate: null, createdAt: new Date('2026-11-07T02:00:00Z') });
    // Installed in October (outside the KPI range); created at 01:30 on 12 Nov in Melbourne (14:30 UTC on the 11th).
    j.october = await seedJob(t, companyId, uid, { status: 'in_progress', installationDate: '2026-10-15', createdAt: new Date('2026-11-11T14:30:00Z') });
    j.submitted = await seedJob(t, companyId, uid, { status: 'field_submitted' });

    await seedBlocker(t, companyId, j.inReview.id);
    await seedReturn(t, companyId, j.correction.id, uid, 'missing_serial');
    await seedQueueItem(t, companyId, j.inProgressPv.id, 'location_flag', new Date('2026-11-18T00:00:00Z'));
    await seedQueueItem(t, companyId, j.submitted.id, 'signature_expired', new Date('2026-11-01T00:00:00Z'));
    await seedTask(t, companyId, j.inProgressPv.id, { dueAt: new Date('2026-11-20T04:00:00Z') });

    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    jobB = await seedJob(t, b.company.id, b.admin.userId, { status: 'in_progress', estimate: { pv: 999, battery: 0 }, customer: { lastName: 'Zephyrine' } });
    await seedBlocker(t, b.company.id, jobB.id);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('GET /dashboard/summary', () => {
    it('counts the KPIs by installation date and matches the C02 tab counts for the same range', async () => {
      const res = await get(`/dashboard/summary?${NOV}`, admin).expect(200);
      expect(res.body.range).toMatchObject({ from: '2026-11-01', to: '2026-11-30', timeZone: 'Australia/Melbourne', defaulted: false, maxDays: 366 });
      expect(res.body.place).toEqual({ city: 'Melbourne', state: 'VIC' });
      expect(res.body.inProgress).toEqual({ count: 2, fieldTeams: 2 });
      expect(res.body.readyForReview).toEqual({ count: 2, awaitingSignatures: 0 });
      expect(res.body.actionNeeded).toEqual({ count: 2, topCategory: { kind: 'missing_serials', count: 1 } });
      expect(res.body.estimatedStcs).toEqual({ total: 190, pv: 140, battery: 50, unavailableJobs: 3, estimatedJobs: 3 });
      expect(res.body.visibleJobs).toBe(8);

      const counts = await get(`/jobs/counts?${NOV}`, admin).expect(200);
      expect(res.body.inProgress.count).toBe(counts.body.inProgress);
      expect(res.body.readyForReview.count).toBe(counts.body.review);
    });

    it('links "Action needed" to a C02 list with the same total (actionNeeded=true)', async () => {
      const res = await get(`/dashboard/summary?${NOV}`, admin).expect(200);
      const list = await get(`/jobs?${NOV}&actionNeeded=true`, admin).expect(200);
      expect(list.body.total).toBe(res.body.actionNeeded.count);
      const filtered = await get(`/dashboard/summary?${NOV}&jobType=PV`, admin).expect(200);
      const filteredList = await get(`/jobs?${NOV}&jobType=PV&actionNeeded=true`, admin).expect(200);
      expect(filteredList.body.total).toBe(filtered.body.actionNeeded.count);
      await get(`/jobs?${NOV}&actionNeeded=maybe`, admin).expect(400);
    });

    it('applies the C33 filters exactly as the job list does', async () => {
      const res = await get(`/dashboard/summary?${NOV}&jobType=PV`, admin).expect(200);
      const counts = await get(`/jobs/counts?${NOV}&jobType=PV`, admin).expect(200);
      expect(res.body.inProgress.count).toBe(1);
      expect(res.body.inProgress.count).toBe(counts.body.inProgress);
      expect(res.body.readyForReview.count).toBe(counts.body.review);
    });

    it('limits an assigned-scope reader to the jobs they are on', async () => {
      const res = await get(`/dashboard/summary?${NOV}`, assignedReader).expect(200);
      expect(res.body.inProgress).toEqual({ count: 1, fieldTeams: 1 });
      expect(res.body.readyForReview.count).toBe(0);
      expect(res.body.estimatedStcs).toMatchObject({ total: 0, unavailableJobs: 1 });
      expect(res.body.visibleJobs).toBe(1);
    });

    it('defaults to month to date in the company time zone', async () => {
      const res = await get('/dashboard/summary', admin).expect(200);
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      expect(res.body.range).toMatchObject({ defaulted: true, to: today, from: `${today.slice(0, 8)}01`, today });
    });

    it('validates the range and refuses unknown parameters', async () => {
      const reversed = await get('/dashboard/summary?from=2026-11-30&to=2026-11-01', admin).expect(400);
      expect(reversed.body.fieldErrors.to).toEqual(['End date must be on or after the start date.']);
      const long = await get('/dashboard/summary?from=2025-01-01&to=2026-11-30', admin).expect(400);
      expect(long.body.fieldErrors.to).toEqual(['Choose a range of up to 12 months.']);
      await get('/dashboard/summary?from=2026-02-30', admin).expect(400);
      await get('/dashboard/summary?q=amelia', admin).expect(400);
      await get('/dashboard/summary?status=draft', admin).expect(400);
    });

    it('refuses members without dashboard.read', async () => {
      await get(`/dashboard/summary?${NOV}`, jobsOnly).expect(403);
      await get(`/dashboard/summary?${NOV}`, noAccess).expect(403);
    });

    it("never counts another company's jobs", async () => {
      const res = await get(`/dashboard/summary?${NOV}`, adminB).expect(200);
      expect(res.body.inProgress.count).toBe(1);
      expect(res.body.estimatedStcs.total).toBe(999);
      expect(res.body.visibleJobs).toBe(1);
      const a = await get(`/dashboard/summary?${NOV}`, admin).expect(200);
      expect(a.body.estimatedStcs.total).toBe(190);
    });
  });

  describe('GET /dashboard/jobs-created', () => {
    it('counts jobs per day by creation date in the company time zone, discarded drafts excluded', async () => {
      const res = await get(`/dashboard/jobs-created?${NOV}`, admin).expect(200);
      expect(res.body.points).toHaveLength(30);
      const byDate = Object.fromEntries(res.body.points.map((p: { date: string; count: number }) => [p.date, p.count]));
      expect(byDate['2026-11-03']).toBe(2);
      expect(byDate['2026-11-05']).toBe(2);
      expect(byDate['2026-11-07']).toBe(1);
      expect(byDate['2026-11-10']).toBe(2);
      expect(byDate['2026-11-11']).toBe(0);
      expect(byDate['2026-11-12']).toBe(1);
      expect(res.body.total).toBe(8);
      expect(res.body.peak).toEqual({ date: '2026-11-03', count: 2 });
    });

    it('follows the reader scope and refuses members without dashboard.read', async () => {
      const res = await get(`/dashboard/jobs-created?${NOV}`, assignedReader).expect(200);
      expect(res.body.total).toBe(1);
      await get(`/dashboard/jobs-created?${NOV}`, jobsOnly).expect(403);
      const b = await get(`/dashboard/jobs-created?${NOV}`, adminB).expect(200);
      expect(b.body.total).toBe(1);
    });
  });

  describe('GET /dashboard/attention', () => {
    it('lists red items before amber ones, oldest first, with their routes', async () => {
      const res = await get('/dashboard/attention?limit=4', admin).expect(200);
      expect(res.body.total).toBe(4);
      expect(res.body.items.map((i: { type: string }) => i.type)).toEqual(['missing_unit', 'location', 'overdue_task', 'signature_expired']);
      const [missing, location, overdue, signature] = res.body.items;
      expect(missing).toMatchObject({
        jobId: j.inReview.id,
        title: `${j.inReview.jobNumber} • Serial numbers`,
        detail: 'Serial record missing',
        severity: 'r',
        pill: { label: 'Missing', tone: 'r' },
        targetRoute: `/jobs/${j.inReview.id}/requirements`,
      });
      expect(location).toMatchObject({ jobId: j.inProgressPv.id, pill: { label: 'Flagged', tone: 'r' }, targetRoute: `/jobs/${j.inProgressPv.id}/photos` });
      expect(overdue).toMatchObject({ jobId: j.inProgressPv.id, detail: 'Due 20 Nov • 15:00', pill: { label: 'Overdue', tone: 'r' }, dueAt: '2026-11-20T04:00:00.000Z' });
      expect(signature).toMatchObject({
        jobId: j.submitted.id,
        title: `${j.submitted.jobNumber} • Signature`,
        detail: 'Customer link has expired',
        severity: 'y',
        pill: { label: 'Resend', tone: 'y' },
        targetRoute: `/jobs/${j.submitted.id}/signatures`,
      });
    });

    it('keeps the total when the list is limited, and validates the limit', async () => {
      const res = await get('/dashboard/attention?limit=2', admin).expect(200);
      expect(res.body.items).toHaveLength(2);
      expect(res.body.total).toBe(4);
      await get('/dashboard/attention?limit=0', admin).expect(400);
      await get('/dashboard/attention?limit=21', admin).expect(400);
    });

    it('follows the reader scope, the tenant and the permission', async () => {
      expect((await get('/dashboard/attention', assignedReader).expect(200)).body).toEqual({ items: [], total: 0 });
      const b = await get('/dashboard/attention', adminB).expect(200);
      expect(b.body.total).toBe(1);
      expect(b.body.items[0].jobId).toBe(jobB.id);
      await get('/dashboard/attention', jobsOnly).expect(403);
    });
  });

  describe('GET /search', () => {
    it('finds jobs and customers for a reader holding both permissions', async () => {
      const byNumber = await get(`/search?q=${j.inProgressPv.jobNumber}&limit=5`, admin).expect(200);
      expect(byNumber.body.jobs[0]).toEqual({
        id: j.inProgressPv.id,
        jobNumber: j.inProgressPv.jobNumber,
        name: 'Linden Road solar',
        suburb: 'Brighton',
        installationDate: '2026-11-12',
        status: 'in_progress',
        wizardStep: null,
      });
      const byName = await get('/search?q=zephyrine', admin).expect(200);
      expect(byName.body.jobs.map((x: { id: string }) => x.id)).toEqual([j.inProgressPv.id]);
      expect(byName.body.customers).toEqual([{ id: j.inProgressPv.customerId, displayName: 'Amelia Zephyrine', suburb: 'Brighton', latestJobNumber: j.inProgressPv.jobNumber }]);
      const byEmail = await get('/search?q=amelia.zephyrine@example', admin).expect(200);
      expect(byEmail.body.customers).toHaveLength(1);
    });

    it('opens drafts at their wizard step', async () => {
      const res = await get(`/search?q=${j.draft.jobNumber}`, admin).expect(200);
      expect(res.body.jobs[0]).toMatchObject({ id: j.draft.id, status: 'draft', wizardStep: 'customer' });
    });

    it('keeps customer data out of reach without customers.read', async () => {
      const byName = await get('/search?q=zephyrine', jobsOnly).expect(200);
      expect(byName.body).toEqual({ jobs: [], customers: [] });
      const byNumber = await get(`/search?q=${j.inProgressPv.jobNumber}`, jobsOnly).expect(200);
      expect(byNumber.body.jobs).toHaveLength(1);
      expect(byNumber.body.customers).toEqual([]);
    });

    it('returns customers only with customers.read, and matches contact details only when they are visible', async () => {
      const res = await get('/search?q=zephyrine', customersOnly).expect(200);
      expect(res.body.jobs).toEqual([]);
      expect(res.body.customers).toEqual([{ id: j.inProgressPv.customerId, displayName: 'Amelia Zephyrine', suburb: 'Brighton', latestJobNumber: null }]);
      const byEmail = await get('/search?q=amelia.zephyrine@example', customersOnly).expect(200);
      expect(byEmail.body.customers).toEqual([]);
    });

    it('limits assigned-scope readers to their own jobs', async () => {
      expect((await get(`/search?q=${j.inProgressPv.jobNumber}`, assignedReader).expect(200)).body.jobs).toEqual([]);
      expect((await get(`/search?q=${j.inProgressPvb.jobNumber}`, assignedReader).expect(200)).body.jobs.map((x: { id: string }) => x.id)).toEqual([j.inProgressPvb.id]);
    });

    it('validates the text and limit, and refuses members without jobs.read or customers.read', async () => {
      const short = await get('/search?q=a', admin).expect(400);
      expect(short.body.fieldErrors.q).toEqual(['Type at least two characters to search.']);
      await get('/search?q=%20%20a%20', admin).expect(400);
      await get('/search', admin).expect(400);
      await get('/search?q=linden&limit=11', admin).expect(400);
      await get('/search?q=linden', noAccess).expect(403);
    });

    it("never returns another company's jobs or customers", async () => {
      const res = await get(`/search?q=${j.inProgressPv.jobNumber}`, adminB).expect(200);
      expect(res.body.jobs).toEqual([]);
      const byName = await get('/search?q=zephyrine', adminB).expect(200);
      expect(byName.body.jobs.map((x: { id: string }) => x.id)).toEqual([jobB.id]);
      expect(byName.body.customers.map((c: { id: string }) => c.id)).toEqual([jobB.customerId]);
    });
  });
});
