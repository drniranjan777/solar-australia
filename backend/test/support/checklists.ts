/**
 * Checklist test helpers: reference templates, version lookups and an approved release-readiness item
 * (RR register) for PV + battery publication (BRD p8-29).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { releaseReadinessDecisions, releaseReadinessItems, taskTemplates, templateVersions } from '../../src/database/schema';
import type { TestApp } from './test-app';

export interface ReferenceTemplate {
  templateId: string;
  publishedVersionId: string;
  name: string;
}

export async function referenceTemplate(t: TestApp, code: 'pv-installation' | 'solar-and-storage'): Promise<ReferenceTemplate> {
  const [row] = await t.db.systemTx((tx) => tx.select().from(taskTemplates).where(eq(taskTemplates.code, code)).limit(1));
  if (!row?.currentPublishedVersionId) throw new Error(`Reference template ${code} is not seeded`);
  return { templateId: row.id, publishedVersionId: row.currentPublishedVersionId, name: row.name };
}

export async function versionStatus(t: TestApp, versionId: string): Promise<string | undefined> {
  const [row] = await t.db.systemTx((tx) => tx.select({ status: templateVersions.status }).from(templateVersions).where(eq(templateVersions.id, versionId)).limit(1));
  return row?.status;
}

/**
 * Inserts an approved readiness item (requested by one person, decided by another, as the register's
 * triggers require) linked to a checklist template or version.
 */
export async function approveReadiness(
  t: TestApp,
  input: { kind: string; subjectType: 'task_template' | 'template_version'; subjectId: string; requestedBy: string; decidedBy: string; gate?: string | null },
): Promise<string> {
  const id = randomUUID();
  const reference = `RR-${9_000_000 + Math.floor(Math.random() * 999_999)}`;
  await t.db.systemTx(async (tx) => {
    const now = new Date();
    await tx.insert(releaseReadinessItems).values({
      id,
      reference,
      kind: input.kind,
      title: 'Battery evidence requirements',
      gate: input.gate ?? null,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      requiredApproverRole: 'business_owner',
      status: 'pending_approval',
      submissionNo: 1,
      createdBy: input.requestedBy,
      requestedBy: input.requestedBy,
      requestedAt: now,
    } as typeof releaseReadinessItems.$inferInsert);
    const decisionId = randomUUID();
    await tx.insert(releaseReadinessDecisions).values({
      id: decisionId,
      itemId: id,
      submissionNo: 1,
      decision: 'approved',
      requestedBy: input.requestedBy,
      decidedBy: input.decidedBy,
      approverName: 'Test Business Owner',
      approverRole: 'business_owner',
      evidenceReference: 'Signed memo 2026-12',
    } as typeof releaseReadinessDecisions.$inferInsert);
    await tx
      .update(releaseReadinessItems)
      .set({ status: 'approved', approvalDecisionId: decisionId, approvedAt: now })
      .where(and(eq(releaseReadinessItems.id, id), sql`true`));
  });
  return reference;
}
