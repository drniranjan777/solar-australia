/*
 * company-reports module (company-admin-3 C27 / UI-12): operations KPIs, reasons for return, crew
 * breakdown, pilot measures with baselines (BRD p2-43, p2-46, p2-49), the installation list and the
 * audited CSV exports; permission refusals and tenant isolation.
 */
import { sql } from 'drizzle-orm';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CompanyReportsModule } from '../src/modules/company-reports/company-reports.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, signIn, type SignedIn } from './support/auth';
import { seedJob, seedReturn, seedTask, seedUpload, type SeededJob } from './support/dashboard';
import { API, createTestApp, type TestApp } from './support/test-app';

const NOV = 'from=2026-11-01&to=2026-11-30';

describe('company reports (C27)', () => {
  let t: TestApp;
  let companyId: string;
  let admin: SignedIn;
  let viewer: SignedIn;
  let downloader: SignedIn;
  let noAccess: SignedIn;
  let adminB: SignedIn;
  const j: Record<string, SeededJob> = {};
  let jobB: SeededJob;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, CompanyReportsModule] });
    const a = await createCompanyWithAdmin(t);
    companyId = a.company.id;
    admin = await signIn(t, a.admin, 'company');
    const uid = a.admin.userId;
    const leo = await createMember(t, companyId, ['installer'], { firstName: 'Leo', lastName: 'Chen' });
    const maya = await createMember(t, companyId, ['installer'], { firstName: 'Maya', lastName: 'Ross' });
    viewer = await signIn(t, await createMember(t, companyId, [{ permissions: [['operations.read', 'company']] }], { webAccess: true }), 'company');
    const dlUser = await createMember(t, companyId, [{ permissions: [['reports.download', 'company'], ['jobs.read', 'assigned']] }], { webAccess: true });
    downloader = await signIn(t, dlUser, 'company');
    noAccess = await signIn(t, await createMember(t, companyId, [{ permissions: [['jobs.read', 'company']] }], { webAccess: true }), 'company');

    const created = new Date('2026-11-02T00:00:00Z');
    // Exported first time: assigned +1h, exported +2 days → 1.96 days.
    j.exportedA = await seedJob(t, companyId, uid, { status: 'exported', lead: leo, submitted: true, estimate: { pv: 100, battery: 0 }, installationDate: '2026-11-20', createdAt: created });
    // Exported after a return: assigned +1h, exported +4 days.
    j.exportedB = await seedJob(t, companyId, uid, {
      status: 'exported',
      lead: leo,
      submitted: true,
      estimate: { pv: 40, battery: 20 },
      installationDate: '2026-11-18',
      createdAt: created,
      exportedAt: new Date(created.getTime() + 4 * 86_400_000 + 3_600_000),
    });
    j.correction = await seedJob(t, companyId, uid, { status: 'correction', lead: maya, team: [dlUser], submitted: true, estimate: 'unavailable', installationDate: '2026-11-10' });
    j.inProgress = await seedJob(t, companyId, uid, { status: 'in_progress', jobType: 'PVB', installationDate: '2026-11-25' });
    j.october = await seedJob(t, companyId, uid, { status: 'exported', lead: leo, submitted: true, installationDate: '2026-10-20' });
    j.draft = await seedJob(t, companyId, uid, { status: 'draft', installationDate: null });

    await seedReturn(t, companyId, j.exportedB.id, uid, 'missing_serial');
    await seedReturn(t, companyId, j.correction.id, uid, 'outside_radius');
    await seedReturn(t, companyId, j.correction.id, uid, 'duplicate_serial');
    await seedReturn(t, companyId, j.october.id, uid, 'blurred');
    // Incomplete serial set on the correction job (1 of 2 accepted).
    await seedTask(t, companyId, j.correction.id, { dueAt: new Date('2026-12-30T00:00:00Z'), evidenceType: 'serial_scan', required: 2, accepted: 1 });
    await seedUpload(t, companyId, j.exportedA.id, uid, 1);
    await seedUpload(t, companyId, j.exportedA.id, uid, 3);
    await seedUpload(t, companyId, j.correction.id, uid, 2);
    await seedUpload(t, companyId, j.october.id, uid, 5);
    await t.db.systemTx((tx) =>
      tx.execute(sql`
        insert into pilot_measure_baselines (measure, company_id, period_start, period_end, value, unit, source, status, recorded_by, decided_by, decided_at)
        values ('first_pass_approval_rate', ${companyId}, '2026-06-01', '2026-06-30', 62.5, 'percent', 'Pilot spreadsheet', 'approved', ${uid}, ${leo.userId}, now())`),
    );

    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    jobB = await seedJob(t, b.company.id, b.admin.userId, { status: 'exported', submitted: true, estimate: { pv: 999, battery: 0 }, installationDate: '2026-11-15' });
    await seedReturn(t, b.company.id, jobB.id, b.admin.userId, 'blurred');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('GET /reports/operations', () => {
    it('reports the KPIs for the installation-date range', async () => {
      const res = await get(`/reports/operations?${NOV}`, admin).expect(200);
      expect(res.body.range).toMatchObject({ from: '2026-11-01', to: '2026-11-30', defaulted: false, timeZone: 'Australia/Melbourne' });
      expect(res.body.kpis).toEqual({
        firstPass: { rate: 1 / 3, approved: 1, submissions: 3 },
        returnedJobs: { count: 2, topReason: 'serial', topReasonCount: 2 },
        medianExportDays: 3,
        exportedJobs: 2,
        totalStcs: 160,
        unavailableEstimates: 2,
        jobs: 4,
      });
      expect(res.body.returnReasons).toEqual([
        { reason: 'serial', count: 2 },
        { reason: 'gps', count: 1 },
        { reason: 'photo', count: 0 },
        { reason: 'document', count: 0 },
        { reason: 'signature', count: 0 },
        { reason: 'other', count: 0 },
      ]);
      expect(res.body.jobsCreated).toHaveLength(30);
    });

    it('breaks the work down by lead installer', async () => {
      const res = await get(`/reports/operations?${NOV}`, admin).expect(200);
      expect(res.body.crew).toEqual([
        expect.objectContaining({ name: 'Leo Chen', submitted: 2, firstPass: 1, returned: 1, medianDays: 3 }),
        expect.objectContaining({ name: 'Maya Ross', submitted: 1, firstPass: 0, returned: 1, medianDays: null }),
        { leadInstallerId: null, name: 'No lead installer', submitted: 0, firstPass: 0, returned: 0, medianDays: null },
      ]);
    });

    it('shows the pilot measures beside the approved baselines', async () => {
      const res = await get(`/reports/operations?${NOV}`, viewer).expect(200);
      expect(res.body.pilotMeasures).toEqual({
        incompleteSerialSets: { jobs: 1, submittedJobs: 3, perJob: 1 / 3 },
        uploadRetries: { retries: 3, uploadsWithRetries: 2, uploads: 3 },
        medianAssignmentToExportHours: 71.5,
        baselines: [
          {
            measure: 'first_pass_approval_rate',
            label: expect.any(String),
            dimension: null,
            value: '62.5000',
            unit: 'percent',
            periodStart: '2026-06-01',
            periodEnd: '2026-06-30',
          },
        ],
      });
    });

    it('validates the range', async () => {
      const res = await get('/reports/operations?from=2026-11-30&to=2026-11-01', admin).expect(400);
      expect(res.body.fieldErrors.to).toEqual(['End date must be on or after the start date.']);
      await get('/reports/operations?from=2025-01-01&to=2026-11-30', admin).expect(400);
      await get('/reports/operations?from=30/11/2026', admin).expect(400);
    });

    it('refuses members without operations.read', async () => {
      await get(`/reports/operations?${NOV}`, noAccess).expect(403);
      await get(`/reports/operations?${NOV}`, downloader).expect(403);
    });

    it("never counts another company's jobs", async () => {
      const b = await get(`/reports/operations?${NOV}`, adminB).expect(200);
      expect(b.body.kpis).toMatchObject({ jobs: 1, totalStcs: 999, returnedJobs: { count: 1, topReason: 'photo', topReasonCount: 1 } });
      expect(b.body.pilotMeasures.baselines).toEqual([]);
      expect(b.body.pilotMeasures.uploadRetries.uploads).toBe(0);
    });
  });

  describe('GET /reports/operations/export', () => {
    it('streams the CSV and audits the export', async () => {
      const res = await get(`/reports/operations/export?${NOV}`, admin).expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toContain('operations_2026-11-01_2026-11-30');
      const text: string = res.text;
      expect(text.split('\n')[0]).toContain('Section,Item,Date,Value,Submitted,First pass,Returned,Median days');
      expect(text).toContain('Crew breakdown,Leo Chen');
      expect(text).toContain('Reasons for return,Serial');
      expect((await auditActions(t, { action: 'report.operations.exported' })).filter((r) => r.companyId === companyId)).toHaveLength(1);
    });

    it('refuses members without operations.export', async () => {
      await get(`/reports/operations/export?${NOV}`, viewer).expect(403);
    });
  });

  describe('GET /reports/installations', () => {
    it('lists jobs installed in the range, newest first, company-wide with operations.read', async () => {
      const res = await get(`/reports/installations?${NOV}`, viewer).expect(200);
      expect(res.body.total).toBe(4);
      expect(res.body.items.map((r: { jobId: string }) => r.jobId)).toEqual([j.inProgress.id, j.exportedA.id, j.exportedB.id, j.correction.id]);
      expect(res.body.items[1]).toMatchObject({ jobNumber: j.exportedA.jobNumber, suburb: 'Brighton', jobType: 'PV', indicativeStcs: 100, estimateStatus: 'current', status: 'exported', installationDate: '2026-11-20' });
      expect(res.body.items[3]).toMatchObject({ indicativeStcs: null, estimateStatus: 'unavailable' });
    });

    it('pages the list', async () => {
      const res = await get(`/reports/installations?${NOV}&page=2&pageSize=3`, admin).expect(200);
      expect(res.body).toMatchObject({ page: 2, pageSize: 3, total: 4 });
      expect(res.body.items.map((r: { jobId: string }) => r.jobId)).toEqual([j.correction.id]);
      await get(`/reports/installations?${NOV}&pageSize=101`, admin).expect(400);
    });

    it('limits a reports.download reader to the jobs their jobs.read scope allows', async () => {
      const res = await get(`/reports/installations?${NOV}`, downloader).expect(200);
      expect(res.body.items.map((r: { jobId: string }) => r.jobId)).toEqual([j.correction.id]);
    });

    it('shows customer names only to members with customers.read (Finance sees none)', async () => {
      const full = await get(`/reports/installations?${NOV}`, admin).expect(200);
      expect(full.body.items.some((r: { customerName: string | null }) => r.customerName)).toBe(true);
      const finance = await signIn(t, await createMember(t, companyId, ['finance']), 'company');
      const res = await get(`/reports/installations?${NOV}`, finance).expect(200);
      expect(res.body.items.length).toBeGreaterThan(0);
      expect(res.body.items.every((r: { customerName: string | null }) => r.customerName === null)).toBe(true);
      const ops = await get(`/reports/installations?${NOV}`, viewer).expect(200);
      expect(ops.body.items.every((r: { customerName: string | null }) => r.customerName === null)).toBe(true);
    });

    it('refuses members without operations.read or reports.download, and isolates tenants', async () => {
      await get(`/reports/installations?${NOV}`, noAccess).expect(403);
      const b = await get(`/reports/installations?${NOV}`, adminB).expect(200);
      expect(b.body.items.map((r: { jobId: string }) => r.jobId)).toEqual([jobB.id]);
    });
  });

  describe('GET /reports/installations/export', () => {
    it('streams the CSV and audits the export', async () => {
      const res = await get(`/reports/installations/export?${NOV}`, admin).expect(200);
      const lines = res.text.trim().split('\n');
      expect(lines[0]).toContain('Job number,Installation date,Customer');
      expect(lines).toHaveLength(5);
      expect(res.text).toContain(j.exportedA.jobNumber);
      expect(res.text).not.toContain(j.october.jobNumber);
      expect((await auditActions(t, { action: 'report.installations.exported' })).filter((r) => r.companyId === companyId)).toHaveLength(1);
    });

    it('leaves the Customer column blank without customers.read', async () => {
      const exporter = await signIn(t, await createMember(t, companyId, [{ permissions: [['operations.export', 'company']] }], { webAccess: true }), 'company');
      const full = await get(`/reports/installations/export?${NOV}`, admin).expect(200);
      const res = await get(`/reports/installations/export?${NOV}`, exporter).expect(200);
      const customerCells = (text: string) => text.trim().split('\n').slice(1).map((l) => l.split(',')[2]);
      expect(customerCells(full.text).some((c) => c && c !== '""')).toBe(true);
      expect(customerCells(res.text).every((c) => c === '' || c === '""')).toBe(true);
    });

    it('refuses members without operations.export and never exports another company', async () => {
      await get(`/reports/installations/export?${NOV}`, downloader).expect(403);
      const b = await get(`/reports/installations/export?${NOV}`, adminB).expect(200);
      expect(b.text).toContain(jobB.jobNumber);
      expect(b.text).not.toContain(j.exportedA.jobNumber);
    });
  });
});
