import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { billingEvents, creditReservations, feeQuotes, invoices, payments } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { deltaFigures } from './billing-math';
import { billableEstimate, isRestricted, jobChangedReason, loadCompany, loadJob, type Blocker, type BillingJob } from './billing-context';

/** Outbox topic: posts the agreed credit of a reduced delta (BRD-p12-20) to the company's prepaid credits. */
export const DELTA_CREDIT_TOPIC = 'billing.delta_credit';

export const SETTLED_STATUSES = ['paid', 'covered', 'refunded', 'partially_refunded'] as const;
const LIVE_EXCLUDED = ['cancelled', 'superseded'] as const;
/** Statuses whose units still count as paid when billing a changed job (a full refund does not). */
const BASELINE_STATUSES = ['paid', 'covered', 'partially_refunded'] as const;

/**
 * State of a job's export for the reports module (C19, C22, C23, C48):
 * - paid / covered: the approved revision is settled; packs may be generated and downloaded (re-downloads are free);
 * - not_required: nothing to charge for this revision (a changed job with no extra units, settled at no charge);
 * - payment_required: a billing event exists and waits for checkout (C22 at checkoutPath);
 * - pending_payment: a provider payment is open (C47 at pendingPaymentId); never start another;
 * - agreement_required: a changed job with fewer units: the company agrees the credit first (BRD-p12-20);
 * - blocked: not billable or exportable now (job not approved, unpaid in a restricted company, refunded);
 *   see blockers.
 * A settled revision of a restricted company keeps its settled state, so its generated packs stay
 * downloadable, with a `company_restricted` blocker: no new pack can be generated until renewal.
 */
export type ExportGateState = 'paid' | 'covered' | 'not_required' | 'payment_required' | 'pending_payment' | 'agreement_required' | 'blocked';

export interface ExportGate {
  state: ExportGateState;
  jobId: string;
  /** Approved revision the gate is about (jobs.approvedMaterialVersion); null before approval. */
  jobVersion: number | null;
  billingEventId: string | null;
  kind: 'export' | 'delta' | null;
  /** Payment that settled the event (export fees paid by card, or credits-only). */
  paidPaymentId: string | null;
  pendingPaymentId: string | null;
  invoiceId: string | null;
  /** C22 path when payment is required ("/billing/checkout/<id>"). */
  checkoutPath: string | null;
  blockers: Blocker[];
}

/** Called once a billing event is settled (paid, covered or no charge), inside the settling transaction. */
export interface BillingSettledEvent {
  companyId: string;
  billingEventId: string;
  jobId: string;
  jobVersion: number;
  /** Null when included units or no charge settled the event. */
  paymentId: string | null;
  settlement: 'gateway' | 'mixed' | 'prepaid_credits' | 'included_units' | 'no_charge';
  tx: Tx;
}
export type BillingSettledListener = (event: BillingSettledEvent) => Promise<void>;

type EventRow = typeof billingEvents.$inferSelect;

/**
 * Billing gate for job exports (MODULES row 29; BRD p12 "charge once per first approved export";
 * BRD-p12-20 changed jobs). Exported for the reports module:
 *
 *   const gate = await billingGate.gate(companyId, jobId);           // read-only
 *   const gate = await billingGate.ensureExportEvent(companyId, jobId); // creates the export/delta event
 *   billingGate.registerSettledListener(async ({ jobId, jobVersion, billingEventId, tx }) => { … });
 *
 * Methods join the caller's transaction (DbService.tx reuses an open one).
 */
@Injectable()
export class BillingGateService {
  private readonly logger = new Logger(BillingGateService.name);
  private readonly listeners: BillingSettledListener[] = [];

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly outbox: OutboxService,
  ) {}

  /** Registers a hook run when an export or delta is settled (reports queue pack generation here). */
  registerSettledListener(listener: BillingSettledListener): void {
    this.listeners.push(listener);
  }

  /** Runs the settled hooks; billing calls it in every settling transaction. */
  async emitSettled(event: BillingSettledEvent): Promise<void> {
    for (const l of this.listeners) await l(event);
  }

  /** Export state of a job's approved revision. Never writes. */
  async gate(companyId: string, jobId: string): Promise<ExportGate> {
    return this.db.tx(async (tx) => {
      const job = await loadJob(tx, companyId, jobId);
      if (!job) throw new NotFoundError('job', 'Job not found.');
      return this.gateFor(tx, job);
    });
  }

  /** True when the given approved revision is settled (paid, covered or no charge). */
  async isExportSettled(companyId: string, jobId: string, jobVersion: number): Promise<boolean> {
    return this.db.tx(async (tx) => {
      const [row] = await tx
        .select({ id: billingEvents.id })
        .from(billingEvents)
        .where(
          and(
            eq(billingEvents.companyId, companyId),
            eq(billingEvents.jobId, jobId),
            eq(billingEvents.jobVersion, jobVersion),
            inArray(billingEvents.status, ['paid', 'covered', 'partially_refunded']),
          ),
        )
        .limit(1);
      return !!row;
    });
  }

  /**
   * Creates the billing event of a job's approved revision when none is live (idempotent):
   * - first export: kind "export" for the verified estimate's units;
   * - changed job after a settled export: kind "delta" charging only the increase, or a credit for a
   *   reduction that the company agrees first (BRD-p12-20); no change settles at no charge.
   * An older unsettled event of an earlier revision is superseded and its held credits released.
   */
  async ensureExportEvent(companyId: string, jobId: string, createdBy: string | null): Promise<ExportGate> {
    return this.db.tx(async (tx) => {
      const job = await loadJob(tx, companyId, jobId, true);
      if (!job) throw new NotFoundError('job', 'Job not found.');
      const company = await loadCompany(tx, companyId);
      if (isRestricted(company.status)) return this.gateFor(tx, job);
      const version = job.approvedMaterialVersion;
      if (version === null || jobChangedReason(job, version)) return this.gateFor(tx, job);

      const live = await this.liveEventFor(tx, job.id, version);
      if (live) return this.gateFor(tx, job);

      // An older revision's unsettled event: wait while a provider payment is open, otherwise supersede it.
      const stale = await tx
        .select()
        .from(billingEvents)
        .where(and(eq(billingEvents.jobId, job.id), notInArray(billingEvents.status, [...LIVE_EXCLUDED, ...SETTLED_STATUSES])))
        .for('update');
      for (const old of stale) {
        const open = await this.openPayment(tx, old.id);
        if (open) throw new ConflictError('PAYMENT_PENDING', 'A payment for an earlier version of this job is still waiting for the provider.', { paymentId: open });
        await this.supersede(tx, old, createdBy);
      }

      const { estimate, reason } = await billableEstimate(tx, job, version);
      if (!estimate) throw new BusinessRuleError('ESTIMATE_UNAVAILABLE', reason ?? 'No verified STC estimate.');

      const settled = await this.lastSettled(tx, job.id);
      // A fully refunded first export keeps the job's one "export" event (billing_events_one_export_per_job_uq);
      // the re-approved revision is then charged in full as a delta against nothing still paid.
      const refundedExport = settled ? null : await this.refundedExport(tx, job.id);
      const now = new Date();
      if (!settled && !refundedExport) {
        const [created] = await tx
          .insert(billingEvents)
          .values({
            companyId,
            jobId: job.id,
            jobVersion: version,
            jobType: job.jobType as 'PV' | 'PVB',
            kind: 'export',
            status: 'open',
            pvUnits: estimate.pvStcs,
            batteryUnits: estimate.batteryStcs,
            totalUnits: estimate.pvStcs + estimate.batteryStcs,
            createdBy,
          })
          .returning();
        await this.audit.record(
          {
            action: 'billing.event.created',
            entityType: 'billing_event',
            entityId: created.id,
            companyId,
            jobId: job.id,
            module: 'billing',
            summary: `Export fee due for ${job.jobNumber} v${version}: ${created.totalUnits.toLocaleString('en-AU')} units.`,
            after: { kind: 'export', jobVersion: version, pvUnits: created.pvUnits, batteryUnits: created.batteryUnits },
          },
          tx,
        );
        return this.gateFor(tx, job);
      }

      const baseline = settled ? await this.baseline(tx, settled) : { pvUnits: 0, batteryUnits: 0, pvRateCents: 0, batteryRateCents: 0 };
      const previous = (settled ?? refundedExport)!;
      const delta = deltaFigures({
        newPvUnits: estimate.pvStcs,
        newBatteryUnits: estimate.batteryStcs,
        paidPvUnits: baseline.pvUnits,
        paidBatteryUnits: baseline.batteryUnits,
        paidPvRateCents: baseline.pvRateCents,
        paidBatteryRateCents: baseline.batteryRateCents,
      });
      const noCharge = delta.totalUnits === 0 && delta.creditUnits === 0;
      const [created] = await tx
        .insert(billingEvents)
        .values({
          companyId,
          jobId: job.id,
          jobVersion: version,
          jobType: job.jobType as 'PV' | 'PVB',
          kind: 'delta',
          status: 'open',
          previousEventId: previous.id,
          pvUnits: delta.pvUnits,
          batteryUnits: delta.batteryUnits,
          totalUnits: delta.totalUnits,
          priorPaidUnits: delta.priorPaidUnits,
          creditUnits: delta.creditUnits,
          creditValueCents: delta.creditValueCents,
          createdBy,
        })
        .returning();
      if (noCharge) {
        await tx
          .update(billingEvents)
          .set({ status: 'covered', settlement: 'no_charge', paidAt: now, updatedAt: now, rowVersion: sql`${billingEvents.rowVersion} + 1` })
          .where(eq(billingEvents.id, created.id));
      }
      await this.audit.record(
        {
          action: noCharge ? 'billing.delta.no_charge' : 'billing.delta.created',
          entityType: 'billing_event',
          entityId: created.id,
          companyId,
          jobId: job.id,
          module: 'billing',
          summary: noCharge
            ? `${job.jobNumber} v${version} changed with no extra units: no further charge.`
            : refundedExport
              ? `${job.jobNumber} v${version} re-approved after its export fee was refunded: all ${delta.totalUnits.toLocaleString('en-AU')} units are charged again.`
              : delta.creditUnits > 0
              ? `${job.jobNumber} v${version} has ${delta.creditUnits.toLocaleString('en-AU')} fewer units than paid: credit awaits the company's agreement.`
              : `${job.jobNumber} v${version} adds ${delta.totalUnits.toLocaleString('en-AU')} units: only the increase is charged.`,
          after: { ...delta, previousEventId: previous.id, ...(refundedExport ? { afterFullRefund: true } : {}) },
        },
        tx,
      );
      if (delta.uncreditedReductionUnits > 0) {
        this.logger.warn(`Delta ${created.id}: ${delta.uncreditedReductionUnits} reduced units not credited because other units increased.`);
      }
      if (noCharge) {
        await this.emitSettled({ companyId, billingEventId: created.id, jobId: job.id, jobVersion: version, paymentId: null, settlement: 'no_charge', tx });
      }
      return this.gateFor(tx, job);
    });
  }

  /**
   * The company agrees a reduced delta's credit (BRD-p12-20). The event settles at no charge and the
   * credit is posted to its prepaid credits by the outbox (system scope, idempotent per event).
   */
  async agreeCredit(companyId: string, billingEventId: string, userId: string, expectedRowVersion: number): Promise<void> {
    await this.db.tx(async (tx) => {
      const [event] = await tx
        .select()
        .from(billingEvents)
        .where(and(eq(billingEvents.id, billingEventId), eq(billingEvents.companyId, companyId)))
        .for('update');
      if (!event) throw new NotFoundError('billing_event', 'Billing event not found.');
      if (event.rowVersion !== expectedRowVersion) throw ConflictError.stale('billing event');
      if (event.kind !== 'delta' || event.creditUnits === 0) throw new BusinessRuleError('NO_CREDIT_TO_AGREE', 'This billing event has no credit to agree.');
      if (event.agreedAt) throw new ConflictError('ALREADY_AGREED', 'This credit was already agreed.');
      if (LIVE_EXCLUDED.includes(event.status as never)) throw new ConflictError('JOB_CHANGED', 'This job changed again. A new billing event replaces this one.');
      const job = await loadJob(tx, companyId, event.jobId);
      if (!job || jobChangedReason(job, event.jobVersion)) throw new ConflictError('JOB_CHANGED', 'This job was reopened for review.');
      const now = new Date();
      await tx
        .update(billingEvents)
        .set({ agreedAt: now, agreedBy: userId, status: 'covered', settlement: 'no_charge', paidAt: now, updatedAt: now, rowVersion: sql`${billingEvents.rowVersion} + 1` })
        .where(eq(billingEvents.id, event.id));
      await this.outbox.enqueue(DELTA_CREDIT_TOPIC, { billingEventId: event.id }, { companyId, dedupeKey: `delta-credit:${event.id}`, maxAttempts: 10 }, tx);
      await this.audit.record(
        {
          action: 'billing.delta.credit_agreed',
          entityType: 'billing_event',
          entityId: event.id,
          companyId,
          jobId: event.jobId,
          module: 'billing',
          summary: `Credit of ${event.creditUnits.toLocaleString('en-AU')} units agreed for ${job.jobNumber} v${event.jobVersion}.`,
          after: { creditUnits: event.creditUnits, creditValueCents: event.creditValueCents },
        },
        tx,
      );
      await this.emitSettled({ companyId, billingEventId: event.id, jobId: event.jobId, jobVersion: event.jobVersion, paymentId: null, settlement: 'no_charge', tx });
    });
  }

  /** Outbox handler (system scope): posts an agreed delta credit as a ledger grant, once. */
  async postDeltaCredit(billingEventId: string): Promise<void> {
    await this.db.systemTx(async (tx) => {
      const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, billingEventId));
      if (!event || !event.agreedAt || event.creditUnits === 0) return;
      const job = firstRow<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${event.jobId}`));
      await this.ledger.credit({
        companyId: event.companyId,
        entryType: 'grant',
        units: event.creditUnits,
        amountCents: event.creditValueCents,
        jobId: event.jobId,
        billingEventId: event.id,
        idempotencyKey: `delta-credit:${event.id}`,
        description: `Credit for reduced units on ${job?.job_number ?? 'job'} v${event.jobVersion}`,
        reason: 'Changed job with fewer billable units (agreed by the company).',
        createdBy: event.agreedBy,
      });
    });
  }

  // ------------------------------------------------------------------ helpers

  async gateFor(tx: Tx, job: BillingJob): Promise<ExportGate> {
    const company = await loadCompany(tx, job.companyId);
    const version = job.approvedMaterialVersion;
    const base: ExportGate = {
      state: 'blocked',
      jobId: job.id,
      jobVersion: version,
      billingEventId: null,
      kind: null,
      paidPaymentId: null,
      pendingPaymentId: null,
      invoiceId: null,
      checkoutPath: null,
      blockers: [],
    };
    if (version === null || jobChangedReason(job, version)) {
      return { ...base, blockers: [{ code: 'job_not_approved', message: 'The job must be approved before it can be exported.' }] };
    }
    const event = await this.liveEventFor(tx, job.id, version);
    const restricted = isRestricted(company.status);
    if (!event) {
      return restricted
        ? { ...base, blockers: [{ code: 'company_restricted', message: 'Your subscription is restricted. Contact the platform operator.' }] }
        : { ...base, state: 'payment_required', blockers: [{ code: 'event_missing', message: 'Create the billing event to see the fee for this export.' }] };
    }
    const paid = event.paidPaymentId ?? (await this.settlingPayment(tx, event.id));
    const [invoice] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.billingEventId, event.id), eq(invoices.kind, 'service_fee'), sql`${invoices.status} <> 'void'`))
      .limit(1);
    const withEvent = { ...base, billingEventId: event.id, kind: event.kind, paidPaymentId: paid, invoiceId: invoice?.id ?? null };
    // BRD p5 restricted mode blocks new exports; a settled revision keeps its state so its pack can be re-downloaded.
    const restrictedBlockers: Blocker[] = restricted
      ? [{ code: 'company_restricted', message: 'Your subscription is restricted. Contact the platform operator.' }]
      : [];
    switch (event.status) {
      case 'paid':
      case 'partially_refunded':
        return { ...withEvent, blockers: restrictedBlockers, state: 'paid' };
      case 'covered':
        return { ...withEvent, blockers: restrictedBlockers, state: event.settlement === 'no_charge' ? 'not_required' : 'covered' };
      case 'refunded':
        return { ...withEvent, blockers: [{ code: 'refunded', message: 'The fee for this export was refunded. Contact the platform operator.' }] };
      default:
        break;
    }
    if (restricted) return { ...withEvent, blockers: restrictedBlockers };
    const open = await this.openPayment(tx, event.id);
    if (open) return { ...withEvent, state: 'pending_payment', pendingPaymentId: open };
    if (event.kind === 'delta' && event.creditUnits > 0) return { ...withEvent, state: 'agreement_required', checkoutPath: `/billing/checkout/${event.id}` };
    return { ...withEvent, state: 'payment_required', checkoutPath: `/billing/checkout/${event.id}` };
  }

  async liveEventFor(tx: Tx, jobId: string, jobVersion: number): Promise<EventRow | null> {
    const [row] = await tx
      .select()
      .from(billingEvents)
      .where(and(eq(billingEvents.jobId, jobId), eq(billingEvents.jobVersion, jobVersion), notInArray(billingEvents.status, [...LIVE_EXCLUDED])))
      .limit(1);
    return row ?? null;
  }

  async openPayment(tx: Tx, billingEventId: string): Promise<string | null> {
    const [row] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.billingEventId, billingEventId), inArray(payments.status, ['created', 'pending'])))
      .limit(1);
    return row?.id ?? null;
  }

  /** Credits-only settlements cannot set paid_payment_id in company scope; find the succeeded payment instead. */
  async settlingPayment(tx: Tx, billingEventId: string): Promise<string | null> {
    const [row] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.billingEventId, billingEventId), inArray(payments.status, ['succeeded', 'partially_refunded', 'refunded'])))
      .orderBy(desc(payments.createdAt))
      .limit(1);
    return row?.id ?? null;
  }

  /**
   * Latest revision whose fee is still (at least partly) paid. A fully refunded event no longer counts:
   * after a full refund the next approved revision is charged as a fresh first export (BRD p12 "charge
   * once per first approved export"), never as a free or increase-only delta.
   */
  private async lastSettled(tx: Tx, jobId: string): Promise<EventRow | null> {
    const [row] = await tx
      .select()
      .from(billingEvents)
      .where(and(eq(billingEvents.jobId, jobId), inArray(billingEvents.status, [...BASELINE_STATUSES])))
      .orderBy(desc(billingEvents.jobVersion), desc(billingEvents.createdAt))
      .limit(1);
    return row ?? null;
  }

  private async refundedExport(tx: Tx, jobId: string): Promise<EventRow | null> {
    const [row] = await tx
      .select()
      .from(billingEvents)
      .where(and(eq(billingEvents.jobId, jobId), eq(billingEvents.kind, 'export'), eq(billingEvents.status, 'refunded')))
      .limit(1);
    return row ?? null;
  }

  /**
   * Units and rates still paid for a job: the units of the estimate the last settled revision was billed
   * on, less units refunded on revisions up to it (refunds' PV and battery split, any remainder taken PV
   * first), and the rates of the latest accepted quote (prices are never re-read from today's plan).
   */
  private async baseline(tx: Tx, settled: EventRow): Promise<{ pvUnits: number; batteryUnits: number; pvRateCents: number; batteryRateCents: number }> {
    const estimate = firstRow<{ pv_stcs: number | null; battery_stcs: number | null }>(
      await tx.execute(sql`select pv_stcs, battery_stcs from stc_estimates
        where job_id = ${settled.jobId} and job_version = ${settled.jobVersion} and kind = 'job' and total_stcs is not null
          and status in ('current', 'superseded')
        order by calculated_at desc, snapshot_no desc limit 1`),
    );
    const quotes = rowsOf<{ pv_rate_cents: number; battery_rate_cents: number }>(
      await tx.execute(sql`select q.pv_rate_cents, q.battery_rate_cents from fee_quotes q
        where q.job_id = ${settled.jobId} and q.status = 'accepted' order by q.accepted_at desc nulls last, q.created_at desc limit 1`),
    );
    let pvUnits = estimate ? Number(estimate.pv_stcs ?? 0) : 0;
    let batteryUnits = estimate ? Number(estimate.battery_stcs ?? 0) : 0;
    if (!estimate) {
      // No estimate snapshot (imported history): fall back to the settled events' own units.
      const sums = firstRow<{ pv: number; battery: number }>(
        await tx.execute(sql`select coalesce(sum(pv_units), 0)::int as pv, coalesce(sum(battery_units), 0)::int as battery
          from billing_events where job_id = ${settled.jobId} and job_version <= ${settled.jobVersion} and status in ('paid', 'covered', 'partially_refunded')`),
      );
      pvUnits = Number(sums?.pv ?? 0);
      batteryUnits = Number(sums?.battery ?? 0);
    }
    // Units refunded on revisions still counted (a fully refunded revision is already excluded above
    // when it is the latest; an earlier one's refund reduces what remains paid).
    const refunded = firstRow<{ pv: number; battery: number; total: number }>(
      await tx.execute(sql`select coalesce(sum(r.pv_units), 0)::int as pv, coalesce(sum(r.battery_units), 0)::int as battery,
          coalesce(sum(r.units_concerned), 0)::int as total
        from refunds r join payments p on p.id = r.payment_id join billing_events e on e.id = p.billing_event_id
        where e.job_id = ${settled.jobId} and e.job_version <= ${settled.jobVersion} and r.status = 'succeeded'`),
    );
    if (refunded && Number(refunded.total) > 0) {
      const pvBack = Number(refunded.pv);
      const batteryBack = Number(refunded.battery);
      let rest = Math.max(0, Number(refunded.total) - pvBack - batteryBack);
      pvUnits = Math.max(0, pvUnits - pvBack);
      batteryUnits = Math.max(0, batteryUnits - batteryBack);
      const fromPv = Math.min(pvUnits, rest);
      pvUnits -= fromPv;
      rest -= fromPv;
      batteryUnits = Math.max(0, batteryUnits - rest);
    }
    return {
      pvUnits,
      batteryUnits,
      pvRateCents: Number(quotes[0]?.pv_rate_cents ?? 0),
      batteryRateCents: Number(quotes[0]?.battery_rate_cents ?? 0),
    };
  }

  private async supersede(tx: Tx, event: EventRow, by: string | null): Promise<void> {
    const now = new Date();
    const held = await tx
      .select({ id: creditReservations.id })
      .from(creditReservations)
      .where(and(eq(creditReservations.billingEventId, event.id), eq(creditReservations.status, 'held')));
    for (const h of held) await this.ledger.release(h.id, 'job_changed', by);
    await tx
      .update(feeQuotes)
      .set({ status: 'superseded', supersededAt: now })
      .where(and(eq(feeQuotes.billingEventId, event.id), eq(feeQuotes.status, 'active')));
    await tx
      .update(billingEvents)
      .set({ status: 'superseded', supersededAt: now, updatedAt: now, rowVersion: sql`${billingEvents.rowVersion} + 1` })
      .where(eq(billingEvents.id, event.id));
    await this.audit.record(
      {
        action: 'billing.event.superseded',
        entityType: 'billing_event',
        entityId: event.id,
        companyId: event.companyId,
        jobId: event.jobId,
        module: 'billing',
        summary: `Unpaid fee for v${event.jobVersion} replaced after the job changed.`,
        before: { status: event.status },
        after: { status: 'superseded' },
      },
      tx,
    );
  }
}
