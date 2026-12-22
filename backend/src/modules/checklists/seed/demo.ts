/**
 * Demo checklist data: a draft v2 of the "Solar and storage" checklist started by Ava Cooper from the
 * published v1, so S11 shows a draft next to the published version and S13 / UI-08-A can be walked
 * through (Morgan Ellis, compliance, approves; the author cannot). The draft content is an unchanged
 * copy of the reference Task_matrix checklist. Idempotent: skipped when the template already has an
 * open draft or more than one version.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { taskTemplates, templateVersions } from '../../../database/schema';
import type { DemoSeeder } from '../../../database/seed/demo';
import { copyVersionContent, loadBundle, revalidateDraft } from '../checklist-support';

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'checklists.draft_version',
    order: 1070,
    run: async (ctx) => {
      const [template] = await ctx.tx.select().from(taskTemplates).where(eq(taskTemplates.code, 'solar-and-storage')).limit(1);
      if (!template?.currentPublishedVersionId) {
        ctx.log('  checklists: no published "Solar and storage" template, skipped');
        return;
      }
      const versions = await ctx.tx.select({ id: templateVersions.id }).from(templateVersions).where(eq(templateVersions.templateId, template.id));
      const [open] = await ctx.tx
        .select({ id: templateVersions.id })
        .from(templateVersions)
        .where(and(eq(templateVersions.templateId, template.id), inArray(templateVersions.status, ['draft', 'in_review'])))
        .limit(1);
      if (open || versions.length > 1) {
        ctx.log('  checklists: draft already present');
        return;
      }
      const base = await loadBundle(ctx.tx, template.currentPublishedVersionId);
      const versionId = randomUUID();
      await ctx.tx.insert(templateVersions).values({
        id: versionId,
        templateId: template.id,
        versionNo: base.version.versionNo + 1,
        status: 'draft',
        basedOnVersionId: base.version.id,
        changeNote: 'Review battery evidence wording before the next release.',
        authorId: await ctx.userId('ava@example.test'),
        previewDefaults: base.version.previewDefaults,
      });
      await copyVersionContent(ctx.tx, base, versionId);
      await revalidateDraft(ctx.tx, versionId);
      ctx.log(`  checklists: Solar and storage draft v${base.version.versionNo + 1} (${base.definitions.length} tasks)`);
    },
  },
];
