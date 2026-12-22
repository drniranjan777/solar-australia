/*
 * Fixtures for the jobs e2e suites: catalogue products published through the platform API, company
 * partners and retailers, an active plan subscription and helpers to move a job through statuses the
 * later modules own (assignment, field work, review).
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { companyPartners, jobs } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { productBody, uniq } from './catalogue';
import { API, type TestApp } from './test-app';

export async function publishProduct(t: TestApp, owner: SignedIn, category: 'panel' | 'inverter' | 'battery', overrides: Record<string, unknown> = {}): Promise<string> {
  const specific =
    category === 'panel'
      ? { panelW: 440 }
      : category === 'inverter'
        ? { panelW: undefined, nominalAcKw: 5, mpptCount: 2, serialPattern: '^INV[0-9]{6}$' }
        : { panelW: undefined, nominalKwh: 10.2, usableKwh: 9.6, moduleCount: 1, serialUnit: 'module', serialPattern: '^BAT[0-9]{6}$' };
  const res = await t.http
    .post(`${API}/platform/catalogue/products`)
    .set(authHeader(owner))
    .send(
      productBody({
        category,
        ...specific,
        model: uniq(category === 'panel' ? 'PN-' : category === 'inverter' ? 'IN-' : 'BT-'),
        listingId: uniq('LST-'),
        source: 'demo_only',
        approvedOn: '2025-01-01',
        expiresOn: '2031-01-01',
        publication: 'active',
        ...overrides,
      }),
    );
  if (res.status !== 201) throw new Error(`publishProduct failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export async function insertPartners(t: TestApp, companyId: string): Promise<{ partnerId: string; retailerId: string }> {
  const partnerId = randomUUID();
  const retailerId = randomUUID();
  await t.db.systemTx((tx) =>
    tx.insert(companyPartners).values([
      { id: partnerId, companyId, kind: 'partner', name: 'Harbour Energy Partners' },
      { id: retailerId, companyId, kind: 'retailer', name: 'Southern Solar Retail' },
    ]),
  );
  return { partnerId, retailerId };
}

/** Moves a job through statuses with the columns each status needs (as the assignment and review modules would). */
export async function forceStatus(t: TestApp, jobId: string, path: Array<'assigned' | 'in_progress' | 'field_submitted' | 'in_review' | 'approved'>, userId: string): Promise<void> {
  await t.db.systemTx(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    for (const status of path) {
      const now = new Date();
      const extra: Partial<typeof jobs.$inferInsert> =
        status === 'assigned'
          ? {
              templateVersionId: sql`(select tv.id from template_versions tv where tv.status = 'published' order by tv.published_at desc limit 1)` as unknown as string,
              assignedAt: now,
              assignedBy: userId,
            }
          : status === 'field_submitted'
            ? { fieldSubmittedAt: now, fieldSubmittedBy: userId }
            : status === 'approved'
              ? { approvedAt: now, approvedBy: userId, approvedMaterialVersion: job!.materialVersion }
              : {};
      await tx.update(jobs).set({ ...extra, status }).where(eq(jobs.id, jobId));
    }
  });
}
