/*
 * Review module (company-admin-2 C15, C18, C40, C44, C45, UI-CA-09; field-app M15, M16, M30, M48):
 * correction requests (draft, send, return again, cancel), resubmission as a new attempt, acceptance
 * with independent review, compliance holds raised in the field or by escalation and their assessment,
 * notification retry, readiness gates, approval with step-up, the review queue and the issues list,
 * serial verification, tenant isolation and permission/scope refusals.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { evidenceAssets, jobs, jobTasks, locationAccessLog, messageDeliveries, notifications, reviewDecisions, reviewIssues, reviewQueueItems, stcEstimates, taskAttempts } from '../src/database/schema';
import { firstRow } from '../src/database/rows';
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { EvidenceModule } from '../src/modules/evidence/evidence.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { ReviewModule } from '../src/modules/review/review.module';
import { auditActions, authHeader, createMember, queuedMessages, signIn, stepUp, type SignedIn } from './support/auth';
import { capture, dispatchedJob, evidenceWorld, taskByCode, type EvidenceWorld } from './support/evidence';
import { makeJobReady, photoTasks, submitPhotos, taskSummary } from './support/review';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('review', () => {
  let t: TestApp;
  let w: EvidenceWorld;
  let job: { id: string; jobNumber: string };
  let tasks: Array<{ taskId: string; code: string; slots: Array<{ id: string; slotNo: number }> }>;
  let noPermission: SignedIn;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn, key?: string) => {
    const r = t.http.post(`${API}${path}`).set(authHeader(s));
    return (key ? r.set('Idempotency-Key', key) : r).send(body as object);
  };
  const patch = (path: string, body: unknown, s: SignedIn) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);
  const del = (path: string, s: SignedIn) => t.http.delete(`${API}${path}`).set(authHeader(s));
  const issueRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(eq(reviewIssues.id, id))))[0]!;
  const jobRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, id))))[0]!;
  const taskRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.id, id))))[0]!;
  const assetRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(evidenceAssets).where(eq(evidenceAssets.id, id))))[0]!;
  const dueIn = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule, EvidenceModule, ReviewModule] });
    w = await evidenceWorld(t);
    job = await dispatchedJob(t, w);
    tasks = await photoTasks(t, job.id, w.leo.membershipId!);
    if (tasks.length < 2) throw new Error(`Need two photo tasks for Leo: ${await taskSummary(t, job.id)}`);
    noPermission = await signIn(t, await createMember(t, w.companyId, [{ permissions: [['customers.read', 'company']] }], { webAccess: true }), 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('correction loop (C15, C40, C44, M15, M16)', () => {
    let issueId: string;
    let firstAssetId: string;
    let firstAttemptId: string;

    it('offers the C15 form with eligible assignees and the configured reasons', async () => {
      const sub = await submitPhotos(t, w.leoField, tasks[0]!.taskId, [tasks[0]!.slots[0]!.id]);
      firstAssetId = sub.assetIds[0]!;
      firstAttemptId = sub.attemptId;
      const form = await get(`/jobs/${job.id}/issues/form-options?taskId=${tasks[0]!.taskId}`, w.reviewer).expect(200);
      expect(form.body.tasks).toHaveLength(1);
      expect(form.body.tasks[0]).toMatchObject({ taskId: tasks[0]!.taskId, latestAttemptId: firstAttemptId });
      expect(form.body.tasks[0].slots[0]).toMatchObject({ slotId: tasks[0]!.slots[0]!.id, state: 'received' });
      expect(form.body.assignees.map((a: { userId: string }) => a.userId)).toEqual(expect.arrayContaining([w.leo.userId, w.maya.userId]));
      expect(form.body.reasons.map((r: { code: string }) => r.code)).toEqual(expect.arrayContaining(['missing_serial', 'blurred', 'other']));
      expect(form.body.holdReasons.map((r: { code: string }) => r.code)).toContain('original_unavailable');
      expect(new Date(form.body.defaults.dueAt).getTime()).toBeGreaterThan(Date.now() + 2.9 * 3_600_000);
      expect(form.body.activity[0]).toMatchObject({ kind: 'attempt', tone: 'g', pill: 'Synced' });
      await get(`/jobs/${job.id}/issues/form-options`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/issues/form-options`, w.readerOnly).expect(403);
    });

    it('validates the request: instructions, assignee eligibility, due time and reason list', async () => {
      const base = { taskId: tasks[0]!.taskId, slots: [tasks[0]!.slots[0]!.id], reasonCode: 'blurred', instructions: 'Retake the photo of the switchboard label.', assigneeUserId: w.leo.userId, dueAt: dueIn(3) };
      const shortText = await post(`/jobs/${job.id}/issues`, { ...base, instructions: 'Short' }, w.reviewer).expect(400);
      expect(shortText.body.fieldErrors.instructions).toBeDefined();
      const past = await post(`/jobs/${job.id}/issues`, { ...base, dueAt: new Date(Date.now() - 60_000).toISOString() }, w.reviewer).expect(400);
      expect(past.body.fieldErrors.dueAt).toEqual(['Choose a due time in the future.']);
      const outsider = await post(`/jobs/${job.id}/issues`, { ...base, assigneeUserId: w.outsider.user.userId }, w.reviewer).expect(422);
      expect(outsider.body.code).toBe('ASSIGNEE_NOT_ELIGIBLE');
      expect(outsider.body.message).toContain('not on the job team');
      const reason = await post(`/jobs/${job.id}/issues`, { ...base, reasonCode: 'declaration_wording' }, w.reviewer).expect(400);
      expect(reason.body.fieldErrors.reasonCode).toBeDefined();
      const foreignSlot = await post(`/jobs/${job.id}/issues`, { ...base, slots: [tasks[1]!.slots[0]!.id] }, w.reviewer).expect(400);
      expect(foreignSlot.body.fieldErrors.slots).toBeDefined();
      await post(`/jobs/${job.id}/issues`, base, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/issues`, base, w.adminB).expect(404);
      await post(`/jobs/${job.id}/issues`, base, w.assignedReviewer).expect(403);
    });

    it('sends a correction: only the named slot and attempt are returned, the assignee is notified', async () => {
      const key = randomUUID();
      const body = { taskId: tasks[0]!.taskId, slots: [tasks[0]!.slots[0]!.id], reasonCode: 'blurred', instructions: 'Retake the photo of the switchboard label.', assigneeUserId: w.leo.userId, dueAt: dueIn(3), notifyChannels: ['in_app', 'email'] };
      const res = await post(`/jobs/${job.id}/issues`, body, w.reviewer, key).expect(201);
      expect(res.body).toMatchObject({ status: 'open', displayStatus: 'waiting_for_assignee' });
      expect(res.body.issueNumber).toMatch(/^AUD-\d{2,}$/);
      issueId = res.body.issueId;
      const replay = await post(`/jobs/${job.id}/issues`, body, w.reviewer, key).expect(201);
      expect(replay.body.issueId).toBe(issueId);
      expect((await assetRow(firstAssetId)).reviewStatus).toBe('returned');
      expect((await taskRow(tasks[0]!.taskId)).status).toBe('returned');
      const [attempt] = await t.db.systemTx((tx) => tx.select().from(taskAttempts).where(eq(taskAttempts.id, firstAttemptId)));
      expect(attempt!.status).toBe('returned');
      expect((await jobRow(job.id)).auditIssueState).toBe('open');
      const notes = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.leo.userId), eq(notifications.entityId, issueId))));
      expect(notes).toHaveLength(1);
      expect(notes[0]!.requiresAction).toBe('response');
      const mails = await queuedMessages(t, { templateKey: 'correction_request', userId: w.leo.userId });
      expect(mails.some((m) => m.channel === 'email' && m.relatedEntityId === issueId && m.variables['job.number'] === job.jobNumber)).toBe(true);
      const decisions = await t.db.systemTx((tx) => tx.select().from(reviewDecisions).where(eq(reviewDecisions.issueId, issueId)));
      expect(decisions.map((d) => d.decision)).toEqual(['return']);
      expect(await auditActions(t, { entityId: issueId, action: 'issue.sent' })).toHaveLength(1);
      const dup = await post(`/jobs/${job.id}/issues`, { ...body }, w.reviewer).expect(409);
      expect(dup.body.code).toBe('ISSUE_EXISTS');
    });

    it('shows the issue (C40), its field preview and the job issue list; hides it from other tenants and scopes', async () => {
      const detail = await get(`/jobs/${job.id}/issues/${issueId}`, w.reviewer).expect(200);
      expect(detail.body).toMatchObject({ issueId, status: 'open', displayStatus: 'waiting_for_assignee', statusLabel: 'Waiting for assignee', reasonLabel: 'Blurred photo', round: 1, attemptNo: 1, resubmission: null });
      expect(detail.body.assignee).toMatchObject({ userId: w.leo.userId, name: 'Leo Chen' });
      expect(detail.body.slots.find((s: { slotId: string }) => s.slotId === tasks[0]!.slots[0]!.id)).toMatchObject({ requested: true, state: 'flagged' });
      expect(detail.body.allowedActions).toEqual(expect.arrayContaining(['cancel', 'retry_notification']));
      const preview = await get(`/jobs/${job.id}/issues/${issueId}/field-preview`, w.reviewer).expect(200);
      expect(preview.body).toMatchObject({ title: 'Correction request', statusLabel: 'Action required', jobNumber: job.jobNumber, assigneeName: 'Leo Chen', countLabel: 'Accepted photos', attemptLabel: '01' });
      const list = await get(`/jobs/${job.id}/issues`, w.reviewer).expect(200);
      expect(list.body.items.map((i: { issueId: string }) => i.issueId)).toContain(issueId);
      await get(`/jobs/${job.id}/issues/${issueId}`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/issues/${issueId}`, w.assignedReviewer).expect(404);
      await get(`/jobs/${job.id}/issues/${issueId}`, w.readerOnly).expect(403);
      await get(`/jobs/${job.id}/issues`, noPermission).expect(403);
      await get(`/jobs/${job.id}/issues/${randomUUID()}`, w.reviewer).expect(404);
      await get(`/jobs/${job.id}/issues/not-a-uuid`, w.reviewer).expect(404);
    });

    it('lists the request for the assignee in the field app only (M15)', async () => {
      const mine = await get('/field/issues', w.leoField).expect(200);
      expect(mine.body.items.find((i: { issueId: string }) => i.issueId === issueId)).toMatchObject({ type: 'correction', jobNumber: job.jobNumber, status: 'open', reasonLabel: 'Blurred photo' });
      const detail = await get(`/field/issues/${issueId}`, w.leoField).expect(200);
      expect(detail.body).toMatchObject({ reference: expect.stringMatching(/^AUD-/), canAct: true, resolvedBy: null, resolvedAt: null, returnedAttemptNo: 1, requestedBy: { name: expect.any(String) }, assignee: { name: 'Leo Chen' } });
      expect((await get('/field/issues', w.mayaField).expect(200)).body.items.find((i: { issueId: string }) => i.issueId === issueId)).toBeUndefined();
      await get(`/field/issues/${issueId}`, w.outsider).expect(404);
      await get(`/field/issues/${issueId}`, w.mayaField).expect(404);
      await get('/field/issues', w.reviewer).expect(403);
      // Only an active place on the team counts: while Leo is set back to planned the issue is out of reach.
      const setLeo = (status: 'planned' | 'active') =>
        t.db.systemTx((tx) => tx.execute(sql`update job_team set status = ${status} where job_id = ${job.id} and user_id = ${w.leo.userId}`));
      await setLeo('planned');
      try {
        await get(`/field/issues/${issueId}`, w.leoField).expect(404);
        expect((await get('/field/issues', w.leoField).expect(200)).body.items.find((i: { issueId: string }) => i.issueId === issueId)).toBeUndefined();
      } finally {
        await setLeo('active');
      }
    });

    it('resubmits as a new attempt linked to the issue and queues it for the reviewer (M16)', async () => {
      const clientAttemptId = randomUUID();
      const opened = await post(`/field/tasks/${tasks[0]!.taskId}/attempts`, { clientAttemptId, issueId, reasonText: 'Retook the switchboard label photo in daylight.' }, w.leoField).expect(200);
      expect(opened.body.kind).toBe('resubmission');
      const c = await capture(t, w.leoField, tasks[0]!.taskId, tasks[0]!.slots[0]!.id, {}, { clientAttemptId, expect: 201 });
      const body = { clientResubmissionId: clientAttemptId, items: [{ slotId: tasks[0]!.slots[0]!.id, assetId: c.res.body.assetId }], note: 'Retook the switchboard label photo in daylight.' };
      await post(`/field/issues/${issueId}/resubmissions`, body, w.mayaField).expect(404);
      await post(`/field/issues/${issueId}/resubmissions`, body, w.outsider).expect(404);
      const res = await post(`/field/issues/${issueId}/resubmissions`, body, w.leoField, randomUUID()).expect(201);
      expect(res.body).toMatchObject({ attemptNo: opened.body.attemptNo, issueStatus: 'resubmitted', taskStatus: 'pending_review', changeKind: 'evidence_replaced' });
      expect(res.body.reviewer.name).toBeTruthy();
      const again = await post(`/field/issues/${issueId}/resubmissions`, body, w.leoField).expect(201);
      expect(again.body.attemptNo).toBe(res.body.attemptNo);
      // The app sends its own id for this step; a repeat after a lost answer still gets the first result (T05).
      const lost = await post(`/field/issues/${issueId}/resubmissions`, { ...body, clientResubmissionId: randomUUID() }, w.leoField).expect(201);
      expect(lost.body.attemptNo).toBe(res.body.attemptNo);
      const other = await post(`/field/issues/${issueId}/resubmissions`, { ...body, clientResubmissionId: randomUUID(), items: [{ ...body.items[0], assetId: randomUUID() }] }, w.leoField).expect(409);
      expect(other.body.code).toBe('ISSUE_CLOSED');
      const issue = await issueRow(issueId);
      expect(issue.status).toBe('resubmitted');
      expect(issue.resubmittedAttemptId).toBe(opened.body.attemptId);
      const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(and(eq(reviewQueueItems.sourceId, issueId), eq(reviewQueueItems.itemType, 'resubmission'))));
      expect(queue[0]!.status).toBe('open');
      const reviewerNote = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, w.reviewer.user.userId), eq(notifications.entityId, issueId))));
      expect(reviewerNote.map((n) => n.type)).toContain('issue.resubmitted');
      expect(await auditActions(t, { entityId: issueId, action: 'issue.resubmitted' })).toHaveLength(1);
    });

    it('shows the resubmission (C44) with distances logged, and lists it in the queue and the issues tab', async () => {
      const detail = await get(`/jobs/${job.id}/issues/${issueId}`, w.reviewer).expect(200);
      expect(detail.body.displayStatus).toBe('resubmitted');
      expect(detail.body.resubmission).toMatchObject({ submittedBy: { userId: w.leo.userId }, note: 'Retook the switchboard label photo in daylight.', ownWork: false });
      expect(detail.body.resubmission.items[0]).toMatchObject({ slotId: tasks[0]!.slots[0]!.id, assetStatus: 'pending', carriedForward: false });
      expect(detail.body.resubmission.items[0].distanceM).toBeGreaterThan(0);
      expect(detail.body.attempts.map((a: { tone: string }) => a.tone)).toEqual(['r', 'g']);
      expect(detail.body.allowedActions).toEqual(expect.arrayContaining(['accept_resubmission', 'return', 'report_mismatch']));
      const logs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.purpose, 'correction_review')));
      expect(logs.length).toBeGreaterThanOrEqual(1);
      const queue = await get('/review-queue', w.reviewer).expect(200);
      const item = queue.body.items.find((i: { issueId: string | null }) => i.issueId === issueId);
      expect(item).toMatchObject({ itemType: 'resubmission', jobNumber: job.jobNumber, target: `/jobs/${job.id}/audit/${issueId}/review`, blocking: true });
      const tabs = await get('/issues?tab=resubmitted', w.reviewer).expect(200);
      expect(tabs.body.items.map((i: { issueId: string }) => i.issueId)).toContain(issueId);
      expect(tabs.body.counts.resubmitted).toBeGreaterThanOrEqual(1);
      // UI-CA-09 filter options come from the issues in scope; filtering by them narrows the list.
      const reason = tabs.body.reasons.find((r: { code: string }) => r.code === tabs.body.items.find((i: { issueId: string }) => i.issueId === issueId).reasonCode);
      expect(reason).toMatchObject({ label: expect.any(String) });
      expect(tabs.body.assignees.length).toBeGreaterThanOrEqual(1);
      const byReason = await get(`/issues?tab=resubmitted&reasonCode=${reason.code}`, w.reviewer).expect(200);
      expect(byReason.body.items.map((i: { issueId: string }) => i.issueId)).toContain(issueId);
      const otherReason = reason.code === 'missing_photo' ? 'blurred' : 'missing_photo';
      expect((await get(`/issues?tab=resubmitted&reasonCode=${otherReason}`, w.reviewer).expect(200)).body.items.map((i: { issueId: string }) => i.issueId)).not.toContain(issueId);
      expect((await get('/review-queue', w.adminB).expect(200)).body.items).toHaveLength(0);
      const otherCompany = await get('/issues?tab=resubmitted', w.adminB).expect(200);
      expect(otherCompany.body.items).toHaveLength(0);
      expect(otherCompany.body.assignees.map((a: { membershipId: string }) => a.membershipId)).not.toContain(tabs.body.assignees[0].membershipId);
      expect((await get('/issues?tab=resubmitted', w.assignedReviewer).expect(200)).body.items).toHaveLength(0);
      await get('/review-queue', w.readerOnly).expect(403);
      await get('/issues', noPermission).expect(403);
    });

    it('returns the task again with a new round (C44 Return task)', async () => {
      const { rowVersion } = await issueRow(issueId);
      const bad = await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'return', instructions: 'short', assigneeUserId: w.leo.userId, dueAt: dueIn(2), expectedVersion: rowVersion }, w.reviewer).expect(400);
      expect(bad.body.fieldErrors.instructions).toBeDefined();
      const stale = await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'return', instructions: 'The label is still out of focus.', assigneeUserId: w.leo.userId, dueAt: dueIn(2), expectedVersion: rowVersion - 1 }, w.reviewer).expect(422);
      expect(stale.body.code).toBe('STALE_VERSION');
      await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'return', instructions: 'The label is still out of focus.', assigneeUserId: w.leo.userId, dueAt: dueIn(2), expectedVersion: rowVersion }, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'return', instructions: 'The label is still out of focus.', assigneeUserId: w.leo.userId, dueAt: dueIn(2), expectedVersion: rowVersion }, w.adminB).expect(404);
      const res = await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'return', reasonCode: 'blurred', instructions: 'The label is still out of focus.', assigneeUserId: w.leo.userId, dueAt: dueIn(2), expectedVersion: rowVersion }, w.reviewer).expect(200);
      expect(res.body).toMatchObject({ status: 'open', displayStatus: 'waiting_for_assignee', round: 2 });
      const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(and(eq(reviewQueueItems.sourceId, issueId), eq(reviewQueueItems.itemType, 'resubmission'))));
      expect(queue[0]!.status).toBe('resolved');
      expect((await taskRow(tasks[0]!.taskId)).status).toBe('returned');
    });

    it('accepts the next resubmission, closing the issue and accepting the task (C45 Confirm match)', async () => {
      const clientAttemptId = randomUUID();
      await post(`/field/tasks/${tasks[0]!.taskId}/attempts`, { clientAttemptId, issueId, reasonText: 'Second retake with the torch on the label.' }, w.leoField).expect(200);
      const c = await capture(t, w.leoField, tasks[0]!.taskId, tasks[0]!.slots[0]!.id, {}, { clientAttemptId, expect: 201 });
      await post(`/field/issues/${issueId}/resubmissions`, { clientResubmissionId: clientAttemptId, items: [{ slotId: tasks[0]!.slots[0]!.id, assetId: c.res.body.assetId }], note: 'Second retake with the torch on the label.' }, w.leoField).expect(201);
      const { rowVersion } = await issueRow(issueId);
      await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'accept_resubmission', expectedVersion: rowVersion }, w.readerOnly).expect(403);
      const res = await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'accept_resubmission', expectedVersion: rowVersion }, w.reviewer).expect(200);
      expect(res.body).toMatchObject({ status: 'resolved', displayStatus: 'closed' });
      expect((await assetRow(c.res.body.assetId)).reviewStatus).toBe('accepted');
      const task = await taskRow(tasks[0]!.taskId);
      expect(task.acceptedQuantity).toBeGreaterThanOrEqual(1);
      const issue = await issueRow(issueId);
      expect(issue).toMatchObject({ resolution: 'accepted_resubmission', resolvedBy: w.reviewer.user.userId });
      // M15 names who closed the request and when; M35 names the reviewer in full.
      const field = (await get(`/field/issues/${issueId}`, w.leoField).expect(200)).body;
      const closer = firstRow<{ name: string }>(await t.db.systemTx((tx) => tx.execute(sql`select first_name || ' ' || last_name as name from users where id = ${w.reviewer.user.userId}`)))!.name;
      expect(field).toMatchObject({ status: 'resolved', resolvedBy: { name: closer }, resolvedAt: issue.resolvedAt!.toISOString() });
      expect(field.reviewer.name.startsWith(`${field.reviewer.firstName} `)).toBe(true);
      expect((await jobRow(job.id)).auditIssueState).toBe('none');
      expect(await auditActions(t, { entityId: issueId, action: 'issue.resolved' })).toHaveLength(1);
      const again = await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'accept_resubmission', expectedVersion: issue.rowVersion }, w.reviewer).expect(409);
      expect(again.body.code).toBe('NOT_RESUBMITTED');
      const closed = await get('/issues?tab=closed', w.reviewer).expect(200);
      expect(closed.body.items.map((i: { issueId: string }) => i.issueId)).toContain(issueId);
    });
  });

  describe('drafts and cancellation', () => {
    it('saves, updates and discards a draft; a sent request cannot be discarded', async () => {
      const draft = await post(`/jobs/${job.id}/issues`, { taskId: tasks[1]!.taskId, reasonCode: 'missing_photo', instructions: 'Capture the inverter label.', send: false }, w.reviewer).expect(201);
      expect(draft.body).toMatchObject({ status: 'draft', displayStatus: 'draft' });
      const form = await get(`/jobs/${job.id}/issues/form-options?taskId=${tasks[1]!.taskId}`, w.reviewer).expect(200);
      expect(form.body.draft).toMatchObject({ issueId: draft.body.issueId });
      await patch(`/jobs/${job.id}/issues/${draft.body.issueId}`, { instructions: 'Capture the inverter label clearly.', expectedVersion: draft.body.rowVersion }, w.admin).expect(403);
      const saved = await patch(`/jobs/${job.id}/issues/${draft.body.issueId}`, { instructions: 'Capture the inverter label clearly.', expectedVersion: draft.body.rowVersion }, w.reviewer).expect(200);
      expect(saved.body.rowVersion).toBe(draft.body.rowVersion + 1);
      const list = await get(`/jobs/${job.id}/issues`, w.reviewer).expect(200);
      expect(list.body.items.map((i: { issueId: string }) => i.issueId)).not.toContain(draft.body.issueId);
      await del(`/jobs/${job.id}/issues/${draft.body.issueId}`, w.adminB).expect(404);
      await del(`/jobs/${job.id}/issues/${draft.body.issueId}`, w.readerOnly).expect(403);
      await del(`/jobs/${job.id}/issues/${draft.body.issueId}`, w.reviewer).expect(204);
      await get(`/jobs/${job.id}/issues/${draft.body.issueId}`, w.reviewer).expect(404);
    });

    it('cancels a waiting request with a reason and puts its records back into review', async () => {
      const sub = await submitPhotos(t, w.leoField, tasks[1]!.taskId, [tasks[1]!.slots[0]!.id]);
      const sent = await post(
        `/jobs/${job.id}/issues`,
        { taskId: tasks[1]!.taskId, slots: [tasks[1]!.slots[0]!.id], reasonCode: 'wrong_subject', instructions: 'Photograph the inverter, not the meter.', assigneeUserId: w.leo.userId, dueAt: dueIn(4) },
        w.reviewer,
      ).expect(201);
      await del(`/jobs/${job.id}/issues/${sent.body.issueId}`, w.reviewer).expect(409);
      const noReason = await post(`/jobs/${job.id}/issues/${sent.body.issueId}/decisions`, { action: 'cancel', expectedVersion: sent.body.rowVersion }, w.reviewer).expect(400);
      expect(noReason.body.fieldErrors.reason).toBeDefined();
      const res = await post(`/jobs/${job.id}/issues/${sent.body.issueId}/decisions`, { action: 'cancel', reason: 'Raised on the wrong photo by mistake.', expectedVersion: sent.body.rowVersion }, w.reviewer).expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', displayStatus: 'cancelled' });
      expect((await assetRow(sub.assetIds[0]!)).reviewStatus).toBe('pending');
      expect((await taskRow(tasks[1]!.taskId)).status).toBe('submitted');
      expect((await issueRow(sent.body.issueId)).resolutionNote).toBe('Raised on the wrong photo by mistake.');
    });
  });

  describe('notification retry (C40)', () => {
    it('re-queues failed deliveries of the issue only', async () => {
      const sent = await post(
        `/jobs/${job.id}/issues`,
        { taskId: tasks[1]!.taskId, slots: [tasks[1]!.slots[0]!.id], reasonCode: 'blurred', instructions: 'Retake the inverter label photo.', assigneeUserId: w.leo.userId, dueAt: dueIn(4), notifyChannels: ['in_app', 'email'] },
        w.reviewer,
      ).expect(201);
      const issueId = sent.body.issueId as string;
      const none = await post(`/jobs/${job.id}/issues/${issueId}/notifications/retry`, {}, w.reviewer).expect(422);
      expect(none.body.code).toBe('NOTHING_TO_RETRY');
      const [message] = (await queuedMessages(t, { templateKey: 'correction_request', userId: w.leo.userId })).filter((m) => m.relatedEntityId === issueId && m.channel === 'email');
      expect(message).toBeDefined();
      await t.db.systemTx(async (tx) => {
        await tx.execute(sql`update outbox_events set status = 'failed', attempts = 5, max_attempts = 5 where id = ${message!.id}`);
        await tx.insert(messageDeliveries).values({
          reference: `MSG-T${Date.now()}`,
          companyId: w.companyId,
          channel: 'email',
          templateKey: 'correction_request',
          recipientType: 'field_user',
          recipientUserId: w.leo.userId,
          recipientHash: 'a'.repeat(64),
          recipientMasked: 'l•••@example.com',
          provider: 'sandbox',
          status: 'failed',
          attempts: 5,
          failedAt: new Date(),
          lastErrorCode: 'MAILBOX_UNAVAILABLE',
          relatedEntityType: 'review_issue',
          relatedEntityId: issueId,
          jobId: job.id,
          dedupeKey: `outbox:${message!.id}`,
        });
      });
      const detail = await get(`/jobs/${job.id}/issues/${issueId}`, w.reviewer).expect(200);
      expect(detail.body.failedDeliveries).toHaveLength(1);
      await post(`/jobs/${job.id}/issues/${issueId}/notifications/retry`, {}, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/issues/${issueId}/notifications/retry`, {}, w.adminB).expect(404);
      const res = await post(`/jobs/${job.id}/issues/${issueId}/notifications/retry`, {}, w.reviewer).expect(200);
      expect(res.body).toEqual({ retried: 1, channels: ['email'] });
      const event = await t.db.systemTx(async (tx) => firstRow<{ status: string }>(await tx.execute(sql`select status from outbox_events where id = ${message!.id}`)));
      expect(event!.status).toBe('pending');
      expect(await auditActions(t, { entityId: issueId, action: 'issue.notification_retried' })).toHaveLength(1);
      // Leave the issue closed for the next suites.
      const { rowVersion } = await issueRow(issueId);
      await post(`/jobs/${job.id}/issues/${issueId}/decisions`, { action: 'cancel', reason: 'Closing after the retry check.', expectedVersion: rowVersion }, w.reviewer).expect(200);
    });
  });

  describe('compliance holds (M30, M48, C15 escalate)', () => {
    it('holds a task from the field, puts the job on hold and refuses a second hold', async () => {
      const before = await jobRow(job.id);
      const body = { clientRequestId: randomUUID(), reasonCode: 'original_unavailable', details: 'The original photo was lost when the phone was reset.', deviceTime: new Date().toISOString(), localSearch: { originalFound: false, queueCount: 0 } };
      await post(`/field/tasks/${tasks[1]!.taskId}/compliance-holds`, body, w.outsider).expect(404);
      await post(`/field/tasks/${tasks[1]!.taskId}/compliance-holds`, body, w.mayaField).expect(403);
      const res = await post(`/field/tasks/${tasks[1]!.taskId}/compliance-holds`, body, w.leoField, body.clientRequestId).expect(201);
      expect(res.body).toMatchObject({ status: 'under_assessment', blocksApproval: true, taskStatus: 'held' });
      expect(res.body.reference).toMatch(/^HOLD-\d{2,}$/);
      const replay = await post(`/field/tasks/${tasks[1]!.taskId}/compliance-holds`, body, w.leoField).expect(201);
      expect(replay.body.issueId).toBe(res.body.issueId);
      const second = await post(`/field/tasks/${tasks[1]!.taskId}/compliance-holds`, { ...body, clientRequestId: randomUUID() }, w.leoField).expect(409);
      expect(second.body.code).toBe('HOLD_EXISTS');
      expect(second.body.details ?? second.body).toMatchObject({ issueId: res.body.issueId });
      const after = await jobRow(job.id);
      expect(after).toMatchObject({ status: 'on_hold', statusBeforeHold: before.status, auditIssueState: 'escalated' });
      expect(after.holdReason).toContain(res.body.reference);
      expect((await taskRow(tasks[1]!.taskId)).status).toBe('on_hold');
      const readiness = await get(`/jobs/${job.id}/readiness`, w.reviewer).expect(200);
      expect(readiness.body).toMatchObject({ overall: 'blocked', holds: 1 });
      expect(readiness.body.openItems.map((i: { code: string }) => i.code)).toContain('hold');
      const queue = await get('/review-queue?state=compliance_hold', w.reviewer).expect(200);
      expect(queue.body.items[0]).toMatchObject({ itemType: 'compliance_hold', issueId: res.body.issueId, blocking: true });
      const tab = await get('/issues?tab=compliance_hold', w.reviewer).expect(200);
      expect(tab.body.items.map((i: { issueId: string }) => i.issueId)).toContain(res.body.issueId);
      const field = await get(`/field/issues/${res.body.issueId}`, w.leoField).expect(200);
      expect(field.body).toMatchObject({ type: 'compliance_hold', submissionBlocked: true, raisedByName: 'Leo Chen' });

      const issue = await issueRow(res.body.issueId);
      const noAssess = await post(`/jobs/${job.id}/issues/${issue.id}/decisions`, { action: 'accept_records', reason: 'The device logs show the original capture.', expectedVersion: issue.rowVersion }, w.reviewer).expect(403);
      expect(noAssess.body.code).toBe('FORBIDDEN');
      const noReason = await post(`/jobs/${job.id}/issues/${issue.id}/decisions`, { action: 'accept_records', expectedVersion: issue.rowVersion }, w.admin).expect(400);
      expect(noReason.body.fieldErrors.reason).toBeDefined();
      const assessed = await post(`/jobs/${job.id}/issues/${issue.id}/decisions`, { action: 'accept_records', reason: 'The device logs show the original capture.', expectedVersion: issue.rowVersion }, w.admin).expect(200);
      expect(assessed.body).toMatchObject({ status: 'resolved', jobStatus: before.status });
      expect((await issueRow(issue.id)).resolution).toBe('records_accepted');
      const released = await jobRow(job.id);
      expect(released).toMatchObject({ status: before.status, statusBeforeHold: null, holdReason: null, auditIssueState: 'none' });
      expect(await auditActions(t, { entityId: issue.id, action: 'issue.records_accepted' })).toHaveLength(1);
    });

    it('escalates a correction to a hold from the field; eligibility unresolved keeps approval blocked', async () => {
      const sent = await post(
        `/jobs/${job.id}/issues`,
        { taskId: tasks[0]!.taskId, reasonCode: 'missing_photo', instructions: 'Show the earlier stage photo of the mounting rails.', assigneeUserId: w.leo.userId, dueAt: dueIn(3) },
        w.reviewer,
      );
      // The task is accepted after the first suite: a whole-task return of accepted work is refused.
      expect(sent.status).toBe(422);
      expect(sent.body.code).toBe('ACCEPTED_WORK_PROTECTED');
      const open = await post(
        `/jobs/${job.id}/issues`,
        { taskId: tasks[1]!.taskId, reasonCode: 'missing_photo', instructions: 'Show the earlier stage photo of the inverter.', assigneeUserId: w.leo.userId, dueAt: dueIn(3) },
        w.reviewer,
      ).expect(201);
      const body = { clientRequestId: randomUUID(), reasonCode: 'stage_missed', details: 'The stage photo was never taken before the cover went on.' };
      await post(`/field/issues/${open.body.issueId}/escalations`, body, w.outsider).expect(404);
      await post(`/field/issues/${open.body.issueId}/escalations`, body, w.reviewer).expect(403);
      const res = await post(`/field/issues/${open.body.issueId}/escalations`, body, w.leoField);
      if (res.status !== 201) throw new Error(JSON.stringify(res.body));
      expect(res.body).toMatchObject({ status: 'under_assessment' });
      expect(res.body.holdReference).toMatch(/^HOLD-/);
      expect((await issueRow(open.body.issueId)).status).toBe('under_assessment');
      expect((await issueRow(res.body.holdIssueId)).escalatedFromIssueId).toBe(open.body.issueId);
      const detail = await get(`/jobs/${job.id}/issues/${open.body.issueId}`, w.reviewer).expect(200);
      expect(detail.body.escalatedTo).toMatchObject({ issueId: res.body.holdIssueId, displayStatus: 'compliance_hold' });
      const hold = await issueRow(res.body.holdIssueId);
      const decided = await post(`/jobs/${job.id}/issues/${hold.id}/decisions`, { action: 'mark_eligibility_unresolved', reason: 'No contemporaneous record of the stage exists.', expectedVersion: hold.rowVersion }, w.admin).expect(200);
      expect(decided.body.status).toBe('resolved');
      expect((await issueRow(open.body.issueId))).toMatchObject({ status: 'resolved', resolution: 'eligibility_unresolved' });
      const readiness = await get(`/jobs/${job.id}/readiness`, w.reviewer).expect(200);
      expect(readiness.body.holds).toBe(1);
      expect(readiness.body.overall).toBe('blocked');
    });
  });

  describe('serial verification (C45)', () => {
    it('compares the decoded label with the register and refuses other tenants and readers', async () => {
      const serial = await taskByCode(t, job.id, 'PV-04');
      const clientAttemptId = randomUUID();
      const frame = await capture(t, w.leoField, serial.task.id, serial.slots[0]!.id, {}, { kind: 'serial_frame', clientAttemptId, expect: 201 });
      const value = `JA${Date.now()}`;
      const reg = await post(
        `/field/tasks/${serial.task.id}/serials`,
        { clientSerialId: randomUUID(), slotId: serial.slots[0]!.id, value, symbology: 'code128', decodeMethod: 'barcode', sourceClientAssetId: frame.up.clientAssetId, capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(201);
      const res = await get(`/jobs/${job.id}/serials/${reg.body.serialId}/verification`, w.reviewer).expect(200);
      expect(res.body).toMatchObject({ registerValue: value, decodedValue: value, mismatch: false, duplicateCheck: 'clear', captureMethod: 'barcode', captureMethodLabel: 'Barcode scan', ownWork: false });
      expect(res.body.originalCaptureLocal).toMatch(/\d{4} • \d{2}:\d{2} [A-Z]+/);
      await get(`/jobs/${job.id}/serials/${reg.body.serialId}/verification`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/serials/${reg.body.serialId}/verification`, w.readerOnly).expect(403);
      await get(`/jobs/${job.id}/serials/${reg.body.serialId}/verification`, w.assignedReviewer).expect(404);
      await get(`/jobs/${job.id}/serials/${randomUUID()}/verification`, w.reviewer).expect(404);
    });
  });

  describe('readiness and approval', () => {
    let ready: { id: string; jobNumber: string };

    it('reports approval gates with jobs.read and refuses other tenants and members without it', async () => {
      const res = await get(`/jobs/${job.id}/readiness`, w.readerOnly).expect(200);
      expect(res.body).toMatchObject({ jobId: job.id, jobNumber: job.jobNumber, overall: 'blocked' });
      expect(res.body.serialCounts.pv.required).toBeGreaterThan(0);
      expect(res.body.openItemCount).toBeGreaterThan(0);
      await get(`/jobs/${job.id}/readiness`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/readiness`, noPermission).expect(403);
      await get(`/jobs/${job.id}/readiness`, w.assignedReviewer).expect(404);
    });

    it('refuses approval while gates are open (409 GATES_NOT_MET) and without step-up', async () => {
      const current = await jobRow(job.id);
      const noStep = await post(`/jobs/${job.id}/reviews`, { decision: 'approve', expectedVersion: current.rowVersion }, w.admin).expect(403);
      expect(noStep.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, w.admin);
      const blocked = await post(`/jobs/${job.id}/reviews`, { decision: 'approve', expectedVersion: current.rowVersion }, w.admin);
      expect([409, 422]).toContain(blocked.status);
      if (blocked.status === 409) {
        expect(blocked.body.code).toBe('GATES_NOT_MET');
        expect(blocked.body.details.openItems.length).toBeGreaterThan(0);
      } else {
        expect(blocked.body.code).toBe('NOT_IN_REVIEW');
      }
      await post(`/jobs/${job.id}/reviews`, { decision: 'approve', expectedVersion: current.rowVersion }, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/reviews`, { decision: 'approve', expectedVersion: current.rowVersion }, w.adminB).expect(403);
    });

    it('blocks approval on an example-rule estimate or an estimate of an older revision', async () => {
      const exampleJob = await dispatchedJob(t, w);
      await makeJobReady(t, exampleJob.id, w.adminUser.userId);
      const estimateId = randomUUID();
      await t.db.systemTx(async (tx) => {
        await tx.insert(stcEstimates).values({
          id: estimateId, companyId: w.companyId, jobId: exampleJob.id, jobVersion: 1, kind: 'job', snapshotNo: 1, status: 'current',
          basis: 'example_only', inputs: {} as never, pvStcs: 10, totalStcs: 10, pvRuleLabel: 'PV • v1 (example)', calculatedBy: w.adminUser.userId,
        });
        await tx.update(jobs).set({ currentEstimateId: estimateId }).where(eq(jobs.id, exampleJob.id));
      });
      const example = (await get(`/jobs/${exampleJob.id}/readiness`, w.reviewer).expect(200)).body;
      expect(example).toMatchObject({ overall: 'blocked', estimateStatus: 'current', estimateExampleOnly: true });
      expect(example.openItems).toEqual([{ code: 'estimate', label: 'Estimate uses an example rule', count: 1 }]);
      await stepUp(t, w.admin);
      const refused = await post(`/jobs/${exampleJob.id}/reviews`, { decision: 'approve', expectedVersion: example.rowVersion }, w.admin).expect(409);
      expect(refused.body.code).toBe('GATES_NOT_MET');

      // A verified estimate recorded for revision 1 while the job is on revision 2 is out of date.
      const verifiedId = randomUUID();
      await t.db.systemTx(async (tx) => {
        await tx.execute(sql`update stc_estimates set status = 'superseded', superseded_at = now() where id = ${estimateId}`);
        await tx.insert(stcEstimates).values({
          id: verifiedId, companyId: w.companyId, jobId: exampleJob.id, jobVersion: 1, kind: 'job', snapshotNo: 2, status: 'current',
          basis: 'verified_rule', inputs: {} as never, pvStcs: 10, totalStcs: 10, pvRuleLabel: 'PV • v2', calculatedBy: w.adminUser.userId,
        });
        await tx.update(jobs).set({ currentEstimateId: verifiedId }).where(eq(jobs.id, exampleJob.id));
      });
      expect((await get(`/jobs/${exampleJob.id}/readiness`, w.reviewer).expect(200)).body).toMatchObject({ overall: 'ready', openItemCount: 0 });
      await t.db.systemTx((tx) => tx.update(jobs).set({ materialVersion: 2 }).where(eq(jobs.id, exampleJob.id)));
      const stale = (await get(`/jobs/${exampleJob.id}/readiness`, w.reviewer).expect(200)).body;
      expect(stale).toMatchObject({ overall: 'blocked', estimateStatus: 'invalidated' });
      expect(stale.openItems).toEqual([expect.objectContaining({ code: 'estimate', label: 'Estimate out of date' })]);
    });

    it('approves a ready job, locks the revision and records the approver; refuses own work', async () => {
      ready = await dispatchedJob(t, w);
      await makeJobReady(t, ready.id, w.adminUser.userId);
      const gates = await get(`/jobs/${ready.id}/readiness`, w.reviewer).expect(200);
      expect(gates.body).toMatchObject({ overall: 'ready', openItemCount: 0, jobStatus: 'in_review' });
      // The reviewer submitted field work on this job: independent review refuses their approval (BRD p4).
      const tasksOfJob = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, ready.id)));
      await t.db.systemTx(async (tx) => {
        const now = new Date();
        await tx.insert(taskAttempts).values({
          companyId: w.companyId,
          jobId: ready.id,
          jobTaskId: tasksOfJob[0]!.id,
          attemptNo: 90,
          kind: 'original',
          status: 'submitted',
          submittedBy: w.reviewer.user.userId,
          membershipId: w.reviewer.user.membershipId!,
          idempotencyKey: randomUUID(),
          receivedAt: now,
          submittedAt: now,
        });
      });
      await stepUp(t, w.reviewer);
      const own = await post(`/jobs/${ready.id}/reviews`, { decision: 'approve', expectedVersion: gates.body.rowVersion }, w.reviewer).expect(403);
      expect(own.body.code).toBe('INDEPENDENT_REVIEW_REQUIRED');
      const stale = await post(`/jobs/${ready.id}/reviews`, { decision: 'approve', expectedVersion: gates.body.rowVersion - 1 }, w.admin).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const res = await post(`/jobs/${ready.id}/reviews`, { decision: 'approve', expectedVersion: gates.body.rowVersion }, w.admin, randomUUID()).expect(200);
      expect(res.body).toMatchObject({ status: 'approved', jobNumber: ready.jobNumber, approvedRevision: 1 });
      const approved = await jobRow(ready.id);
      expect(approved).toMatchObject({ status: 'approved', approvedBy: w.adminUser.userId, approvedMaterialVersion: 1 });
      const decisions = await t.db.systemTx((tx) => tx.select().from(reviewDecisions).where(and(eq(reviewDecisions.jobId, ready.id), eq(reviewDecisions.decision, 'approve_job'))));
      expect(decisions).toHaveLength(1);
      expect(await auditActions(t, { entityId: ready.id, action: 'job.approved' })).toHaveLength(1);
      const again = await post(`/jobs/${ready.id}/reviews`, { decision: 'approve', expectedVersion: approved.rowVersion }, w.admin).expect(422);
      expect(again.body.code).toBe('JOB_LOCKED');
      const locked = await post(
        `/jobs/${ready.id}/issues`,
        { taskId: tasksOfJob[0]!.id, reasonCode: 'blurred', instructions: 'Retake the photo of the label.', assigneeUserId: w.leo.userId, dueAt: dueIn(3) },
        w.reviewer,
      ).expect(422);
      expect(locked.body.code).toBe('JOB_LOCKED');
    });
  });
});
