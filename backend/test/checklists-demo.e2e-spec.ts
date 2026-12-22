/**
 * Checklist demo seeder (src/modules/checklists/seed/demo.ts): starts a valid "Solar and storage" draft
 * copied from the published reference version, authored by the demo owner, and is idempotent.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { taskDefinitions, templateVersions } from '../src/database/schema';
import type { DemoSeedContext } from '../src/database/seed/demo';
import { AuthModule } from '../src/modules/auth/auth.module';
import { loadBundle, validateBundle } from '../src/modules/checklists/checklist-support';
import { ChecklistsModule } from '../src/modules/checklists/checklists.module';
import { demoSeeders } from '../src/modules/checklists/seed/demo';
import { createPlatformAdmin } from './support/auth';
import { referenceTemplate } from './support/checklists';
import { createTestApp, type TestApp } from './support/test-app';

describe('checklists demo seed', () => {
  let t: TestApp;
  let authorId: string;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, ChecklistsModule] });
    authorId = (await createPlatformAdmin(t, { role: 'platform_owner' })).userId;
  });

  afterAll(async () => {
    await t?.close();
  });

  const run = () =>
    t.db.systemTx((tx) =>
      demoSeeders[0].run({ tx, userId: async () => authorId, log: () => undefined } as unknown as DemoSeedContext),
    );

  it('creates one valid draft copied from the published version, and only once', async () => {
    const pvb = await referenceTemplate(t, 'solar-and-storage');
    await run();
    await run();
    const drafts = await t.db.systemTx((tx) =>
      tx.select().from(templateVersions).where(and(eq(templateVersions.templateId, pvb.templateId), inArray(templateVersions.status, ['draft']))),
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ versionNo: 2, authorId, basedOnVersionId: pvb.publishedVersionId, validationStatus: 'passed' });
    const counts = await t.db.systemTx(async (tx) => ({
      draft: (await tx.select({ id: taskDefinitions.id }).from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, drafts[0].id))).length,
      published: (await tx.select({ id: taskDefinitions.id }).from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, pvb.publishedVersionId))).length,
    }));
    expect(counts.draft).toBe(counts.published);
    const bundle = await t.db.systemTx((tx) => loadBundle(tx, drafts[0].id));
    expect(validateBundle(bundle)).toEqual([]);
  });
});
