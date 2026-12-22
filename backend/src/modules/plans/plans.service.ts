import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { formatRateCentsText } from './plan-format';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { featureFlags, jobTypes, planVersions, plans, releaseReadinessItems } from '../../database/schema';
import { CancelPlanVersionDto, CreatePlanDto, FeePreviewDto, PlanVersionFieldsDto, SchedulePlanVersionDto, UpdatePlanVersionDto, VALIDITY_MONTH_OPTIONS } from './dto/plan.dto';
import type {
  AffectedCompany,
  CreatedPlan,
  FeatureFlagOption,
  FeePreview,
  ImpactIssue,
  PersonRef,
  PlanActivationResult,
  PlanCard,
  PlanDetail,
  PlanFormOptions,
  PlanVersionDetail,
  PlanVersionHistory,
  PlanVersionHistoryRow,
  PlanVersionImpact,
  PlanVersionSummary,
  SelectOption,
  VersionOverlap,
} from './dto/plan.response';
import { addDaysIso, auDate, previewFee } from './fee-preview';
import { feePreviewSample, includedUnitsAllocation, platformTimezone, platformToday, userNames } from './plan-settings';

type PlanRow = typeof plans.$inferSelect;
type VersionRow = typeof planVersions.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Statuses that occupy an effective period (trigger plan_versions_no_overlap). */
const LIVE_STATUSES = ['scheduled', 'active', 'archived'] as const;
const BILLING_TRIGGER_GATE = 'billing_trigger_alternatives';

/** Labels of plan billing triggers (S06 billing event; S22 plan preview "Billing"). */
export const BILLING_EVENT_LABELS: Record<string, string> = { first_approved_export: 'First approved export' };
const CYCLE_LABELS: Record<string, string> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual' };
const STATUS_WORDS: Record<string, string> = { draft: 'draft', scheduled: 'scheduled', active: 'active', archived: 'archived', cancelled: 'cancelled' };

/** Fields a draft copies from the version it is based on. */
const COPIED_FIELDS = [
  'name',
  'billingCycle',
  'validityMonths',
  'userLimit',
  'includedUnits',
  'overageAllowed',
  'billingTrigger',
  'priceCents',
  'pvRateCents',
  'batteryRateCents',
  'enteredUnit',
  'creditUnitPriceCents',
  'creditExpiryMonths',
  'features',
  'eligibleJobTypes',
] as const;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function person(id: string | null | undefined, names: Map<string, string>): PersonRef | null {
  if (!id) return null;
  return { id, name: names.get(id) ?? 'Former user' };
}

function summary(v: VersionRow): PlanVersionSummary {
  return {
    id: v.id,
    versionNo: v.versionNo,
    name: v.name,
    status: v.status,
    pvRateCents: v.pvRateCents,
    batteryRateCents: v.batteryRateCents,
    userLimit: v.userLimit,
    eligibleJobTypes: [...v.eligibleJobTypes],
    billingCycle: v.billingCycle,
    includedUnits: v.includedUnits,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo,
  };
}

function historyRow(v: VersionRow, names: Map<string, string>): PlanVersionHistoryRow {
  return {
    id: v.id,
    versionNo: v.versionNo,
    name: v.name,
    status: v.status,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo,
    pvRateCents: v.pvRateCents,
    batteryRateCents: v.batteryRateCents,
    updatedBy: person(v.publishedBy ?? v.updatedBy ?? v.createdBy, names),
    updatedAt: v.updatedAt.toISOString(),
  };
}

/** Audit snapshot of the commercial terms of a version (no personal data). */
function terms(v: Partial<VersionRow>): Record<string, unknown> {
  return {
    name: v.name,
    status: v.status,
    billingCycle: v.billingCycle,
    validityMonths: v.validityMonths,
    userLimit: v.userLimit,
    includedUnits: v.includedUnits,
    overageAllowed: v.overageAllowed,
    billingTrigger: v.billingTrigger,
    pvRateCents: v.pvRateCents,
    batteryRateCents: v.batteryRateCents,
    enteredUnit: v.enteredUnit,
    creditUnitPriceCents: v.creditUnitPriceCents,
    features: v.features,
    eligibleJobTypes: v.eligibleJobTypes,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo,
  };
}

/**
 * Plans and rate versions (S05, S06; BRD p5 plan builder and unit pricing, p12 prospective prices).
 *
 * Lifecycle: draft → scheduled ("Schedule rate", step-up, change note) → active (activation sweep at the
 * start of effectiveFrom in the platform time zone) → archived (when the next version activates). A
 * scheduled version can be cancelled with a reason. Non-draft versions are read-only (trigger
 * plan_versions_lock) and live periods never overlap (trigger plan_versions_no_overlap). effectiveTo is
 * inclusive: scheduling a successor from D sets the predecessor's effectiveTo to D − 1.
 */
@Injectable()
export class PlansService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  // ------------------------------------------------------------------ reads

  async list(status?: string): Promise<PlanCard[]> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select()
        .from(plans)
        .where(status ? eq(plans.status, status as PlanRow['status']) : ne(plans.status, 'archived'))
        .orderBy(asc(plans.sortOrder), asc(plans.name));
      return this.cards(tx, rows);
    });
  }

  async get(planId: string): Promise<PlanDetail> {
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId);
      const [card] = await this.cards(tx, [plan]);
      const versions = await tx.select().from(planVersions).where(eq(planVersions.planId, planId)).orderBy(desc(planVersions.versionNo));
      const names = await userNames(tx, versions.flatMap((v) => [v.publishedBy, v.updatedBy, v.createdBy]));
      return { ...card, versions: versions.map((v) => historyRow(v, names)) };
    });
  }

  async history(planId: string): Promise<PlanVersionHistory> {
    const detail = await this.get(planId);
    return { planId: detail.id, planName: detail.name, items: detail.versions };
  }

  async getVersion(planId: string, versionId: string): Promise<PlanVersionDetail> {
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId);
      const version = await this.requireVersion(tx, planId, versionId);
      return this.versionDetail(tx, plan, version);
    });
  }

  async featureFlags(): Promise<FeatureFlagOption[]> {
    return this.db.tx((tx) => this.activeFlags(tx));
  }

  async options(): Promise<PlanFormOptions> {
    return this.db.tx(async (tx) => {
      const types = await tx.select().from(jobTypes).orderBy(asc(jobTypes.sortOrder), asc(jobTypes.code));
      const decision = await this.billingTriggerDecision(tx);
      const billingEvents: SelectOption[] = Object.entries(BILLING_EVENT_LABELS).map(([value, label]) => ({ value, label, enabled: true, disabledReason: null }));
      return {
        validityMonths: [...VALIDITY_MONTH_OPTIONS],
        billingCycles: ['monthly', 'annual'].map((value) => ({ value, label: CYCLE_LABELS[value], enabled: true, disabledReason: null })),
        billingEvents,
        billingTriggerDecision: decision,
        jobTypes: types.map((t) => {
          const enabled = t.enabled && !t.restricted && (t.code === 'PV' || t.code === 'PVB');
          return { value: t.code, label: t.label, enabled, disabledReason: enabled ? null : 'Outside the pilot' };
        }),
        featureFlags: await this.activeFlags(tx),
        feePreviewSample: await feePreviewSample(tx),
        includedUnitsAllocation: await includedUnitsAllocation(tx),
        today: await platformToday(tx),
        timezone: await platformTimezone(tx),
      };
    });
  }

  async impact(planId: string, versionId: string): Promise<PlanVersionImpact> {
    return this.db.tx(async (tx) => {
      await this.requirePlan(tx, planId);
      const version = await this.requireVersion(tx, planId, versionId);
      return this.computeImpact(tx, version);
    });
  }

  async feePreview(planId: string, versionId: string, dto: FeePreviewDto): Promise<FeePreview> {
    return this.db.tx(async (tx) => {
      await this.requirePlan(tx, planId);
      const version = await this.requireVersion(tx, planId, versionId);
      const sample = await feePreviewSample(tx);
      const allocation = await includedUnitsAllocation(tx);
      const pvRateCents = dto.pvRateCents ?? version.pvRateCents;
      const batteryRateCents = dto.batteryRateCents ?? version.batteryRateCents;
      if (pvRateCents === null || pvRateCents === undefined || batteryRateCents === null || batteryRateCents === undefined) {
        throw new BusinessRuleError('RATES_REQUIRED', 'Enter the PV and battery rates to preview the fee.');
      }
      const result = previewFee({
        pvUnits: dto.pvUnits ?? sample.pvUnits,
        batteryUnits: dto.batteryUnits ?? sample.batteryUnits,
        pvRateCents,
        batteryRateCents,
        includedUnits: dto.includedUnits ?? version.includedUnits,
        allocation,
      });
      return { ...result, allocation };
    });
  }

  // ------------------------------------------------------------------ writes

  async createPlan(dto: CreatePlanDto): Promise<CreatedPlan> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const name = dto.name.trim();
      await this.assertNameFree(tx, name, null);
      await this.assertFlags(tx, dto.features);
      const code = await this.uniqueCode(tx, name);
      const [{ maxOrder }] = rowsOf<{ maxOrder: number | null }>(await tx.execute(sql`select max(sort_order)::int as "maxOrder" from plans`));
      const planId = randomUUID();
      await tx.insert(plans).values({
        id: planId,
        code,
        name,
        description: dto.description ?? null,
        status: 'draft',
        sortOrder: (maxOrder ?? 0) + 10,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      const versionId = randomUUID();
      await tx.insert(planVersions).values({
        id: versionId,
        planId,
        versionNo: 1,
        status: 'draft',
        ...this.fieldValues(dto),
        name,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await this.audit.record(
        { action: 'plan.created', entityType: 'plan', entityId: planId, companyId: null, summary: `Created plan ${name} with draft version 1.`, after: { code, name } },
        tx,
      );
      const plan = await this.requirePlan(tx, planId);
      const version = await this.requireVersion(tx, planId, versionId);
      return { planId, versionId, version: await this.versionDetail(tx, plan, version) };
    });
  }

  async createVersion(planId: string, basedOnVersionId: string | undefined): Promise<PlanVersionDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId, true);
      if (plan.status === 'archived') throw new BusinessRuleError('PLAN_ARCHIVED', 'This plan is archived. Its prices can no longer change.');
      const versions = await tx.select().from(planVersions).where(eq(planVersions.planId, planId));
      const draft = versions.find((v) => v.status === 'draft');
      if (draft) {
        throw new ConflictError('DRAFT_EXISTS', `Draft version ${draft.versionNo} is already open for this plan.`, { versionId: draft.id, versionNo: draft.versionNo });
      }
      let base: VersionRow | undefined;
      if (basedOnVersionId) {
        base = versions.find((v) => v.id === basedOnVersionId);
        if (!base) throw ValidationFailedError.field('basedOnVersionId', 'Choose a version of this plan to copy.');
      } else {
        base =
          versions.find((v) => v.status === 'active') ??
          [...versions].filter((v) => v.status === 'scheduled').sort((a, b) => b.versionNo - a.versionNo)[0] ??
          [...versions].sort((a, b) => b.versionNo - a.versionNo)[0];
      }
      const versionNo = Math.max(0, ...versions.map((v) => v.versionNo)) + 1;
      const copied: Record<string, unknown> = {};
      if (base) for (const key of COPIED_FIELDS) copied[key] = base[key];
      const id = randomUUID();
      await tx.insert(planVersions).values({
        ...(copied as Partial<typeof planVersions.$inferInsert>),
        id,
        planId,
        versionNo,
        status: 'draft',
        name: (copied.name as string | undefined) ?? plan.name,
        basedOnVersionId: base?.id ?? null,
        effectiveFrom: null,
        effectiveTo: null,
        changeNote: null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await this.audit.record(
        {
          action: 'plan.version.created',
          entityType: 'plan_version',
          entityId: id,
          companyId: null,
          summary: `Created draft version ${versionNo} of ${plan.name}${base ? ` from version ${base.versionNo}` : ''}.`,
          after: { planId, versionNo, basedOnVersionId: base?.id ?? null },
        },
        tx,
      );
      return this.versionDetail(tx, plan, await this.requireVersion(tx, planId, id));
    });
  }

  async updateVersion(planId: string, versionId: string, dto: UpdatePlanVersionDto): Promise<PlanVersionDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId, true);
      const version = await this.requireVersion(tx, planId, versionId, true);
      this.assertDraft(version);
      if (version.rowVersion !== dto.rowVersion) throw ConflictError.stale('plan version');
      if (dto.name !== undefined) await this.assertNameFree(tx, dto.name, planId);
      await this.assertFlags(tx, dto.features);
      if (dto.effectiveFrom) {
        const today = await platformToday(tx);
        if (dto.effectiveFrom < today) throw ValidationFailedError.field('effectiveFrom', 'Choose today or a later date. New prices apply prospectively.');
      }
      const values = this.fieldValues(dto);
      const updated = await tx
        .update(planVersions)
        .set({ ...values, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${planVersions.rowVersion} + 1` })
        .where(and(eq(planVersions.id, versionId), eq(planVersions.rowVersion, dto.rowVersion), eq(planVersions.status, 'draft')))
        .returning();
      assertUpdated(updated);
      await this.audit.recordChange(
        { action: 'plan.version.updated', entityType: 'plan_version', entityId: versionId, companyId: null, summary: `Saved draft version ${version.versionNo} of ${plan.name}.` },
        terms(version),
        terms(updated[0]),
        tx,
      );
      return this.versionDetail(tx, plan, updated[0]);
    });
  }

  async discardVersion(planId: string, versionId: string, rowVersion: number): Promise<{ planDeleted: boolean }> {
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId, true);
      const version = await this.requireVersion(tx, planId, versionId, true);
      if (version.status !== 'draft') {
        throw new ConflictError('VERSION_NOT_DRAFT', `Version ${version.versionNo} is ${STATUS_WORDS[version.status]}. Only drafts can be discarded.`);
      }
      if (version.rowVersion !== rowVersion) throw ConflictError.stale('plan version');
      // Drafts copied from this one keep their own values; drop the link first.
      await tx.update(planVersions).set({ basedOnVersionId: null }).where(and(eq(planVersions.basedOnVersionId, versionId), eq(planVersions.status, 'draft')));
      const deleted = await tx
        .delete(planVersions)
        .where(and(eq(planVersions.id, versionId), eq(planVersions.rowVersion, rowVersion), eq(planVersions.status, 'draft')))
        .returning({ id: planVersions.id });
      assertUpdated(deleted);
      await this.audit.record(
        {
          action: 'plan.version.discarded',
          entityType: 'plan_version',
          entityId: versionId,
          companyId: null,
          summary: `Discarded draft version ${version.versionNo} of ${plan.name}.`,
          before: terms(version),
        },
        tx,
      );
      let planDeleted = false;
      if (plan.status === 'draft') {
        const [{ versions, subscriptions }] = rowsOf<{ versions: number; subscriptions: number }>(
          await tx.execute(sql`select
              (select count(*)::int from plan_versions where plan_id = ${planId}) as versions,
              (select count(*)::int from company_subscriptions where plan_id = ${planId}) as subscriptions`),
        );
        if (Number(versions) === 0 && Number(subscriptions) === 0) {
          await tx.delete(plans).where(eq(plans.id, planId));
          planDeleted = true;
          await this.audit.record(
            { action: 'plan.deleted', entityType: 'plan', entityId: planId, companyId: null, summary: `Removed unpublished plan ${plan.name}.`, before: { code: plan.code, name: plan.name } },
            tx,
          );
        }
      }
      return { planDeleted };
    });
  }

  async schedule(planId: string, versionId: string, dto: SchedulePlanVersionDto): Promise<PlanVersionDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId, true);
      const version = await this.requireVersion(tx, planId, versionId, true);
      this.assertDraft(version);
      if (version.rowVersion !== dto.rowVersion) throw ConflictError.stale('plan version');
      const today = await platformToday(tx);
      const issues = await this.validateForSchedule(tx, version, plan, today);
      if (issues.length) {
        const fieldErrors: FieldErrors = {};
        for (const issue of issues) (fieldErrors[issue.field] ??= []).push(issue.message);
        throw new ValidationFailedError(fieldErrors, `Fix ${issues.length} ${issues.length === 1 ? 'field' : 'fields'} before scheduling.`);
      }
      const effectiveFrom = version.effectiveFrom!;
      const live = await tx
        .select()
        .from(planVersions)
        .where(and(eq(planVersions.planId, planId), inArray(planVersions.status, [...LIVE_STATUSES])))
        .for('update');
      const later = live.filter((v) => v.effectiveFrom !== null && v.effectiveFrom >= effectiveFrom).sort((a, b) => a.versionNo - b.versionNo);
      if (later.length) {
        throw new ConflictError('OVERLAP', `Version ${later[0].versionNo} already starts on ${auDate(later[0].effectiveFrom!)}.`, {
          versionId: later[0].id,
          versionNo: later[0].versionNo,
          effectiveFrom: later[0].effectiveFrom,
        });
      }
      // The latest live version ends the day before this one starts (effectiveTo is inclusive).
      const predecessor = live
        .filter((v) => v.status !== 'archived' && v.effectiveFrom !== null)
        .sort((a, b) => (a.effectiveFrom! < b.effectiveFrom! ? 1 : -1))[0];
      if (predecessor && (predecessor.effectiveTo === null || predecessor.effectiveTo >= effectiveFrom)) {
        await tx
          .update(planVersions)
          .set({ effectiveTo: addDaysIso(effectiveFrom, -1), updatedAt: new Date(), rowVersion: sql`${planVersions.rowVersion} + 1` })
          .where(eq(planVersions.id, predecessor.id));
      }
      const now = new Date();
      const updated = await tx
        .update(planVersions)
        .set({
          status: 'scheduled',
          changeNote: dto.changeNote,
          publishedBy: actor.userId,
          publishedAt: now,
          updatedBy: actor.userId,
          updatedAt: now,
          rowVersion: sql`${planVersions.rowVersion} + 1`,
        })
        .where(and(eq(planVersions.id, versionId), eq(planVersions.rowVersion, dto.rowVersion), eq(planVersions.status, 'draft')))
        .returning();
      assertUpdated(updated);
      const scheduled = updated[0];
      await this.audit.record(
        {
          action: 'plan.version.scheduled',
          entityType: 'plan_version',
          entityId: versionId,
          companyId: null,
          summary: `Scheduled ${plan.name} version ${scheduled.versionNo} from ${auDate(effectiveFrom)}.`,
          before: { status: 'draft', predecessorEffectiveTo: predecessor?.effectiveTo ?? null },
          after: { ...terms(scheduled), changeNote: dto.changeNote, predecessorVersionNo: predecessor?.versionNo ?? null },
          reason: dto.changeNote,
        },
        tx,
      );
      await this.notifyAffected(tx, plan, scheduled);
      // A version scheduled for today applies immediately.
      if (effectiveFrom <= today) await this.activateDueIn(tx, today, planId);
      const fresh = await this.requireVersion(tx, planId, versionId);
      return this.versionDetail(tx, await this.requirePlan(tx, planId), fresh);
    });
  }

  async cancel(planId: string, versionId: string, dto: CancelPlanVersionDto): Promise<PlanVersionDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const plan = await this.requirePlan(tx, planId, true);
      const version = await this.requireVersion(tx, planId, versionId, true);
      if (version.status !== 'scheduled') {
        throw new ConflictError('VERSION_NOT_SCHEDULED', `Version ${version.versionNo} is ${STATUS_WORDS[version.status]}. Only scheduled versions can be cancelled.`);
      }
      if (version.rowVersion !== dto.rowVersion) throw ConflictError.stale('plan version');
      const now = new Date();
      const updated = await tx
        .update(planVersions)
        .set({
          status: 'cancelled',
          cancelledBy: actor.userId,
          cancelledAt: now,
          cancelReason: dto.reason,
          updatedBy: actor.userId,
          updatedAt: now,
          rowVersion: sql`${planVersions.rowVersion} + 1`,
        })
        .where(and(eq(planVersions.id, versionId), eq(planVersions.rowVersion, dto.rowVersion), eq(planVersions.status, 'scheduled')))
        .returning();
      assertUpdated(updated);
      // The previous live version runs on until the next remaining scheduled version (or open-ended).
      const live = await tx
        .select()
        .from(planVersions)
        .where(and(eq(planVersions.planId, planId), inArray(planVersions.status, ['scheduled', 'active'])));
      const from = version.effectiveFrom!;
      const predecessor = live.filter((v) => v.effectiveFrom !== null && v.effectiveFrom < from).sort((a, b) => (a.effectiveFrom! < b.effectiveFrom! ? 1 : -1))[0];
      if (predecessor) {
        const next = live.filter((v) => v.effectiveFrom !== null && v.effectiveFrom > predecessor.effectiveFrom!).sort((a, b) => (a.effectiveFrom! < b.effectiveFrom! ? -1 : 1))[0];
        const effectiveTo = next ? addDaysIso(next.effectiveFrom!, -1) : null;
        if (predecessor.effectiveTo !== effectiveTo) {
          await tx
            .update(planVersions)
            .set({ effectiveTo, updatedAt: now, rowVersion: sql`${planVersions.rowVersion} + 1` })
            .where(eq(planVersions.id, predecessor.id));
        }
      }
      await this.audit.record(
        {
          action: 'plan.version.cancelled',
          entityType: 'plan_version',
          entityId: versionId,
          companyId: null,
          summary: `Cancelled ${plan.name} version ${version.versionNo} (was due ${auDate(from)}).`,
          before: { status: 'scheduled' },
          after: { status: 'cancelled' },
          reason: dto.reason,
        },
        tx,
      );
      return this.versionDetail(tx, plan, updated[0]);
    });
  }

  /**
   * Activation sweep (00:00 platform time, run hourly as a catch-up): each scheduled version whose
   * effectiveFrom has arrived becomes active, the plan's previous active version is archived and the
   * plan takes the version's name. Missed days are processed in date order.
   */
  async activateDue(now = new Date()): Promise<PlanActivationResult> {
    return this.db.systemTx(async (tx) => this.activateDueIn(tx, await platformToday(tx, now)));
  }

  private async activateDueIn(tx: Tx, today: string, planId?: string): Promise<PlanActivationResult> {
    const due = await tx
      .select()
      .from(planVersions)
      .where(
        and(
          eq(planVersions.status, 'scheduled'),
          sql`${planVersions.effectiveFrom} <= ${today}`,
          ...(planId ? [eq(planVersions.planId, planId)] : []),
        ),
      )
      .orderBy(asc(planVersions.planId), asc(planVersions.effectiveFrom));
    let activated = 0;
    let archived = 0;
    const now = new Date();
    for (const version of due) {
      const [current] = await tx
        .select()
        .from(planVersions)
        .where(and(eq(planVersions.planId, version.planId), eq(planVersions.status, 'active')))
        .limit(1);
      if (current) {
        await tx
          .update(planVersions)
          .set({
            status: 'archived',
            archivedAt: now,
            effectiveTo: current.effectiveTo ?? addDaysIso(version.effectiveFrom!, -1),
            updatedAt: now,
            rowVersion: sql`${planVersions.rowVersion} + 1`,
          })
          .where(eq(planVersions.id, current.id));
        archived++;
      }
      await tx
        .update(planVersions)
        .set({ status: 'active', activatedAt: now, updatedAt: now, rowVersion: sql`${planVersions.rowVersion} + 1` })
        .where(eq(planVersions.id, version.id));
      await tx
        .update(plans)
        .set({ name: version.name, status: 'active', updatedAt: now, rowVersion: sql`${plans.rowVersion} + 1` })
        .where(eq(plans.id, version.planId));
      activated++;
      await this.audit.record(
        {
          action: 'plan.version.activated',
          entityType: 'plan_version',
          entityId: version.id,
          companyId: null,
          summary: `${version.name} version ${version.versionNo} is now active${current ? `; version ${current.versionNo} archived` : ''}.`,
          after: { versionNo: version.versionNo, effectiveFrom: version.effectiveFrom, archivedVersionNo: current?.versionNo ?? null },
        },
        tx,
      );
    }
    return { activated, archived };
  }

  // ------------------------------------------------------------------ helpers

  private async cards(tx: Tx, rows: PlanRow[]): Promise<PlanCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((p) => p.id);
    const versions = await tx.select().from(planVersions).where(inArray(planVersions.planId, ids));
    const counts = rowsOf<{ plan_id: string; n: number }>(
      await tx.execute(sql`select s.plan_id, count(distinct s.company_id)::int as n
        from company_subscriptions s join companies c on c.id = s.company_id
        where s.status = 'active' and c.status <> 'archived' and s.plan_id in (${sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
        group by s.plan_id`),
    );
    const countOf = new Map(counts.map((c) => [c.plan_id, Number(c.n)]));
    return rows.map((p) => {
      const mine = versions.filter((v) => v.planId === p.id);
      const active = mine.find((v) => v.status === 'active') ?? null;
      const draft = mine.find((v) => v.status === 'draft') ?? null;
      const scheduled = mine.filter((v) => v.status === 'scheduled').sort((a, b) => (a.effectiveFrom! < b.effectiveFrom! ? -1 : 1))[0] ?? null;
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        status: p.status,
        sortOrder: p.sortOrder,
        companiesCount: countOf.get(p.id) ?? 0,
        pricing: active ? 'active' : 'pending',
        activeVersion: active ? summary(active) : null,
        draftVersionId: draft?.id ?? null,
        scheduledVersion: scheduled ? { id: scheduled.id, versionNo: scheduled.versionNo, effectiveFrom: scheduled.effectiveFrom! } : null,
        rowVersion: p.rowVersion,
      };
    });
  }

  private async versionDetail(tx: Tx, plan: PlanRow, v: VersionRow): Promise<PlanVersionDetail> {
    const names = await userNames(tx, [v.createdBy, v.updatedBy, v.publishedBy, v.cancelledBy]);
    let basedOnVersionNo: number | null = null;
    if (v.basedOnVersionId) {
      const [base] = await tx.select({ versionNo: planVersions.versionNo }).from(planVersions).where(eq(planVersions.id, v.basedOnVersionId)).limit(1);
      basedOnVersionNo = base?.versionNo ?? null;
    }
    return {
      id: v.id,
      planId: plan.id,
      planName: plan.name,
      planStatus: plan.status,
      versionNo: v.versionNo,
      status: v.status,
      editable: v.status === 'draft',
      name: v.name,
      basedOnVersionId: v.basedOnVersionId,
      basedOnVersionNo,
      billingCycle: v.billingCycle,
      validityMonths: v.validityMonths,
      userLimit: v.userLimit,
      includedUnits: v.includedUnits,
      overageAllowed: v.overageAllowed,
      billingTrigger: v.billingTrigger,
      priceCents: v.priceCents,
      pvRateCents: v.pvRateCents,
      batteryRateCents: v.batteryRateCents,
      enteredUnit: v.enteredUnit,
      creditUnitPriceCents: v.creditUnitPriceCents,
      creditExpiryMonths: v.creditExpiryMonths,
      currency: v.currency,
      features: [...(v.features ?? [])],
      eligibleJobTypes: [...v.eligibleJobTypes],
      effectiveFrom: v.effectiveFrom,
      effectiveTo: v.effectiveTo,
      changeNote: v.changeNote,
      createdBy: person(v.createdBy, names),
      updatedBy: person(v.updatedBy, names),
      publishedBy: person(v.publishedBy, names),
      publishedAt: iso(v.publishedAt),
      activatedAt: iso(v.activatedAt),
      archivedAt: iso(v.archivedAt),
      cancelledBy: person(v.cancelledBy, names),
      cancelledAt: iso(v.cancelledAt),
      cancelReason: v.cancelReason,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
      rowVersion: v.rowVersion,
    };
  }

  private async computeImpact(tx: Tx, version: VersionRow): Promise<PlanVersionImpact> {
    const companies = await this.affectedCompanies(tx, version);
    const today = await platformToday(tx);
    const live = await tx
      .select()
      .from(planVersions)
      .where(and(eq(planVersions.planId, version.planId), inArray(planVersions.status, ['scheduled', 'active']), ne(planVersions.id, version.id)));
    const overlaps: VersionOverlap[] =
      version.status === 'draft' && version.effectiveFrom
        ? live
            .filter((v) => v.effectiveFrom !== null && v.effectiveFrom >= version.effectiveFrom!)
            .sort((a, b) => a.versionNo - b.versionNo)
            .map((v) => ({ versionId: v.id, versionNo: v.versionNo, status: v.status, effectiveFrom: v.effectiveFrom! }))
        : [];
    const plan = await this.requirePlan(tx, version.planId);
    const issues = version.status === 'draft' ? await this.validateForSchedule(tx, version, plan, today) : [];
    return {
      count: companies.length,
      companies,
      currency: version.currency,
      existingPayments: 'unchanged',
      seatWarnings: companies.filter((c) => c.exceedsUserLimit).length,
      overlaps,
      issues,
      draftStatus: version.status === 'draft' ? (issues.length ? 'review_needed' : 'ready') : version.status,
      today,
    };
  }

  /** Companies on the plan (active or scheduled subscription), archived companies excluded. */
  private async affectedCompanies(tx: Tx, version: VersionRow): Promise<AffectedCompany[]> {
    const rows = rowsOf<{ id: string; code: string; trading_name: string; state: string | null; ends_on: string; seat_limit: number | null; seats: number; primary_admin_user_id: string | null }>(
      await tx.execute(sql`select c.id, c.code, c.trading_name, c.state, max(s.ends_on)::text as ends_on, max(s.seat_limit) as seat_limit,
          (select count(*)::int from memberships m where m.company_id = c.id and m.status in ('active', 'invited')) as seats,
          c.primary_admin_user_id
        from company_subscriptions s join companies c on c.id = s.company_id
        where s.plan_id = ${version.planId} and s.status in ('active', 'scheduled') and c.status <> 'archived'
        group by c.id, c.code, c.trading_name, c.state, c.primary_admin_user_id
        order by c.trading_name`),
    );
    return rows.map((r) => {
      const seatsUsed = Number(r.seats);
      const override = r.seat_limit === null ? null : Number(r.seat_limit);
      return {
        id: r.id,
        code: r.code,
        tradingName: r.trading_name,
        state: r.state,
        validUntil: String(r.ends_on).slice(0, 10),
        seatsUsed,
        seatLimitOverride: override,
        exceedsUserLimit: override === null && version.userLimit !== null && seatsUsed > version.userLimit,
      };
    });
  }

  private async notifyAffected(tx: Tx, plan: PlanRow, version: VersionRow): Promise<void> {
    const rows = rowsOf<{ id: string; primary_admin_user_id: string | null; trading_name: string | null }>(
      await tx.execute(sql`select distinct c.id, c.primary_admin_user_id, c.trading_name
        from company_subscriptions s join companies c on c.id = s.company_id
        where s.plan_id = ${plan.id} and s.status in ('active', 'scheduled') and c.status not in ('archived', 'invited') and c.primary_admin_user_id is not null`),
    );
    const date = auDate(version.effectiveFrom!);
    const rates =
      version.pvRateCents === version.batteryRateCents
        ? `${formatRateCentsText(version.pvRateCents!)} per STC`
        : `PV ${formatRateCentsText(version.pvRateCents!)} • Battery ${formatRateCentsText(version.batteryRateCents!)} per STC`;
    for (const r of rows) {
      await this.notifier.notify(
        {
          userIds: [r.primary_admin_user_id!],
          companyId: r.id,
          type: 'plan.price_change',
          title: `${version.name} plan price changes on ${date}`,
          body: `From ${date}: ${rates}. Existing quotes and payments are unchanged.`,
          severity: 'info',
          link: '/billing',
          entityType: 'plan_version',
          entityId: version.id,
          channels: ['email'],
          templateKey: 'plan_price_change',
          variables: { 'company.name': r.trading_name ?? null, 'plan.name': version.name, 'change.date': date, 'plan.rates': rates },
        },
        tx,
      );
    }
  }

  /** Blocking problems before a draft can be scheduled (S06 "Review needed"). */
  private async validateForSchedule(tx: Tx, v: VersionRow, plan: PlanRow, today: string): Promise<ImpactIssue[]> {
    const issues: ImpactIssue[] = [];
    if (!v.name || v.name.trim().length < 2 || v.name.trim().length > 40) issues.push({ field: 'name', message: 'Enter a plan name of 2 to 40 characters.' });
    else if (!(await this.nameFree(tx, v.name, plan.id))) issues.push({ field: 'name', message: 'Another plan already uses this name.' });
    if (v.userLimit === null) issues.push({ field: 'userLimit', message: 'Enter a user limit between 1 and 10,000.' });
    if (v.pvRateCents === null) issues.push({ field: 'pvRateCents', message: 'Enter the PV rate.' });
    if (v.batteryRateCents === null) issues.push({ field: 'batteryRateCents', message: 'Enter the battery rate.' });
    if (!v.eligibleJobTypes.length) issues.push({ field: 'eligibleJobTypes', message: 'Choose at least one job type.' });
    if (!v.effectiveFrom) issues.push({ field: 'effectiveFrom', message: 'Choose the date the new price starts.' });
    else if (v.effectiveFrom < today) issues.push({ field: 'effectiveFrom', message: 'Choose today or a later date. New prices apply prospectively.' });
    else {
      const [clash] = await tx
        .select({ versionNo: planVersions.versionNo, effectiveFrom: planVersions.effectiveFrom })
        .from(planVersions)
        .where(
          and(
            eq(planVersions.planId, v.planId),
            ne(planVersions.id, v.id),
            inArray(planVersions.status, ['scheduled', 'active']),
            sql`${planVersions.effectiveFrom} >= ${v.effectiveFrom}`,
          ),
        )
        .orderBy(asc(planVersions.versionNo))
        .limit(1);
      if (clash) issues.push({ field: 'effectiveFrom', message: `Effective date overlaps version ${clash.versionNo} (${auDate(clash.effectiveFrom!)}).` });
    }
    const flags = v.features ?? [];
    if (flags.length) {
      const known = await tx.select({ code: featureFlags.code }).from(featureFlags).where(and(inArray(featureFlags.code, flags), eq(featureFlags.active, true)));
      if (known.length !== new Set(flags).size) issues.push({ field: 'features', message: 'Remove feature flags that are no longer available.' });
    }
    return issues;
  }

  private fieldValues(dto: PlanVersionFieldsDto): Partial<typeof planVersions.$inferInsert> {
    const out: Partial<typeof planVersions.$inferInsert> = {};
    if (dto.name !== undefined) out.name = dto.name.trim();
    if (dto.validityMonths !== undefined) out.validityMonths = Number(dto.validityMonths);
    if (dto.userLimit !== undefined) out.userLimit = dto.userLimit;
    if (dto.includedUnits !== undefined) out.includedUnits = dto.includedUnits;
    if (dto.effectiveFrom !== undefined) out.effectiveFrom = dto.effectiveFrom;
    if (dto.billingTrigger !== undefined) out.billingTrigger = dto.billingTrigger as VersionRow['billingTrigger'];
    if (dto.billingCycle !== undefined) out.billingCycle = dto.billingCycle as VersionRow['billingCycle'];
    if (dto.eligibleJobTypes !== undefined) out.eligibleJobTypes = [...new Set(dto.eligibleJobTypes)] as VersionRow['eligibleJobTypes'];
    if (dto.overageAllowed !== undefined) out.overageAllowed = dto.overageAllowed;
    if (dto.features !== undefined) out.features = [...new Set(dto.features)];
    if (dto.pvRateCents !== undefined) out.pvRateCents = dto.pvRateCents;
    if (dto.batteryRateCents !== undefined) out.batteryRateCents = dto.batteryRateCents;
    if (dto.enteredUnit !== undefined) out.enteredUnit = dto.enteredUnit as VersionRow['enteredUnit'];
    if (dto.creditUnitPriceCents !== undefined) out.creditUnitPriceCents = dto.creditUnitPriceCents;
    return out;
  }

  private async activeFlags(tx: Tx): Promise<FeatureFlagOption[]> {
    const rows = await tx.select().from(featureFlags).where(eq(featureFlags.active, true)).orderBy(asc(featureFlags.sortOrder), asc(featureFlags.label));
    return rows.map((f) => ({ code: f.code, label: f.label, description: f.description }));
  }

  private async assertFlags(tx: Tx, flags: string[] | undefined): Promise<void> {
    if (!flags?.length) return;
    const unique = [...new Set(flags)];
    const known = await tx.select({ code: featureFlags.code }).from(featureFlags).where(and(inArray(featureFlags.code, unique), eq(featureFlags.active, true)));
    if (known.length !== unique.length) {
      const missing = unique.filter((c) => !known.some((k) => k.code === c));
      throw ValidationFailedError.field('features', `Unknown feature flag: ${missing.join(', ')}.`);
    }
  }

  private async nameFree(tx: Tx, name: string, planId: string | null): Promise<boolean> {
    const rows = await tx
      .select({ id: plans.id })
      .from(plans)
      .where(and(sql`lower(${plans.name}) = lower(${name.trim()})`, ne(plans.status, 'archived'), ...(planId ? [ne(plans.id, planId)] : [])))
      .limit(1);
    return rows.length === 0;
  }

  private async assertNameFree(tx: Tx, name: string, planId: string | null): Promise<void> {
    if (!(await this.nameFree(tx, name, planId))) throw ValidationFailedError.field('name', 'Another plan already uses this name.');
  }

  private async uniqueCode(tx: Tx, name: string): Promise<string> {
    const base =
      name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'plan';
    for (let i = 1; i < 1000; i++) {
      const candidate = i === 1 ? base : `${base}_${i}`;
      const [hit] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.code, candidate)).limit(1);
      if (!hit) return candidate;
    }
    return `${base}_${randomUUID().slice(0, 8)}`;
  }

  private assertDraft(v: VersionRow): void {
    if (v.status !== 'draft') {
      throw new ConflictError('VERSION_NOT_DRAFT', `Version ${v.versionNo} is ${STATUS_WORDS[v.status]}. Published versions can't be edited. Create a new version to change prices.`);
    }
  }

  private async requirePlan(tx: Tx, planId: string, lock = false): Promise<PlanRow> {
    if (!UUID.test(planId)) throw new NotFoundError('Plan', "We can't find this plan.");
    const query = tx.select().from(plans).where(eq(plans.id, planId)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw new NotFoundError('Plan', "We can't find this plan.");
    return row;
  }

  private async requireVersion(tx: Tx, planId: string, versionId: string, lock = false): Promise<VersionRow> {
    if (!UUID.test(versionId)) throw new NotFoundError('Plan version', "We can't find this plan version.");
    const query = tx
      .select()
      .from(planVersions)
      .where(and(eq(planVersions.id, versionId), eq(planVersions.planId, planId)))
      .limit(1);
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw new NotFoundError('Plan version', "We can't find this plan version.");
    return row;
  }

  /** BRD p12-03: other billing events stay disabled until Finance approves a register item for the gate. */
  private async billingTriggerDecision(tx: Tx): Promise<PlanFormOptions['billingTriggerDecision']> {
    const rows = await tx
      .select({ reference: releaseReadinessItems.reference, status: releaseReadinessItems.status, updatedAt: releaseReadinessItems.updatedAt })
      .from(releaseReadinessItems)
      .where(eq(releaseReadinessItems.gate, BILLING_TRIGGER_GATE))
      .orderBy(desc(releaseReadinessItems.updatedAt));
    const approved = rows.find((r) => r.status === 'approved');
    const latest = approved ?? rows.find((r) => r.status !== 'withdrawn' && r.status !== 'revoked') ?? null;
    return { gate: BILLING_TRIGGER_GATE, approved: !!approved, itemReference: latest?.reference ?? null, itemStatus: latest?.status ?? null };
  }
}
