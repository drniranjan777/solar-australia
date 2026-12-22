/*
 * Schedule module (company-admin-1 C31): crew rows, business-hours slots, visit and task entries,
 * leave and working patterns, the week view, filters, tenant isolation and the permission.
 */
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { ScheduleModule } from '../src/modules/schedule/schedule.module';
import { addCredential, setAvailability, setBusinessHours, type DraftRefs } from './support/assignments';
import { authHeader, createCompanyWithAdmin, createFieldUser, createMember, createPlatformAdmin, signIn, type SignedIn, type TestUser } from './support/auth';
import { insertPartners, publishProduct } from './support/jobs';
import { addDays, createActivePlan, platformToday, subscribe } from './support/plans';
import { dispatchJob } from './support/schedule';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('schedule', () => {
  let t: TestApp;
  let adminA: SignedIn;
  let adminB: SignedIn;
  let noScheduleA: SignedIn;
  let companyAId: string;
  let refs: DraftRefs;
  let leo: TestUser;
  let maya: TestUser;
  let zoe: TestUser;
  let job: { id: string; jobNumber: string };
  const date = addDays(platformToday(), 5);

  const get = (path: string, s: SignedIn = adminA) => t.http.get(`${API}${path}`).set(authHeader(s));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule, ScheduleModule] });
    const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    const a = await createCompanyWithAdmin(t);
    companyAId = a.company.id;
    adminA = await signIn(t, a.admin, 'company');
    noScheduleA = await signIn(t, await createMember(t, companyAId, [{ permissions: [['jobs.read', 'company']] }], { webAccess: true }), 'company');
    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    const plan = await createActivePlan(t, { pvRateCents: 40, batteryRateCents: 30 });
    await subscribe(t, companyAId, plan);
    refs = { ...(await insertPartners(t, companyAId)), panelId: await publishProduct(t, owner, 'panel'), inverterId: await publishProduct(t, owner, 'inverter') };
    await setBusinessHours(t, companyAId, '08:00', '16:00');
    const future = addDays(platformToday(), 400);
    leo = await createFieldUser(t, companyAId, { firstName: 'Leo', lastName: 'Chen' });
    await addCredential(t, leo, { expiresOn: future, verifiedBy: a.admin.userId });
    maya = await createFieldUser(t, companyAId, { firstName: 'Maya', lastName: 'Ross' });
    await addCredential(t, maya, { expiresOn: future, verifiedBy: a.admin.userId });
    zoe = await createMember(t, companyAId, ['designer'], { firstName: 'Zoe', lastName: 'Lin', webAccess: true });
    await addCredential(t, zoe, { type: 'cec_designer', scope: null, expiresOn: future, verifiedBy: a.admin.userId });
    const jack = await createFieldUser(t, companyAId, { firstName: 'Jack', lastName: 'Smith', roles: ['electrician'] });
    await addCredential(t, jack, { type: 'electrical_licence', scope: null, state: 'VIC', expiresOn: future, verifiedBy: a.admin.userId });
    job = await dispatchJob(t, adminA, refs, {
      installationDate: date,
      team: [
        { memberId: leo.membershipId!, jobRole: 'installer', isPrimary: true },
        { memberId: zoe.membershipId!, jobRole: 'designer', isPrimary: false },
        { memberId: jack.membershipId!, jobRole: 'electrician', isPrimary: false },
      ],
      groups: [{ code: 'panel_inverter', assigneeMemberId: leo.membershipId!, dueAt: null }],
    });
    await setAvailability(t, maya.membershipId!, { leave: [{ from: date, to: date, note: 'Annual leave' }] });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('shows the crew in two-hour slots with the visit, tasks due and leave', async () => {
    const res = (await get(`/schedule?date=${date}`).expect(200)).body;
    expect(res).toMatchObject({ view: 'day', date, timezone: 'Australia/Melbourne', businessHoursSet: true, hasCrew: true });
    expect(res.slots).toEqual([
      { start: '08:00', end: '10:00' },
      { start: '10:00', end: '12:00' },
      { start: '12:00', end: '14:00' },
      { start: '14:00', end: '16:00' },
    ]);
    // Role order then name; the Company Admin is not crew.
    expect(res.rows.map((r: { name: string; roleLabel: string }) => `${r.name} (${r.roleLabel})`)).toEqual(['Leo Chen (Installer)', 'Maya Ross (Installer)', 'Zoe Lin (Designer)', 'Jack Smith (Electrician)']);
    const leoRow = res.rows[0];
    expect(leoRow.cells[0].entries[0]).toMatchObject({ jobId: job.id, label: `${job.jobNumber} • Arrival`, tone: 'b' });
    expect(leoRow.cells.every((c: { state: string }) => c.state === 'booked')).toBe(true);
    // PV and inverter scans are due at 14:00 (the group's default due time).
    expect(leoRow.cells[3].entries.map((e: { label: string }) => e.label)).toContain('PV and inverter scans');
    const mayaRow = res.rows[1];
    expect(mayaRow.cells.every((c: { state: string; note: string }) => c.state === 'leave' && c.note === 'Annual leave')).toBe(true);
    // Sign-off tasks wait (yellow).
    const zoeRow = res.rows[2];
    expect(zoeRow.cells.flatMap((c: { entries: Array<{ tone: string; label: string }> }) => c.entries).some((e: { tone: string; label: string }) => e.tone === 'y' && e.label === 'Design sign-off')).toBe(true);
    expect(res.roleOptions.map((o: { value: string; count: number }) => `${o.value}:${o.count}`)).toEqual(['installer:2', 'designer:1', 'electrician:1']);
  });

  it('shows the week with one pill per job and booked hours', async () => {
    const res = (await get(`/schedule?view=week&date=${date}`).expect(200)).body;
    expect(res.days).toHaveLength(7);
    expect(res.days[0].label).toMatch(/^Mon \d+$/);
    const leoRow = res.rows.find((r: { name: string }) => r.name === 'Leo Chen');
    const day = leoRow.cells.find((c: { date: string }) => c.date === date);
    expect(day).toMatchObject({ state: 'booked', bookedMinutes: 480 });
    expect(day.entries).toHaveLength(1);
    expect(day.entries[0]).toMatchObject({ jobNumber: job.jobNumber, label: job.jobNumber });
  });

  it('filters by role and people, and validates the query', async () => {
    const electricians = (await get(`/schedule?date=${date}&roles=electrician`).expect(200)).body;
    expect(electricians.rows.map((r: { name: string }) => r.name)).toEqual(['Jack Smith']);
    const people = (await get(`/schedule?date=${date}&memberIds=${zoe.membershipId},${leo.membershipId}`).expect(200)).body;
    expect(people.rows.map((r: { name: string }) => r.name)).toEqual(['Leo Chen', 'Zoe Lin']);
    expect(people.memberOptions.length).toBe(4);
    await get('/schedule?view=month').expect(400);
    await get('/schedule?date=17/12/2026').expect(400);
    await get('/schedule?date=2026-02-30').expect(400);
    await get('/schedule?roles=reviewer').expect(400);
  });

  it('has no columns until business hours are set', async () => {
    await setBusinessHours(t, companyAId, null, null);
    try {
      const res = (await get(`/schedule?date=${date}`).expect(200)).body;
      expect(res.businessHoursSet).toBe(false);
      expect(res.slots).toEqual([]);
      expect(res.rows[0].cells).toEqual([]);
    } finally {
      await setBusinessHours(t, companyAId, '08:00', '16:00');
    }
  });

  it('keeps other companies out and needs schedule.read', async () => {
    const other = (await get(`/schedule?date=${date}`, adminB).expect(200)).body;
    expect(other.rows).toEqual([]);
    expect(other.hasCrew).toBe(false);
    expect(JSON.stringify(other)).not.toContain(job.id);
    await get(`/schedule?date=${date}&memberIds=${leo.membershipId}`, adminB).expect(200).expect((r) => expect(r.body.rows).toEqual([]));
    await get('/schedule', noScheduleA).expect(403);
  });
});
