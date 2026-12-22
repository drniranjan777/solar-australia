/*
 * Fixtures for the schedule suite: a job dispatched through the real assignment flow (draft → plan →
 * assign), so its visit and tasks appear on the crew schedule exactly as in production.
 */
import { randomUUID } from 'node:crypto';
import { completePvDraft, type DraftRefs } from './assignments';
import { authHeader, type SignedIn } from './auth';
import { API, type TestApp } from './test-app';

export async function dispatchJob(
  t: TestApp,
  admin: SignedIn,
  refs: DraftRefs,
  options: {
    installationDate: string;
    team: Array<{ memberId: string; jobRole: string; isPrimary: boolean }>;
    groups?: Array<{ code: string; assigneeMemberId: string | null; dueAt: string | null }>;
  },
): Promise<{ id: string; jobNumber: string }> {
  const d = await completePvDraft(t, admin, refs, { installationDate: options.installationDate });
  const saved = await t.http
    .put(`${API}/jobs/${d.id}/assignment-plan`)
    .set(authHeader(admin))
    .send({ expectedVersion: d.version, team: options.team, groups: options.groups ?? [], scheduledStartAt: null, scheduledEndAt: null })
    .expect(200);
  await t.http
    .post(`${API}/jobs/${d.id}/assignments`)
    .set(authHeader(admin))
    .set('Idempotency-Key', randomUUID())
    .send({ expectedVersion: saved.body.plan.version, acknowledgedDuplicateJobIds: [] })
    .expect(201);
  return { id: d.id, jobNumber: d.jobNumber };
}
