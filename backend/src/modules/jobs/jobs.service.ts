/*
 * Job lifecycle core (company-admin-1 §0.8–§0.9, C03–C06, C38; company-admin-2 C09). Owns the job row,
 * its customer and site links, validation, duplicates, cancellation, external registry status and
 * material changes (BRD p7, p10). Status changes go through transition(), which the database backs
 * with jobs_status_transition_guard. Exported for the assignments module: loadForAssignment(),
 * canTransition(), transition(), readiness() and validationFor().
 */
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { formatLongDate, localIsoDate, parseIsoDate } from '../../common/utils/dates';
import { haversineMetres } from '../../common/utils/geo';
import { RESTRICTED_COMPANY_STATUSES } from '../../common/auth/permissions';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  companyPartners,
  customers,
  jobDuplicateWarnings,
  jobEquipment,
  jobExternalStatusEvents,
  jobMaterialChanges,
  jobStateHistory,
  jobs,
  jobTeam,
  memberships,
  sites,
  stcEstimates,
} from '../../database/schema';
import {
  JOB_STATUS_TRANSITIONS,
  type JobMaterialChangeEntry,
  type JobStatus,
  type WizardStep,
  WIZARD_STEPS,
} from '../../database/schema/work';
import { TemplateService } from '../checklists/template.service';
import { AccessLogService } from '../audit/access-log.service';
import { CustomersService } from '../customers/customers.service';
import { readJobSettings, type JobSettings } from '../customers/settings';
import { SitesService, type SiteRow } from '../customers/sites.service';
import type { CustomerRow } from '../customers/customer-fields';
import { StcEngineService } from '../stc-rules/stc-engine.service';
import type { CancelJobDto, CreateJobDto, ExternalStatusDto, JobFieldsDto, PutJobCustomerDto, PutJobSiteDto, UpdateJobDto } from './dto/jobs.dto';
import type {
  AllowedAction,
  DuplicateRef,
  JobCustomerResult,
  JobDuplicates,
  JobMutationResult,
  JobSiteResult,
  JobSiteView,
  JobTotals,
  JobValidation,
  JobView,
  StatusHistory,
} from './dto/jobs.response';
import { JobListService } from './job-list.service';
import type { EquipmentLineRow, JobRow } from './job-types';
import { computeTotals } from './job-totals';
import { validateJob } from './job-validation';

/** Fields whose change does not create a new job revision (labels and office notes). */
const NON_MATERIAL_FIELDS = new Set(['name', 'reference', 'partnerId', 'retailerId', 'accountManagerMembershipId', 'notes', 'site.accessNotes', 'wizardStep']);

const STEP_OF_FIELD: Record<string, WizardStep> = {
  jobType: 'customer', name: 'customer', reference: 'customer', partnerId: 'customer', retailerId: 'customer', installationDate: 'customer', clientType: 'customer',
  accountManagerMembershipId: 'customer', gridConnection: 'site', nmi: 'site', meterNumber: 'site', gridApplicationRef: 'site',
};

const JOB_FIELD_KEYS = [
  'name', 'reference', 'partnerId', 'retailerId', 'accountManagerMembershipId', 'installationDate', 'clientType', 'gridConnection', 'nmi', 'meterNumber',
  'gridApplicationRef', 'classification', 'previousSystem', 'buildingStatus', 'propertyUse', 'storeys', 'mounting', 'deemingPeriodMode', 'deemingPeriodYears',
  'pvSystemClass', 'previousFailedClaim', 'previousFailedClaimNotes', 'multipleSystemsAtAddress', 'meterBoxSeparate', 'requiredBoardCount', 'coesRequired', 'notes',
] as const satisfies ReadonlyArray<keyof JobFieldsDto>;

const REFERENCE = /^[A-Za-z0-9 _/-]+$/;
const NMI = /^[A-Z0-9]{10,11}$/;
const METER = /^[A-Za-z0-9-]{1,20}$/;

const clean = (v: string | null | undefined) => {
  if (v === undefined || v === null) return null;
  const t = v.trim().replace(/\s+/g, ' ');
  return t.length ? t : null;
};
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Refines a draft's validation (see JobsService.registerValidationExtension). */
export type ValidationExtension = (tx: Tx, actor: Actor, job: JobRow, base: JobValidation) => Promise<JobValidation>;

export interface ChangeContext {
  reason?: string | null;
}

export interface StepReadiness {
  customer: boolean;
  site: boolean;
  equipment: boolean;
  details: boolean;
  /** Blocking issues of steps C03–C06, for the assignment screen. */
  blockingIssues: number;
}

@Injectable()
export class JobsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly accessLog: AccessLogService,
    private readonly customers: CustomersService,
    private readonly sites: SitesService,
    private readonly lists: JobListService,
    private readonly engine: StcEngineService,
    private readonly templates: TemplateService,
  ) {}

  // ================================================================== access
  /** A job the actor may read (company or assigned scope); 404 for anything else. */
  async loadForRead(tx: Tx, actor: Actor, jobId: string): Promise<JobRow> {
    const row = firstRow<{ id: string }>(await tx.execute(sql`select j.id from jobs j where j.id = ${jobId} and ${JobListService.scopeSql(actor)}`));
    if (!row) throw new NotFoundError('job', 'Job not found.');
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    return job!;
  }

  /**
   * A job the actor may edit: drafts need jobs.edit or (jobs.create and the actor started it); other
   * statuses need jobs.edit. Cancelled jobs are read-only. Checks expectedVersion when given.
   */
  async loadForEdit(tx: Tx, actor: Actor, jobId: string, expectedVersion?: number): Promise<JobRow> {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.companyId, actor.companyId!)))
      .for('update');
    if (!job) throw new NotFoundError('job', 'Job not found.');
    if (scopeOf(actor, 'jobs.read') === 'assigned' && !(await this.onTeam(tx, actor, jobId))) throw new NotFoundError('job', 'Job not found.');
    const canEdit = scopeOf(actor, 'jobs.edit') !== undefined;
    const canCreate = scopeOf(actor, 'jobs.create') !== undefined;
    if (job.status === 'draft' ? !(canEdit || (canCreate && job.createdBy === actor.userId)) : !canEdit) {
      throw new ForbiddenError('You don’t have permission to edit this job.');
    }
    if (job.status === 'cancelled') throw new BusinessRuleError('JOB_CANCELLED', 'This job was cancelled and can’t be changed.');
    if (expectedVersion !== undefined && job.rowVersion !== expectedVersion) throw ConflictError.stale('job');
    return job;
  }

  private async onTeam(tx: Tx, actor: Actor, jobId: string): Promise<boolean> {
    const row = firstRow(await tx.execute(sql`select 1 from job_team where job_id = ${jobId} and user_id = ${actor.userId} and status <> 'removed' limit 1`));
    return !!row;
  }

  // ================================================================== create (C03 first save)
  async create(actor: Actor, dto: CreateJobDto, idempotencyKey?: string): Promise<JobMutationResult> {
    return this.db.tx(async (tx) => {
      if (idempotencyKey) {
        const [existing] = await tx.select().from(jobs).where(and(eq(jobs.companyId, actor.companyId!), eq(jobs.createIdempotencyKey, idempotencyKey)));
        if (existing) return this.result(tx, actor, existing);
      }
      const plan = await this.lists.currentPlan(tx, actor.companyId!);
      if (plan && !plan.eligibleJobTypes.includes(dto.jobType)) {
        throw ValidationFailedError.field('jobType', dto.jobType === 'PVB' ? 'PV + battery isn’t included in your plan.' : 'PV jobs aren’t included in your plan.');
      }
      const settings = await readJobSettings(tx);
      const company = firstRow<{ settings: { defaultJobPrefix?: string; coesRequiredDefault?: boolean; defaultReviewerMembershipId?: string } | null }>(
        await tx.execute(sql`select settings from companies where id = ${actor.companyId!}`),
      );
      const { jobNumber, sequenceNo } = await this.issueNumber(tx, actor.companyId!, company?.settings?.defaultJobPrefix, settings);
      const { values, errors } = await this.normaliseFields(tx, actor, dto, null);
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);
      let customer: CustomerRow | null = null;
      if (dto.customerId) customer = await this.customers.load(tx, actor, dto.customerId);
      const [job] = await tx
        .insert(jobs)
        .values({
          ...values,
          companyId: actor.companyId!,
          jobNumber,
          jobSequenceNo: sequenceNo,
          jobType: dto.jobType,
          customerId: customer?.id ?? null,
          clientType: values.clientType ?? customer?.type ?? null,
          coesRequired: values.coesRequired ?? company?.settings?.coesRequiredDefault ?? true,
          reviewerMembershipId: company?.settings?.defaultReviewerMembershipId ?? null,
          classification: values.classification ?? 'new',
          wizardStep: 'customer',
          visitedSteps: ['customer'],
          createIdempotencyKey: idempotencyKey ?? null,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.insert(jobStateHistory).values({
        companyId: actor.companyId!,
        jobId: job!.id,
        fromStatus: null,
        toStatus: 'draft',
        materialVersion: 1,
        actorType: 'user',
        actorUserId: actor.userId,
        actorMembershipId: actor.membershipId ?? null,
      });
      await this.audit.record(
        { action: 'job.created', entityType: 'job', entityId: job!.id, jobId: job!.id, summary: `Started draft ${jobNumber}`, after: { jobNumber, jobType: dto.jobType }, module: 'jobs', referenceDisplay: jobNumber },
        tx,
      );
      return this.afterChange(tx, actor, job!);
    });
  }

  /** Issues the next job number from the tenant sequence (never reused, BRD p7). */
  private async issueNumber(tx: Tx, companyId: string, companyPrefix: string | undefined, settings: JobSettings): Promise<{ jobNumber: string; sequenceNo: number }> {
    const prefix = companyPrefix && /^[A-Z][A-Z0-9]{0,5}$/.test(companyPrefix) ? companyPrefix : settings.defaultNumberPrefix;
    await tx.execute(sql`insert into job_number_sequences (company_id, prefix, next_value) values (${companyId}, ${prefix}, ${settings.firstNumber}) on conflict (company_id) do nothing`);
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = firstRow<{ n: number; prefix: string }>(
        await tx.execute(sql`update job_number_sequences set next_value = next_value + 1, updated_at = now() where company_id = ${companyId} returning next_value - 1 as n, prefix`),
      );
      const n = row!.n;
      const number = `${row!.prefix}-${n}`;
      // Numbers already used (e.g. imported jobs) are skipped, never reused.
      const taken = firstRow(await tx.execute(sql`select 1 from jobs where company_id = ${companyId} and job_sequence_no = ${n} limit 1`));
      if (!taken) return { jobNumber: number, sequenceNo: n };
    }
    throw new ConflictError('JOB_NUMBER_UNAVAILABLE', 'A job number couldn’t be issued. Try again.');
  }

  // ================================================================== read model
  async get(actor: Actor, jobId: string): Promise<JobView> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForRead(tx, actor, jobId);
      return this.view(tx, actor, job, 'GET /jobs/:jobId');
    });
  }

  async view(tx: Tx, actor: Actor, job: JobRow, endpoint = 'GET /jobs/:jobId'): Promise<JobView> {
    const [customer] = job.customerId ? await tx.select().from(customers).where(eq(customers.id, job.customerId)) : [];
    const [site] = job.siteId ? await tx.select().from(sites).where(eq(sites.id, job.siteId)) : [];
    const lines = await this.activeLines(tx, job.id);
    const battery = lines.find((l) => l.category === 'battery');
    const names = rowsOf<{ kind: string; id: string; name: string | null }>(
      await tx.execute(sql`
        select 'partner' as kind, id, name from company_partners where id in (${job.partnerId ?? sql`null`}, ${job.retailerId ?? sql`null`})
        union all
        select 'member' as kind, m.id, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') from memberships m join users u on u.id = m.user_id where m.id = ${job.accountManagerMembershipId ?? sql`null`}`),
    );
    const nameOf = (id: string | null) => (id ? (names.find((n) => n.id === id)?.name ?? null) : null);
    const settings = await readJobSettings(tx);
    const canEdit = scopeOf(actor, 'jobs.edit') !== undefined;
    const siteView = site ? await this.siteView(tx, site, job.id) : null;
    if (siteView && (siteView.latitude !== null || siteView.addressLatitude !== null)) {
      await this.accessLog.record(
        { subjectType: 'job', subjectId: job.id, dataKinds: siteView.distanceFromAddressM !== null ? ['coordinates', 'distance'] : ['coordinates'], purpose: 'job_view', jobId: job.id, endpoint },
        tx,
      );
    }
    const label = settings.externalStatusOptions.find((o) => o.code === job.externalStatus)?.label;
    const dc = job.dcKw ? Number(job.dcKw) : 0;
    const ac = job.acKw ? Number(job.acKw) : 0;
    return {
      id: job.id,
      jobNumber: job.jobNumber,
      reference: job.reference,
      name: job.name,
      jobType: job.jobType,
      status: job.status,
      statusChangedAt: job.statusChangedAt.toISOString(),
      installationDate: job.installationDate,
      partner: job.partnerId ? { id: job.partnerId, name: nameOf(job.partnerId) } : null,
      retailer: job.retailerId ? { id: job.retailerId, name: nameOf(job.retailerId) } : null,
      accountManager: job.accountManagerMembershipId ? { memberId: job.accountManagerMembershipId, name: nameOf(job.accountManagerMembershipId) ?? 'Team member' } : null,
      clientType: job.clientType,
      customer: customer ? await this.customers.view(tx, actor, customer) : null,
      site: siteView,
      siteTimezone: site?.timezone ?? null,
      gridConnection: job.gridConnection,
      nmi: job.nmi ? (canEdit ? job.nmi : `${'•'.repeat(Math.max(0, job.nmi.length - 4))}${job.nmi.slice(-4)}`) : null,
      nmiMasked: !!job.nmi && !canEdit,
      meterNumber: job.meterNumber,
      gridApplicationRef: job.gridApplicationRef,
      classification: job.classification,
      previousSystem: job.previousSystem
        ? { description: job.previousSystem.description ?? null, installedYear: job.previousSystem.installedYear ?? null, capacityKw: job.previousSystem.capacityKw ?? null }
        : null,
      buildingStatus: job.buildingStatus,
      propertyUse: job.propertyUse,
      storeys: job.storeys,
      mounting: job.mounting,
      deemingPeriodMode: job.deemingPeriodMode,
      deemingPeriodYears: job.deemingPeriodYears,
      pvSystemClass: job.pvSystemClass,
      previousFailedClaim: job.previousFailedClaim,
      previousFailedClaimNotes: job.previousFailedClaimNotes,
      multipleSystemsAtAddress: job.multipleSystemsAtAddress,
      meterBoxSeparate: job.meterBoxSeparate,
      requiredBoardCount: job.requiredBoardCount,
      coesRequired: job.coesRequired,
      notes: job.notes,
      battery: {
        aggregatedControl: battery?.batteryAggregatedControl ?? null,
        defaultsChanged: battery?.batteryDefaultsChanged ?? null,
        changedSettings: battery?.batterySettings?.description ?? null,
      },
      totals: {
        dcKw: job.dcKw,
        acKw: job.acKw,
        dcAcRatio: dc > 0 && ac > 0 ? (dc / ac).toFixed(2) : null,
        batteryNominalKwh: job.batteryNominalKwh,
        batteryUsableKwh: job.batteryUsableKwh,
        panelCount: job.panelCount,
        inverterCount: job.inverterCount,
        batteryModuleCount: job.batteryModuleCount,
      },
      estimate: {
        status: job.estimateStatus,
        totalStcs: job.estimatedStcs,
        pvStcs: job.estimatedPvStcs,
        batteryStcs: job.estimatedBatteryStcs,
        reason: job.estimateStatus === 'invalidated' ? 'The job changed after the last estimate. Recalculate it.' : job.estimateStatus === 'unavailable' ? 'No applicable published rule for this job.' : null,
      },
      externalStatus: job.externalStatus
        ? { code: job.externalStatus, label: label ?? job.externalStatus, reference: job.externalReference, updatedAt: iso(job.externalStatusUpdatedAt) }
        : null,
      wizard: { step: job.wizardStep, completedSteps: job.completedSteps, visitedSteps: job.visitedSteps },
      validationStatus: job.validationStatus,
      missingRequiredCount: job.missingRequiredCount,
      cancellation: job.cancelledAt ? { at: job.cancelledAt.toISOString(), reasonCode: job.cancelReasonCode ?? 'other', reason: job.cancelReason } : null,
      version: job.rowVersion,
      revision: job.materialVersion,
      approvedRevision: job.approvedMaterialVersion,
      allowedActions: this.allowedActions(actor, job),
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };
  }

  private async siteView(tx: Tx, site: SiteRow, jobId: string): Promise<JobSiteView> {
    const confirmedBy = site.pinConfirmedBy
      ? firstRow<{ name: string | null }>(await tx.execute(sql`select nullif(btrim(concat_ws(' ', first_name, last_name)), '') as name from users where id = ${site.pinConfirmedBy}`))
      : undefined;
    const shared = firstRow(await tx.execute(sql`select 1 from jobs where site_id = ${site.id} and id <> ${jobId} and status <> 'cancelled' limit 1`));
    const distance =
      site.addressLatitude !== null && site.latitude !== null
        ? Math.round(haversineMetres({ lat: site.addressLatitude, lng: site.addressLongitude! }, { lat: site.latitude, lng: site.longitude! }))
        : null;
    return {
      id: site.id,
      unitType: site.unitType,
      unitNumber: site.unitNumber,
      streetNumber: site.streetNumber,
      streetName: site.streetName,
      streetType: site.streetType,
      suburb: site.suburb,
      state: site.state,
      postcode: site.postcode,
      formattedAddress: site.formattedAddress,
      timezone: site.timezone,
      addressLatitude: site.addressLatitude,
      addressLongitude: site.addressLongitude,
      latitude: site.latitude,
      longitude: site.longitude,
      pinVersion: site.pinVersion,
      pinStatus: site.pinStatus,
      pinSource: site.pinSource,
      pinConfirmedAt: iso(site.pinConfirmedAt),
      pinConfirmedByName: confirmedBy?.name ?? null,
      geocodeStatus: site.geocodeStatus,
      postalSameAsSite: site.postalSameAsSite,
      postalAddress: site.postalAddress
        ? { line1: site.postalAddress.line1, line2: site.postalAddress.line2 ?? null, suburb: site.postalAddress.suburb, state: site.postalAddress.state, postcode: site.postalAddress.postcode }
        : null,
      accessNotes: site.accessNotes,
      distanceFromAddressM: distance,
      sharedWithOtherJobs: !!shared,
    };
  }

  /** C09/C02 action availability (BRD p15): permission + state, with the reason when blocked by state. */
  allowedActions(actor: Actor, job: JobRow): Record<string, AllowedAction> {
    const has = (code: string) => scopeOf(actor, code) !== undefined;
    const restricted = !!actor.companyStatus && RESTRICTED_COMPANY_STATUSES.has(actor.companyStatus);
    const ok = (allowed: boolean, reason: string | null = null): AllowedAction => ({ allowed, reason: allowed ? null : reason });
    const cancelled = job.status === 'cancelled';
    const locked = job.status === 'approved' || job.status === 'exported';
    return {
      edit: ok(
        !cancelled && (has('jobs.edit') || (job.status === 'draft' && has('jobs.create') && job.createdBy === actor.userId)),
        cancelled ? 'This job was cancelled.' : 'You don’t have permission to edit this job.',
      ),
      editReopensReview: ok(locked, null),
      assign: ok(job.status === 'draft' && has('jobs.assign') && !restricted, restricted ? 'Your company is in restricted mode.' : job.status !== 'draft' ? 'Only draft jobs are assigned.' : 'You don’t have permission to assign jobs.'),
      cancel: ok(
        has('jobs.cancel') && JOB_STATUS_TRANSITIONS[job.status].includes('cancelled'),
        !has('jobs.cancel') ? 'You don’t have permission to cancel jobs.' : `A job that is ${job.status.replace('_', ' ')} can’t be cancelled.`,
      ),
      discardDraft: ok(job.status === 'draft' && has('jobs.cancel'), 'Only drafts can be discarded.'),
      setExternalStatus: ok(has('jobs.edit') && !cancelled && job.status !== 'draft', job.status === 'draft' ? 'Assign the job first.' : 'You don’t have permission to edit this job.'),
      viewActivity: ok(has('activity.read'), 'You don’t have permission to view activity.'),
      viewCustomer: ok(has('customers.read'), 'You don’t have permission to view customers.'),
    };
  }

  /** Stores the capacity summary of the active lines on the job (C02 columns, C09, C11). */
  async storeTotals(tx: Tx, jobId: string): Promise<JobTotals> {
    const totals = computeTotals(await this.activeLines(tx, jobId));
    await tx
      .update(jobs)
      .set({
        dcKw: totals.dcKw,
        acKw: totals.acKw,
        batteryNominalKwh: totals.batteryNominalKwh,
        batteryUsableKwh: totals.batteryUsableKwh,
        panelCount: totals.panelCount,
        inverterCount: totals.inverterCount,
        batteryModuleCount: totals.batteryModuleCount,
      })
      .where(eq(jobs.id, jobId));
    return totals;
  }

  async activeLines(tx: Tx, jobId: string): Promise<EquipmentLineRow[]> {
    return tx
      .select()
      .from(jobEquipment)
      .where(and(eq(jobEquipment.jobId, jobId), isNull(jobEquipment.removedAt)))
      .orderBy(jobEquipment.lineNo);
  }

  // ================================================================== autosave (PATCH /jobs/:jobId)
  private async normaliseFields(tx: Tx, actor: Actor, dto: JobFieldsDto, job: JobRow | null): Promise<{ values: Partial<typeof jobs.$inferInsert>; errors: FieldErrors }> {
    const errors: FieldErrors = {};
    const err = (f: string, m: string) => (errors[f] = [m]);
    const has = (k: string) => Object.prototype.hasOwnProperty.call(dto, k) && (dto as Record<string, unknown>)[k] !== undefined;
    const values: Partial<typeof jobs.$inferInsert> = {};
    if (has('name')) values.name = clean(dto.name);
    if (has('reference')) {
      const ref = clean(dto.reference);
      if (ref && !REFERENCE.test(ref)) err('reference', 'Use letters, numbers, spaces, hyphens, underscores or slashes.');
      else values.reference = ref;
    }
    for (const key of ['partnerId', 'retailerId'] as const) {
      if (!has(key)) continue;
      const id = dto[key] ?? null;
      if (id) {
        const kind = key === 'partnerId' ? 'partner' : 'retailer';
        const [p] = await tx.select().from(companyPartners).where(and(eq(companyPartners.id, id), eq(companyPartners.companyId, actor.companyId!)));
        if (!p || p.kind !== kind) err(key, kind === 'partner' ? 'Choose an authorised partner.' : 'Choose a solar retailer.');
        else if (p.status !== 'active' && job?.[key] !== id) err(key, `${p.name} is inactive. Choose another.`);
      }
      values[key] = id;
    }
    if (has('accountManagerMembershipId')) {
      const id = dto.accountManagerMembershipId ?? null;
      if (id) {
        const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.id, id), eq(memberships.companyId, actor.companyId!)));
        if (!m) err('accountManagerMembershipId', 'Choose a team member.');
      }
      values.accountManagerMembershipId = id;
    }
    if (has('installationDate')) {
      const raw = clean(dto.installationDate);
      if (raw && !parseIsoDate(raw)) err('installationDate', 'Enter the date as DD/MM/YYYY.');
      else values.installationDate = raw;
    }
    if (has('clientType')) values.clientType = dto.clientType ?? null;
    if (has('gridConnection')) values.gridConnection = dto.gridConnection ?? null;
    if (has('nmi')) {
      const nmi = clean(dto.nmi)?.replace(/\s+/g, '').toUpperCase() ?? null;
      if (nmi && !NMI.test(nmi)) err('nmi', 'The NMI must be 10 or 11 letters and numbers.');
      else values.nmi = nmi;
    }
    if (has('meterNumber')) {
      const m = clean(dto.meterNumber);
      if (m && !METER.test(m)) err('meterNumber', 'Use letters, numbers and hyphens only.');
      else values.meterNumber = m;
    }
    if (has('gridApplicationRef')) {
      const g = clean(dto.gridApplicationRef);
      if (g && g.length > 40) err('gridApplicationRef', 'Keep the reference under 40 characters.');
      else values.gridApplicationRef = g;
    }
    if (has('classification')) values.classification = dto.classification ?? null;
    if (has('previousSystem')) {
      const p = dto.previousSystem;
      const currentYear = Number(localIsoDate(new Date(), actor.companyTimezone).slice(0, 4));
      if (p?.installedYear && p.installedYear > currentYear) err('previousSystem.installedYear', `Enter a year from 1990 to ${currentYear}.`);
      values.previousSystem = p ? { description: clean(p.description) ?? undefined, installedYear: p.installedYear, capacityKw: p.capacityKw } : null;
    }
    for (const key of ['buildingStatus', 'propertyUse', 'storeys', 'mounting', 'deemingPeriodMode', 'deemingPeriodYears', 'previousFailedClaim', 'multipleSystemsAtAddress', 'meterBoxSeparate'] as const) {
      if (has(key)) (values as Record<string, unknown>)[key] = dto[key] ?? null;
    }
    if (has('pvSystemClass')) values.pvSystemClass = clean(dto.pvSystemClass);
    if (has('previousFailedClaimNotes')) values.previousFailedClaimNotes = clean(dto.previousFailedClaimNotes);
    if (has('requiredBoardCount')) values.requiredBoardCount = dto.requiredBoardCount!;
    if (has('coesRequired')) values.coesRequired = dto.coesRequired!;
    if (has('notes')) {
      const n = dto.notes === null || dto.notes === undefined ? null : dto.notes.trim() || null;
      if (n && n.length > 2000) err('notes', 'Keep this under 2,000 characters.');
      else values.notes = n;
    }
    // Deeming: "specified" needs years; "maximum" takes the rule's maximum on the installation date.
    if (values.deemingPeriodMode === 'specified' && !(values.deemingPeriodYears ?? job?.deemingPeriodYears)) err('deemingPeriodYears', 'Choose a deeming period.');
    if (values.deemingPeriodMode === null) values.deemingPeriodYears = null;
    return { values, errors };
  }

  async update(actor: Actor, jobId: string, dto: UpdateJobDto): Promise<JobMutationResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      const { values, errors } = await this.normaliseFields(tx, actor, dto, job);
      const changes: JobMaterialChangeEntry[] = [];
      if (dto.jobType && dto.jobType !== job.jobType) {
        const plan = await this.lists.currentPlan(tx, actor.companyId!);
        if (plan && !plan.eligibleJobTypes.includes(dto.jobType)) errors.jobType = [dto.jobType === 'PVB' ? 'PV + battery isn’t included in your plan.' : 'PV jobs aren’t included in your plan.'];
        values.jobType = dto.jobType;
      }
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);

      // Deeming "maximum" resolves to the rule's maximum years on the installation date.
      const mode = values.deemingPeriodMode !== undefined ? values.deemingPeriodMode : job.deemingPeriodMode;
      const date = values.installationDate !== undefined ? values.installationDate : job.installationDate;
      if (mode === 'maximum' && (values.deemingPeriodMode !== undefined || values.installationDate !== undefined)) {
        const site = job.siteId ? (await tx.select({ state: sites.state }).from(sites).where(eq(sites.id, job.siteId)))[0] : undefined;
        const pv = date ? await this.engine.ruleOptions('pv', date, site?.state ?? null, { allowIllustrative: true }) : null;
        values.deemingPeriodYears = pv?.available && pv.maxDeemingYears ? pv.maxDeemingYears : null;
        values.deemingRuleVersionId = pv?.available ? (pv.ruleVersionId ?? null) : null;
      }

      for (const key of [...JOB_FIELD_KEYS, 'jobType', 'deemingPeriodYears'] as const) {
        if (!(key in values)) continue;
        const before = (job as Record<string, unknown>)[key] ?? null;
        const after = (values as Record<string, unknown>)[key] ?? null;
        if (JSON.stringify(before) !== JSON.stringify(after) && !changes.some((c) => c.field === key)) changes.push({ field: key, step: STEP_OF_FIELD[key] ?? 'details', before, after });
      }

      // PV + battery → PV: battery lines are removed only with explicit confirmation.
      const lines = await this.activeLines(tx, job.id);
      const batteryLines = lines.filter((l) => l.category === 'battery');
      const nextType = values.jobType ?? job.jobType;
      if (nextType === 'PV' && batteryLines.length && job.jobType === 'PVB') {
        if (!dto.removeBatteryLines) {
          throw new BusinessRuleError('BATTERY_LINES_PRESENT', 'Switching to PV removes the battery from this job. Confirm to continue.', { lineIds: batteryLines.map((l) => l.id) });
        }
        const now = new Date();
        await tx
          .update(jobEquipment)
          .set({ removedAt: now, removedBy: actor.userId, removalReason: 'Job switched to PV', updatedAt: now, updatedBy: actor.userId })
          .where(inArray(jobEquipment.id, batteryLines.map((l) => l.id)));
        changes.push({ field: 'equipment.battery', step: 'equipment', before: batteryLines.map((l) => `${l.snapshot.brand} ${l.snapshot.model} × ${l.quantity}`), after: [] });
      }

      // C05 battery answers apply to every battery line.
      if (dto.battery) {
        const target = values.jobType === 'PV' ? [] : batteryLines;
        if (!target.length) throw ValidationFailedError.field('battery', 'Add a battery before answering the battery questions.');
        const b = dto.battery;
        const has = (k: keyof typeof b) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
        const first = target[0]!;
        const next = {
          batteryAggregatedControl: has('aggregatedControl') ? (b.aggregatedControl ?? null) : first.batteryAggregatedControl,
          batteryDefaultsChanged: has('defaultsChanged') ? (b.defaultsChanged ?? null) : first.batteryDefaultsChanged,
          batterySettings: has('changedSettings') ? (clean(b.changedSettings) ? { description: clean(b.changedSettings)! } : null) : first.batterySettings,
        };
        if (next.batteryDefaultsChanged === false) next.batterySettings = null;
        const before = { aggregatedControl: first.batteryAggregatedControl, defaultsChanged: first.batteryDefaultsChanged, changedSettings: first.batterySettings?.description ?? null };
        const after = { aggregatedControl: next.batteryAggregatedControl, defaultsChanged: next.batteryDefaultsChanged, changedSettings: next.batterySettings?.description ?? null };
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          await tx
            .update(jobEquipment)
            .set({ ...next, updatedAt: new Date(), updatedBy: actor.userId })
            .where(inArray(jobEquipment.id, target.map((l) => l.id)));
          changes.push({ field: 'battery', step: 'equipment', before, after });
        }
      }

      const extra: Partial<typeof jobs.$inferInsert> = {};
      if (dto.wizardStep) {
        extra.wizardStep = dto.wizardStep;
        if (!job.visitedSteps.includes(dto.wizardStep)) extra.visitedSteps = [...job.visitedSteps, dto.wizardStep];
      }
      const updated = await this.applyChanges(tx, actor, job, { ...values, ...extra }, changes, { reason: dto.reason });
      if (values.installationDate !== undefined && values.installationDate !== job.installationDate) await this.refreshEquipmentState(tx, updated);
      if (changes.some((c) => c.field === 'equipment.battery')) await this.storeTotals(tx, job.id);
      return this.afterChange(tx, actor, updated);
    });
  }

  /**
   * Writes job column changes with optimistic locking and handles material changes (BRD p10): after
   * assignment a reason is required, the revision bumps, a current estimate is invalidated, the job
   * package refreshes and approved/exported jobs reopen review.
   */
  async applyChanges(tx: Tx, actor: Actor, job: JobRow, set: Partial<typeof jobs.$inferInsert>, changes: JobMaterialChangeEntry[], ctx: ChangeContext = {}): Promise<JobRow> {
    const material = changes.filter((c) => !NON_MATERIAL_FIELDS.has(c.field));
    const now = new Date();
    const next: Partial<typeof jobs.$inferInsert> = { ...set };
    let reopened = false;
    if (material.length) {
      if (job.estimateStatus === 'current') {
        next.estimateStatus = 'invalidated';
        next.estimatedStcs = null;
        next.estimatedPvStcs = null;
        next.estimatedBatteryStcs = null;
        next.estimateUpdatedAt = now;
      }
      if (job.status !== 'draft') {
        const reason = ctx.reason?.trim();
        if (!reason) throw ValidationFailedError.field('reason', 'Explain why you’re changing this job.');
        next.materialVersion = job.materialVersion + 1;
        next.packageVersion = job.packageVersion + 1;
        next.packageUpdatedAt = now;
        if (job.status === 'approved' || job.status === 'exported') {
          next.status = 'in_review';
          next.reopenedAt = now;
          next.reopenedBy = actor.userId;
          next.reopenReason = reason;
          next.reviewStartedAt = now;
          next.reviewStartedBy = actor.userId;
          reopened = true;
        }
      }
    } else if (changes.length && job.status !== 'draft') {
      next.packageVersion = job.packageVersion + 1;
      next.packageUpdatedAt = now;
    }
    const rows = await tx
      .update(jobs)
      .set({ ...next, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${jobs.rowVersion} + 1` })
      .where(and(eq(jobs.id, job.id), eq(jobs.rowVersion, job.rowVersion)))
      .returning();
    if (!rows.length) throw ConflictError.stale('job');
    const updated = rows[0]!;
    if (material.length && job.status !== 'draft') {
      const reason = ctx.reason!.trim();
      // A manual reconciliation waiting for second review describes the previous revision: close it so it can
      // never be approved onto this one (estimates module, BRD p11). Closed as superseded with the reason kept.
      await tx.execute(sql`update stc_estimates set status = 'superseded', superseded_at = ${now}, invalidated_at = ${now}, updated_at = ${now}, row_version = row_version + 1,
          invalidated_reason = 'The job changed before the second review. Record a new reconciliation.'
        where job_id = ${job.id} and kind = 'job' and status = 'pending_review'`);
      const [materialChange] = await tx.insert(jobMaterialChanges).values({
        companyId: job.companyId,
        jobId: job.id,
        fromVersion: job.materialVersion,
        toVersion: job.materialVersion + 1,
        fields: material.map((c) => c.field),
        summary: `Changed ${material.map((c) => c.field).join(', ')}`.slice(0, 500),
        reason,
        changes: material,
        invalidated: job.estimateStatus === 'current' && job.currentEstimateId ? { estimateIds: [job.currentEstimateId] } : {},
        reopenedFromStatus: reopened ? job.status : null,
        changedBy: actor.userId,
        changedByMembershipId: actor.membershipId ?? null,
      }).returning({ id: jobMaterialChanges.id });
      // The live estimate snapshot is marked out of date with the change that caused it (C20 "Estimate out of date").
      if (job.estimateStatus === 'current' && job.currentEstimateId) {
        await tx
          .update(stcEstimates)
          .set({ status: 'invalidated', invalidatedAt: now, invalidatedReason: `Changed ${material.map((c) => c.field).join(', ')}`.slice(0, 500), invalidatedByMaterialChangeId: materialChange!.id, updatedAt: now, rowVersion: sql`${stcEstimates.rowVersion} + 1` })
          .where(and(eq(stcEstimates.id, job.currentEstimateId), eq(stcEstimates.status, 'current')));
      }
      await this.audit.record(
        {
          action: 'job.material_changed',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: `Changed ${job.jobNumber} to revision v${job.materialVersion + 1}`,
          before: Object.fromEntries(material.map((c) => [c.field, c.before])),
          after: Object.fromEntries(material.map((c) => [c.field, c.after])),
          reason,
          module: 'jobs',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      if (reopened) {
        await tx.insert(jobStateHistory).values({
          companyId: job.companyId,
          jobId: job.id,
          fromStatus: job.status,
          toStatus: 'in_review',
          materialVersion: job.materialVersion + 1,
          reasonCode: 'material_change',
          reason,
          actorType: 'user',
          actorUserId: actor.userId,
          actorMembershipId: actor.membershipId ?? null,
        });
        await this.audit.record(
          { action: 'job.reopened', entityType: 'job', entityId: job.id, jobId: job.id, summary: `Reopened review of ${job.jobNumber} after a material change`, before: { status: job.status }, after: { status: 'in_review' }, reason, module: 'jobs', referenceDisplay: job.jobNumber },
          tx,
        );
      }
    } else if (changes.length && job.status === 'draft' && changes.some((c) => c.field !== 'wizardStep')) {
      // Drafts autosave constantly: one compact entry per save.
      await this.audit.record(
        {
          action: 'job.updated',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: `Updated draft ${job.jobNumber} (${changes.map((c) => c.field).join(', ')})`.slice(0, 300),
          before: Object.fromEntries(changes.map((c) => [c.field, c.field === 'nmi' ? (c.before ? 'set' : null) : c.before])),
          after: Object.fromEntries(changes.map((c) => [c.field, c.field === 'nmi' ? (c.after ? 'set' : null) : c.after])),
          module: 'jobs',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
    } else if (changes.length) {
      await this.audit.record(
        { action: 'job.updated', entityType: 'job', entityId: job.id, jobId: job.id, summary: `Updated ${job.jobNumber} (${changes.map((c) => c.field).join(', ')})`, reason: ctx.reason ?? null, module: 'jobs', referenceDisplay: job.jobNumber },
        tx,
      );
    }
    return updated;
  }

  /** Recomputes validation, duplicates and the stored validation summary; returns { job, validation }. */
  async afterChange(tx: Tx, actor: Actor, job: JobRow): Promise<JobMutationResult> {
    await this.refreshDuplicates(tx, job);
    const validation = await this.validationFor(tx, actor, job);
    const completed = WIZARD_STEPS.filter((s) => validation.steps[s].complete);
    await tx
      .update(jobs)
      .set({
        validationStatus: validation.canAssign ? 'ready' : 'incomplete',
        missingRequiredCount: validation.missingRequiredCount,
        beforeApprovalCount: validation.beforeApproval.length,
        validationCheckedAt: new Date(),
        completedSteps: completed,
      })
      .where(eq(jobs.id, job.id));
    const [fresh] = await tx.select().from(jobs).where(eq(jobs.id, job.id));
    return { job: await this.view(tx, actor, fresh!, 'PATCH /jobs/:jobId'), validation };
  }

  private async result(tx: Tx, actor: Actor, job: JobRow): Promise<JobMutationResult> {
    return { job: await this.view(tx, actor, job), validation: await this.validationFor(tx, actor, job) };
  }

  // ================================================================== customer (PUT /jobs/:jobId/customer)
  async putCustomer(actor: Actor, jobId: string, dto: PutJobCustomerDto): Promise<JobCustomerResult> {
    if (!dto.customerId && !dto.customer) throw ValidationFailedError.field('customer', 'Choose an existing customer or enter the customer’s details.');
    return this.db.tx(async (tx) => {
      const job = await this.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      const changes: JobMaterialChangeEntry[] = [];
      const set: Partial<typeof jobs.$inferInsert> = {};
      let customer: CustomerRow;
      if (dto.customerId && dto.customerId !== job.customerId) {
        customer = await this.customers.load(tx, actor, dto.customerId);
        if (customer.archivedAt) throw new BusinessRuleError('CUSTOMER_ARCHIVED', 'This customer is archived. Choose another customer.');
        set.customerId = customer.id;
        set.clientType = customer.type;
        // The site must belong to the customer (jobs_customer_site_fk): detach a site of the old customer.
        if (job.siteId) set.siteId = null;
        changes.push({ field: 'customerId', step: 'customer', before: job.customerId, after: customer.id });
        if (dto.customer) customer = await this.updateLinkedCustomer(tx, actor, job, customer, dto);
      } else if (job.customerId) {
        customer = await this.customers.load(tx, actor, job.customerId);
        if (dto.customer) {
          const before = CustomersService.auditShape(customer);
          customer = await this.updateLinkedCustomer(tx, actor, job, customer, dto);
          const after = CustomersService.auditShape(customer);
          const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
          for (const k of changed) changes.push({ field: `customer.${k}`, step: 'customer', before: before[k], after: after[k] });
          if (customer.type !== job.clientType) set.clientType = customer.type;
        }
      } else {
        customer = await this.customers.create(tx, actor, dto.customer!, 'customer.');
        set.customerId = customer.id;
        set.clientType = customer.type;
        changes.push({ field: 'customerId', step: 'customer', before: null, after: customer.id });
      }
      // Contact edits are audited on the customer; only a different customer is a job revision input.
      const material = changes.filter((c) => c.field === 'customerId');
      const updated = await this.applyChanges(tx, actor, job, set, material, { reason: dto.reason });
      const result = await this.afterChange(tx, actor, updated);
      return { ...result, customer: await this.customers.view(tx, actor, customer) };
    });
  }

  /**
   * Updates the job's customer from the wizard. A customer with other non-draft jobs is shared history:
   * changing it needs customers.manage (C03 rule).
   */
  private async updateLinkedCustomer(tx: Tx, actor: Actor, job: JobRow, customer: CustomerRow, dto: PutJobCustomerDto): Promise<CustomerRow> {
    const others = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from jobs where customer_id = ${customer.id} and id <> ${job.id} and status not in ('draft', 'cancelled')`),
    );
    if ((others?.n ?? 0) > 0 && scopeOf(actor, 'customers.manage') === undefined) {
      throw new ForbiddenError('This customer is on other assigned jobs. Ask someone who can manage customers to change their details.', 'CUSTOMER_SHARED');
    }
    return this.customers.applyUpdate(tx, actor, customer, dto.customer!, null, 'customer.');
  }

  // ================================================================== site (PUT /jobs/:jobId/site)
  async putSite(actor: Actor, jobId: string, dto: PutJobSiteDto): Promise<JobSiteResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      if (!job.customerId) throw new BusinessRuleError('CUSTOMER_REQUIRED', 'Add the customer before the installation site.');
      const changes: JobMaterialChangeEntry[] = [];
      const set: Partial<typeof jobs.$inferInsert> = {};
      let site: SiteRow | null = job.siteId ? await this.sites.load(tx, actor, job.siteId) : null;
      if (dto.siteId && dto.siteId !== job.siteId) {
        const chosen = await this.sites.load(tx, actor, dto.siteId);
        if (chosen.customerId !== job.customerId) throw ValidationFailedError.field('siteId', 'Choose a site of this customer.');
        changes.push({ field: 'siteId', step: 'site', before: job.siteId, after: chosen.id });
        set.siteId = chosen.id;
        site = chosen;
      }
      const { siteId: _ignored, expectedVersion: _v, reason: _r, ...address } = dto;
      void _ignored;
      void _v;
      void _r;
      const hasAddress = Object.values(address).some((v) => v !== undefined);
      // A site that other live (not draft, not cancelled) jobs use is their history: an edit from this job never
      // rewrites it. The job gets its own copy of the site instead (copy-on-write); the other jobs keep theirs.
      if (site && hasAddress && SitesService.wouldChange(site, address)) {
        const shared = firstRow<{ n: number }>(
          await tx.execute(sql`select count(*)::int as n from jobs where site_id = ${site.id} and id <> ${job.id} and status not in ('draft', 'cancelled')`),
        );
        if ((shared?.n ?? 0) > 0) {
          const definedAddress = Object.fromEntries(Object.entries(address).filter(([, v]) => v !== undefined));
          const copy = await this.sites.saveForJob(tx, actor, job.customerId, null, { ...SitesService.inputOf(site), ...definedAddress });
          changes.push({ field: 'siteId', step: 'site', before: job.siteId, after: copy.site.id });
          if ((copy.site.formattedAddress ?? null) !== (site.formattedAddress ?? null)) {
            changes.push({ field: 'site.address', step: 'site', before: site.formattedAddress, after: copy.site.formattedAddress });
          }
          set.siteId = copy.site.id;
          site = copy.site;
          const updated = await this.applyChanges(tx, actor, job, set, changes, { reason: dto.reason });
          const result = await this.afterChange(tx, actor, updated);
          return { ...result, site: result.job.site! };
        }
      }
      if (hasAddress || !site) {
        const before = site ? { formattedAddress: site.formattedAddress, pin: site.latitude } : null;
        const saved = await this.sites.saveForJob(tx, actor, job.customerId, site, address);
        if (!site) {
          set.siteId = saved.site.id;
          changes.push({ field: 'siteId', step: 'site', before: null, after: saved.site.id });
        } else if (saved.addressChanged) {
          changes.push({ field: 'site.address', step: 'site', before: before?.formattedAddress ?? null, after: saved.site.formattedAddress });
        } else if (address.accessNotes !== undefined && (site.accessNotes ?? null) !== (saved.site.accessNotes ?? null)) {
          changes.push({ field: 'site.accessNotes', step: 'site', before: site.accessNotes, after: saved.site.accessNotes });
        }
        site = saved.site;
      }
      const updated = await this.applyChanges(tx, actor, job, set, changes, { reason: dto.reason });
      const result = await this.afterChange(tx, actor, updated);
      return { ...result, site: result.job.site! };
    });
  }

  // ================================================================== validation (GET /jobs/:jobId/validation, C38)
  async validation(actor: Actor, jobId: string): Promise<JobValidation> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForRead(tx, actor, jobId);
      return this.validationFor(tx, actor, job);
    });
  }

  /**
   * Other modules refine the job validation of drafts (the assignments module adds the full C07 team checks:
   * lead, declaration roles, credentials, group assignees, due times, arrival window). Registered in their
   * onModuleInit, so JobsModule needs no import of them (no module cycle).
   */
  private readonly validationExtensions: ValidationExtension[] = [];

  registerValidationExtension(extension: ValidationExtension): void {
    this.validationExtensions.push(extension);
  }

  /**
   * The validation shown by GET /jobs/:id/validation (C38), stored on the job for the lists (C02) and returned by
   * every wizard save: steps C03–C06 plus the registered refinements on drafts.
   */
  async validationFor(tx: Tx, actor: Actor, job: JobRow): Promise<JobValidation> {
    let validation = await this.baseValidationFor(tx, actor, job);
    if (job.status !== 'draft') return validation;
    for (const extension of this.validationExtensions) validation = await extension(tx, actor, job, validation);
    return validation;
  }

  /** Steps C03–C06 and the minimal team rule only (no extensions). */
  async baseValidationFor(tx: Tx, actor: Actor, job: JobRow): Promise<JobValidation> {
    const [customer] = job.customerId ? await tx.select().from(customers).where(eq(customers.id, job.customerId)) : [];
    const [site] = job.siteId ? await tx.select().from(sites).where(eq(sites.id, job.siteId)) : [];
    const lines = await this.activeLines(tx, job.id);
    const partners = await tx
      .select({ id: companyPartners.id, kind: companyPartners.kind, status: companyPartners.status })
      .from(companyPartners)
      .where(eq(companyPartners.companyId, job.companyId));
    const team = await tx.select({ jobRole: jobTeam.jobRole, status: jobTeam.status }).from(jobTeam).where(eq(jobTeam.jobId, job.id));
    const settings = await readJobSettings(tx);
    const plan = await this.lists.currentPlan(tx, job.companyId);
    const templateVersionId = await this.templates.effectiveVersionId(job.jobType, new Date(), tx);
    let deemingYearsOffered: number[] | null = null;
    let ruleMinPanels: number | null = null;
    let systemClassesOffered: string[] | null = null;
    if (job.installationDate) {
      const pv = await this.engine.ruleOptions('pv', job.installationDate, site?.state ?? null, { allowIllustrative: true });
      if (pv.available && pv.maxDeemingYears) deemingYearsOffered = Array.from({ length: pv.maxDeemingYears }, (_, i) => i + 1);
      ruleMinPanels = pv.validInputs?.minPanelCount ?? null;
      if (pv.available) systemClassesOffered = (pv.validInputs?.systemClasses ?? []).filter((c) => c.trim() !== '');
    }
    const duplicates = await this.duplicateRefs(tx, job);
    const referenceReusedOn = duplicates.filter((d) => d.kind === 'reference').map((d) => d.jobNumber);
    const today = localIsoDate(new Date(), settings.timezone);
    const outcome = validateJob({
      job,
      customer: customer ?? null,
      site: site ?? null,
      lines,
      partners,
      team,
      settings,
      today,
      eligibleJobTypes: plan?.eligibleJobTypes ?? null,
      restricted: !!actor.companyStatus && RESTRICTED_COMPANY_STATUSES.has(actor.companyStatus),
      templateAvailable: !!templateVersionId,
      deemingYearsOffered,
      systemClassesOffered,
      minPanelCount: ruleMinPanels ?? settings.minPanelCountWarning,
      openDuplicates: job.status === 'draft' ? duplicates.filter((d) => d.kind !== 'reference' && d.warningStatus === 'open').map((d) => ({ jobNumber: d.jobNumber, message: d.message })) : [],
      referenceReusedOn,
    });
    return {
      canAssign: outcome.canAssign,
      steps: outcome.steps,
      issues: outcome.issues,
      checks: outcome.checks,
      beforeApproval: outcome.beforeApproval,
      duplicates,
      missingRequiredCount: outcome.missingRequiredCount,
      checkedAt: new Date().toISOString(),
    };
  }

  /** Steps C03–C06 complete (assignment readiness for the assignments module). */
  async readiness(tx: Tx, actor: Actor, job: JobRow): Promise<StepReadiness> {
    const v = await this.baseValidationFor(tx, actor, job);
    return {
      customer: v.steps.customer.complete,
      site: v.steps.site.complete,
      equipment: v.steps.equipment.complete,
      details: v.steps.details.complete,
      blockingIssues: v.steps.customer.issueCount + v.steps.site.issueCount + v.steps.equipment.issueCount + v.steps.details.issueCount,
    };
  }

  // ================================================================== duplicates (BRD p7, C08)
  async duplicates(actor: Actor, jobId: string): Promise<JobDuplicates> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForRead(tx, actor, jobId);
      const refs = await this.duplicateRefs(tx, job);
      return {
        reference: refs.filter((r) => r.kind === 'reference'),
        siteDate: refs.filter((r) => r.kind === 'site_date'),
        similarEquipment: refs.filter((r) => r.kind === 'similar_equipment'),
      };
    });
  }

  /** Current matches of a job (computed live), with the stored acknowledgement state. */
  async duplicateRefs(tx: Tx, job: JobRow): Promise<DuplicateRef[]> {
    const settings = await readJobSettings(tx);
    const found = await this.findDuplicates(tx, job, settings);
    if (!found.length) return [];
    const stored = await tx
      .select({ duplicateJobId: jobDuplicateWarnings.duplicateJobId, kind: jobDuplicateWarnings.kind, status: jobDuplicateWarnings.status })
      .from(jobDuplicateWarnings)
      .where(eq(jobDuplicateWarnings.jobId, job.id));
    return found.map((d) => ({
      ...d,
      warningStatus: stored.find((s) => s.duplicateJobId === d.jobId && s.kind === d.kind)?.status === 'acknowledged' ? 'acknowledged' : 'open',
    }));
  }

  private async findDuplicates(tx: Tx, job: JobRow, settings: JobSettings): Promise<Omit<DuplicateRef, 'warningStatus'>[]> {
    const out: Omit<DuplicateRef, 'warningStatus'>[] = [];
    const base = { matchedOn: null, sharedModels: [] as string[], maxQuantityDifferencePercent: null, dateDifferenceDays: null };
    if (job.reference) {
      const rows = rowsOf<{ id: string; job_number: string; status: string; installation_date: string | null; short: string | null }>(
        await tx.execute(sql`select j.id, j.job_number, j.status, j.installation_date::text as installation_date, s.formatted_address as short
          from jobs j left join sites s on s.id = j.site_id
          where j.company_id = ${job.companyId} and j.id <> ${job.id} and j.status <> 'cancelled' and lower(j.reference) = lower(${job.reference}) order by j.job_sequence_no limit 10`),
      );
      for (const r of rows) {
        out.push({ ...base, jobId: r.id, jobNumber: r.job_number, kind: 'reference', status: r.status, installationDate: r.installation_date, siteShortAddress: r.short, message: `${job.reference} is already used on ${r.job_number}. Check this isn’t a duplicate.` });
      }
    }
    if (!job.installationDate) return out;
    const window = settings.duplicateDateWindowDays;
    if (job.siteId) {
      const rows = rowsOf<{ id: string; job_number: string; status: string; installation_date: string; diff: number; address: string | null }>(
        await tx.execute(sql`select j.id, j.job_number, j.status, j.installation_date::text as installation_date, abs(j.installation_date - ${job.installationDate}::date)::int as diff, s.formatted_address as address
          from jobs j join sites s on s.id = j.site_id
          where j.company_id = ${job.companyId} and j.id <> ${job.id} and j.status <> 'cancelled' and j.site_id = ${job.siteId}
            and j.installation_date between ${job.installationDate}::date - ${window}::int and ${job.installationDate}::date + ${window}::int
          order by j.job_sequence_no limit 10`),
      );
      for (const r of rows) {
        out.push({
          ...base,
          jobId: r.id,
          jobNumber: r.job_number,
          kind: 'site_date',
          status: r.status,
          installationDate: r.installation_date,
          siteShortAddress: r.address,
          dateDifferenceDays: r.diff,
          message: `${r.job_number} is booked at ${r.address ?? 'this site'} on ${formatLongDate(r.installation_date)}.`,
        });
      }
    }
    // Similar equipment at the same site or for the same customer within the date window (BRD p7-06).
    const lines = await this.activeLines(tx, job.id);
    if (lines.length && (job.siteId || job.customerId)) {
      const candidates = rowsOf<{ id: string; job_number: string; status: string; installation_date: string; diff: number; site_id: string | null; address: string | null }>(
        await tx.execute(sql`select j.id, j.job_number, j.status, j.installation_date::text as installation_date, abs(j.installation_date - ${job.installationDate}::date)::int as diff, j.site_id, s.formatted_address as address
          from jobs j left join sites s on s.id = j.site_id
          where j.company_id = ${job.companyId} and j.id <> ${job.id} and j.status <> 'cancelled'
            and (${job.siteId ? sql`j.site_id = ${job.siteId}` : sql`false`} or ${job.customerId ? sql`j.customer_id = ${job.customerId}` : sql`false`})
            and j.installation_date between ${job.installationDate}::date - ${window}::int and ${job.installationDate}::date + ${window}::int
          order by j.job_sequence_no limit 20`),
      );
      const tolerance = settings.duplicateEquipmentTolerancePercent;
      for (const c of candidates) {
        const theirs = await this.activeLines(tx, c.id);
        if (!theirs.length) continue;
        const mine = new Map(lines.map((l) => [l.productId, l]));
        const shared = theirs.filter((t) => mine.has(t.productId));
        if (!shared.length || shared.length !== theirs.length || shared.length !== lines.length) continue;
        let maxDiff = 0;
        for (const t of shared) {
          const m = mine.get(t.productId)!;
          const diff = (Math.abs(m.quantity - t.quantity) / Math.max(m.quantity, t.quantity)) * 100;
          maxDiff = Math.max(maxDiff, diff);
        }
        if (maxDiff > tolerance) continue;
        const matchedOn = job.siteId && c.site_id === job.siteId ? 'site' : 'customer';
        out.push({
          jobId: c.id,
          jobNumber: c.job_number,
          kind: 'similar_equipment',
          status: c.status,
          installationDate: c.installation_date,
          siteShortAddress: c.address,
          dateDifferenceDays: c.diff,
          matchedOn,
          sharedModels: shared.map((s) => `${s.snapshot.brand} ${s.snapshot.model}`),
          maxQuantityDifferencePercent: Math.round(maxDiff * 10) / 10,
          message: `${c.job_number} has the same equipment ${matchedOn === 'site' ? 'at this site' : 'for this customer'}${c.diff ? ` ${c.diff} day${c.diff === 1 ? '' : 's'} apart` : ' on the same date'}.`,
        });
      }
    }
    return out;
  }

  /** Persists the job's current duplicate pairs: new pairs open, vanished pairs clear, acknowledgements stay. */
  async refreshDuplicates(tx: Tx, job: JobRow): Promise<void> {
    const settings = await readJobSettings(tx);
    const found = job.status === 'cancelled' ? [] : await this.findDuplicates(tx, job, settings);
    const stored = await tx.select().from(jobDuplicateWarnings).where(eq(jobDuplicateWarnings.jobId, job.id));
    const now = new Date();
    for (const d of found) {
      const details = {
        ...(d.dateDifferenceDays !== null ? { dateDifferenceDays: d.dateDifferenceDays } : {}),
        ...(d.matchedOn ? { matchedOn: d.matchedOn as 'site' | 'customer' } : {}),
        ...(d.kind === 'similar_equipment' ? { maxQuantityDifferencePercent: d.maxQuantityDifferencePercent ?? 0 } : {}),
      };
      const existing = stored.find((s) => s.duplicateJobId === d.jobId && s.kind === d.kind);
      if (!existing) {
        await tx.insert(jobDuplicateWarnings).values({ companyId: job.companyId, jobId: job.id, duplicateJobId: d.jobId, kind: d.kind as 'reference', matchDetails: details });
      } else if (existing.status === 'cleared') {
        await tx.update(jobDuplicateWarnings).set({ status: 'open', clearedAt: null, matchDetails: details, updatedAt: now }).where(eq(jobDuplicateWarnings.id, existing.id));
      } else if (JSON.stringify(existing.matchDetails) !== JSON.stringify(details)) {
        await tx.update(jobDuplicateWarnings).set({ matchDetails: details, updatedAt: now }).where(eq(jobDuplicateWarnings.id, existing.id));
      }
    }
    for (const s of stored) {
      if (s.status !== 'cleared' && !found.some((d) => d.jobId === s.duplicateJobId && d.kind === s.kind)) {
        await tx.update(jobDuplicateWarnings).set({ status: 'cleared', clearedAt: now, updatedAt: now }).where(eq(jobDuplicateWarnings.id, s.id));
      }
    }
  }

  // ================================================================== equipment state (listing and snapshot status)
  /** Re-evaluates listing state and snapshot status of every active line against the installation date. */
  async refreshEquipmentState(tx: Tx, job: JobRow): Promise<void> {
    const lines = await this.activeLines(tx, job.id);
    if (!lines.length) return;
    const products = rowsOf<{ id: string; status: string; current_version_id: string | null; verification_status: string }>(
      await tx.execute(sql`select id, status, current_version_id, verification_status from products where id in (${sql.join(lines.map((l) => sql`${l.productId}`), sql`, `)})`),
    );
    const settingsRow = firstRow<{ value: unknown }>(await tx.execute(sql`select value from platform_settings where key = 'catalogue.expiringDays'`));
    const expiringDays = typeof settingsRow?.value === 'number' ? settingsRow.value : 90;
    const on = job.installationDate ?? localIsoDate(new Date());
    let allVerified = true;
    const now = new Date();
    for (const l of lines) {
      const p = products.find((x) => x.id === l.productId);
      const s = l.snapshot;
      let listing: EquipmentLineRow['listingState'];
      if (p?.status === 'retired') listing = 'retired';
      else if (s.expiresOn && s.expiresOn < on) listing = 'expired';
      else if (s.approvedOn && s.approvedOn > on) listing = 'not_yet_listed';
      else if (s.verificationStatus !== 'verified') listing = 'pending_verification';
      else if (s.expiresOn && (Date.parse(s.expiresOn) - Date.parse(on)) / 86_400_000 <= expiringDays) listing = 'expiring';
      else listing = 'active';
      const snapshotStatus: EquipmentLineRow['snapshotStatus'] = listing === 'expired' ? 'expired' : p?.current_version_id && p.current_version_id !== l.productVersionId ? 'stale' : 'valid';
      if (snapshotStatus !== 'valid' || listing === 'expired' || listing === 'retired' || listing === 'not_yet_listed' || listing === 'pending_verification') allVerified = false;
      if (listing !== l.listingState || snapshotStatus !== l.snapshotStatus || l.listingCheckedOn !== on) {
        await tx.update(jobEquipment).set({ listingState: listing, listingCheckedOn: on, listingCheckedAt: now, snapshotStatus }).where(eq(jobEquipment.id, l.id));
      }
    }
    await tx.update(jobs).set({ productVerified: allVerified, readModelUpdatedAt: now }).where(eq(jobs.id, job.id));
  }

  // ================================================================== cancel (discard draft, C03; cancel job)
  async cancel(actor: Actor, jobId: string, dto: CancelJobDto): Promise<JobMutationResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForRead(tx, actor, jobId);
      if (job.rowVersion !== dto.expectedVersion) throw ConflictError.stale('job');
      if (dto.reason === 'draft_discarded' && job.status !== 'draft') throw new BusinessRuleError('NOT_A_DRAFT', 'Only drafts can be discarded.');
      const note = dto.note?.trim() || null;
      if (dto.reason === 'other' && !note) throw ValidationFailedError.field('note', 'Explain why the job is cancelled.');
      const updated = await this.transition(tx, actor, job, 'cancelled', {
        reasonCode: dto.reason,
        reason: note,
        set: { cancelledAt: new Date(), cancelledBy: actor.userId, cancelReasonCode: dto.reason, cancelReason: note },
      });
      await this.refreshDuplicates(tx, updated);
      await this.audit.record(
        {
          action: 'job.cancelled',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: dto.reason === 'draft_discarded' ? `Discarded draft ${job.jobNumber}` : `Cancelled ${job.jobNumber}`,
          before: { status: job.status },
          after: { status: 'cancelled', reasonCode: dto.reason },
          reason: note,
          module: 'jobs',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      return this.result(tx, actor, updated);
    });
  }

  // ================================================================== status transitions (BRD p10)
  canTransition(from: JobStatus, to: JobStatus): boolean {
    return JOB_STATUS_TRANSITIONS[from].includes(to);
  }

  /**
   * Changes the job status with optimistic locking and records job_state_history (the database
   * trigger refuses anything outside JOB_STATUS_TRANSITIONS). `set` carries the lifecycle columns of
   * the target status (e.g. assignedAt/assignedBy, templateVersionId for assignment).
   */
  async transition(
    tx: Tx,
    actor: Actor,
    job: JobRow,
    to: JobStatus,
    opts: { reasonCode?: string | null; reason?: string | null; set?: Partial<typeof jobs.$inferInsert> } = {},
  ): Promise<JobRow> {
    if (!this.canTransition(job.status, to)) {
      throw new BusinessRuleError('STATUS_TRANSITION_NOT_ALLOWED', `A job that is ${job.status.replace(/_/g, ' ')} can’t move to ${to.replace(/_/g, ' ')}.`, { from: job.status, to });
    }
    const rows = await tx
      .update(jobs)
      .set({ ...(opts.set ?? {}), status: to, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${jobs.rowVersion} + 1` })
      .where(and(eq(jobs.id, job.id), eq(jobs.rowVersion, job.rowVersion), ne(jobs.status, to)))
      .returning();
    if (!rows.length) throw ConflictError.stale('job');
    await tx.insert(jobStateHistory).values({
      companyId: job.companyId,
      jobId: job.id,
      fromStatus: job.status,
      toStatus: to,
      materialVersion: rows[0]!.materialVersion,
      reasonCode: opts.reasonCode ?? null,
      reason: opts.reason ?? null,
      actorType: 'user',
      actorUserId: actor.userId,
      actorMembershipId: actor.membershipId ?? null,
    });
    return rows[0]!;
  }

  /** Loads a draft for the assignment flow (jobs.assign; 404 outside the tenant, 422 when not a draft). */
  async loadForAssignment(tx: Tx, actor: Actor, jobId: string, expectedVersion?: number): Promise<JobRow> {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.companyId, actor.companyId!)))
      .for('update');
    if (!job) throw new NotFoundError('job', 'Job not found.');
    if (expectedVersion !== undefined && job.rowVersion !== expectedVersion) throw ConflictError.stale('job');
    return job;
  }

  async statusHistory(actor: Actor, jobId: string): Promise<StatusHistory> {
    return this.db.tx(async (tx) => {
      await this.loadForRead(tx, actor, jobId);
      const rows = rowsOf<{ from_status: string | null; to_status: string; material_version: number; reason_code: string | null; reason: string | null; name: string | null; created_at: string | Date }>(
        await tx.execute(sql`select h.from_status, h.to_status, h.material_version, h.reason_code, h.reason, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name, h.created_at
          from job_state_history h left join users u on u.id = h.actor_user_id where h.job_id = ${jobId} order by h.created_at desc, h.id`),
      );
      return {
        items: rows.map((r) => ({
          fromStatus: r.from_status,
          toStatus: r.to_status,
          revision: r.material_version,
          reasonCode: r.reason_code,
          reason: r.reason,
          actorName: r.name,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      };
    });
  }

  // ================================================================== external registry status (C09, BRD p10)
  async setExternalStatus(actor: Actor, jobId: string, dto: ExternalStatusDto): Promise<JobView> {
    return this.db.tx(async (tx) => {
      const job = await this.loadForEdit(tx, actor, jobId, dto.expectedVersion);
      if (job.status === 'draft') throw new BusinessRuleError('JOB_NOT_ASSIGNED', 'Assign the job before recording an external status.');
      const settings = await readJobSettings(tx);
      const status = dto.status ?? null;
      if (status && !settings.externalStatusOptions.some((o) => o.code === status)) throw ValidationFailedError.field('status', 'Choose one of the listed statuses.');
      const reference = dto.externalReference === undefined ? job.externalReference : clean(dto.externalReference);
      if (status === job.externalStatus && reference === job.externalReference) return this.view(tx, actor, job);
      const now = new Date();
      const rows = await tx
        .update(jobs)
        .set({
          externalStatus: status,
          externalReference: status || reference ? reference : null,
          externalStatusUpdatedAt: status || reference ? now : null,
          externalStatusUpdatedBy: status || reference ? actor.userId : null,
          updatedAt: now,
          updatedBy: actor.userId,
          rowVersion: sql`${jobs.rowVersion} + 1`,
        })
        .where(and(eq(jobs.id, job.id), eq(jobs.rowVersion, job.rowVersion)))
        .returning();
      if (!rows.length) throw ConflictError.stale('job');
      await tx.insert(jobExternalStatusEvents).values({
        companyId: job.companyId,
        jobId: job.id,
        fromStatus: job.externalStatus,
        toStatus: status,
        externalReference: reference,
        note: dto.note?.trim() || null,
        changedBy: actor.userId,
      });
      await this.audit.record(
        {
          action: 'job.external_status_changed',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: `External status of ${job.jobNumber} set to ${settings.externalStatusOptions.find((o) => o.code === status)?.label ?? 'not recorded'}`,
          before: { externalStatus: job.externalStatus, externalReference: job.externalReference },
          after: { externalStatus: status, externalReference: reference },
          reason: dto.note?.trim() || null,
          module: 'jobs',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      return this.view(tx, actor, rows[0]!);
    });
  }
}

