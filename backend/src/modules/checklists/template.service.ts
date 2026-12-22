import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, lte, or } from 'drizzle-orm';
import { BusinessRuleError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { taskAssignmentGroups, taskDefinitions, taskDependencies, taskTemplates, templateVersions } from '../../database/schema';
import type { JobType } from '../../database/schema/_common';
import { applicability, requiredQuantity, type JobQuantities } from './checklist-rules';
import { toRuleDefinition, type DefinitionRow, type DependencyRow, type GroupRow } from './checklist-support';

/** One requirement of the pinned checklist, evaluated for a job. */
export interface MaterialisedDefinition {
  definition: DefinitionRow;
  /** False when the job type or a condition makes the task "Not required" (BRD p6). */
  applicable: boolean;
  /** Reason shown with "Not required"; null when applicable. */
  notRequiredReason: string | null;
  /** Required count for the job counts given; null when no counts were passed. 0 = nothing to capture. */
  quantity: number | null;
}

export interface MaterialisedChecklist {
  template: { id: string; code: string; name: string; jobType: JobType };
  /** The version pinned to the job (T01: existing jobs keep it when later versions are published). */
  version: { id: string; versionNo: number; effectiveFrom: Date | null };
  definitions: MaterialisedDefinition[];
  dependencies: DependencyRow[];
  assignmentGroups: GroupRow[];
}

export interface MaterialiseOptions {
  /** Instant whose effective version is used (default now). */
  at?: Date;
  /** Job counts for quantity rules (panels, inverters, battery modules, installers …). */
  counts?: JobQuantities;
  /** Run on this transaction (default: the ambient one, else a new scoped transaction). */
  tx?: Tx;
}

/**
 * Exported to the assignments module (docs/MODULES.md "Cross-module services"): resolves the checklist
 * version in effect for a job type and returns its global requirements, evaluated against the job's
 * conditions. Companies select assignees and due times only; they cannot add, remove, rename, waive or
 * reorder these requirements (BRD p6 "Instantiation").
 *
 * The effective version is the one with the latest effective instant at or before `at` among versions
 * that were published (including a scheduled one whose instant passed before the publication job ran), so
 * every company gets the same version at the same moment (T01) and earlier instants resolve to the
 * version then in force. Works
 * in tenant scope (RLS exposes scheduled and published checklist content to every tenant).
 */
@Injectable()
export class TemplateService {
  constructor(private readonly db: DbService) {}

  async materialise(jobType: JobType, conditions: Readonly<Record<string, boolean>> = {}, options: MaterialiseOptions = {}): Promise<MaterialisedChecklist> {
    const run = (tx: Tx) => this.load(tx, jobType, conditions, options);
    if (options.tx) return run(options.tx);
    const ambient = this.db.currentTx();
    return ambient ? run(ambient) : this.db.tx(run);
  }

  /** The version id a new assignment of this job type would pin, or null when none is effective. */
  async effectiveVersionId(jobType: JobType, at = new Date(), tx?: Tx): Promise<string | null> {
    const run = async (t: Tx) => (await this.effective(t, jobType, at))?.version.id ?? null;
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  private async effective(tx: Tx, jobType: JobType, at: Date) {
    const [row] = await tx
      .select({ template: taskTemplates, version: templateVersions })
      .from(templateVersions)
      .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
      .where(
        and(
          eq(taskTemplates.jobType, jobType),
          eq(taskTemplates.status, 'active'),
          or(
            inArray(templateVersions.status, ['published', 'scheduled', 'superseded']),
            and(eq(templateVersions.status, 'archived'), isNotNull(templateVersions.publishedAt)),
          ),
          lte(templateVersions.effectiveFrom, at),
        ),
      )
      .orderBy(desc(templateVersions.effectiveFrom), desc(templateVersions.versionNo))
      .limit(1);
    return row ?? null;
  }

  private async load(tx: Tx, jobType: JobType, conditions: Readonly<Record<string, boolean>>, options: MaterialiseOptions): Promise<MaterialisedChecklist> {
    const found = await this.effective(tx, jobType, options.at ?? new Date());
    if (!found) {
      throw new BusinessRuleError('NO_PUBLISHED_CHECKLIST', `No published checklist is in effect for ${jobType === 'PVB' ? 'PV + battery' : 'PV'} jobs. Ask the platform team to publish one.`);
    }
    const { template, version } = found;
    const definitions = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, version.id)).orderBy(asc(taskDefinitions.displayOrder));
    const dependencies = await tx.select().from(taskDependencies).where(eq(taskDependencies.templateVersionId, version.id));
    const assignmentGroups = await tx.select().from(taskAssignmentGroups).where(eq(taskAssignmentGroups.templateVersionId, version.id)).orderBy(asc(taskAssignmentGroups.displayOrder));
    return {
      template: { id: template.id, code: template.code, name: template.name, jobType: template.jobType },
      version: { id: version.id, versionNo: version.versionNo, effectiveFrom: version.effectiveFrom },
      definitions: definitions.map((definition) => {
        const rule = toRuleDefinition(definition);
        const result = applicability(rule, jobType, conditions);
        return {
          definition,
          applicable: result.applicable,
          notRequiredReason: result.reason,
          quantity: options.counts ? (result.applicable ? requiredQuantity(rule, options.counts) : 0) : null,
        };
      }),
      dependencies,
      assignmentGroups,
    };
  }
}
