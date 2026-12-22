/*
 * Fixtures for the field app job API suite: the evidence world plus a field member who reads jobs but
 * holds no capture, request or contact permission (added to the team directly), a field user of company
 * B, check-in bodies and a shortcut that marks the remaining field requirements accepted so the hand-off
 * can be exercised without capturing every photo and serial.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { rowsOf } from '../../src/database/rows';
import { jobTasks, jobTeam } from '../../src/database/schema';
import { createCompanyWithAdmin, createFieldUser, signIn, type SignedIn, type TestUser } from './auth';
import { evidenceWorld, NEAR_FIX, type EvidenceWorld } from './evidence';
import type { TestApp } from './test-app';

export interface FieldWorld extends EvidenceWorld {
  /** Field member with jobs.read (assigned) only. */
  tess: TestUser;
  tessField: SignedIn;
  /** Field user of company B. */
  bField: SignedIn;
}

export async function fieldWorld(t: TestApp): Promise<FieldWorld> {
  const w = await evidenceWorld(t);
  const tess = await createFieldUser(t, w.companyId, { firstName: 'Tess', lastName: 'Reader', roles: [{ permissions: [['jobs.read', 'assigned']] }] });
  const b = await createCompanyWithAdmin(t);
  const bUser = await createFieldUser(t, b.company.id, { firstName: 'Ben', lastName: 'Other' });
  return { ...w, tess, tessField: await signIn(t, tess, 'field'), bField: await signIn(t, bUser, 'field') };
}

/** Puts a member on the job team as an active (notified) installer. */
export async function addToTeam(t: TestApp, companyId: string, jobId: string, user: TestUser): Promise<void> {
  await t.db.systemTx((tx) =>
    tx.insert(jobTeam).values({
      companyId,
      jobId,
      membershipId: user.membershipId!,
      userId: user.userId,
      jobRole: 'installer',
      isPrimary: false,
      status: 'active',
      credentialStatus: 'not_required',
      credentialCheckedAt: new Date(),
      credentialCheck: { status: 'not_required', evaluatedFor: { installationDate: null, jobType: 'PV', siteState: 'VIC' }, issues: [] },
      notifiedAt: new Date(),
    }),
  );
}

/** A check-in body as the app sends it (online, near the pin). */
export function checkInBody(jobVersion: number, overrides: Record<string, unknown> = {}) {
  return {
    clientCheckInId: randomUUID(),
    fix: NEAR_FIX,
    locationPermission: 'granted',
    deviceTime: new Date().toISOString().replace('Z', '+00:00'),
    jobVersion,
    connectivity: 'online',
    ...overrides,
  };
}

/** A hand-off body (device summary as computed offline). */
export function submissionBody(overrides: Record<string, unknown> = {}) {
  return {
    clientSubmissionId: randomUUID(),
    deviceTime: new Date().toISOString().replace('Z', '+00:00'),
    deviceSummary: { rows: [{ key: 'installation_stages', label: 'Installation stages', captured: 3, required: 3, synced: 3, held: 0 }], queueCount: 0 },
    ...overrides,
  };
}

/**
 * Marks every required field-capture requirement except the arrival check-in as accepted, standing in
 * for the evidence captures and office decisions the evidence suite covers.
 */
export async function acceptFieldCaptures(t: TestApp, jobId: string): Promise<void> {
  await t.db.systemTx(async (tx) => {
    const rows = await tx
      .select({ id: jobTasks.id, required: jobTasks.requiredQuantity })
      .from(jobTasks)
      .where(
        and(
          eq(jobTasks.jobId, jobId),
          eq(jobTasks.applicability, 'required'),
          inArray(jobTasks.evidenceType, ['photo', 'selfie', 'serial_scan', 'label_photo']),
          sql`${jobTasks.status} <> 'accepted'`,
        ),
      );
    const now = new Date();
    for (const r of rows) {
      await tx
        .update(jobTasks)
        .set({ status: 'accepted', acceptedAt: now, submittedAt: now, acceptedQuantity: r.required, submittedQuantity: r.required })
        .where(eq(jobTasks.id, r.id));
    }
  });
}

export async function jobVersion(t: TestApp, jobId: string): Promise<number> {
  const r = await t.db.systemTx(async (tx) => rowsOf<{ material_version: number }>(await tx.execute(sql`select material_version from jobs where id = ${jobId}`)));
  return Number(r[0]!.material_version);
}
