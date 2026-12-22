import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, PILOT_MEASURES, pilotMeasureBaselines, type PilotMeasure } from '../../database/schema';
import { platformTimezone, platformToday, userNames } from '../plans/plan-settings';
import type { BaselineListQueryDto, DecideBaselineDto, RecordBaselineDto, ReportFiltersDto } from './dto/platform-reports.dto';
import type { PilotBaseline, PilotMeasureList, PilotMeasureRow } from './dto/platform-reports.response';
import { REPORTS_MAX_MONTHS } from './platform-reports.service';
import { resolveReportPeriod } from './report-period';

type BaselineRow = typeof pilotMeasureBaselines.$inferSelect;

/** BRD p2 pilot measures, labels and the unit each is reported in. */
export const PILOT_MEASURE_INFO: Record<PilotMeasure, { label: string; unit: string; source: string }> = {
  first_pass_approval_rate: { label: 'First-pass approval rate', unit: 'percent', source: 'Company operations reports (C27): review decisions are tenant data.' },
  incomplete_serial_sets_per_job: { label: 'Incomplete serial sets per job', unit: 'per_job', source: 'Company operations reports (C27): serial records are tenant data.' },
  returns_by_reason: { label: 'Returns by reason', unit: 'count', source: 'Company operations reports (C27): review returns are tenant data.' },
  median_assignment_to_export_hours: { label: 'Median assignment to export (hours)', unit: 'hours', source: 'Company operations reports (C27).' },
  upload_retries: { label: 'Upload retries', unit: 'count', source: 'Company operations reports (C27): upload sessions are tenant data.' },
  paid_units: { label: 'Paid units', unit: 'units', source: 'Billing events settled in the range (S19 Paid STCs).' },
  duplicate_charges: { label: 'Duplicate charges', unit: 'count', source: 'Reconciliation items opened as duplicate charges in the range.' },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pilot measure baselines (BRD p2 "Establish a baseline for each pilot measure"): platform staff record a
 * baseline for a measure over a baseline period (platform-wide or for one company); a different person
 * approves it (Operations) and the approved baseline supersedes the previous one. S19 shows the approved
 * baseline beside the value for the selected range where the platform can compute it.
 */
@Injectable()
export class PilotMeasuresService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async measures(f: ReportFiltersDto): Promise<PilotMeasureList> {
    return this.db.tx(async (tx) => {
      const tz = await platformTimezone(tx);
      const period = resolveReportPeriod(f.from, f.to, await platformToday(tx), REPORTS_MAX_MONTHS);
      const companyId = f.companyId ?? null;
      const rows = await tx
        .select()
        .from(pilotMeasureBaselines)
        .where(companyId ? sql`${pilotMeasureBaselines.companyId} = ${companyId}::uuid or ${pilotMeasureBaselines.companyId} is null` : isNull(pilotMeasureBaselines.companyId))
        .orderBy(desc(pilotMeasureBaselines.createdAt));
      const views = await this.views(tx, rows);
      const lo = sql`((${period.from}::date)::timestamp at time zone ${tz})`;
      const hi = sql`(((${period.to}::date) + 1)::timestamp at time zone ${tz})`;
      const [paid] = rowsOf<{ units: number | string; events: number }>(
        await tx.execute(sql`select coalesce(sum(paid_units), 0)::bigint as units, count(*)::int as events from billing_events
          where paid_at is not null and paid_units > 0 and paid_at >= ${lo} and paid_at < ${hi}
            and (${companyId}::uuid is null or company_id = ${companyId}::uuid)`),
      );
      const [dups] = rowsOf<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from reconciliation_items
          where reason = 'duplicate' and created_at >= ${lo} and created_at < ${hi} and (${companyId}::uuid is null or company_id = ${companyId}::uuid)`),
      );
      const current: Partial<Record<PilotMeasure, { value: number; sample: number | null }>> = {
        paid_units: { value: Number(paid.units), sample: Number(paid.events) },
        duplicate_charges: { value: Number(dups.n), sample: null },
      };
      const items: PilotMeasureRow[] = PILOT_MEASURES.map((measure) => {
        const info = PILOT_MEASURE_INFO[measure];
        const approved = views.filter((v) => v.measure === measure && v.status === 'approved' && v.dimension === null);
        // The company's own approved baseline wins over the platform-wide one.
        const baseline = approved.find((v) => companyId && v.companyId === companyId) ?? approved.find((v) => v.companyId === null) ?? null;
        const now = current[measure];
        return {
          measure,
          label: info.label,
          unit: baseline?.unit ?? info.unit,
          baseline,
          current: now ? now.value : null,
          currentSampleSize: now ? now.sample : null,
          currentSource: info.source,
          proposedCount: views.filter((v) => v.measure === measure && v.status === 'proposed').length,
        };
      });
      return { range: { from: period.from, to: period.to, timeZone: tz }, items };
    });
  }

  async list(q: BaselineListQueryDto): Promise<PilotBaseline[]> {
    return this.db.tx(async (tx) => {
      const conditions = [];
      if (q.status) conditions.push(eq(pilotMeasureBaselines.status, q.status));
      if (q.companyId) conditions.push(eq(pilotMeasureBaselines.companyId, q.companyId));
      const rows = await tx
        .select()
        .from(pilotMeasureBaselines)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(pilotMeasureBaselines.createdAt))
        .limit(200);
      return this.views(tx, rows);
    });
  }

  async record(dto: RecordBaselineDto): Promise<PilotBaseline> {
    const actor = RequestContext.requireActor();
    if (dto.periodEnd < dto.periodStart) throw ValidationFailedError.field('periodEnd', 'The end date must be on or after the start date.');
    if (dto.measure === 'returns_by_reason' && !dto.dimension) throw ValidationFailedError.field('dimension', 'Enter the return reason this baseline counts.');
    return this.db.tx(async (tx) => {
      const today = await platformToday(tx);
      if (dto.periodEnd > today) throw ValidationFailedError.field('periodEnd', 'A baseline period must have ended.');
      if (dto.companyId) {
        const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, dto.companyId));
        if (!company) throw ValidationFailedError.field('companyId', "We can't find this company.");
      }
      const [row] = await tx
        .insert(pilotMeasureBaselines)
        .values({
          measure: dto.measure,
          dimension: dto.dimension ?? null,
          companyId: dto.companyId ?? null,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          value: String(dto.value),
          unit: dto.unit,
          sampleSize: dto.sampleSize ?? null,
          source: dto.source,
          note: dto.note ?? null,
          status: 'proposed',
          recordedBy: actor.userId,
        })
        .returning();
      await this.audit.record(
        {
          action: 'reports.pilot_baseline_recorded',
          entityType: 'pilot_measure_baseline',
          entityId: row.id,
          companyId: null,
          summary: `Recorded a ${PILOT_MEASURE_INFO[dto.measure].label.toLowerCase()} baseline of ${dto.value} (${dto.periodStart} to ${dto.periodEnd}).`,
          after: { measure: dto.measure, dimension: dto.dimension ?? null, companyId: dto.companyId ?? null, value: dto.value, unit: dto.unit },
        },
        tx,
      );
      return (await this.views(tx, [row]))[0];
    });
  }

  /** A second person approves (step-up enforced by the route); the previous approved baseline is superseded. */
  async approve(id: string, dto: DecideBaselineDto): Promise<PilotBaseline> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const row = await this.lock(tx, id, dto.rowVersion);
      if (row.recordedBy === actor.userId) throw new ForbiddenError('A different person must approve the baseline you recorded.', 'SELF_APPROVAL_NOT_ALLOWED');
      const now = new Date();
      const [previous] = await tx
        .select()
        .from(pilotMeasureBaselines)
        .where(
          sql`${pilotMeasureBaselines.status} = 'approved' and ${pilotMeasureBaselines.measure} = ${row.measure}
            and coalesce(${pilotMeasureBaselines.dimension}, '') = ${row.dimension ?? ''}
            and ${pilotMeasureBaselines.companyId} is not distinct from ${row.companyId}::uuid`,
        )
        .for('update');
      if (previous) {
        await tx
          .update(pilotMeasureBaselines)
          .set({ status: 'superseded', supersededAt: now, supersededById: row.id, updatedAt: now, rowVersion: sql`${pilotMeasureBaselines.rowVersion} + 1` })
          .where(eq(pilotMeasureBaselines.id, previous.id));
      }
      const [updated] = await tx
        .update(pilotMeasureBaselines)
        .set({ status: 'approved', decidedBy: actor.userId, decidedAt: now, decisionNote: dto.note ?? null, updatedAt: now, rowVersion: sql`${pilotMeasureBaselines.rowVersion} + 1` })
        .where(eq(pilotMeasureBaselines.id, row.id))
        .returning();
      await this.audit.record(
        {
          action: 'reports.pilot_baseline_approved',
          entityType: 'pilot_measure_baseline',
          entityId: row.id,
          companyId: null,
          summary: `Approved the ${PILOT_MEASURE_INFO[row.measure].label.toLowerCase()} baseline${previous ? ' (replaces the previous baseline)' : ''}.`,
          before: { status: 'proposed', supersedes: previous?.id ?? null },
          after: { status: 'approved' },
          reason: dto.note ?? null,
        },
        tx,
      );
      return (await this.views(tx, [updated]))[0];
    });
  }

  async reject(id: string, dto: DecideBaselineDto): Promise<PilotBaseline> {
    const actor = RequestContext.requireActor();
    if (!dto.note?.trim()) throw ValidationFailedError.field('note', 'Enter a reason for rejecting the baseline.');
    return this.db.tx(async (tx) => {
      const row = await this.lock(tx, id, dto.rowVersion);
      if (row.recordedBy === actor.userId) throw new ForbiddenError('A different person must decide the baseline you recorded.', 'SELF_APPROVAL_NOT_ALLOWED');
      const now = new Date();
      const [updated] = await tx
        .update(pilotMeasureBaselines)
        .set({ status: 'rejected', decidedBy: actor.userId, decidedAt: now, decisionNote: dto.note!.trim(), updatedAt: now, rowVersion: sql`${pilotMeasureBaselines.rowVersion} + 1` })
        .where(eq(pilotMeasureBaselines.id, row.id))
        .returning();
      await this.audit.record(
        {
          action: 'reports.pilot_baseline_rejected',
          entityType: 'pilot_measure_baseline',
          entityId: row.id,
          companyId: null,
          summary: `Rejected the ${PILOT_MEASURE_INFO[row.measure].label.toLowerCase()} baseline.`,
          before: { status: 'proposed' },
          after: { status: 'rejected' },
          reason: dto.note,
        },
        tx,
      );
      return (await this.views(tx, [updated]))[0];
    });
  }

  private async lock(tx: Tx, id: string, rowVersion: number): Promise<BaselineRow> {
    if (!UUID.test(id)) throw new NotFoundError('PilotMeasureBaseline', "We can't find this baseline.");
    const [row] = await tx.select().from(pilotMeasureBaselines).where(eq(pilotMeasureBaselines.id, id)).for('update');
    if (!row) throw new NotFoundError('PilotMeasureBaseline', "We can't find this baseline.");
    if (row.status !== 'proposed') throw new ConflictError('BASELINE_ALREADY_DECIDED', 'This baseline was already decided.');
    if (row.rowVersion !== rowVersion) throw ConflictError.stale('PilotMeasureBaseline');
    return row;
  }

  private async views(tx: Tx, rows: BaselineRow[]): Promise<PilotBaseline[]> {
    const names = await userNames(tx, rows.flatMap((r) => [r.recordedBy, r.decidedBy]));
    const companyIds = [...new Set(rows.map((r) => r.companyId).filter((x): x is string => !!x))];
    const companyNames = new Map<string, string>();
    for (const cid of companyIds) {
      const [c] = await tx.select({ name: companies.tradingName }).from(companies).where(eq(companies.id, cid));
      if (c) companyNames.set(cid, c.name);
    }
    return rows.map((r) => ({
      id: r.id,
      measure: r.measure,
      measureLabel: PILOT_MEASURE_INFO[r.measure].label,
      dimension: r.dimension,
      companyId: r.companyId,
      companyName: r.companyId ? (companyNames.get(r.companyId) ?? null) : null,
      periodStart: String(r.periodStart),
      periodEnd: String(r.periodEnd),
      value: String(r.value),
      unit: r.unit,
      sampleSize: r.sampleSize,
      source: r.source,
      note: r.note,
      status: r.status,
      recordedBy: { id: r.recordedBy, name: names.get(r.recordedBy) ?? 'Former user' },
      decidedBy: r.decidedBy ? { id: r.decidedBy, name: names.get(r.decidedBy) ?? 'Former user' } : null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
      rowVersion: r.rowVersion,
    }));
  }
}
