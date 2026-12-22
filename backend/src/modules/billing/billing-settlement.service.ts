import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { and, eq, sql } from 'drizzle-orm';
import { localIsoDate } from '../../common/utils/dates';
import { formatAud } from '../../common/utils/money';
import { AuditService } from '../../core/audit/audit.service';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { PdfService } from '../../core/pdf';
import { ReferenceService } from '../../core/references/reference.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { billingEvents, companySubscriptions, creditPurchases, feeQuotes, invoiceLines, invoices, payments } from '../../database/schema';
import { SettlementService } from '../payments/settlement.service';
import { BillingGateService, DELTA_CREDIT_TOPIC } from './billing-gate.service';
import { INVOICE_ISSUE_TOPIC } from './billing-events.service';
import { checkoutAmounts } from './billing-math';
import { companyTz, invoiceIssuer, loadCompany, lockIncludedRemaining } from './billing-context';
import { invoicePdfSpec, receiptMessage, serviceFeeLines, type DraftLine } from './invoice-documents';

/** Outbox topic: render and store an issued invoice's PDF. */
export const INVOICE_PDF_TOPIC = 'billing.invoice.pdf';
export const BILLING_RECEIPT_SWEEP_JOB = 'billing.receipt_sweep';

const INVOICE_COUNTER = 'invoice';

interface IssuePayload {
  paymentId?: string | null;
  billingEventId?: string | null;
}

/**
 * What happens after a verified outcome (BRD p12 Success / Failure): receipts (invoices with lines, PDF
 * and email, C35), included-unit usage, in-app and email notices, and the export unlock for the reports
 * module. Runs in the settlement transaction (system scope) or in outbox workers.
 *
 * Invoices need the platform's issuer details (billing.invoiceIssuer: name, 11-digit ABN, address). Until
 * they are configured no invoice is issued: the work stays queued (retried with back-off) and C21 shows
 * that receipts are held; the hourly sweep re-queues anything still without a receipt.
 */
@Injectable()
export class BillingSettlementService implements OnModuleInit {
  private readonly logger = new Logger(BillingSettlementService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly refs: ReferenceService,
    private readonly outbox: OutboxService,
    private readonly notifier: NotifierService,
    private readonly pdf: PdfService,
    private readonly settlement: SettlementService,
    private readonly gate: BillingGateService,
    private readonly jobs: JobRunnerService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<IssuePayload>(INVOICE_ISSUE_TOPIC, (e) => this.issue(e));
    this.outbox.register<{ invoiceId: string }>(INVOICE_PDF_TOPIC, (e) => this.renderPdf(e.payload.invoiceId));
    this.outbox.register<{ billingEventId: string }>(DELTA_CREDIT_TOPIC, (e) => this.gate.postDeltaCredit(e.payload.billingEventId));
    this.settlement.registerListener({
      canApplySuccess: ({ paymentId, tx }) => this.includedUnitsStillFree(paymentId, tx),
      paymentSucceeded: ({ paymentId, tx }) => this.onPaymentSucceeded(paymentId, tx),
      paymentFailed: ({ paymentId, tx }) => this.onPaymentFailed(paymentId, tx),
    });
  }

  // ------------------------------------------------------------------ settlement hooks (system scope)

  private async onPaymentSucceeded(paymentId: string, tx: Tx): Promise<void> {
    const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId));
    if (!p) return;
    await this.outbox.enqueue(INVOICE_ISSUE_TOPIC, { paymentId: p.id }, { companyId: p.companyId, dedupeKey: `invoice:payment:${p.id}`, maxAttempts: 12 }, tx);
    if (p.purpose === 'export_fee' && p.billingEventId) {
      const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, p.billingEventId));
      const [quote] = p.quoteId ? await tx.select().from(feeQuotes).where(eq(feeQuotes.id, p.quoteId)) : [];
      if (event && quote?.subscriptionId && event.includedUnitsApplied > 0) {
        // No clamp: includedUnitsStillFree checked the room under the subscription lock, so an overrun is a
        // real error (the database CHECK refuses it) rather than a silently free allowance.
        await tx
          .update(companySubscriptions)
          .set({ includedUnitsUsed: sql`${companySubscriptions.includedUnitsUsed} + ${event.includedUnitsApplied}`, updatedAt: new Date() })
          .where(eq(companySubscriptions.id, quote.subscriptionId));
      }
      const job = firstRow<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${p.jobId}`));
      if (p.createdBy) {
        await this.notifier.notify(
          {
            userIds: [p.createdBy],
            companyId: p.companyId,
            type: 'billing.payment_succeeded',
            title: `Payment confirmed • ${job?.job_number ?? p.reference}`,
            body: `${p.reference} for ${formatAud(p.amountCents)} was verified. The export is unlocked.`,
            severity: 'success',
            link: `/billing/payments/${p.id}`,
            entityType: 'payment',
            entityId: p.id,
            jobId: p.jobId ?? undefined,
          },
          tx,
        );
      }
      if (event) {
        await this.gate.emitSettled({
          companyId: p.companyId,
          billingEventId: event.id,
          jobId: event.jobId,
          jobVersion: event.jobVersion,
          paymentId: p.id,
          settlement: p.creditsAppliedUnits > 0 ? 'mixed' : 'gateway',
          tx,
        });
      }
    } else if (p.purpose === 'credit_purchase' && p.createdBy) {
      const [purchase] = p.creditPurchaseId ? await tx.select().from(creditPurchases).where(eq(creditPurchases.id, p.creditPurchaseId)) : [];
      await this.notifier.notify(
        {
          userIds: [p.createdBy],
          companyId: p.companyId,
          type: 'billing.credits_purchased',
          title: `${(purchase?.units ?? p.units).toLocaleString('en-AU')} credits added`,
          body: `${purchase?.number ?? p.reference} was verified. Available credits: ${(purchase?.closingBalance ?? 0).toLocaleString('en-AU')}.`,
          severity: 'success',
          link: `/billing/payments/${p.id}`,
          entityType: 'payment',
          entityId: p.id,
        },
        tx,
      );
    }
  }

  /**
   * Veto (settlement hook): the included units an export payment was reduced by must still be free. They
   * are held while the checkout is open; after a failure or expiry released them another checkout may
   * have drawn them, and then the late capture is sent to reconciliation instead of being applied.
   */
  private async includedUnitsStillFree(paymentId: string, tx: Tx): Promise<string | null> {
    const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId));
    if (!p || p.purpose !== 'export_fee' || !p.billingEventId || !p.quoteId) return null;
    const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, p.billingEventId));
    const [quote] = await tx.select().from(feeQuotes).where(eq(feeQuotes.id, p.quoteId));
    if (!event || !quote?.subscriptionId || event.includedUnitsApplied === 0) return null;
    const included = await lockIncludedRemaining(tx, quote.subscriptionId, event.id);
    return included.remaining >= event.includedUnitsApplied
      ? null
      : `the ${event.includedUnitsApplied.toLocaleString('en-AU')} included units it was reduced by are no longer available`;
  }

  private async onPaymentFailed(paymentId: string, tx: Tx): Promise<void> {
    const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId));
    if (!p?.createdBy) return;
    const job = p.jobId ? firstRow<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${p.jobId}`)) : null;
    const label = job?.job_number ?? p.reference;
    const reason = FAILURE_REASONS[p.failureCategory ?? ''] ?? 'The payment was not completed';
    await this.notifier.notify(
      {
        userIds: [p.createdBy],
        companyId: p.companyId,
        type: 'billing.payment_failed',
        title: `Payment unsuccessful • ${label}`,
        body: `${reason}. No charge was made and no credits were used. You can retry from Billing.`,
        severity: 'critical',
        link: `/billing/payments/${p.id}`,
        entityType: 'payment',
        entityId: p.id,
        jobId: p.jobId ?? undefined,
        requiresAction: 'response',
        // Only real failures are emailed; a cancelled or expired checkout was the user's own action.
        channels: p.status === 'failed' ? ['email'] : undefined,
        templateKey: p.status === 'failed' ? 'payment_failed' : undefined,
        variables: { 'payment.reference': p.reference, 'payment.amount': formatAud(p.amountCents), 'failure.reason': reason.toLowerCase() },
      },
      tx,
    );
  }

  // ------------------------------------------------------------------ receipts

  /** Outbox handler: issues the receipt of a settled payment or an included-units export, once. */
  async issue(event: OutboxEvent<IssuePayload>): Promise<void> {
    const invoiceId = await this.db.systemTx(async (tx) => {
      const { paymentId, billingEventId } = event.payload;
      const [payment] = paymentId ? await tx.select().from(payments).where(eq(payments.id, paymentId)) : [];
      if (paymentId && !payment) return null;
      if (payment && !['succeeded', 'partially_refunded', 'refunded'].includes(payment.status)) return null;
      const existing = payment
        ? firstRow<{ id: string; pdf_status: string }>(
            await tx.execute(sql`select id, pdf_status from invoices where payment_id = ${payment.id} and kind <> 'credit_note' and status <> 'void' limit 1`),
          )
        : firstRow<{ id: string; pdf_status: string }>(
            await tx.execute(sql`select id, pdf_status from invoices where billing_event_id = ${billingEventId} and kind = 'service_fee' and status <> 'void' limit 1`),
          );
      if (existing) return existing.pdf_status === 'ready' ? null : existing.id;

      const issuer = await invoiceIssuer(tx);
      if (!issuer) throw new Error('Invoice issuer details are not configured (platform setting billing.invoiceIssuer); the receipt stays queued.');

      const eventId = payment?.billingEventId ?? billingEventId ?? null;
      const [billing] = eventId ? await tx.select().from(billingEvents).where(eq(billingEvents.id, eventId)) : [];
      const companyId = payment?.companyId ?? billing?.companyId;
      if (!companyId) return null;
      const company = await loadCompany(tx, companyId);
      const tz = companyTz(company);

      let kind: 'service_fee' | 'credit_purchase';
      let lines: DraftLine[];
      let subtotalCents: number;
      let taxPolicy: (typeof invoices.$inferInsert)['taxPolicy'];
      let taxRateBp: number | null;
      let taxCents: number;
      let totalCents: number;
      let creditsAppliedUnits = 0;
      let creditPurchaseId: string | null = null;
      let issuedAt: Date;
      if (payment?.purpose === 'credit_purchase') {
        const [purchase] = await tx.select().from(creditPurchases).where(eq(creditPurchases.id, payment.creditPurchaseId!));
        kind = 'credit_purchase';
        creditPurchaseId = purchase.id;
        lines = [{ component: 'credits_purchase', description: 'Prepaid STC credits', units: purchase.units, unitPriceCents: purchase.unitPriceCents, amountCents: purchase.amountCents }];
        subtotalCents = purchase.amountCents;
        taxPolicy = purchase.taxPolicy;
        taxRateBp = purchase.taxRateBp;
        taxCents = purchase.taxCents;
        totalCents = purchase.totalCents;
        issuedAt = payment.confirmedAt ?? new Date();
      } else {
        if (!billing?.currentQuoteId && !payment?.quoteId) return null;
        const [quote] = await tx.select().from(feeQuotes).where(eq(feeQuotes.id, (payment?.quoteId ?? billing!.currentQuoteId)!));
        kind = 'service_fee';
        const method = payment && payment.creditsAppliedUnits > 0 ? 'credits' : 'hosted';
        const amounts = checkoutAmounts(quote, method, { policy: quote.taxPolicy, rateBp: quote.taxRateBp });
        creditsAppliedUnits = amounts.creditsUnits;
        lines = serviceFeeLines(quote, amounts.creditsUnits, amounts.creditsValueCents);
        subtotalCents = amounts.baseCents;
        taxPolicy = quote.taxPolicy;
        taxRateBp = quote.taxRateBp;
        taxCents = amounts.taxCents;
        totalCents = amounts.totalCents;
        issuedAt = payment?.confirmedAt ?? billing?.paidAt ?? new Date();
      }
      const number = await this.refs.next(INVOICE_COUNTER, 'INV', { pad: 3, start: 100 }, tx);
      const address = [company.addressLine, company.suburb, [company.state, company.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null;
      const [inv] = await tx
        .insert(invoices)
        .values({
          number,
          companyId,
          kind,
          status: 'issued',
          paymentId: payment?.id ?? null,
          billingEventId: kind === 'service_fee' ? (billing?.id ?? null) : null,
          creditPurchaseId,
          jobId: payment?.jobId ?? billing?.jobId ?? null,
          issuedOn: localIsoDate(issuedAt, tz),
          issuedAt: new Date(),
          billedToName: (payment?.billingName ?? company.billingName ?? company.legalName).slice(0, 200),
          billedToEmail: payment?.receiptEmail ?? company.billingEmail ?? null,
          billedToAbn: company.abn ?? null,
          billedToAddress: address,
          issuerName: issuer.name,
          issuerAbn: issuer.abn,
          issuerAddress: issuer.address,
          issuerEmail: issuer.email,
          issuerPhone: issuer.phone,
          issuerFooter: issuer.footer,
          subtotalCents,
          taxPolicy,
          taxRateBp,
          taxCents,
          totalCents,
          creditsAppliedUnits,
          amountReceivedCents: Math.min(payment?.amountCents ?? 0, totalCents),
          pdfStatus: 'pending',
        })
        .returning();
      await tx.insert(invoiceLines).values(lines.map((l, i) => ({ ...l, companyId, invoiceId: inv.id, lineNo: i + 1 })));
      if (inv.billedToEmail) {
        await this.notifier.message({ ...(await receiptMessage(tx, inv, inv.billedToEmail)), dedupeKey: `receipt:${inv.id}` }, tx);
      }
      await this.audit.record(
        {
          action: 'invoice.issued',
          entityType: 'invoice',
          entityId: inv.id,
          companyId,
          jobId: inv.jobId,
          module: 'billing',
          referenceDisplay: number,
          summary: `Receipt ${number} issued for ${formatAud(inv.amountReceivedCents)}${payment ? ` (${payment.reference})` : ' (included units)'}.`,
          after: { kind, totalCents, taxPolicy, amountReceivedCents: inv.amountReceivedCents },
          actorType: 'system',
          actorLabel: 'Billing',
        },
        tx,
      );
      return inv.id;
    });
    if (invoiceId) {
      await this.db.systemTx((tx) =>
        this.outbox.enqueue(INVOICE_PDF_TOPIC, { invoiceId }, { companyId: null, dedupeKey: `invoice-pdf:${invoiceId}`, maxAttempts: 8 }, tx),
      );
    }
  }

  /** Outbox handler: renders the receipt PDF to private storage (deterministic for the stored issue time). */
  async renderPdf(invoiceId: string): Promise<void> {
    const loaded = await this.db.systemTx(async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
      if (!inv || inv.pdfStatus === 'ready') return null;
      const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id)).orderBy(invoiceLines.lineNo);
      const company = await loadCompany(tx, inv.companyId);
      const extra = firstRow<{ reference: string | null; method: string | null; job_number: string | null; purchase_number: string | null }>(
        await tx.execute(sql`select p.reference, p.method, j.job_number, cp.number as purchase_number from invoices i
          left join payments p on p.id = i.payment_id left join jobs j on j.id = i.job_id left join credit_purchases cp on cp.id = i.credit_purchase_id
          where i.id = ${inv.id}`),
      );
      return { inv, lines, tz: companyTz(company), extra };
    });
    if (!loaded) return;
    const { inv, lines, tz, extra } = loaded;
    const spec = invoicePdfSpec(inv, lines, {
      timezone: tz,
      paymentReference: extra?.reference ?? null,
      jobNumber: extra?.job_number ?? null,
      purchaseNumber: extra?.purchase_number ?? null,
      method: extra?.method ?? null,
    });
    const key = StorageService.companyKey(inv.companyId, 'invoices', `${inv.number}.pdf`);
    const stored = await this.pdf.renderToStorage(spec, key, { companyId: inv.companyId, metadata: { invoiceId: inv.id } });
    await this.db.systemTx((tx) =>
      tx
        .update(invoices)
        .set({ pdfStatus: 'ready', pdfKey: stored.key, pdfSha256: stored.sha256, pdfGeneratedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(invoices.id, inv.id), sql`${invoices.pdfStatus} <> 'ready'`)),
    );
  }

  /** Hourly: queue receipts still missing for settled payments and included-units exports (e.g. issuer configured late). */
  @Cron(CronExpression.EVERY_HOUR, { name: BILLING_RECEIPT_SWEEP_JOB })
  async sweep(): Promise<void> {
    await this.jobs.run(BILLING_RECEIPT_SWEEP_JOB, () => this.sweepNow());
  }

  async sweepNow(now = new Date()): Promise<{ queued: number }> {
    return this.db.systemTx(async (tx) => {
      if (!(await invoiceIssuer(tx))) return { queued: 0 };
      const hour = now.toISOString().slice(0, 13);
      const missingPayments = rowsOf<{ id: string; company_id: string }>(
        await tx.execute(sql`select p.id, p.company_id from payments p where p.status in ('succeeded', 'partially_refunded', 'refunded')
          and not exists (select 1 from invoices i where i.payment_id = p.id and i.kind <> 'credit_note') limit 500`),
      );
      const missingEvents = rowsOf<{ id: string; company_id: string }>(
        await tx.execute(sql`select e.id, e.company_id from billing_events e where e.status = 'covered' and e.settlement = 'included_units'
          and not exists (select 1 from invoices i where i.billing_event_id = e.id and i.kind = 'service_fee') limit 500`),
      );
      let queued = 0;
      for (const p of missingPayments) {
        if (await this.outbox.enqueue(INVOICE_ISSUE_TOPIC, { paymentId: p.id }, { companyId: p.company_id, dedupeKey: `invoice:payment:${p.id}:${hour}` }, tx)) queued++;
      }
      for (const e of missingEvents) {
        if (await this.outbox.enqueue(INVOICE_ISSUE_TOPIC, { billingEventId: e.id }, { companyId: e.company_id, dedupeKey: `invoice:event:${e.id}:${hour}` }, tx)) queued++;
      }
      const stuckPdfs = rowsOf<{ id: string }>(await tx.execute(sql`select id from invoices where pdf_status <> 'ready' and issued_at < now() - interval '10 minutes' limit 500`));
      for (const i of stuckPdfs) {
        if (await this.outbox.enqueue(INVOICE_PDF_TOPIC, { invoiceId: i.id }, { companyId: null, dedupeKey: `invoice-pdf:${i.id}:${hour}` }, tx)) queued++;
      }
      return { queued };
    });
  }
}

const FAILURE_REASONS: Record<string, string> = {
  card_declined: 'The card was declined',
  insufficient_funds: 'The card was declined for insufficient funds',
  authentication_failed: 'Card verification failed',
  cancelled_by_user: 'The checkout was cancelled',
  session_expired: 'The checkout expired',
  processing_error: 'The payment provider could not process the payment',
  amount_mismatch: 'The amount did not match the quote',
};
