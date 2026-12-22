import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { AuditService } from '../../../core/audit/audit.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { jobTypes, platformSettings, type SettingCategory, SETTING_CATEGORIES } from '../../../database/schema';
import { PLATFORM_SETTING_INDEX, PLATFORM_SETTINGS, type PlatformSettingDef } from '../../../database/seed/reference/platform-settings';
import { ReadinessService } from '../readiness/readiness.service';
import { personRef, userNames } from '../shared/platform-support';
import type { JobTypeQueryDto, SettingChangeDto, UpdateJobTypeDto, UpdateSettingsDto } from './dto/settings.dto';
import type { JobTypeItem, JobTypeList, PlatformSettingItem, PlatformSettingsResponse } from './dto/settings.response';
import { AUSTRALIAN_TIME_ZONES, SETTING_CATEGORY_LABELS, SETTING_VALUE_LABELS, settingLabel } from './settings-labels';
import { crossSettingProblems, TAXED_POLICIES, validateSettingValue } from './settings-validation';

export const SETTINGS_MANAGE = 'platform.settings.manage';

type SettingRow = typeof platformSettings.$inferSelect;
type JobTypeRow = typeof jobTypes.$inferSelect;

/**
 * Typed platform settings registry (S21 Platform settings, UI-13; BRD p18-30 invoice issuer, p18-31 tax
 * policy, p18-32 quote validity, M01 minimum app and OS versions) and the job types list. Every change
 * is audited per key with before and after values; locked settings are refused (422 SETTING_LOCKED) and
 * settings marked requiresStepUp need a recent MFA check (403 STEP_UP_REQUIRED).
 */
@Injectable()
export class PlatformSettingsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
    private readonly readiness: ReadinessService,
  ) {}

  list(category: string | undefined, actor: Actor = RequestContext.requireActor()): Promise<PlatformSettingsResponse> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(platformSettings);
      const byKey = new Map(rows.map((r) => [r.key, r]));
      const names = await userNames(
        tx,
        rows.map((r) => r.updatedBy),
      );
      const defs = PLATFORM_SETTINGS as readonly PlatformSettingDef[];
      const items = defs.filter((d) => !category || d.category === category).map((d) => this.itemOf(d, byKey.get(d.key), names));
      const counts = new Map<string, number>();
      for (const d of defs) counts.set(d.category, (counts.get(d.category) ?? 0) + 1);
      return {
        items,
        categories: SETTING_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({ value: c, label: SETTING_CATEGORY_LABELS[c], count: counts.get(c) ?? 0 })),
        timeZones: [...AUSTRALIAN_TIME_ZONES],
        canManage: can(actor, SETTINGS_MANAGE),
      };
    });
  }

  get(key: string): Promise<PlatformSettingItem> {
    const def = PLATFORM_SETTING_INDEX.get(key);
    if (!def) throw new NotFoundError('Setting');
    return this.db.tx(async (tx) => {
      const [row] = await tx.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
      const names = await userNames(tx, [row?.updatedBy]);
      return this.itemOf(def, row, names);
    });
  }

  /**
   * Saves a batch of settings atomically. Each change carries the rowVersion it was loaded with; values
   * are validated against the registry and cross-setting rules (tax policy needs a rate and date).
   */
  async update(dto: UpdateSettingsDto, actor: Actor = RequestContext.requireActor()): Promise<PlatformSettingsResponse> {
    const seen = new Set<string>();
    const fieldErrors: Record<string, string[]> = {};
    const normalised = new Map<string, { def: PlatformSettingDef; change: SettingChangeDto; value: unknown }>();
    for (const change of dto.changes) {
      if (seen.has(change.key)) {
        fieldErrors[change.key] = ['This setting appears more than once.'];
        continue;
      }
      seen.add(change.key);
      const def = PLATFORM_SETTING_INDEX.get(change.key);
      if (!def) {
        fieldErrors[change.key] = ['Unknown setting.'];
        continue;
      }
      if (def.locked) {
        throw new BusinessRuleError('SETTING_LOCKED', `${settingLabel(def.key)} is locked for the pilot and cannot be changed.`, { key: def.key });
      }
      const check = validateSettingValue(def, change.value);
      if (!check.ok) fieldErrors[change.key] = [check.message];
      else normalised.set(change.key, { def, change, value: check.value });
    }
    if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors);
    if ([...normalised.values()].some((n) => n.def.requiresStepUp)) await this.stepUp.assert(actor);

    await this.db.tx(async (tx) => {
      const keys = [...normalised.keys()];
      const rows = await tx.select().from(platformSettings).where(inArray(platformSettings.key, keys)).for('update');
      const byKey = new Map(rows.map((r) => [r.key, r]));

      // Effective values after the batch, for the cross-setting rules.
      const effective = new Map<string, unknown>();
      for (const key of ['billing.taxPolicy', 'billing.taxRateBp', 'billing.taxPolicyEffectiveFrom']) {
        if (normalised.has(key)) effective.set(key, normalised.get(key)!.value);
        else {
          const [r] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
          effective.set(key, r ? r.value : PLATFORM_SETTING_INDEX.get(key)?.default);
        }
      }
      const problems = crossSettingProblems(effective, new Set(keys));
      if (Object.keys(problems).length) throw new ValidationFailedError(problems);

      // BRD p18-31: a GST policy is used only after Finance approval recorded in the readiness register.
      const policy = normalised.get('billing.taxPolicy');
      if (policy && (TAXED_POLICIES as readonly string[]).includes(policy.value as string)) {
        await this.readiness.assertGate(tx, 'tax_policy', undefined, 'Turning on a GST tax policy');
      }

      for (const { def, change, value } of normalised.values()) {
        const row = byKey.get(def.key);
        const before = row ? row.value : def.default;
        if (row && row.rowVersion !== change.rowVersion) throw ConflictError.stale(`setting ${settingLabel(def.key)}`);
        if (!row && change.rowVersion !== 1) throw ConflictError.stale(`setting ${settingLabel(def.key)}`);
        if (JSON.stringify(before) === JSON.stringify(value)) continue;
        if (row) {
          const updated = await tx
            .update(platformSettings)
            .set({ value: value as never, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
            .where(and(eq(platformSettings.key, def.key), eq(platformSettings.rowVersion, change.rowVersion)))
            .returning({ key: platformSettings.key });
          if (!updated.length) throw ConflictError.stale(`setting ${settingLabel(def.key)}`);
        } else {
          await tx.insert(platformSettings).values({
            key: def.key,
            value: value as never,
            valueType: def.valueType,
            category: def.category,
            description: def.description,
            unit: def.unit ?? null,
            locked: def.locked ?? false,
            requiresStepUp: def.requiresStepUp ?? false,
            updatedBy: actor.userId,
            rowVersion: 2,
          });
        }
        await this.audit.record(
          {
            action: 'settings.updated',
            entityType: 'platform_setting',
            entityId: null,
            companyId: null,
            summary: `Changed ${settingLabel(def.key)} (${def.key})`,
            reason: dto.reason?.trim() || null,
            before: { key: def.key, value: before },
            after: { key: def.key, value },
          },
          tx,
        );
      }
    });
    return this.list(undefined, actor);
  }

  // ---------------------------------------------------------------- job types

  listJobTypes(query: JobTypeQueryDto): Promise<JobTypeList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select()
        .from(jobTypes)
        .where(query.enabled === undefined ? undefined : eq(jobTypes.enabled, query.enabled))
        .orderBy(asc(jobTypes.sortOrder), asc(jobTypes.code));
      const names = await userNames(
        tx,
        rows.map((r) => r.updatedBy),
      );
      return { items: rows.map((r) => this.jobTypeOf(r, names)) };
    });
  }

  updateJobType(code: string, dto: UpdateJobTypeDto, actor: Actor = RequestContext.requireActor()): Promise<JobTypeItem> {
    return this.db.tx(async (tx) => {
      const [row] = await tx
        .select()
        .from(jobTypes)
        .where(eq(jobTypes.code, code as JobTypeRow['code']))
        .limit(1)
        .for('update');
      if (!row) throw new NotFoundError('Job type');
      if (dto.enabled === true && row.restricted) {
        throw new BusinessRuleError('JOB_TYPE_RESTRICTED', `${row.label} is restricted for the pilot and cannot be enabled.`, { code });
      }
      const disabling = dto.enabled === false && row.enabled;
      if (disabling && (dto.reason?.trim().length ?? 0) < 5) throw ValidationFailedError.field('reason', 'Explain why this job type is being turned off.');
      if (disabling) {
        const enabled = await tx.select({ code: jobTypes.code }).from(jobTypes).where(eq(jobTypes.enabled, true));
        if (!enabled.some((r) => r.code !== row.code))throw new BusinessRuleError('LAST_JOB_TYPE', 'At least one job type must stay enabled.');
      }
      const next = {
        label: dto.label?.trim() ?? row.label,
        description: dto.description?.trim() ?? row.description,
        enabled: dto.enabled ?? row.enabled,
      };
      if (next.label === row.label && next.description === row.description && next.enabled === row.enabled) {
        if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('job type');
        const names = await userNames(tx, [row.updatedBy]);
        return this.jobTypeOf(row, names);
      }
      const [updated] = await tx
        .update(jobTypes)
        .set({ ...next, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(and(eq(jobTypes.code, row.code), eq(jobTypes.rowVersion, dto.rowVersion)))
        .returning();
      if (!updated) throw ConflictError.stale('job type');
      await this.audit.recordChange(
        {
          action: 'job_type.updated',
          entityType: 'job_type',
          entityId: null,
          companyId: null,
          summary: `Updated job type ${row.code} • ${next.label}${dto.enabled !== undefined && dto.enabled !== row.enabled ? (dto.enabled ? ' (enabled)' : ' (disabled)') : ''}`,
          reason: dto.reason?.trim() || null,
        },
        { jobType: row.code, label: row.label, description: row.description, enabled: row.enabled },
        { jobType: row.code, label: next.label, description: next.description, enabled: next.enabled },
        tx,
      );
      const names = await userNames(tx, [actor.userId]);
      return this.jobTypeOf(updated, names);
    });
  }

  // ---------------------------------------------------------------- mapping

  private itemOf(def: PlatformSettingDef, row: SettingRow | undefined, names: Map<string, string>): PlatformSettingItem {
    const labels = SETTING_VALUE_LABELS[def.key];
    return {
      key: def.key,
      label: settingLabel(def.key),
      category: def.category,
      categoryLabel: SETTING_CATEGORY_LABELS[def.category as SettingCategory],
      valueType: def.valueType,
      value: row ? row.value : def.default,
      defaultValue: def.default,
      unit: def.unit ?? null,
      description: def.description,
      nullable: def.nullable ?? false,
      locked: def.locked ?? false,
      requiresStepUp: def.requiresStepUp ?? false,
      min: def.min ?? null,
      max: def.max ?? null,
      allowed: def.allowed ? def.allowed.map((v) => ({ value: v, label: labels?.[String(v)] ?? String(v) })) : null,
      updatedBy: personRef(row?.updatedBy, names),
      updatedAt: row ? row.updatedAt.toISOString() : null,
      // A key not yet stored behaves as version 1 (the first save inserts it).
      rowVersion: row?.rowVersion ?? 1,
    };
  }

  private jobTypeOf(r: JobTypeRow, names: Map<string, string>): JobTypeItem {
    return {
      code: r.code,
      label: r.label,
      description: r.description,
      icon: r.icon,
      enabled: r.enabled,
      restricted: r.restricted,
      sortOrder: r.sortOrder,
      updatedBy: personRef(r.updatedBy, names),
      updatedAt: r.updatedAt.toISOString(),
      rowVersion: r.rowVersion,
    };
  }
}

/** Typed read of a stored setting for other services (falls back to the registry default). */
export async function settingValue<T>(tx: Tx, key: string): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  return (row ? row.value : PLATFORM_SETTING_INDEX.get(key)?.default) as T;
}
