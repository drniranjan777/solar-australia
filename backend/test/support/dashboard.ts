/*
 * Fixtures for the dashboard and company-reports e2e suites. Jobs are inserted in system scope in the
 * state the jobs, assignment, field and review modules would leave them (lifecycle columns, history,
 * team, decisions, issues, queue items, tasks and uploads), so the aggregates can be checked exactly
 * without driving every upstream flow.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { firstRow } from '../../src/database/rows';
import {
  jobs,
  jobStateHistory,
  jobTasks,
  jobTeam,
  reviewDecisions,
  reviewIssues,
  reviewQueueItems,
  uploadSessions,
  type JobStatus,
} from '../../src/database/schema';
import type { TestUser } from './auth';
import { insertCustomer, insertSite } from './customers';
import type { TestApp } from './test-app';

let seq = 0;

export interface SeedJobOptions {
  status?: JobStatus;
  jobType?: 'PV' | 'PVB';
  installationDate?: string | null;
  createdAt?: Date;
  /** Current estimate (PV + battery STCs), or 'unavailable'. Default none. */
  estimate?: { pv: number; battery: number } | 'unavailable';
  /** Lead installer (is_primary) and other team members. */
  lead?: TestUser;
  team?: TestUser[];
  /** Field hand-off recorded. */
  submitted?: boolean;
  approvedAt?: Date;
  assignedAt?: Date;
  exportedAt?: Date;
  cancelReasonCode?: 'draft_discarded' | 'customer_cancelled';
  customer?: { firstName?: string; lastName?: string; email?: string };
  suburb?: string;
  name?: string;
}

export interface SeededJob {
  id: string;
  jobNumber: string;
  customerId: string;
}

async function publishedTemplateVersionId(t: TestApp): Promise<string> {
  const row = await t.db.systemTx(async (tx) =>
    firstRow<{ id: string }>(await tx.execute(sql`select id from template_versions where status = 'published' order by published_at desc limit 1`)),
  );
  if (!row) throw new Error('No published checklist template version in the reference seed');
  return row.id;
}

/** A job of `companyId` in the given status with the columns that status needs. */
export async function seedJob(t: TestApp, companyId: string, actorUserId: string, o: SeedJobOptions = {}): Promise<SeededJob> {
  const status = o.status ?? 'in_progress';
  const jobType = o.jobType ?? 'PV';
  const n = 7100 + ++seq;
  const id = randomUUID();
  const customer = await insertCustomer(t, companyId, { firstName: o.customer?.firstName ?? 'Test', lastName: o.customer?.lastName ?? `Customer ${n}`, email: o.customer?.email ?? null });
  const site = await insertSite(t, companyId, customer.id, { streetNumber: String(n), suburb: o.suburb ?? 'Brighton' });
  const live = status !== 'draft' && status !== 'cancelled';
  const templateVersionId = live ? await publishedTemplateVersionId(t) : null;
  const created = o.createdAt ?? new Date('2026-11-10T01:00:00Z');
  const assignedAt = live ? (o.assignedAt ?? new Date(created.getTime() + 3_600_000)) : null;
  const approved = status === 'approved' || status === 'exported' ? (o.approvedAt ?? new Date(created.getTime() + 86_400_000)) : (o.approvedAt ?? null);
  const exportedAt = status === 'exported' ? (o.exportedAt ?? new Date(created.getTime() + 2 * 86_400_000)) : null;
  const estimate =
    o.estimate === 'unavailable'
      ? { estimateStatus: 'unavailable' as const, estimateUpdatedAt: created }
      : o.estimate
        ? {
            estimateStatus: 'current' as const,
            estimatedStcs: o.estimate.pv + o.estimate.battery,
            estimatedPvStcs: o.estimate.pv,
            estimatedBatteryStcs: o.estimate.battery,
            estimateUpdatedAt: created,
          }
        : {};
  await t.db.systemTx(async (tx) => {
    await tx.insert(jobs).values({
      id,
      companyId,
      jobNumber: `SL-${n}`,
      jobSequenceNo: n,
      jobType,
      name: o.name ?? `Seeded job ${n}`,
      status,
      customerId: customer.id,
      siteId: site.id,
      clientType: 'individual',
      gridConnection: jobType === 'PV' ? 'grid_connected' : 'grid_with_storage',
      nmi: '6305123456',
      installationDate: o.installationDate === undefined ? '2026-11-15' : o.installationDate,
      dcKw: '6.6',
      batteryUsableKwh: jobType === 'PVB' ? '13.5' : null,
      templateVersionId,
      assignedAt,
      assignedBy: live ? actorUserId : null,
      fieldSubmittedAt: o.submitted || status === 'field_submitted' ? new Date(created.getTime() + 7_200_000) : null,
      fieldSubmittedBy: o.submitted || status === 'field_submitted' ? actorUserId : null,
      approvedAt: approved,
      approvedBy: approved ? actorUserId : null,
      approvedMaterialVersion: approved ? 1 : null,
      exportedAt,
      exportedBy: exportedAt ? actorUserId : null,
      onHoldAt: status === 'on_hold' ? created : null,
      holdReason: status === 'on_hold' ? 'Compliance hold' : null,
      statusBeforeHold: status === 'on_hold' ? 'in_review' : null,
      cancelledAt: status === 'cancelled' ? created : null,
      cancelledBy: status === 'cancelled' ? actorUserId : null,
      cancelReasonCode: status === 'cancelled' ? (o.cancelReasonCode ?? 'draft_discarded') : null,
      createdAt: created,
      updatedAt: created,
      createdBy: actorUserId,
      ...estimate,
    });
    const members = [...(o.lead ? [{ user: o.lead, lead: true }] : []), ...(o.team ?? []).map((user) => ({ user, lead: false }))];
    if (members.length) {
      await tx.insert(jobTeam).values(
        members.map((m) => ({ companyId, jobId: id, membershipId: m.user.membershipId!, userId: m.user.userId, jobRole: 'installer' as const, isPrimary: m.lead, status: 'planned' as const })),
      );
    }
    if (assignedAt) await tx.insert(jobStateHistory).values({ companyId, jobId: id, fromStatus: 'draft', toStatus: 'assigned', materialVersion: 1, actorUserId, createdAt: assignedAt });
    if (exportedAt) await tx.insert(jobStateHistory).values({ companyId, jobId: id, fromStatus: 'approved', toStatus: 'exported', materialVersion: 1, actorUserId, createdAt: exportedAt });
  });
  return { id, jobNumber: `SL-${n}`, customerId: customer.id };
}

/** A return decision on the job (a correction or a returned document), as the review modules record it. */
export async function seedReturn(t: TestApp, companyId: string, jobId: string, reviewerId: string, reasonCode: string): Promise<void> {
  await t.db.systemTx((tx) =>
    tx.insert(reviewDecisions).values({ companyId, jobId, targetType: 'job', decision: 'return', reasonCode: reasonCode as never, reviewerId, jobVersion: 1 }),
  );
}

/** An open blocker raised by reconciliation (C01 "Missing", "Action needed"). */
export async function seedBlocker(t: TestApp, companyId: string, jobId: string, kind: 'missing_unit' | 'duplicate_serial' = 'missing_unit', reasonCode = 'missing_serial'): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx((tx) =>
    tx.insert(reviewIssues).values({
      id,
      reference: `AUD-${9000 + ++seq}`,
      companyId,
      jobId,
      kind,
      severity: 'blocker',
      reasonCode: reasonCode as never,
      raisedVia: 'system',
      jobVersion: 1,
      status: 'open',
      sentAt: new Date('2026-11-16T00:00:00Z'),
    }),
  );
  return id;
}

/** An open review queue item (location flag, document review or expired signature link). */
export async function seedQueueItem(
  t: TestApp,
  companyId: string,
  jobId: string,
  itemType: 'location_flag' | 'signature_expired' | 'document_review',
  waitingSince: Date,
): Promise<void> {
  const sourceType = itemType === 'location_flag' ? 'asset' : itemType === 'document_review' ? 'document' : 'signature_request';
  await t.db.systemTx((tx) =>
    tx.insert(reviewQueueItems).values({ companyId, jobId, itemType, sourceType, sourceId: randomUUID(), blocking: itemType === 'location_flag', waitingSince, status: 'open' }),
  );
}

/** A task instance of the job's pinned checklist with a due time (overdue when in the past). */
export async function seedTask(t: TestApp, companyId: string, jobId: string, opts: { dueAt: Date; evidenceType?: string; status?: 'not_started' | 'accepted'; required?: number; accepted?: number }): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx(async (tx) => {
    const def = firstRow<{ id: string; template_version_id: string; code: string; label: string; stage: string; evidence_type: string; display_order: number }>(
      await tx.execute(sql`
        select td.id, td.template_version_id, td.code, td.label, td.stage, td.evidence_type, td.display_order
        from task_definitions td join jobs j on j.template_version_id = td.template_version_id
        where j.id = ${jobId} and (${opts.evidenceType ?? null}::text is null or td.evidence_type = ${opts.evidenceType ?? null})
          and not exists (select 1 from job_tasks x where x.job_id = j.id and x.task_definition_id = td.id)
        order by td.display_order limit 1`),
    );
    if (!def) throw new Error(`No task definition${opts.evidenceType ? ` of type ${opts.evidenceType}` : ''} left for job ${jobId}`);
    // The checklist guard only lets assignment add tasks; mark this transaction as an authorised change.
    await tx.execute(sql`select set_config('app.checklist_change', ${jobId}, true)`);
    const status = opts.status ?? 'not_started';
    await tx.insert(jobTasks).values({
      id,
      companyId,
      jobId,
      taskDefinitionId: def.id,
      templateVersionId: def.template_version_id,
      code: def.code,
      label: def.label,
      stage: def.stage as never,
      displayOrder: def.display_order,
      evidenceType: def.evidence_type as never,
      requiredQuantity: opts.required ?? 1,
      acceptedQuantity: opts.accepted ?? 0,
      dueAt: opts.dueAt,
      status,
      acceptedAt: status === 'accepted' ? new Date() : null,
    });
  });
  return id;
}

/** An evidence upload of the job with the attempts the device reported. */
export async function seedUpload(t: TestApp, companyId: string, jobId: string, userId: string, clientAttemptCount: number): Promise<void> {
  await t.db.systemTx((tx) =>
    tx.insert(uploadSessions).values({
      companyId,
      userId,
      idempotencyKey: randomUUID(),
      purpose: 'evidence',
      jobId,
      contentType: 'image/jpeg',
      expectedBytes: 1024,
      expectedSha256: 'a'.repeat(64),
      partSize: 1024,
      status: 'completed',
      completedAt: new Date(),
      clientAttemptCount,
      expiresAt: new Date(Date.now() + 86_400_000),
    }),
  );
}
