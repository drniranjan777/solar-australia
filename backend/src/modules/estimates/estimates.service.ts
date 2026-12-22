import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { jobs, type StcEstimateComparison, type StcEstimateInputs, stcEstimateComponents, stcEstimates, stcRuleVersions } from '../../database/schema';
import type { StcCalculation } from '../stc-rules/engine/types';
import { StcEngineService } from '../stc-rules/stc-engine.service';
import type { ExternalValuesDto, RecalculateEstimateDto, ReconcileEstimateDto, ReviewReconciliationDto } from './dto/estimates.dto';
import type {
  EstimateComparisonResponse,
  EstimateComponentView,
  EstimateFee,
  EstimateInvalidation,
  EstimateJobSummary,
  EstimateSnapshotView,
  JobEstimateResponse,
} from './dto/estimates.response';
import {
  COMPONENT_LABELS,
  type Component,
  compareSnapshots,
  type EngineComponent,
  externalValueCents,
  INPUT_LABELS,
  isComponentResult,
  jobEstimateInputs,
  platformFee,
  ruleLabel,
} from './estimate-math';

/** Snapshots that count as the job's live estimate (one per job, stc_estimates_one_live_uq). */
const LIVE_STATUSES = ['current', 'invalidated', 'unavailable'] as const;

/** Readable names of material-change fields (C20 "Estimate out of date" reason). */
const FIELD_LABELS: Record<string, string> = {
  installationDate: 'Installation date',
  dcKw: 'PV capacity',
  panelCount: 'Panels',
  batteryUsableKwh: 'Battery capacity',
  equipment: 'Equipment',
  site: 'Site',
  siteId: 'Site',
  jobType: 'Job type',
  deemingPeriodMode: 'Deeming period',
  deemingPeriodYears: 'Deeming period',
  pvSystemClass: 'PV system class',
};

export interface EstimateJob {
  id: string;
  companyId: string;
  jobNumber: string;
  name: string | null;
  status: string;
  jobType: 'PV' | 'PVB';
  installationDate: string | null;
  materialVersion: number;
  dcKw: string | null;
  batteryUsableKwh: string | null;
  panelCount: number;
  deemingPeriodYears: number | null;
  pvSystemClass: string | null;
  currentEstimateId: string | null;
  estimateStatus: string;
  estimateUpdatedAt: Date | null;
  state: string | null;
  postcode: string | null;
  batteryConfiguration: string | null;
}

interface EstimateSqlRow {
  id: string;
  job_id: string | null;
  job_version: number | null;
  snapshot_no: number | null;
  status: string;
  basis: string;
  pv_stcs: number | null;
  battery_stcs: number | null;
  total_stcs: number | null;
  pv_rule_label: string | null;
  battery_rule_label: string | null;
  unavailable_reason: string | null;
  inputs: StcEstimateInputs;
  reference_rate_cents: number | null;
  reference_source: string | null;
  external_value_cents: number | null;
  installation_price_incl_gst_cents: number | null;
  reason: string | null;
  reconciliation_reason: string | null;
  reconciliation_source: string | null;
  rejection_reason: string | null;
  calculated_by: string | null;
  calculated_by_name: string | null;
  calculated_at: Date | string;
  second_reviewer_name: string | null;
  second_reviewed_at: Date | string | null;
  previous_estimate_id: string | null;
  superseded_at: Date | string | null;
  comparison: StcEstimateComparison | null;
  row_version: number;
}

const personName = (alias: string) => sql.raw(`nullif(btrim(coalesce(${alias}.first_name, '') || ' ' || coalesce(${alias}.last_name, '')), '')`);

const ESTIMATE_SELECT = sql`
  e.id, e.job_id, e.job_version, e.snapshot_no, e.status, e.basis, e.pv_stcs, e.battery_stcs, e.total_stcs, e.pv_rule_label, e.battery_rule_label,
  e.unavailable_reason, e.inputs, e.reference_rate_cents, e.reference_source, e.external_value_cents, e.installation_price_incl_gst_cents, e.reason,
  e.reconciliation_reason, e.reconciliation_source, e.rejection_reason, e.calculated_by, ${personName('cu')} as calculated_by_name, e.calculated_at,
  ${personName('ru')} as second_reviewer_name, e.second_reviewed_at, e.previous_estimate_id, e.superseded_at, e.comparison, e.row_version
  from stc_estimates e left join users cu on cu.id = e.calculated_by left join users ru on ru.id = e.second_reviewer_id`;

const iso = (v: Date | string | null): string | null => (v === null ? null : new Date(v).toISOString());

/** Plan version in force for the company today (rates and name; null without an active subscription). */
/**
 * Pending manual reconciliations of a job are closed (material change; second review no longer possible).
 * They become 'superseded' with the invalidation reason recorded: 'invalidated' would count as the job's
 * live snapshot (stc_estimates_one_live_uq), which stays the calculated estimate.
 */
export async function invalidatePendingReconciliations(tx: Tx, jobId: string, now: Date, reason: string): Promise<number> {
  const rows = rowsOf<{ id: string }>(
    await tx.execute(sql`update stc_estimates set status = 'superseded', superseded_at = ${now}, invalidated_at = ${now}, invalidated_reason = ${reason}, updated_at = ${now}, row_version = row_version + 1
      where job_id = ${jobId} and kind = 'job' and status = 'pending_review' returning id`),
  );
  return rows.length;
}

export async function currentPlan(tx: Tx, companyId: string): Promise<{ planVersionId: string; name: string; pvRateCents: number | null; batteryRateCents: number | null } | null> {
  const row = firstRow<{ id: string; name: string; pv_rate_cents: number | null; battery_rate_cents: number | null }>(
    await tx.execute(sql`
      select pv.id, pv.name, pv.pv_rate_cents, pv.battery_rate_cents
      from company_subscriptions cs join plan_versions pv on pv.plan_id = cs.plan_id and pv.status = 'active'
      where cs.company_id = ${companyId} and cs.status = 'active' and cs.starts_on <= current_date and cs.ends_on >= current_date
      order by cs.starts_on desc, pv.effective_from desc limit 1`),
  );
  return row ? { planVersionId: row.id, name: row.name, pvRateCents: row.pv_rate_cents, batteryRateCents: row.battery_rate_cents } : null;
}

export function feeView(plan: Awaited<ReturnType<typeof currentPlan>>, pvStcs: number | null, batteryStcs: number | null): EstimateFee {
  const base = {
    planName: plan?.name ?? null,
    planVersionId: plan?.planVersionId ?? null,
    pvRateCents: plan?.pvRateCents ?? null,
    batteryRateCents: plan?.batteryRateCents ?? null,
  };
  if (!plan) return { ...base, available: false, unavailableReason: 'Your company has no active plan.', billableUnits: null, amountCents: null };
  const fee = platformFee({ pvStcs, batteryStcs, pvRateCents: plan.pvRateCents, batteryRateCents: plan.batteryRateCents });
  return fee.available
    ? { ...base, available: true, unavailableReason: null, billableUnits: fee.billableUnits, amountCents: fee.amountCents }
    : { ...base, available: false, unavailableReason: fee.reason, billableUnits: pvStcs === null && batteryStcs === null ? null : (pvStcs ?? 0) + (batteryStcs ?? 0), amountCents: null };
}

/** Component rows (stc_estimate_components) built from an engine result. */
export async function componentRowsFrom(
  tx: Tx,
  companyId: string,
  estimateId: string,
  result: StcCalculation,
  requested: Component[],
  componentInputs: Record<Component, StcEstimateInputs>,
): Promise<Array<typeof stcEstimateComponents.$inferInsert>> {
  const ids = (result.components as EngineComponent[]).filter(isComponentResult).map((c) => c.ruleVersionId);
  const effective = ids.length
    ? await tx.select({ id: stcRuleVersions.id, effectiveFrom: stcRuleVersions.effectiveFrom }).from(stcRuleVersions).where(inArray(stcRuleVersions.id, ids))
    : [];
  const rows: Array<typeof stcEstimateComponents.$inferInsert> = [];
  for (const component of requested) {
    const c = result.components.find((x) => x.technology === component);
    if (c && isComponentResult(c)) {
      rows.push({
        companyId,
        estimateId,
        component,
        status: 'ok',
        quantity: c.stcs,
        unroundedQuantity: c.unrounded,
        rounding: { mode: c.roundingMode, unrounded: c.unrounded },
        ruleVersionId: c.ruleVersionId,
        ruleSetCode: c.ruleSetCode,
        ruleVersionNo: c.versionNo,
        ruleLabel: ruleLabel(component, c.versionNo),
        ruleEffectiveFrom: effective.find((e) => e.id === c.ruleVersionId)?.effectiveFrom ?? null,
        ruleParametersHash: c.parametersHash,
        ruleIsIllustrative: c.isIllustrative,
        referenceSourceName: c.referenceSourceName,
        inputs: componentInputs[component],
        trace: { ...c.breakdown, versionName: c.versionName, methodCode: c.methodCode, sourceReference: c.sourceReference, warnings: c.warnings },
      });
    } else {
      rows.push({
        companyId,
        estimateId,
        component,
        status: 'unavailable',
        ruleVersionId: c?.ruleVersionId ?? null,
        inputs: componentInputs[component],
        unavailableReason: c?.message ?? (result.unavailable ? result.message : 'No verified rule applies.'),
        trace: c ? { reason: c.reason, field: c.field ?? null } : result.unavailable ? { reason: result.reason } : null,
      });
    }
  }
  return rows;
}

/**
 * Job estimates (company-admin-2 C20; BRD p11; T09): snapshots calculated by StcEngineService with the
 * published rule in force on the installation date, stored with inputs, rule versions, quantities by
 * component, rounding, user and time; optional external values; the plan fee shown separately;
 * comparison with the snapshot replaced; manual reconciliation with an independent second review.
 */
@Injectable()
export class EstimatesService {
  constructor(
    private readonly db: DbService,
    private readonly engine: StcEngineService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ reads

  async view(actor: Actor, jobId: string): Promise<JobEstimateResponse> {
    return this.db.tx(async (tx) => this.viewOf(tx, actor, await this.loadJob(tx, actor, jobId)));
  }

  async comparison(actor: Actor, jobId: string, snapshotId: string, againstId?: string): Promise<EstimateComparisonResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.loadJob(tx, actor, jobId);
      const snapshot = await this.snapshot(tx, job, snapshotId);
      const targetId = againstId ?? snapshot.previous_estimate_id;
      if (!targetId) throw new BusinessRuleError('NOTHING_TO_COMPARE', 'This snapshot did not replace another one.');
      const against = await this.snapshot(tx, job, targetId);
      const cmp = compareSnapshots(this.forComparison(against), this.forComparison(snapshot));
      return {
        snapshot: this.snapshotView(job, snapshot),
        against: this.snapshotView(job, against),
        components: cmp.components,
        previousTotal: cmp.previousTotal,
        newTotal: cmp.newTotal,
        changedInputs: cmp.changedInputs,
      };
    });
  }

  // ------------------------------------------------------------------ recalculation

  async recalculate(actor: Actor, jobId: string, dto: RecalculateEstimateDto): Promise<JobEstimateResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.loadJob(tx, actor, jobId, true);
      this.assertOpen(job);
      const { inputs, missing } = jobEstimateInputs(job);
      if (missing.length) {
        throw new BusinessRuleError('ESTIMATE_INPUTS_MISSING', `Add ${missing.map((m) => INPUT_LABELS[m] ?? m).join(', ')} before calculating the estimate.`, {
          fields: missing,
        });
      }
      const requested: Component[] = job.jobType === 'PVB' ? ['pv', 'battery'] : ['pv'];
      const pvInputs = { capacityKw: job.dcKw, deemingYears: job.deemingPeriodYears, systemClass: job.pvSystemClass, panelCount: job.panelCount };
      const batteryInputs = job.jobType === 'PVB' ? { usableKwh: job.batteryUsableKwh, configuration: job.batteryConfiguration } : null;
      const result = await this.engine.calculate(
        { state: job.state, postcode: job.postcode, pv: pvInputs, battery: batteryInputs },
        job.installationDate!,
        { allowIllustrative: true },
      );
      const id = randomUUID();
      const componentInputs: Record<Component, StcEstimateInputs> = {
        pv: { installationDate: job.installationDate!, state: job.state!, postcode: job.postcode!, ...pvInputs },
        battery: { installationDate: job.installationDate!, state: job.state!, ...(batteryInputs ?? {}) },
      };
      const components = await componentRowsFrom(tx, job.companyId, id, result, requested, componentInputs);
      const ok = (c: Component) => components.find((x) => x.component === c && x.status === 'ok');
      const unavailable = result.unavailable || components.some((c) => c.status === 'unavailable');
      const pvStcs = unavailable ? null : (ok('pv')?.quantity ?? null);
      const batteryStcs = unavailable ? null : job.jobType === 'PVB' ? (ok('battery')?.quantity ?? null) : null;
      const illustrative = components.some((c) => c.status === 'ok' && c.ruleIsIllustrative);
      await this.writeSnapshot(tx, actor, job, {
        id,
        status: unavailable ? 'unavailable' : 'current',
        basis: illustrative ? 'example_only' : 'verified_rule',
        inputs,
        pvStcs,
        batteryStcs,
        pvRuleVersionId: ok('pv')?.ruleVersionId ?? null,
        batteryRuleVersionId: ok('battery')?.ruleVersionId ?? null,
        pvRuleLabel: ok('pv')?.ruleLabel ?? null,
        batteryRuleLabel: ok('battery')?.ruleLabel ?? null,
        unavailableReason: unavailable ? (result.unavailable ? result.message : components.find((c) => c.status === 'unavailable')!.unavailableReason!) : null,
        reason: dto.reason?.trim() || null,
        components,
      });
      await this.audit.record(
        {
          action: unavailable ? 'estimate.unavailable' : 'estimate.calculated',
          entityType: 'stc_estimate',
          entityId: id,
          jobId: job.id,
          summary: unavailable
            ? `Estimate unavailable for ${job.jobNumber}`
            : `Calculated ${(pvStcs ?? 0) + (batteryStcs ?? 0)} STCs for ${job.jobNumber}${illustrative ? ' (example only)' : ''}`,
          after: { pvStcs, batteryStcs, rules: components.map((c) => c.ruleLabel ?? null).filter(Boolean), reason: dto.reason ?? null },
          module: 'estimates',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      return this.viewOf(tx, actor, await this.loadJob(tx, actor, jobId));
    });
  }

  /**
   * Supersedes the live snapshot (recording why it went stale), inserts the new one with its components
   * and comparison, carries the external values over and points the job at it.
   */
  private async writeSnapshot(
    tx: Tx,
    actor: Actor,
    job: EstimateJob,
    s: {
      id: string;
      status: 'current' | 'unavailable';
      basis: 'verified_rule' | 'example_only' | 'manual_reconciliation';
      inputs: StcEstimateInputs;
      pvStcs: number | null;
      batteryStcs: number | null;
      pvRuleVersionId: string | null;
      batteryRuleVersionId: string | null;
      pvRuleLabel: string | null;
      batteryRuleLabel: string | null;
      unavailableReason: string | null;
      reason: string | null;
      components: Array<typeof stcEstimateComponents.$inferInsert>;
    },
  ): Promise<void> {
    const live = await this.liveRow(tx, job);
    const now = new Date();
    const total = s.status === 'current' ? (s.pvStcs ?? 0) + (s.batteryStcs ?? 0) : null;
    if (live) await this.supersede(tx, job, live, now);
    const snapshotNo = await this.nextSnapshotNo(tx, job);
    const rate = live?.reference_rate_cents ?? null;
    await tx.insert(stcEstimates).values({
      id: s.id,
      companyId: job.companyId,
      jobId: job.id,
      jobVersion: job.materialVersion,
      kind: 'job',
      snapshotNo,
      status: s.status,
      basis: s.basis,
      pvRuleVersionId: s.pvRuleVersionId,
      batteryRuleVersionId: s.batteryRuleVersionId,
      pvRuleLabel: s.pvRuleLabel,
      batteryRuleLabel: s.batteryRuleLabel,
      inputs: s.inputs,
      pvStcs: s.status === 'current' ? s.pvStcs : null,
      batteryStcs: s.status === 'current' ? s.batteryStcs : null,
      totalStcs: total,
      unavailableReason: s.unavailableReason,
      referenceRateCents: rate,
      referenceSource: live?.reference_source ?? null,
      externalValueCents: externalValueCents(total, rate),
      installationPriceInclGstCents: live?.installation_price_incl_gst_cents ?? null,
      previousEstimateId: live?.id ?? null,
      comparison: live
        ? compareSnapshots(this.forComparison(live), {
            id: s.id,
            pvStcs: s.pvStcs,
            batteryStcs: s.batteryStcs,
            totalStcs: total,
            pvRuleLabel: s.pvRuleLabel,
            batteryRuleLabel: s.batteryRuleLabel,
            inputs: s.inputs,
          })
        : null,
      reason: s.reason,
      calculatedBy: actor.userId,
      calculatedAt: now,
    });
    if (s.components.length) await tx.insert(stcEstimateComponents).values(s.components);
    if (live) await tx.update(stcEstimates).set({ supersededByEstimateId: s.id }).where(eq(stcEstimates.id, live.id));
    await this.pointJobAt(tx, job, s.id, s.status, s.pvStcs, s.batteryStcs, now);
  }

  private async supersede(tx: Tx, job: EstimateJob, live: EstimateSqlRow, now: Date): Promise<void> {
    const stale = this.isStale(job, live);
    const change = stale ? await this.latestChange(tx, job, live) : null;
    await tx
      .update(stcEstimates)
      .set({
        status: 'superseded',
        supersededAt: now,
        invalidatedAt: stale ? (change?.changedAt ? new Date(change.changedAt) : (job.estimateUpdatedAt ?? now)) : null,
        invalidatedReason: stale ? (change?.reason ?? 'The job changed after this estimate.') : null,
        invalidatedByMaterialChangeId: stale ? (change?.materialChangeId ?? null) : null,
        updatedAt: now,
        rowVersion: sql`${stcEstimates.rowVersion} + 1`,
      })
      .where(eq(stcEstimates.id, live.id));
  }

  /** Job summary columns (C02 STC column, C09 card). Not a job edit: rowVersion is left alone. */
  private async pointJobAt(tx: Tx, job: EstimateJob, estimateId: string, status: 'current' | 'unavailable', pv: number | null, battery: number | null, now: Date): Promise<void> {
    const current = status === 'current';
    await tx
      .update(jobs)
      .set({
        currentEstimateId: estimateId,
        estimateStatus: status,
        estimatedStcs: current ? (pv ?? 0) + (battery ?? 0) : null,
        estimatedPvStcs: current ? pv : null,
        estimatedBatteryStcs: current ? battery : null,
        estimateUpdatedAt: now,
      })
      .where(eq(jobs.id, job.id));
  }

  // ------------------------------------------------------------------ external values

  async updateExternalValues(actor: Actor, jobId: string, dto: ExternalValuesDto): Promise<JobEstimateResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.loadJob(tx, actor, jobId, true);
      const live = await this.liveRow(tx, job);
      if (!live) throw new BusinessRuleError('NO_ESTIMATE', 'Calculate the estimate before adding external values.');
      if (live.row_version !== dto.expectedVersion) throw ConflictError.stale('estimate');
      const rate = dto.referenceRateCents ?? null;
      const source = dto.referenceSource?.trim() || null;
      if (rate !== null && !source) throw ValidationFailedError.field('referenceSource', 'Enter where the reference rate comes from.');
      const price = dto.installationPriceInclGstCents ?? null;
      const now = new Date();
      const after = { referenceRateCents: rate, referenceSource: source, installationPriceInclGstCents: price };
      const updated = await tx
        .update(stcEstimates)
        .set({
          referenceRateCents: rate,
          referenceSource: source,
          externalValueCents: externalValueCents(live.total_stcs, rate),
          installationPriceInclGstCents: price,
          externalValuesUpdatedBy: actor.userId,
          externalValuesUpdatedAt: now,
          updatedAt: now,
          rowVersion: sql`${stcEstimates.rowVersion} + 1`,
        })
        .where(and(eq(stcEstimates.id, live.id), eq(stcEstimates.rowVersion, dto.expectedVersion)))
        .returning({ id: stcEstimates.id });
      if (!updated.length) throw ConflictError.stale('estimate');
      await this.audit.recordChange(
        {
          action: 'estimate.external_values_updated',
          entityType: 'stc_estimate',
          entityId: live.id,
          jobId: job.id,
          summary: `Updated external values of ${job.jobNumber} snapshot v${live.snapshot_no}`,
          module: 'estimates',
          referenceDisplay: job.jobNumber,
        },
        { referenceRateCents: live.reference_rate_cents, referenceSource: live.reference_source, installationPriceInclGstCents: live.installation_price_incl_gst_cents },
        after,
        tx,
      );
      return this.viewOf(tx, actor, job);
    });
  }

  // ------------------------------------------------------------------ manual reconciliation (BRD p11)

  async reconcile(actor: Actor, jobId: string, dto: ReconcileEstimateDto): Promise<JobEstimateResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.loadJob(tx, actor, jobId, true);
      this.assertOpen(job);
      const battery = dto.batteryStcs ?? null;
      if (job.jobType === 'PVB' && battery === null) throw ValidationFailedError.field('batteryStcs', 'Enter the verified battery certificates.');
      if (job.jobType === 'PV' && battery !== null) throw ValidationFailedError.field('batteryStcs', 'This job has no battery.');
      const pending = firstRow(await tx.execute(sql`select 1 from stc_estimates where job_id = ${job.id} and kind = 'job' and status = 'pending_review'`));
      if (pending) throw new ConflictError('RECONCILIATION_PENDING', 'A manual reconciliation is already waiting for second review.');
      const live = await this.liveRow(tx, job);
      const { inputs } = jobEstimateInputs(job);
      const id = randomUUID();
      const total = dto.pvStcs + (battery ?? 0);
      const source = dto.source.trim();
      const label = 'Manual reconciliation';
      const recInputs: StcEstimateInputs = { ...inputs, pvQuantity: dto.pvStcs, ...(battery !== null ? { batteryQuantity: battery } : {}) };
      await tx.insert(stcEstimates).values({
        id,
        companyId: job.companyId,
        jobId: job.id,
        jobVersion: job.materialVersion,
        kind: 'job',
        snapshotNo: await this.nextSnapshotNo(tx, job),
        status: 'pending_review',
        basis: 'manual_reconciliation',
        pvRuleLabel: label,
        batteryRuleLabel: battery !== null ? label : null,
        inputs: recInputs,
        pvStcs: dto.pvStcs,
        batteryStcs: battery,
        totalStcs: total,
        previousEstimateId: live?.id ?? null,
        comparison: live
          ? compareSnapshots(this.forComparison(live), { id, pvStcs: dto.pvStcs, batteryStcs: battery, totalStcs: total, pvRuleLabel: label, batteryRuleLabel: battery !== null ? label : null, inputs: recInputs })
          : null,
        reconciliationReason: dto.reason.trim(),
        reconciliationSource: source,
        calculatedBy: actor.userId,
      });
      const rows: Array<typeof stcEstimateComponents.$inferInsert> = [
        { companyId: job.companyId, estimateId: id, component: 'pv', status: 'ok', quantity: dto.pvStcs, ruleLabel: label, referenceSourceName: source, inputs: { pvQuantity: dto.pvStcs } },
      ];
      if (battery !== null) {
        rows.push({ companyId: job.companyId, estimateId: id, component: 'battery', status: 'ok', quantity: battery, ruleLabel: label, referenceSourceName: source, inputs: { batteryQuantity: battery } });
      }
      await tx.insert(stcEstimateComponents).values(rows);
      await this.audit.record(
        {
          action: 'estimate.reconciliation_requested',
          entityType: 'stc_estimate',
          entityId: id,
          jobId: job.id,
          summary: `Recorded a manual reconciliation of ${total} STCs for ${job.jobNumber} for second review`,
          after: { pvStcs: dto.pvStcs, batteryStcs: battery, source },
          reason: dto.reason.trim(),
          module: 'estimates',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      return this.viewOf(tx, actor, job);
    });
  }

  async reviewReconciliation(actor: Actor, jobId: string, estimateId: string, dto: ReviewReconciliationDto): Promise<JobEstimateResponse> {
    const outcome = await this.db.tx(async (tx) => {
      const job = await this.loadJob(tx, actor, jobId, true);
      const row = await this.snapshot(tx, job, estimateId);
      if (row.status !== 'pending_review') throw new ConflictError('NOT_PENDING_REVIEW', 'This reconciliation has already been reviewed.');
      if (row.calculated_by === actor.userId) {
        throw new BusinessRuleError('SECOND_REVIEWER_REQUIRED', 'Someone other than the person who recorded the reconciliation must review it.');
      }
      const now = new Date();
      if (dto.decision === 'approve' && (row.job_version ?? 0) !== job.materialVersion) {
        // Recorded for an older revision: it no longer describes this job. Close it (committed) and refuse.
        await invalidatePendingReconciliations(tx, job.id, now, 'The job changed before the second review. Record a new reconciliation.');
        await this.audit.record(
          {
            action: 'estimate.reconciliation_invalidated',
            entityType: 'stc_estimate',
            entityId: row.id,
            jobId: job.id,
            summary: `Closed the manual reconciliation of ${job.jobNumber} (snapshot v${row.snapshot_no}): the job changed to revision ${job.materialVersion}`,
            module: 'estimates',
            referenceDisplay: job.jobNumber,
          },
          tx,
        );
        return 'stale' as const;
      }
      if (dto.decision === 'reject') {
        await tx
          .update(stcEstimates)
          .set({ status: 'rejected', secondReviewerId: actor.userId, secondReviewedAt: now, rejectionReason: dto.reason!.trim(), updatedAt: now, rowVersion: sql`${stcEstimates.rowVersion} + 1` })
          .where(eq(stcEstimates.id, row.id));
      } else {
        this.assertOpen(job);
        const live = await this.liveRow(tx, job);
        if (live) await this.supersede(tx, job, live, now);
        await tx
          .update(stcEstimates)
          .set({ status: 'current', secondReviewerId: actor.userId, secondReviewedAt: now, updatedAt: now, rowVersion: sql`${stcEstimates.rowVersion} + 1` })
          .where(eq(stcEstimates.id, row.id));
        if (live) await tx.update(stcEstimates).set({ supersededByEstimateId: row.id }).where(eq(stcEstimates.id, live.id));
        await this.pointJobAt(tx, job, row.id, 'current', row.pv_stcs, row.battery_stcs, now);
      }
      await this.audit.record(
        {
          action: dto.decision === 'approve' ? 'estimate.reconciliation_approved' : 'estimate.reconciliation_rejected',
          entityType: 'stc_estimate',
          entityId: row.id,
          jobId: job.id,
          summary: `${dto.decision === 'approve' ? 'Approved' : 'Rejected'} the manual reconciliation of ${job.jobNumber} (snapshot v${row.snapshot_no})`,
          reason: dto.reason?.trim() || null,
          module: 'estimates',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      return this.viewOf(tx, actor, await this.loadJob(tx, actor, jobId));
    });
    if (outcome === 'stale') throw new ConflictError('DOCUMENT_CHANGED', 'The job changed after this reconciliation was recorded. Record a new one for the current revision.');
    return outcome;
  }

  // ------------------------------------------------------------------ helpers

  async loadJob(tx: Tx, actor: Actor, jobId: string, lock = false): Promise<EstimateJob> {
    const row = firstRow<{
      id: string;
      company_id: string;
      job_number: string;
      name: string | null;
      status: string;
      job_type: 'PV' | 'PVB';
      installation_date: string | null;
      material_version: number;
      dc_kw: string | null;
      battery_usable_kwh: string | null;
      panel_count: number;
      deeming_period_years: number | null;
      pv_system_class: string | null;
      current_estimate_id: string | null;
      estimate_status: string;
      estimate_updated_at: Date | null;
      state: string | null;
      postcode: string | null;
      battery_configuration: string | null;
    }>(
      await tx.execute(sql`
        select j.id, j.company_id, j.job_number, j.name, j.status, j.job_type, j.installation_date::text as installation_date, j.material_version,
          j.dc_kw::text as dc_kw, j.battery_usable_kwh::text as battery_usable_kwh, j.panel_count, j.deeming_period_years, j.pv_system_class,
          j.current_estimate_id, j.estimate_status, j.estimate_updated_at, s.state, s.postcode,
          (select je.snapshot->>'supportedConfiguration' from job_equipment je
            where je.job_id = j.id and je.category = 'battery' and je.removed_at is null order by je.created_at limit 1) as battery_configuration
        from jobs j left join sites s on s.id = j.site_id
        where j.id = ${jobId} and j.company_id = ${actor.companyId!}
        ${lock ? sql`for update of j` : sql``}`),
    );
    if (!row) throw new NotFoundError('job', 'Job not found.');
    return {
      id: row.id,
      companyId: row.company_id,
      jobNumber: row.job_number,
      name: row.name,
      status: row.status,
      jobType: row.job_type,
      installationDate: row.installation_date,
      materialVersion: row.material_version,
      dcKw: row.dc_kw,
      batteryUsableKwh: row.battery_usable_kwh,
      panelCount: row.panel_count,
      deemingPeriodYears: row.deeming_period_years,
      pvSystemClass: row.pv_system_class,
      currentEstimateId: row.current_estimate_id,
      estimateStatus: row.estimate_status,
      estimateUpdatedAt: row.estimate_updated_at ? new Date(row.estimate_updated_at) : null,
      state: row.state,
      postcode: row.postcode,
      batteryConfiguration: row.battery_configuration,
    };
  }

  /** Approved, exported and cancelled jobs keep their estimate (a material change reopens review first). */
  private assertOpen(job: EstimateJob): void {
    if (job.status === 'cancelled') throw new BusinessRuleError('JOB_CLOSED', 'This job is cancelled. Its estimate can no longer change.');
    if (job.status === 'approved' || job.status === 'exported') {
      throw new BusinessRuleError('JOB_CLOSED', 'This job is approved. A material change reopens review before the estimate can change.');
    }
  }

  private async liveRow(tx: Tx, job: EstimateJob): Promise<EstimateSqlRow | null> {
    return (
      firstRow<EstimateSqlRow>(
        await tx.execute(sql`select ${ESTIMATE_SELECT} where e.job_id = ${job.id} and e.kind = 'job' and e.status in (${sql.join(LIVE_STATUSES.map((s) => sql`${s}`), sql`, `)}) limit 1`),
      ) ?? null
    );
  }

  private async snapshot(tx: Tx, job: EstimateJob, id: string): Promise<EstimateSqlRow> {
    const row = firstRow<EstimateSqlRow>(await tx.execute(sql`select ${ESTIMATE_SELECT} where e.id = ${id} and e.job_id = ${job.id} and e.kind = 'job'`));
    if (!row) throw new NotFoundError('estimate', 'Estimate not found.');
    return row;
  }

  private async nextSnapshotNo(tx: Tx, job: EstimateJob): Promise<number> {
    const row = firstRow<{ n: number }>(await tx.execute(sql`select coalesce(max(snapshot_no), 0)::int + 1 as n from stc_estimates where job_id = ${job.id} and kind = 'job'`));
    return row?.n ?? 1;
  }

  /** A current snapshot is stale when the job was edited after it (jobs.estimate_status or a newer revision). */
  private isStale(job: EstimateJob, row: Pick<EstimateSqlRow, 'id' | 'status' | 'job_version'>): boolean {
    if (row.status !== 'current') return row.status === 'invalidated';
    return (job.estimateStatus === 'invalidated' && job.currentEstimateId === row.id) || (row.job_version ?? 0) < job.materialVersion;
  }

  private async latestChange(tx: Tx, job: EstimateJob, row: Pick<EstimateSqlRow, 'job_version'>): Promise<EstimateInvalidation | null> {
    const mc = firstRow<{ id: string; fields: string[]; created_at: Date }>(
      await tx.execute(sql`
        select id, fields, created_at from job_material_changes
        where job_id = ${job.id} and to_version > ${row.job_version ?? 0} order by to_version desc limit 1`),
    );
    if (mc) {
      const labels = [...new Set(mc.fields.map((f) => FIELD_LABELS[f] ?? f))];
      return { reason: `${labels.join(', ')} changed`, changedAt: iso(mc.created_at), materialChangeId: mc.id };
    }
    return job.estimateStatus === 'invalidated' ? { reason: 'The job changed after this estimate', changedAt: iso(job.estimateUpdatedAt), materialChangeId: null } : null;
  }

  private forComparison(r: EstimateSqlRow) {
    return {
      id: r.id,
      pvStcs: r.pv_stcs,
      batteryStcs: r.battery_stcs,
      totalStcs: r.total_stcs,
      pvRuleLabel: r.pv_rule_label,
      batteryRuleLabel: r.battery_rule_label,
      inputs: r.inputs ?? {},
    };
  }

  snapshotView(job: EstimateJob, r: EstimateSqlRow): EstimateSnapshotView {
    const status = r.status === 'current' && this.isStale(job, r) ? 'invalidated' : r.status;
    return {
      id: r.id,
      snapshotNo: r.snapshot_no,
      status,
      basis: r.basis,
      jobVersion: r.job_version,
      pvStcs: r.pv_stcs,
      batteryStcs: r.battery_stcs,
      totalStcs: r.total_stcs,
      pvRuleLabel: r.pv_rule_label,
      batteryRuleLabel: r.battery_rule_label,
      unavailableReason: r.unavailable_reason,
      inputs: r.inputs ?? {},
      referenceRateCents: r.reference_rate_cents,
      referenceSource: r.reference_source,
      externalValueCents: r.external_value_cents,
      installationPriceInclGstCents: r.installation_price_incl_gst_cents,
      customerBalanceCents: r.installation_price_incl_gst_cents !== null && r.external_value_cents !== null ? r.installation_price_incl_gst_cents - r.external_value_cents : null,
      reason: r.reason,
      reconciliationReason: r.reconciliation_reason,
      reconciliationSource: r.reconciliation_source,
      rejectionReason: r.rejection_reason,
      calculatedBy: r.calculated_by,
      calculatedByName: r.calculated_by_name,
      calculatedAt: iso(r.calculated_at)!,
      secondReviewerName: r.second_reviewer_name,
      secondReviewedAt: iso(r.second_reviewed_at),
      previousEstimateId: r.previous_estimate_id,
      supersededAt: iso(r.superseded_at),
      rowVersion: r.row_version,
    };
  }

  private async viewOf(tx: Tx, actor: Actor, job: EstimateJob): Promise<JobEstimateResponse> {
    const all = rowsOf<EstimateSqlRow>(await tx.execute(sql`select ${ESTIMATE_SELECT} where e.job_id = ${job.id} and e.kind = 'job' order by e.snapshot_no desc`));
    const live = all.find((r) => (LIVE_STATUSES as readonly string[]).includes(r.status)) ?? null;
    const pending = all.find((r) => r.status === 'pending_review') ?? null;
    const comps = live
      ? rowsOf<{
          component: Component;
          status: 'ok' | 'unavailable';
          quantity: number | null;
          unrounded_quantity: string | null;
          rounding: { mode: string } | null;
          rule_version_id: string | null;
          rule_label: string | null;
          rule_set_code: string | null;
          rule_effective_from: string | null;
          rule_parameters_hash: string | null;
          rule_is_illustrative: boolean;
          reference_source_name: string | null;
          unavailable_reason: string | null;
          inputs: Record<string, unknown>;
          trace: Record<string, unknown> | null;
        }>(
          await tx.execute(sql`
            select component, status, quantity, unrounded_quantity::text as unrounded_quantity, rounding, rule_version_id, rule_label, rule_set_code,
              rule_effective_from::text as rule_effective_from, rule_parameters_hash, rule_is_illustrative, reference_source_name, unavailable_reason, inputs, trace
            from stc_estimate_components where estimate_id = ${live.id} order by case component when 'pv' then 0 else 1 end`),
        )
      : [];
    const components: EstimateComponentView[] = comps.map((c) => ({
      component: c.component,
      label: COMPONENT_LABELS[c.component],
      status: c.status,
      quantity: c.quantity,
      unroundedQuantity: c.unrounded_quantity,
      roundingMode: c.rounding?.mode ?? null,
      ruleVersionId: c.rule_version_id,
      ruleLabel: c.rule_label,
      ruleSetCode: c.rule_set_code,
      ruleEffectiveFrom: c.rule_effective_from,
      ruleParametersHash: c.rule_parameters_hash,
      ruleIsIllustrative: c.rule_is_illustrative,
      referenceSourceName: c.reference_source_name,
      unavailableReason: c.unavailable_reason,
      externalValueCents: live && live.status !== 'unavailable' ? externalValueCents(c.quantity, live.reference_rate_cents) : null,
      inputs: c.inputs ?? {},
      trace: c.trace,
    }));
    const stale = live ? this.isStale(job, live) : false;
    const invalidation = live && stale ? await this.latestChange(tx, job, live) : null;
    const plan = await currentPlan(tx, job.companyId);
    const usable = live && live.status !== 'unavailable';
    const { missing } = jobEstimateInputs(job);
    const closed = job.status === 'cancelled' || job.status === 'approved' || job.status === 'exported';
    const canReconcile = can(actor, 'estimates.reconcile');
    return {
      job: this.jobSummary(job),
      current: live ? this.snapshotView(job, live) : null,
      components,
      invalidation: stale ? (invalidation ?? { reason: 'The job changed after this estimate', changedAt: iso(job.estimateUpdatedAt), materialChangeId: null }) : null,
      fee: feeView(plan, usable ? live.pv_stcs : null, usable ? live.battery_stcs : null),
      history: all.map((r) => this.snapshotView(job, r)),
      pendingReconciliation: pending ? this.snapshotView(job, pending) : null,
      missingInputs: missing.map((field) => ({ field, label: INPUT_LABELS[field] ?? field })),
      actions: {
        canRecalculate: can(actor, 'estimates.calculate') && !closed && missing.length === 0,
        canEditExternalValues: can(actor, 'estimates.external_values') && !!live,
        canReconcile: canReconcile && !closed && !pending,
        canReviewReconciliation: canReconcile && !!pending && pending.calculated_by !== actor.userId,
        reviewBlockedReason: pending && pending.calculated_by === actor.userId ? 'Someone else must review the reconciliation you recorded.' : null,
      },
    };
  }

  private jobSummary(job: EstimateJob): EstimateJobSummary {
    return {
      id: job.id,
      jobNumber: job.jobNumber,
      name: job.name,
      status: job.status,
      jobType: job.jobType,
      installationDate: job.installationDate,
      siteState: job.state,
      sitePostcode: job.postcode,
      materialVersion: job.materialVersion,
    };
  }
}
