/*
 * Job equipment lines (C05 wizard step, C11 read view; BRD p6–p7). Each line stores a dated snapshot of
 * one catalogue revision (CatalogueService.snapshot); later catalogue changes never alter the job, they
 * flag the line "stale" for review. Totals are computed from the snapshots and stored on the job.
 * Rule options come from the applicable published STC rule (StcEngineService), never from constants.
 */
import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, NotFoundError } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { jobEquipment, jobs, sites } from '../../database/schema';
import type { JobMaterialChangeEntry } from '../../database/schema/work';
import { CatalogueService } from '../catalogue/catalogue.service';
import { readJobSettings } from '../customers/settings';
import { StcEngineService } from '../stc-rules/stc-engine.service';
import type { AddEquipmentDto, RemoveEquipmentQueryDto, UpdateEquipmentDto } from './dto/jobs.dto';
import type { EquipmentLine, EquipmentMutationResult, EquipmentResponse, JobTotals, RuleOptions } from './dto/jobs.response';
import type { EquipmentLineRow, JobRow } from './job-types';
import { computeTotals, trimNumber } from './job-totals';
import { JobsService } from './jobs.service';

const CATEGORY_LABEL: Record<string, string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };

const NOT_ENTERED = { unit: 'Not entered', total: 'Not entered' };

function unitRating(l: EquipmentLineRow): { unit: string; total: string } {
  const s = l.snapshot;
  if (l.category === 'panel') {
    const w = Number(s.panelW);
    if (!(w > 0)) return NOT_ENTERED;
    return { unit: `${trimNumber(w, 1)} W`, total: `${trimNumber((w * l.quantity) / 1000, 3)} kW DC` };
  }
  if (l.category === 'inverter') {
    const kw = Number(s.nominalAcKw);
    if (!(kw > 0)) return NOT_ENTERED;
    return { unit: `${trimNumber(kw)} kW`, total: `${trimNumber(kw * l.quantity)} kW AC` };
  }
  const kwh = Number(s.usableKwh);
  if (!(kwh > 0)) return NOT_ENTERED;
  return { unit: `${trimNumber(kwh, 2)} kWh usable`, total: `${trimNumber(kwh * l.quantity, 2)} kWh` };
}

export function toLine(l: EquipmentLineRow): EquipmentLine {
  const s = l.snapshot;
  const { unit, total } = unitRating(l);
  const verificationStatus =
    l.listingState === 'retired'
      ? 'retired'
      : l.listingState === 'expired' || l.snapshotStatus === 'expired'
        ? 'expired_at_installation'
        : s.verificationStatus !== 'verified'
          ? 'pending_verification'
          : l.snapshotStatus === 'stale'
            ? 'stale_snapshot'
            : 'verified';
  const warnings: string[] = [];
  if (verificationStatus === 'pending_verification') warnings.push('Waiting for listing verification. Approval is held until it’s verified.');
  if (verificationStatus === 'stale_snapshot') warnings.push('A newer catalogue record exists. Review and update it.');
  if (verificationStatus === 'expired_at_installation') warnings.push('Not listed on the installation date.');
  if (verificationStatus === 'retired') warnings.push('This model is retired.');
  return {
    id: l.id,
    lineNo: l.lineNo,
    category: l.category,
    productId: l.productId,
    productVersionId: l.productVersionId,
    snapshot: {
      manufacturer: s.manufacturer,
      brand: s.brand,
      series: s.series,
      model: s.model,
      variant: s.variant,
      versionNo: s.versionNo,
      listingId: s.listingId,
      approvedOn: s.approvedOn,
      expiresOn: s.expiresOn,
      verificationStatus: s.verificationStatus,
      panelW: s.panelW,
      nominalAcKw: s.nominalAcKw,
      maxDcLoadingRatio: s.maxDcLoadingRatio,
      nominalKwh: s.nominalKwh,
      usableKwh: s.usableKwh,
      moduleCount: s.moduleCount,
      takenAt: s.takenAt,
    },
    snapshotStatus: l.snapshotStatus,
    listingState: l.listingState,
    quantity: l.quantity,
    unitRatingLabel: unit,
    totalLabel: total,
    verificationStatus,
    warnings,
  };
}

@Injectable()
export class JobEquipmentService {
  constructor(
    private readonly db: DbService,
    private readonly jobsService: JobsService,
    private readonly catalogue: CatalogueService,
    private readonly engine: StcEngineService,
  ) {}

  async list(actor: Actor, jobId: string): Promise<EquipmentResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForRead(tx, actor, jobId);
      const lines = await this.jobsService.activeLines(tx, job.id);
      const totals = computeTotals(lines);
      const validation = await this.jobsService.validationFor(tx, actor, job);
      const battery = lines.find((l) => l.category === 'battery');
      return {
        lines: lines.map(toLine),
        totals,
        battery: {
          aggregatedControl: battery?.batteryAggregatedControl ?? null,
          defaultsChanged: battery?.batteryDefaultsChanged ?? null,
          changedSettings: battery?.batterySettings?.description ?? null,
        },
        warnings: validation.issues.filter((i) => i.step === 'equipment'),
        version: job.rowVersion,
      };
    });
  }

  /** Stores the capacity summary of the active lines on the job (C02 columns, C09, C11). */
  private storeTotals(tx: Tx, jobId: string): Promise<JobTotals> {
    return this.jobsService.storeTotals(tx, jobId);
  }

  private async finish(tx: Tx, actor: Actor, job: JobRow, line: EquipmentLineRow | null): Promise<EquipmentMutationResult> {
    await this.jobsService.refreshEquipmentState(tx, job);
    const totals = await this.storeTotals(tx, job.id);
    const [fresh] = await tx.select().from(jobs).where(eq(jobs.id, job.id));
    const { validation, job: view } = await this.jobsService.afterChange(tx, actor, fresh!);
    const [freshLine] = line ? await tx.select().from(jobEquipment).where(eq(jobEquipment.id, line.id)) : [];
    return { line: freshLine ? toLine(freshLine) : null, totals, validation, version: view.version, revision: view.revision };
  }

  async add(actor: Actor, jobId: string, dto: AddEquipmentDto): Promise<EquipmentMutationResult> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      const on = job.installationDate ?? localIsoDate(new Date(), actor.companyTimezone);
      const sel = await this.catalogue.selectability(dto.productId, on, tx);
      if (!sel.selectable) throw new BusinessRuleError('LISTING_NOT_VALID', sel.reason ?? 'This model can’t be added to the job.', { state: sel.state });
      const snapshot = await this.catalogue.snapshot(sel.productVersionId, tx);
      if (snapshot.category === 'battery' && job.jobType === 'PV') {
        throw new BusinessRuleError('BATTERY_ON_PV_JOB', 'Switch the job to PV + battery before adding a battery.');
      }
      const [dup] = await tx
        .select({ id: jobEquipment.id })
        .from(jobEquipment)
        .where(and(eq(jobEquipment.jobId, job.id), eq(jobEquipment.productId, dto.productId), isNull(jobEquipment.removedAt)));
      if (dup) throw new BusinessRuleError('PRODUCT_ALREADY_ADDED', 'This model is already on the job. Change its quantity instead.', { lineId: dup.id });
      const next = firstRow<{ n: number }>(await tx.execute(sql`select coalesce(max(line_no), 0) + 1 as n from job_equipment where job_id = ${job.id}`));
      const [line] = await tx
        .insert(jobEquipment)
        .values({
          companyId: job.companyId,
          jobId: job.id,
          lineNo: next!.n,
          category: snapshot.category,
          productId: snapshot.productId,
          productVersionId: snapshot.productVersionId,
          snapshot,
          quantity: dto.quantity,
          addedInMaterialVersion: job.materialVersion + (job.status === 'draft' ? 0 : 1),
          createdBy: actor.userId,
          updatedBy: actor.userId,
          ...(snapshot.category === 'battery' ? await this.batteryDefaults(tx, job.id) : {}),
        })
        .returning();
      const change: JobMaterialChangeEntry = { field: `equipment.line${line!.lineNo}`, step: 'equipment', before: null, after: `${snapshot.brand} ${snapshot.model} × ${dto.quantity}` };
      const updated = await this.jobsService.applyChanges(tx, actor, job, {}, [change], { reason: dto.reason });
      return this.finish(tx, actor, updated, line!);
    });
  }

  /** New battery lines inherit the answers already given for the job's other battery lines. */
  private async batteryDefaults(tx: Tx, jobId: string): Promise<Partial<typeof jobEquipment.$inferInsert>> {
    const [b] = await tx
      .select()
      .from(jobEquipment)
      .where(and(eq(jobEquipment.jobId, jobId), eq(jobEquipment.category, 'battery'), isNull(jobEquipment.removedAt)))
      .limit(1);
    return b ? { batteryAggregatedControl: b.batteryAggregatedControl, batteryDefaultsChanged: b.batteryDefaultsChanged, batterySettings: b.batterySettings } : {};
  }

  private async loadLine(tx: Tx, jobId: string, lineId: string): Promise<EquipmentLineRow> {
    const [line] = await tx
      .select()
      .from(jobEquipment)
      .where(and(eq(jobEquipment.id, lineId), eq(jobEquipment.jobId, jobId), isNull(jobEquipment.removedAt)));
    if (!line) throw new NotFoundError('equipment line', 'Equipment line not found.');
    return line;
  }

  async update(actor: Actor, jobId: string, lineId: string, dto: UpdateEquipmentDto): Promise<EquipmentMutationResult> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      const line = await this.loadLine(tx, job.id, lineId);
      const set: Partial<typeof jobEquipment.$inferInsert> = {};
      const changes: JobMaterialChangeEntry[] = [];
      if (dto.quantity !== undefined && dto.quantity !== line.quantity) {
        set.quantity = dto.quantity;
        changes.push({ field: `equipment.line${line.lineNo}.quantity`, step: 'equipment', before: line.quantity, after: dto.quantity });
      }
      if (dto.refreshSnapshot) {
        const current = await this.catalogue.currentRevision(line.productId, tx);
        if (current.version.id !== line.productVersionId) {
          const on = job.installationDate ?? localIsoDate(new Date(), actor.companyTimezone);
          const sel = await this.catalogue.selectability(line.productId, on, tx);
          if (!sel.selectable) throw new BusinessRuleError('LISTING_NOT_VALID', sel.reason ?? 'The current catalogue record can’t be used on this job.', { state: sel.state });
          const snapshot = await this.catalogue.snapshot(current.version.id, tx);
          set.productVersionId = snapshot.productVersionId;
          set.snapshot = snapshot;
          set.snapshotTakenAt = new Date();
          set.snapshotRefreshedAt = new Date();
          set.snapshotRefreshedBy = actor.userId;
          set.snapshotStatus = 'valid';
          changes.push({ field: `equipment.line${line.lineNo}.revision`, step: 'equipment', before: line.snapshot.versionNo, after: snapshot.versionNo });
        }
      }
      if (Object.keys(set).length) await tx.update(jobEquipment).set({ ...set, updatedAt: new Date(), updatedBy: actor.userId, rowVersion: sql`${jobEquipment.rowVersion} + 1` }).where(eq(jobEquipment.id, line.id));
      const updated = await this.jobsService.applyChanges(tx, actor, job, {}, changes, { reason: dto.reason });
      return this.finish(tx, actor, updated, line);
    });
  }

  async remove(actor: Actor, jobId: string, lineId: string, q: RemoveEquipmentQueryDto): Promise<EquipmentMutationResult> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForEdit(tx, actor, jobId, q.expectedVersion);
      const line = await this.loadLine(tx, job.id, lineId);
      const now = new Date();
      await tx
        .update(jobEquipment)
        .set({ removedAt: now, removedBy: actor.userId, removalReason: q.reason?.trim() || 'Removed in the job wizard', updatedAt: now, updatedBy: actor.userId })
        .where(eq(jobEquipment.id, line.id));
      const change: JobMaterialChangeEntry = { field: `equipment.line${line.lineNo}`, step: 'equipment', before: `${line.snapshot.brand} ${line.snapshot.model} × ${line.quantity}`, after: null };
      const updated = await this.jobsService.applyChanges(tx, actor, job, {}, [change], { reason: q.reason });
      const result = await this.finish(tx, actor, updated, null);
      return result;
    });
  }

  // ------------------------------------------------------------------ rule options (C05, C06)
  async ruleOptions(actor: Actor, jobId: string): Promise<RuleOptions> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForRead(tx, actor, jobId);
      const [site] = job.siteId ? await tx.select({ state: sites.state }).from(sites).where(eq(sites.id, job.siteId)) : [];
      const settings = await readJobSettings(tx);
      const lines = await this.jobsService.activeLines(tx, job.id);
      const panelCount = lines.filter((l) => l.category === 'panel').reduce((n, l) => n + l.quantity, 0);
      const settingMin = settings.minPanelCountWarning;
      if (!job.installationDate) {
        const min = settingMin !== null ? { value: settingMin, source: 'setting' } : null;
        return {
          available: false,
          reason: 'installation_date_required',
          message: 'Enter the installation date to see the options of the applicable rule.',
          ruleVersion: null,
          deemingPeriods: [],
          systemClasses: [],
          maxEligibleKw: null,
          minPanelCount: min,
          panelCount,
          panelCountWarning: min && panelCount > 0 && panelCount < min.value ? `This system has ${panelCount} panels, below the minimum of ${min.value}.` : null,
          battery: null,
        };
      }
      const pv = await this.engine.ruleOptions('pv', job.installationDate, site?.state ?? null, { allowIllustrative: true });
      const ruleMin = pv.available ? (pv.validInputs?.minPanelCount ?? null) : null;
      const min = ruleMin !== null ? { value: ruleMin, source: 'rule' } : settingMin !== null ? { value: settingMin, source: 'setting' } : null;
      const max = pv.available ? (pv.maxDeemingYears ?? null) : null;
      const deemingPeriods = max
        ? [
            { mode: 'maximum', years: max, label: `Maximum (${max} year${max === 1 ? '' : 's'})` },
            ...Array.from({ length: max - 1 }, (_, i) => ({ mode: 'specified', years: i + 1, label: `${i + 1} year${i === 0 ? '' : 's'}` })),
          ]
        : [];
      let battery: RuleOptions['battery'] = null;
      if (job.jobType === 'PVB') {
        const b = await this.engine.ruleOptions('battery', job.installationDate, site?.state ?? null, { allowIllustrative: true });
        battery = {
          available: b.available,
          reason: b.reason ?? null,
          message: b.message ?? null,
          ruleVersion: b.available && b.ruleVersionId ? { id: b.ruleVersionId, versionNo: b.versionNo!, isIllustrative: !!b.isIllustrative } : null,
          minUsableKwh: b.validInputs?.minUsableKwh ?? null,
          maxUsableKwh: b.validInputs?.maxUsableKwh ?? null,
          configurations: b.validInputs?.configurations ?? [],
        };
      }
      return {
        available: pv.available,
        reason: pv.reason ?? null,
        message: pv.message ?? null,
        ruleVersion: pv.available && pv.ruleVersionId ? { id: pv.ruleVersionId, versionNo: pv.versionNo!, isIllustrative: !!pv.isIllustrative } : null,
        deemingPeriods,
        systemClasses: pv.validInputs?.systemClasses ?? [],
        maxEligibleKw: pv.validInputs?.maxEligibleKw ?? null,
        minPanelCount: min,
        panelCount,
        panelCountWarning: min && panelCount > 0 && panelCount < min.value ? `This system has ${panelCount} panels, below the minimum of ${min.value}. Check the quantity.` : null,
        battery,
      };
    });
  }
}
