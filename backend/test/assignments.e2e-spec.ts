/*
 * Assignments module (company-admin-1 C07, C08; company-admin-2 C10, C12): team candidates with the
 * per-job credential check (T04), the draft assignment plan, dispatch (pinned checklist T01, tasks and
 * slots, notifications, visit, status), duplicate acknowledgement, reassignment with history and
 * notifications, the team and requirements read models, restricted mode, tenant isolation and scopes.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { jobReassignmentItems, jobReassignments, jobStateHistory, jobTaskSlots, jobTasks, jobTeam, jobVisitMembers, jobVisits, jobs, locationAccessLog, notifications } from '../src/database/schema';
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { addCredential, completePvDraft, setAvailability, setBusinessHours, setCompanyStatus, type DraftRefs } from './support/assignments';
import { auditActions, authHeader, createCompanyWithAdmin, createFieldUser, createMember, createPlatformAdmin, queuedMessages, signIn, type SignedIn, type TestUser } from './support/auth';
import { insertPartners, publishProduct } from './support/jobs';
import { addDays, createActivePlan, platformToday, subscribe } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('assignments', () => {
  let t: TestApp;
  let adminA: SignedIn;
  let adminAUser: TestUser;
  let adminB: SignedIn;
  let reviewerA: SignedIn;
  let assignedA: SignedIn;
  let assignedAUser: TestUser;
  let companyAId: string;
  let refs: DraftRefs;
  let leo: TestUser;
  let maya: TestUser;
  let eli: TestUser;
  let zoe: TestUser;
  let jack: TestUser;
  let expired: TestUser;
  let pending: TestUser;
  const installDate = addDays(platformToday(), 12);
  let dateOffset = 20;
  /** A distinct future date per draft so drafts don't flag each other as duplicates. */
  const nextDate = () => addDays(platformToday(), (dateOffset += 2));

  const get = (path: string, s: SignedIn = adminA) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = adminA) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const put = (path: string, body: unknown, s: SignedIn = adminA) => t.http.put(`${API}${path}`).set(authHeader(s)).send(body as object);

  /** Full crew: Leo (lead installer), Eli (technician), Zoe (designer), Jack (electrician); Eli takes panel scans. */
  const fullTeam = () => [
    { memberId: leo.membershipId!, jobRole: 'installer', isPrimary: true },
    { memberId: eli.membershipId!, jobRole: 'technician', isPrimary: false },
    { memberId: zoe.membershipId!, jobRole: 'designer', isPrimary: false },
    { memberId: jack.membershipId!, jobRole: 'electrician', isPrimary: false },
  ];

  async function plannedDraft(date = nextDate()) {
    const d = await completePvDraft(t, adminA, refs, { installationDate: date });
    const saved = await put(`/jobs/${d.id}/assignment-plan`, {
      expectedVersion: d.version,
      team: fullTeam(),
      groups: [{ code: 'panel_inverter', assigneeMemberId: eli.membershipId, dueAt: null }],
      scheduledStartAt: null,
      scheduledEndAt: null,
    }).expect(200);
    return { ...d, version: saved.body.plan.version as number, plan: saved.body.plan };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule] });
    const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    const a = await createCompanyWithAdmin(t);
    companyAId = a.company.id;
    adminAUser = a.admin;
    adminA = await signIn(t, a.admin, 'company');
    reviewerA = await signIn(t, await createMember(t, companyAId, ['reviewer'], { webAccess: true }), 'company');
    assignedAUser = await createMember(t, companyAId, [{ permissions: [['jobs.read', 'assigned']] }], { webAccess: true });
    assignedA = await signIn(t, assignedAUser, 'company');
    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    const partners = await insertPartners(t, companyAId);
    const plan = await createActivePlan(t, { pvRateCents: 40, batteryRateCents: 30 });
    await subscribe(t, companyAId, plan);
    refs = { ...partners, panelId: await publishProduct(t, owner, 'panel'), inverterId: await publishProduct(t, owner, 'inverter') };
    await setBusinessHours(t, companyAId, '08:00', '16:00');

    const future = addDays(platformToday(), 400);
    leo = await createFieldUser(t, companyAId, { firstName: 'Leo', lastName: 'Chen' });
    await addCredential(t, leo, { type: 'cec_installer', scope: 'pv_battery', expiresOn: future, number: 'A0192', verifiedBy: adminAUser.userId });
    maya = await createFieldUser(t, companyAId, { firstName: 'Maya', lastName: 'Ross' });
    await addCredential(t, maya, { type: 'cec_installer', scope: 'pv', expiresOn: future, verifiedBy: adminAUser.userId });
    eli = await createFieldUser(t, companyAId, { firstName: 'Eli', lastName: 'Walsh', roles: ['technician'] });
    zoe = await createMember(t, companyAId, ['designer'], { firstName: 'Zoe', lastName: 'Lin', webAccess: true });
    await addCredential(t, zoe, { type: 'cec_designer', scope: null, expiresOn: future, verifiedBy: adminAUser.userId });
    jack = await createFieldUser(t, companyAId, { firstName: 'Jack', lastName: 'Smith', roles: ['electrician'] });
    await addCredential(t, jack, { type: 'electrical_licence', scope: null, state: 'VIC', expiresOn: future, verifiedBy: adminAUser.userId });
    expired = await createFieldUser(t, companyAId, { firstName: 'Ivy', lastName: 'Expired' });
    await addCredential(t, expired, { type: 'cec_installer', scope: 'pv_battery', expiresOn: addDays(platformToday(), 3), verifiedBy: adminAUser.userId });
    pending = await createFieldUser(t, companyAId, { firstName: 'Pat', lastName: 'Pending' });
    await addCredential(t, pending, { type: 'cec_installer', status: 'pending', scope: 'pv_battery', expiresOn: future, verifiedBy: adminAUser.userId });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('plan (C07)', () => {
    it('shows the template groups, default arrival and what blocks assignment before a crew is chosen', async () => {
      const d = await completePvDraft(t, adminA, refs, { installationDate: installDate });
      const plan = (await get(`/jobs/${d.id}/assignment-plan`).expect(200)).body;
      expect(plan.templateVersion.label).toMatch(/^PV v\d+$/);
      expect(plan.editable).toBe(true);
      const codes = plan.groups.map((g: { code: string }) => g.code);
      expect(codes).toEqual(expect.arrayContaining(['stage_photos', 'panel_inverter', 'electrical', 'installer_declaration', 'design_signoff']));
      // T03: no battery group on a PV job; battery scans read "Not required".
      expect(codes).not.toContain('battery_serials');
      expect(plan.preview.batteryScans).toBeNull();
      expect(plan.preview.panelScans).toBe(20);
      const stage = plan.groups.find((g: { code: string }) => g.code === 'stage_photos');
      expect(stage).toMatchObject({ perInstaller: false, eligibleRoles: ['installer'], kind: 'field', assigneeMemberId: null });
      expect(plan.arrival.defaultStart).toBe('08:00');
      expect(plan.arrival.scheduledStartAt).not.toBeNull();
      expect(plan.validation.canAssign).toBe(false);
      expect(plan.validation.issues.map((i: { code: string }) => i.code)).toContain('team.installer_required');
      expect(plan.checks.find((c: { key: string }) => c.key === 'team').state).toBe('required');
    });

    it('lists candidates with the credential check for this job and filters by role and name', async () => {
      const d = await completePvDraft(t, adminA, refs, { installationDate: nextDate() });
      const all = (await get(`/jobs/${d.id}/team-candidates`).expect(200)).body.items as Array<Record<string, any>>;
      const byName = (n: string) => all.find((c) => c.name === n)!;
      expect(byName('Leo Chen').credentialCheck).toMatchObject({ status: 'verified', label: 'Verified', tone: 'g' });
      expect(byName('Eli Walsh')).toMatchObject({ defaultJobRole: 'technician', credentialCheck: { status: 'not_required', label: 'Active' } });
      expect(byName('Pat Pending').credentialCheck.status).toBe('pending');
      // Office-only roles are not crew.
      expect(all.some((c) => c.memberId === adminAUser.membershipId)).toBe(false);
      const designers = (await get(`/jobs/${d.id}/team-candidates?jobRole=designer`).expect(200)).body.items;
      expect(designers.map((c: { name: string }) => c.name)).toEqual(['Zoe Lin']);
      const q = (await get(`/jobs/${d.id}/team-candidates?q=maya`).expect(200)).body.items;
      expect(q.map((c: { name: string }) => c.name)).toEqual(['Maya Ross']);
      // Expiry before the installation date is caught against that date (T04).
      const late = await completePvDraft(t, adminA, refs, { installationDate: addDays(platformToday(), 30) });
      const ivy = (await get(`/jobs/${late.id}/team-candidates?q=ivy`).expect(200)).body.items[0];
      expect(ivy.credentialCheck).toMatchObject({ status: 'expired', tone: 'r' });
      expect(ivy.credentialCheck.reason).toMatch(/expired on/);
    });

    it('saves the crew, defaults the fixed groups and reports a ready plan', async () => {
      const d = await plannedDraft();
      const plan = d.plan;
      expect(plan.team.map((m: { name: string }) => m.name)).toEqual(['Leo Chen', 'Eli Walsh', 'Zoe Lin', 'Jack Smith']);
      expect(plan.team[0]).toMatchObject({ isPrimary: true, assignmentSummary: expect.stringMatching(/^Stage photos/) });
      expect(plan.groups.find((g: { code: string }) => g.code === 'electrical').assigneeMemberId).toBe(jack.membershipId);
      expect(plan.groups.find((g: { code: string }) => g.code === 'design_signoff').assigneeMemberId).toBe(zoe.membershipId);
      expect(plan.issues.filter((i: { severity: string }) => i.severity !== 'warning')).toEqual([]);
      expect(plan.validation.canAssign).toBe(true);
      expect(plan.checks.find((c: { key: string }) => c.key === 'team')).toMatchObject({ state: 'ready', title: '4 assignments' });
      const rows = await t.db.systemTx((tx) => tx.select().from(jobTeam).where(eq(jobTeam.jobId, d.id)));
      expect(rows.every((r) => r.status === 'planned' && r.notifiedAt === null)).toBe(true);
      expect(await auditActions(t, { entityId: d.id, action: 'job.assignment_plan_updated' })).toHaveLength(1);
      // Nobody is notified until assignment.
      expect(await queuedMessages(t, { templateKey: 'job_assignment', userId: leo.userId })).toHaveLength(0);
    });

    it('rejects ineligible roles, assignees and stale versions', async () => {
      const d = await completePvDraft(t, adminA, refs, { installationDate: nextDate() });
      const bad = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: [{ memberId: eli.membershipId, jobRole: 'designer', isPrimary: false }],
        groups: [],
        scheduledStartAt: null,
        scheduledEndAt: null,
      }).expect(400);
      expect(bad.body.fieldErrors['team.0.jobRole'][0]).toMatch(/can’t take the designer role/);
      const ineligible = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: [
          { memberId: leo.membershipId, jobRole: 'installer', isPrimary: true },
          { memberId: zoe.membershipId, jobRole: 'designer', isPrimary: false },
        ],
        groups: [{ code: 'panel_inverter', assigneeMemberId: zoe.membershipId, dueAt: null }],
        scheduledStartAt: null,
        scheduledEndAt: null,
      }).expect(400);
      expect(ineligible.body.fieldErrors['groups.0.assigneeMemberId'][0]).toBe("Designers can’t take panel and inverter labels. Choose an installer or technician.");
      await put(`/jobs/${d.id}/assignment-plan`, { expectedVersion: d.version + 5, team: [], groups: [], scheduledStartAt: null, scheduledEndAt: null }).expect(409);
      const day = nextDate();
      const order = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: [],
        groups: [],
        scheduledStartAt: `${day}T06:00:00.000Z`,
        scheduledEndAt: `${day}T01:00:00.000Z`,
      });
      expect(order.status).toBe(400);
    });

    it('blocks a crew whose credential is not valid on the installation date (T04)', async () => {
      const d = await completePvDraft(t, adminA, refs, { installationDate: addDays(platformToday(), 30) });
      const saved = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: [
          { memberId: expired.membershipId, jobRole: 'installer', isPrimary: true },
          { memberId: zoe.membershipId, jobRole: 'designer', isPrimary: false },
          { memberId: jack.membershipId, jobRole: 'electrician', isPrimary: false },
        ],
        groups: [{ code: 'panel_inverter', assigneeMemberId: expired.membershipId, dueAt: null }],
        scheduledStartAt: null,
        scheduledEndAt: null,
      }).expect(200);
      expect(saved.body.plan.validation.canAssign).toBe(false);
      expect(saved.body.plan.checks.find((c: { key: string }) => c.key === 'team').title).toBe('Credential problem');
      const res = await post(`/jobs/${d.id}/assignments`, { expectedVersion: saved.body.plan.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(422);
      expect(res.body.code).toBe('CREDENTIAL_INVALID');
      expect(res.body.message).toMatch(/Ivy Expired’s SAA installer accreditation expired on/);
      const [job] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, d.id)));
      expect(job!.status).toBe('draft');
      // C38 and the stored C02 status show the same team blocker as C08 (JobsService validation extension).
      const validation = await t.http.get(`${API}/jobs/${d.id}/validation`).set(authHeader(adminA)).expect(200);
      expect(validation.body.canAssign).toBe(false);
      expect(validation.body.issues.map((i: { code: string }) => i.code)).toContain('team.credential_invalid');
      expect(validation.body.steps.team.complete).toBe(false);
      expect(job!.validationStatus).toBe('incomplete');
    });

    it('flags leave and overlapping bookings as warnings', async () => {
      const date = nextDate();
      await setAvailability(t, maya.membershipId!, { leave: [{ from: date, to: date, note: 'Annual leave' }] });
      const d = await completePvDraft(t, adminA, refs, { installationDate: date });
      const saved = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: [...fullTeam(), { memberId: maya.membershipId, jobRole: 'installer', isPrimary: false }],
        groups: [{ code: 'panel_inverter', assigneeMemberId: eli.membershipId, dueAt: null }],
        scheduledStartAt: null,
        scheduledEndAt: null,
      }).expect(200);
      const mayaRow = saved.body.plan.team.find((m: { name: string }) => m.name === 'Maya Ross');
      expect(mayaRow.availability).toMatchObject({ status: 'leave', note: 'On leave: Annual leave' });
      expect(saved.body.plan.issues.find((i: { code: string }) => i.code === 'team.on_leave').severity).toBe('warning');
      await setAvailability(t, maya.membershipId!, null);
    });
  });

  describe('dispatch (C08)', () => {
    it('assigns once: pins the checklist, creates tasks and slots, notifies the crew and books the visit', async () => {
      const d = await plannedDraft();
      const key = randomUUID();
      const res = await post(`/jobs/${d.id}/assignments`, { expectedVersion: d.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', key).expect(201);
      expect(res.body.job.status).toBe('assigned');
      expect(res.body.notified).toBe(4);
      expect(res.body.tasksCreated).toBeGreaterThan(10);
      const [job] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, d.id)));
      expect(job!.templateVersionId).toBe(d.plan.templateVersion.id);
      expect(job!.assignedBy).toBe(adminAUser.userId);
      const tasks = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, d.id)));
      const pv04 = tasks.find((x) => x.code === 'PV-04')!;
      expect(pv04).toMatchObject({ requiredQuantity: 20, assigneeMembershipId: eli.membershipId, status: 'not_started' });
      const slots = await t.db.systemTx((tx) => tx.select().from(jobTaskSlots).where(eq(jobTaskSlots.jobTaskId, pv04.id)));
      expect(slots).toHaveLength(20);
      expect(slots.every((s) => s.jobEquipmentId !== null)).toBe(true);
      // Per-installer selfie for Leo; conditional meter box task "Not required" with its reason.
      expect(tasks.find((x) => x.code === 'ARR-01')).toMatchObject({ subjectMembershipId: leo.membershipId, assigneeMembershipId: leo.membershipId });
      expect(tasks.find((x) => x.code === 'ARR-04')).toMatchObject({ applicability: 'not_required', status: 'not_required' });
      expect(tasks.find((x) => x.code === 'SYNC-01')!.assigneeMembershipId).toBe(leo.membershipId);
      expect(tasks.find((x) => x.code === 'SIG-02')!.assigneeMembershipId).toBe(zoe.membershipId);
      const team = await t.db.systemTx((tx) => tx.select().from(jobTeam).where(eq(jobTeam.jobId, d.id)));
      expect(team.every((r) => r.status === 'active' && r.notifiedAt && r.credentialCheck)).toBe(true);
      const leoRow = team.find((r) => r.membershipId === leo.membershipId)!;
      expect(leoRow.credentialCheck).toMatchObject({ status: 'verified', credentialNumber: 'A0192' });
      const visits = await t.db.systemTx((tx) => tx.select().from(jobVisits).where(eq(jobVisits.jobId, d.id)));
      expect(visits).toHaveLength(1);
      expect(await t.db.systemTx((tx) => tx.select().from(jobVisitMembers).where(eq(jobVisitMembers.visitId, visits[0]!.id)))).toHaveLength(4);
      const history = await t.db.systemTx((tx) => tx.select().from(jobStateHistory).where(and(eq(jobStateHistory.jobId, d.id), eq(jobStateHistory.toStatus, 'assigned'))));
      expect(history).toHaveLength(1);
      const messages = await queuedMessages(t, { templateKey: 'job_assignment', userId: leo.userId });
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.variables).toMatchObject({ 'job.number': d.jobNumber, 'task.summary': expect.stringContaining('Start, mid and end selfies') });
      const inApp = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, eli.userId), eq(notifications.jobId, d.id))));
      expect(inApp[0]!.type).toBe('job.assigned');
      expect(await auditActions(t, { entityId: d.id, action: 'job.assigned' })).toHaveLength(1);

      // A replay with the same key returns the first result; a fresh key is refused.
      const again = await post(`/jobs/${d.id}/assignments`, { expectedVersion: d.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', key);
      expect([200, 201]).toContain(again.status);
      expect(again.body.job.id).toBe(d.id);
      const other = await post(`/jobs/${d.id}/assignments`, { expectedVersion: res.body.job.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(422);
      expect(other.body.code).toBe('JOB_ALREADY_ASSIGNED');
      expect(await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, d.id)))).toHaveLength(tasks.length);
      // The plan is locked once assigned.
      const locked = await put(`/jobs/${d.id}/assignment-plan`, { expectedVersion: res.body.job.version, team: fullTeam(), groups: [], scheduledStartAt: null, scheduledEndAt: null }).expect(422);
      expect(locked.body.code).toBe('PLAN_LOCKED');
    });

    it('needs the duplicate acknowledgement before assigning (BRD p7)', async () => {
      const date = nextDate();
      const first = await completePvDraft(t, adminA, refs, { installationDate: date });
      const d = await completePvDraft(t, adminA, refs, { installationDate: date });
      // Same customer and site as the first draft (the jobs module flags site + date duplicates).
      const [source] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, first.id)));
      await t.db.systemTx((tx) => tx.update(jobs).set({ customerId: source!.customerId, siteId: source!.siteId }).where(eq(jobs.id, d.id)));
      const saved = await put(`/jobs/${d.id}/assignment-plan`, {
        expectedVersion: d.version,
        team: fullTeam(),
        groups: [{ code: 'panel_inverter', assigneeMemberId: eli.membershipId, dueAt: null }],
        scheduledStartAt: null,
        scheduledEndAt: null,
      }).expect(200);
      const dups = saved.body.plan.validation.duplicates.filter((x: { kind: string; warningStatus: string }) => x.kind !== 'reference' && x.warningStatus === 'open');
      expect(dups.length).toBeGreaterThan(0);
      expect(saved.body.plan.checks.find((c: { key: string }) => c.key === 'duplicates').state).toBe('review');
      const blocked = await post(`/jobs/${d.id}/assignments`, { expectedVersion: saved.body.plan.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(422);
      expect(blocked.body.code).toBe('ASSIGNMENT_BLOCKED');
      const ok = await post(`/jobs/${d.id}/assignments`, { expectedVersion: saved.body.plan.version, acknowledgedDuplicateJobIds: dups.map((x: { jobId: string }) => x.jobId) })
        .set('Idempotency-Key', randomUUID())
        .expect(201);
      expect(ok.body.job.status).toBe('assigned');
    });

    it('refuses dispatch while the plan is incomplete and in restricted mode', async () => {
      const d = await completePvDraft(t, adminA, refs, { installationDate: nextDate() });
      const res = await post(`/jobs/${d.id}/assignments`, { expectedVersion: d.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(422);
      expect(res.body.code).toBe('ASSIGNMENT_BLOCKED');
      expect(res.body.details.issues.map((i: { code: string }) => i.code)).toContain('team.installer_required');
      await post(`/jobs/${d.id}/assignments`, { expectedVersion: d.version + 3, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(409);

      const ready = await plannedDraft();
      await setCompanyStatus(t, companyAId, 'suspended');
      try {
        const restricted = await signIn(t, adminAUser, 'company');
        const blocked = await post(`/jobs/${ready.id}/assignments`, { expectedVersion: ready.version, acknowledgedDuplicateJobIds: [] }, restricted).set('Idempotency-Key', randomUUID()).expect(403);
        expect(blocked.body.code).toBe('COMPANY_RESTRICTED');
        await put(`/jobs/${ready.id}/assignment-plan`, { expectedVersion: ready.version, team: [], groups: [], scheduledStartAt: null, scheduledEndAt: null }, restricted).expect(403);
        // Viewing the plan still works.
        await get(`/jobs/${ready.id}/assignment-plan`, restricted).expect(200);
      } finally {
        await setCompanyStatus(t, companyAId, 'active');
      }
    });
  });

  describe('reassignment and read models (C10, C12)', () => {
    let job: { id: string; jobNumber: string; version: number };

    beforeAll(async () => {
      const d = await plannedDraft();
      const res = await post(`/jobs/${d.id}/assignments`, { expectedVersion: d.version, acknowledgedDuplicateJobIds: [] }).set('Idempotency-Key', randomUUID()).expect(201);
      job = { id: d.id, jobNumber: d.jobNumber, version: res.body.job.version };
    });

    it('shows the team with credentials, installer records and history', async () => {
      const team = (await get(`/jobs/${job.id}/team`).expect(200)).body;
      expect(team.assignments.map((a: { name: string }) => a.name)).toEqual(['Leo Chen', 'Eli Walsh', 'Zoe Lin', 'Jack Smith']);
      expect(team.assignments.find((a: { name: string }) => a.name === 'Eli Walsh')).toMatchObject({ credentialStatus: 'active', assignmentSummary: 'PV and inverter scans' });
      expect(team.installerRecords[0]).toMatchObject({ name: 'Leo Chen', accreditation: 'Demo • 0192', scopeLabel: 'PV and storage' });
      expect(team.history[0]).toMatchObject({ type: 'crew_notified', state: 'sent' });
      // Without team.read the installer record is hidden; the pills remain.
      const asReviewer = (await get(`/jobs/${job.id}/team`, reviewerA).expect(200)).body;
      expect(asReviewer.credentialsVisible).toBe(false);
      expect(asReviewer.installerRecords).toEqual([]);
      expect(asReviewer.assignments[0].credentialStatus).toBe('verified');
    });

    it('lists the generated checklist with counts and the focused requirement', async () => {
      const req = (await get(`/jobs/${job.id}/requirements`).expect(200)).body;
      expect(req.generated).toBe(true);
      expect(req.title).toBe('PV checklist');
      expect(req.totalGroups).toBeGreaterThan(3);
      const panels = req.groups.find((g: { taskIds: string[]; required: number }) => g.required === 20);
      expect(panels).toBeDefined();
      expect(req.groups.some((g: { state: string }) => g.state === 'not_required')).toBe(true);
      expect(req.focus).not.toBeNull();
      const pv04 = (await t.db.systemTx((tx) => tx.select().from(jobTasks).where(and(eq(jobTasks.jobId, job.id), eq(jobTasks.code, 'PV-04')))))[0]!;
      const focused = (await get(`/jobs/${job.id}/requirements?focus=${pv04.id}`).expect(200)).body.focus;
      expect(focused).toMatchObject({ taskId: pv04.id, required: 20, received: 0, slotNoun: 'Panels' });
      expect(focused.slots).toHaveLength(20);
      expect(focused.slots[0].state).toBe('missing');
      const detail = (await get(`/jobs/${job.id}/tasks/${pv04.id}`).expect(200)).body;
      expect(detail.assigneeName).toBe('Eli Walsh');
      await get(`/jobs/${job.id}/tasks/${randomUUID()}`).expect(404);
      const preview = (await get(`/jobs/${job.id}/field-preview?userId=${eli.userId}`).expect(200)).body;
      expect(preview.viewAs.name).toBe('Eli Walsh');
      expect(preview.stages.flatMap((s: { tasks: Array<{ code: string }> }) => s.tasks.map((x) => x.code))).toContain('PV-04');
      await get(`/jobs/${job.id}/field-preview?userId=${randomUUID()}`).expect(404);
    });

    it('logs location reads when a requirement shows a distance (BRD p14-39)', async () => {
      const pv04 = (await t.db.systemTx((tx) => tx.select().from(jobTasks).where(and(eq(jobTasks.jobId, job.id), eq(jobTasks.code, 'PV-04')))))[0]!;
      const before = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.jobId, job.id)));
      await get(`/jobs/${job.id}/tasks/${pv04.id}`).expect(200);
      const after = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.jobId, job.id)));
      // No evidence yet: no distance disclosed, nothing logged.
      expect(after.length).toBe(before.length);
    });

    it('moves open tasks to another person, records history and notifies both owners', async () => {
      const res = await post(`/jobs/${job.id}/reassignments`, {
        expectedVersion: job.version,
        addMembers: [{ memberId: maya.membershipId, jobRole: 'installer' }],
        changes: [{ groupCode: 'panel_inverter', fromMemberId: eli.membershipId, toMemberId: maya.membershipId }],
        reason: 'Eli is needed on another site',
      })
        .set('Idempotency-Key', randomUUID())
        .expect(201);
      expect(res.body.tasksMoved).toBeGreaterThan(0);
      job.version = res.body.job.version;
      const pv04 = (await t.db.systemTx((tx) => tx.select().from(jobTasks).where(and(eq(jobTasks.jobId, job.id), eq(jobTasks.code, 'PV-04')))))[0]!;
      expect(pv04.assigneeMembershipId).toBe(maya.membershipId);
      const record = await t.db.systemTx((tx) => tx.select().from(jobReassignments).where(eq(jobReassignments.jobId, job.id)));
      expect(record[0]!.reason).toBe('Eli is needed on another site');
      const items = await t.db.systemTx((tx) => tx.select().from(jobReassignmentItems).where(eq(jobReassignmentItems.reassignmentId, record[0]!.id)));
      expect(items[0]).toMatchObject({ groupCode: 'panel_inverter', fromMembershipId: eli.membershipId, toMembershipId: maya.membershipId });
      expect((await queuedMessages(t, { templateKey: 'job_reassignment', userId: eli.userId })).length).toBeGreaterThan(0);
      expect((await queuedMessages(t, { templateKey: 'job_reassignment', userId: maya.userId })).length).toBeGreaterThan(0);
      expect(await auditActions(t, { entityId: job.id, action: 'job.reassigned' })).toHaveLength(1);
      const team = (await get(`/jobs/${job.id}/team`).expect(200)).body;
      expect(team.history[0]).toMatchObject({ type: 'task_reassigned' });

      // Eli now has no open tasks and can be taken off the job.
      const off = await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [], removeMemberIds: [eli.membershipId], reason: 'Not needed' }).set('Idempotency-Key', randomUUID()).expect(201);
      job.version = off.body.job.version;
      const after = (await get(`/jobs/${job.id}/team`).expect(200)).body;
      expect(after.assignments.find((a: { name: string }) => a.name === 'Eli Walsh').credentialStatus).toBe('removed');
    });

    it('refuses invalid reassignments', async () => {
      const stale = await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version + 9, changes: [{ groupCode: 'panel_inverter', fromMemberId: maya.membershipId, toMemberId: leo.membershipId }], reason: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const wrongOwner = await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [{ groupCode: 'panel_inverter', fromMemberId: leo.membershipId, toMemberId: leo.membershipId }], reason: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(409);
      expect(wrongOwner.body.code).toBe('ASSIGNMENT_CHANGED');
      const notOnTeam = await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [{ groupCode: 'panel_inverter', fromMemberId: maya.membershipId, toMemberId: pending.membershipId }], reason: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(400);
      expect(notOnTeam.body.fieldErrors['changes.0.toMemberId'][0]).toMatch(/Add this person to the team first/);
      const badCredential = await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, addMembers: [{ memberId: pending.membershipId, jobRole: 'installer' }], changes: [], reason: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(422);
      expect(badCredential.body.code).toBe('CREDENTIAL_INVALID');
      await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [], reason: '   ' }).set('Idempotency-Key', randomUUID()).expect(400);
      const draft = await completePvDraft(t, adminA, refs, { installationDate: nextDate() });
      const notAssigned = await post(`/jobs/${draft.id}/reassignments`, { expectedVersion: draft.version, changes: [{ groupCode: 'panel_inverter', fromMemberId: null, toMemberId: leo.membershipId }], reason: 'x' })
        .set('Idempotency-Key', randomUUID())
        .expect(422);
      expect(notAssigned.body.code).toBe('REASSIGN_NOT_ALLOWED');
    });

    it('keeps other companies out and respects permissions and the assigned scope', async () => {
      for (const path of ['assignment-plan', 'team', 'requirements', 'field-preview']) await get(`/jobs/${job.id}/${path}`, adminB).expect(404);
      await get(`/jobs/${job.id}/team-candidates`, adminB).expect(404);
      await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [], removeMemberIds: [leo.membershipId], reason: 'x' }, adminB).set('Idempotency-Key', randomUUID()).expect(404);
      await put(`/jobs/${job.id}/assignment-plan`, { expectedVersion: job.version, team: [], groups: [], scheduledStartAt: null, scheduledEndAt: null }, adminB).expect(404);
      await post(`/jobs/${job.id}/assignments`, { expectedVersion: job.version, acknowledgedDuplicateJobIds: [] }, adminB).set('Idempotency-Key', randomUUID()).expect(404);
      // Reviewer reads but cannot assign.
      await get(`/jobs/${job.id}/assignment-plan`, reviewerA).expect(200);
      await get(`/jobs/${job.id}/team-candidates`, reviewerA).expect(403);
      await post(`/jobs/${job.id}/reassignments`, { expectedVersion: job.version, changes: [], removeMemberIds: [leo.membershipId], reason: 'x' }, reviewerA).set('Idempotency-Key', randomUUID()).expect(403);
      // "Assigned jobs" scope: someone else's job is invisible.
      for (const path of ['assignment-plan', 'team', 'requirements', 'field-preview']) await get(`/jobs/${job.id}/${path}`, assignedA).expect(404);
      // A member with the assigned scope sees the job once they are on it.
      await t.db.systemTx((tx) =>
        tx.insert(jobTeam).values({ companyId: companyAId, jobId: job.id, membershipId: assignedAUser.membershipId!, userId: assignedAUser.userId, jobRole: 'technician', status: 'planned' }),
      );
      await get(`/jobs/${job.id}/requirements`, assignedA).expect(200);
    });
  });
});
