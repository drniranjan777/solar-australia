/*
 * Fixtures for the review suite: photo captures submitted by the field, and a job whose approval gates
 * pass (used for the approval path; the gates themselves are covered by readiness tests).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { jobs, jobTasks } from '../../src/database/schema';
import { rowsOf } from '../../src/database/rows';
import { authHeader, type SignedIn } from './auth';
import { capture, taskByCode } from './evidence';
import { API, type TestApp } from './test-app';

/** Required photo tasks of a job assigned to a membership, with their slots. */
export async function photoTasks(t: TestApp, jobId: string, membershipId: string): Promise<Array<{ taskId: string; code: string; slots: Array<{ id: string; slotNo: number }> }>> {
  const tasks = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, jobId)));
  const out = [];
  for (const task of tasks
    .filter((x) => x.evidenceType === 'photo' && x.assigneeMembershipId === membershipId && x.applicability === 'required' && !x.stageClosedAt && x.requiredQuantity >= 1)
    .sort((a, b) => a.code.localeCompare(b.code))) {
    const { slots } = await taskByCode(t, jobId, task.code);
    out.push({ taskId: task.id, code: task.code, slots: slots.filter((s) => s.jobTaskId === task.id).map((s) => ({ id: s.id, slotNo: s.slotNo })) });
  }
  return out;
}

/** Captures one photo per slot under one attempt and submits it; returns the attempt and assets. */
export async function submitPhotos(t: TestApp, field: SignedIn, taskId: string, slotIds: string[], opts: { clientAttemptId?: string } = {}) {
  const clientAttemptId = opts.clientAttemptId ?? randomUUID();
  const assetIds: string[] = [];
  for (const slotId of slotIds) {
    const c = await capture(t, field, taskId, slotId, {}, { clientAttemptId, expect: 201 });
    assetIds.push(c.res.body.assetId as string);
  }
  const opened = await t.http.post(`${API}/field/tasks/${taskId}/attempts`).set(authHeader(field)).send({ clientAttemptId });
  if (opened.status !== 200) throw new Error(`open attempt failed ${opened.status} ${JSON.stringify(opened.body)}`);
  const attemptId = opened.body.attemptId as string;
  const submitted = await t.http.post(`${API}/field/tasks/${taskId}/attempts/${attemptId}/submit`).set(authHeader(field)).send({});
  if (submitted.status !== 200) throw new Error(`submit failed ${submitted.status} ${JSON.stringify(submitted.body)}`);
  return { attemptId, assetIds, clientAttemptId };
}

/**
 * Puts a dispatched job in review with every approval gate passing: field tasks accepted, signature,
 * serial and document tasks not required, product checks passed and a current estimate. Direct writes
 * stand in for the field, signature, document and estimate flows that other suites cover.
 */
export async function makeJobReady(t: TestApp, jobId: string, acceptedBy: string): Promise<void> {
  await t.db.systemTx(async (tx) => {
    const now = new Date();
    // The checklist guard allows requirement changes inside an authorised checklist change only.
    await tx.execute(sql`select set_config('app.checklist_change', ${jobId}, true)`);
    await tx.execute(sql`update job_tasks set applicability = 'not_required', status = 'not_required', not_required_reason = 'Covered by another suite'
      where job_id = ${jobId} and (evidence_type in ('serial_scan', 'signature', 'document', 'review') or code like 'EXP-%' or code like 'DOC-%')`);
    await tx.execute(sql`update job_tasks set status = 'accepted', accepted_at = ${now}, accepted_by = ${acceptedBy}
      where job_id = ${jobId} and applicability = 'required' and status <> 'accepted'`);
    await tx.update(jobs).set({ productVerified: true, coesRequired: false, estimateStatus: 'current', estimatedStcs: 10, estimateUpdatedAt: now }).where(eq(jobs.id, jobId));
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    const path: Record<string, string[]> = { assigned: ['in_progress', 'field_submitted', 'in_review'], in_progress: ['field_submitted', 'in_review'], field_submitted: ['in_review'] };
    for (const next of path[job!.status] ?? []) {
      await tx
        .update(jobs)
        .set({ status: next as never, fieldSubmittedAt: now, fieldSubmittedBy: acceptedBy, ...(next === 'in_review' ? { reviewStartedAt: now, reviewStartedBy: acceptedBy } : {}), rowVersion: sql`${jobs.rowVersion} + 1` })
        .where(and(eq(jobs.id, jobId)));
    }
  });
}

/** Membership ids of a job's tasks by evidence type (diagnostics in failures). */
export async function taskSummary(t: TestApp, jobId: string): Promise<string> {
  const rows = await t.db.systemTx(async (tx) =>
    rowsOf<{ code: string; evidence_type: string; status: string; applicability: string }>(await tx.execute(sql`select code, evidence_type, status, applicability from job_tasks where job_id = ${jobId} order by code`)),
  );
  return rows.map((r) => `${r.code}:${r.evidence_type}:${r.status}:${r.applicability}`).join(', ');
}
