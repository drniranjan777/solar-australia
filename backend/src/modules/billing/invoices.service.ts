import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../common/context/request-context';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, TooManyRequestsError } from '../../common/errors/app-errors';
import { exportCsv } from '../../common/http/csv';
import { offsetOf, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { fileAccessLog, invoiceLines, invoices } from '../../database/schema';
import { readSetting } from '../plans/plan-settings';
import { companyTz, loadCompany, TAX_POLICY_LABELS } from './billing-context';
import type { InvoiceListQueryDto } from './dto/billing.dto';
import type { InvoiceDelivery, InvoiceDetail, InvoicePage, InvoiceRow, ReceiptResent, SignedUrl } from './dto/billing.response';
import { receiptMessage } from './invoice-documents';

type InvoiceRowDb = typeof invoices.$inferSelect;

interface InvoiceListSql {
  id: string;
  number: string;
  kind: string;
  status: string;
  issued_on: string;
  job_id: string | null;
  job_number: string | null;
  purchase_number: string | null;
  total_cents: number;
  tax_cents: number;
  refunded_cents: number;
  subtotal_cents: number;
  credits_applied_units: number;
  payment_reference: string | null;
  units: number;
  pv_units: number;
  battery_units: number;
  pv_rate: number | null;
  battery_rate: number | null;
  purchase_rate: number | null;
}

/** C21 invoices, C35 Invoice (BRD p4 invoice download, p12 receipts and invoice copies). */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifier: NotifierService,
  ) {}

  async list(actor: Actor, query: InvoiceListQueryDto): Promise<InvoicePage> {
    return this.db.tx(async (tx) => {
      const { limit, offset } = offsetOf(query);
      const rows = await this.rows(tx, actor.companyId!, query.status, limit, offset);
      const total = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from invoices where company_id = ${actor.companyId!} ${query.status ? sql`and status = ${query.status}` : sql``}`),
      );
      return paged(rows.map(toRow), Number(total?.n ?? 0), query);
    });
  }

  /** C21 "Export CSV" (invoices_{companyCode}_{YYYYMMDD}.csv; audited as billing.invoices.exported). */
  async export(actor: Actor, res: Response): Promise<void> {
    const companyId = actor.companyId!;
    const { company, rows } = await this.db.tx(async (tx) => ({
      company: await loadCompany(tx, companyId),
      rows: await this.rows(tx, companyId, undefined, 50_001, 0),
    }));
    const tz = companyTz(company);
    // The shared CSV helper lower-cases names and appends the export date: invoices_au-042-2026-12-17.csv.
    await exportCsv(res, this.audit, {
      filename: `invoices_${company.code}`,
      entity: 'billing.invoices',
      entityType: 'invoice',
      timeZone: tz,
      rows,
      columns: [
        { header: 'Number', value: (r) => r.number },
        { header: 'Issue date', value: (r) => r.issued_on, format: 'date' },
        { header: 'Kind', value: (r) => (r.kind === 'credit_purchase' ? 'Credit purchase' : r.kind === 'credit_note' ? 'Credit note' : 'Service fee') },
        { header: 'Job', value: (r) => r.job_number ?? (r.purchase_number ? `Credits ${r.purchase_number}` : '') },
        { header: 'PV units', value: (r) => r.pv_units, format: 'integer' },
        { header: 'Battery units', value: (r) => r.battery_units, format: 'integer' },
        { header: 'PV unit price', value: (r) => r.pv_rate ?? r.purchase_rate, format: 'aud' },
        { header: 'Battery unit price', value: (r) => r.battery_rate, format: 'aud' },
        { header: 'Credits applied', value: (r) => r.credits_applied_units, format: 'integer' },
        { header: 'Total', value: (r) => r.total_cents, format: 'aud' },
        { header: 'Tax', value: (r) => r.tax_cents, format: 'aud' },
        { header: 'Status', value: (r) => STATUS_LABELS[r.status] ?? r.status },
        { header: 'Payment reference', value: (r) => r.payment_reference ?? '' },
      ],
    });
  }

  async detail(actor: Actor, invoiceId: string): Promise<InvoiceDetail> {
    return this.db.tx(async (tx) => {
      const inv = await this.load(tx, actor.companyId!, invoiceId);
      const company = await loadCompany(tx, inv.companyId);
      const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id)).orderBy(asc(invoiceLines.lineNo));
      const pay = inv.paymentId
        ? firstRow<{ reference: string; method: string }>(await tx.execute(sql`select reference, method from payments where id = ${inv.paymentId}`))
        : null;
      const job = inv.jobId ? firstRow<{ id: string; job_number: string }>(await tx.execute(sql`select id, job_number from jobs where id = ${inv.jobId}`)) : null;
      const purchase = inv.creditPurchaseId
        ? firstRow<{ id: string; number: string }>(await tx.execute(sql`select id, number from credit_purchases where id = ${inv.creditPurchaseId}`))
        : null;
      const refunds = inv.paymentId
        ? rowsOf<{ reference: string; amount_cents: number; units_concerned: number; confirmed_at: Date | string | null }>(
            await tx.execute(sql`select reference, amount_cents, units_concerned, confirmed_at from refunds
              where payment_id = ${inv.paymentId} and status = 'succeeded' order by confirmed_at`),
          )
        : [];
      return {
        id: inv.id,
        number: inv.number,
        kind: inv.kind,
        status: inv.status,
        billedToName: inv.billedToName,
        billedToAbn: inv.billedToAbn ?? null,
        issueDate: inv.issuedOn,
        issuerName: inv.issuerName,
        issuerAbn: inv.issuerAbn ?? null,
        issuerFooter: inv.issuerFooter ?? null,
        payment: pay ? { reference: pay.reference, method: pay.method } : null,
        job: job ? { id: job.id, number: job.job_number } : null,
        creditPurchase: purchase ? { id: purchase.id, number: purchase.number } : null,
        lines: lines.map((l) => ({
          lineNo: l.lineNo,
          component: l.component,
          description: l.description,
          units: l.units ?? null,
          unitPriceCents: l.unitPriceCents ?? null,
          amountCents: l.amountCents,
        })),
        refunds: refunds.map((r) => ({
          reference: r.reference,
          amountCents: Number(r.amount_cents),
          units: Number(r.units_concerned),
          confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
        })),
        subtotalCents: inv.subtotalCents,
        taxPolicy: inv.taxPolicy,
        taxPolicyLabel: TAX_POLICY_LABELS[inv.taxPolicy],
        taxCents: inv.taxCents,
        totalCents: inv.totalCents,
        creditsAppliedUnits: inv.creditsAppliedUnits,
        amountReceivedCents: inv.amountReceivedCents,
        refundedCents: inv.refundedCents,
        balanceCents: inv.totalCents - inv.amountReceivedCents,
        pdfStatus: inv.pdfStatus,
        delivery: await deliveryOf(tx, inv),
        timezone: companyTz(company),
      };
    });
  }

  /** C35 "Download PDF": short-lived signed URL, logged in file_access_log and audited as invoice.downloaded. */
  async downloadUrl(actor: Actor, invoiceId: string): Promise<SignedUrl> {
    return this.db.tx(async (tx) => {
      const inv = await this.load(tx, actor.companyId!, invoiceId);
      if (inv.pdfStatus !== 'ready' || !inv.pdfKey) throw new ConflictError('PDF_NOT_READY', 'The PDF is still being prepared. Try again in a moment.');
      const minutes = Number(await readSetting<number>(tx, 'billing.invoiceDownloadUrlMinutes')) || 5;
      const link = await this.storage.signedDownloadUrl(inv.pdfKey, {
        expiresInSeconds: minutes * 60,
        disposition: 'attachment',
        filename: `${inv.number}.pdf`,
        contentType: 'application/pdf',
      });
      const ctx = RequestContext.current();
      await tx.insert(fileAccessLog).values({
        companyId: inv.companyId,
        userId: actor.userId,
        membershipId: actor.membershipId ?? null,
        actorType: actor.supportGrantId ? 'support' : 'user',
        resourceType: 'invoice',
        resourceId: inv.id,
        jobId: inv.jobId ?? null,
        action: 'signed_url',
        outcome: 'allowed',
        purpose: 'invoice_download',
        supportGrantId: actor.supportGrantId ?? null,
        signedUrlExpiresAt: link.expiresAt,
        correlationId: ctx?.requestId ?? null,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
      });
      await this.audit.record(
        {
          action: 'invoice.downloaded',
          entityType: 'invoice',
          entityId: inv.id,
          jobId: inv.jobId,
          module: 'billing',
          referenceDisplay: inv.number,
          summary: `Downloaded ${inv.number} (PDF).`,
        },
        tx,
      );
      return { url: link.url, expiresAt: link.expiresAt.toISOString() };
    });
  }

  /** C35 "Resend receipt": queues the receipt email again; limited to billing.receiptResendPerHour per invoice. */
  async resend(actor: Actor, invoiceId: string, recipient: string | undefined): Promise<ReceiptResent> {
    return this.db.tx(async (tx) => {
      const inv = await this.load(tx, actor.companyId!, invoiceId);
      const to = recipient?.trim() || inv.billedToEmail;
      if (!to) throw new BusinessRuleError('NO_RECIPIENT', 'This receipt has no email address. Enter one to send it.');
      const limit = Number(await readSetting<number>(tx, 'billing.receiptResendPerHour')) || 3;
      const used = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from audit_logs
          where company_id = ${inv.companyId} and action = 'receipt.resent' and entity_type = 'invoice' and entity_id = ${inv.id}
            and created_at > now() - interval '1 hour'`),
      );
      const count = Number(used?.n ?? 0);
      if (count >= limit) throw new TooManyRequestsError(`This receipt was sent ${limit} times in the last hour. Try again later.`);
      const message = await receiptMessage(tx, inv, to);
      await this.notifier.message({ ...message, dedupeKey: `receipt:${inv.id}:resend:${randomUUID()}` }, tx);
      const masked = maskEmail(to);
      await this.audit.record(
        {
          action: 'receipt.resent',
          entityType: 'invoice',
          entityId: inv.id,
          jobId: inv.jobId,
          module: 'billing',
          referenceDisplay: inv.number,
          summary: `Receipt ${inv.number} resent to ${masked}.`,
          after: { recipient: masked },
        },
        tx,
      );
      return { recipient: masked, remaining: Math.max(0, limit - count - 1) };
    });
  }

  private async load(tx: Tx, companyId: string, id: string): Promise<InvoiceRowDb> {
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.companyId, companyId)));
    if (!inv) throw new NotFoundError('invoice', 'Invoice not found.');
    return inv;
  }

  private async rows(tx: Tx, companyId: string, status: string | undefined, limit: number, offset: number): Promise<InvoiceListSql[]> {
    return rowsOf<InvoiceListSql>(
      await tx.execute(sql`select i.id, i.number, i.kind, i.status, i.issued_on::text as issued_on, i.job_id, j.job_number,
          cp.number as purchase_number, i.total_cents, i.tax_cents, i.refunded_cents, i.subtotal_cents, i.credits_applied_units,
          p.reference as payment_reference,
          coalesce((select sum(l.units) from invoice_lines l where l.invoice_id = i.id and l.component in ('pv', 'battery', 'credits_purchase')), 0)::int as units,
          coalesce((select sum(l.units) from invoice_lines l where l.invoice_id = i.id and l.component = 'pv'), 0)::int as pv_units,
          coalesce((select sum(l.units) from invoice_lines l where l.invoice_id = i.id and l.component = 'battery'), 0)::int as battery_units,
          (select max(l.unit_price_cents) from invoice_lines l where l.invoice_id = i.id and l.component = 'pv') as pv_rate,
          (select max(l.unit_price_cents) from invoice_lines l where l.invoice_id = i.id and l.component = 'battery') as battery_rate,
          (select max(l.unit_price_cents) from invoice_lines l where l.invoice_id = i.id and l.component = 'credits_purchase') as purchase_rate
        from invoices i
        left join jobs j on j.id = i.job_id
        left join credit_purchases cp on cp.id = i.credit_purchase_id
        left join payments p on p.id = i.payment_id
        where i.company_id = ${companyId} ${status ? sql`and i.status = ${status}` : sql``}
        order by i.issued_on desc, i.issued_at desc, i.number desc
        limit ${limit} offset ${offset}`),
    );
  }
}

const STATUS_LABELS: Record<string, string> = { issued: 'Paid', partially_refunded: 'Part refunded', refunded: 'Refunded', void: 'Void' };

function toRow(r: InvoiceListSql): InvoiceRow {
  const pvRate = r.pv_rate === null ? null : Number(r.pv_rate);
  const batteryRate = r.battery_rate === null ? null : Number(r.battery_rate);
  const purchaseRate = r.purchase_rate === null ? null : Number(r.purchase_rate);
  const rate = purchaseRate ?? (pvRate !== null && batteryRate !== null ? (pvRate === batteryRate ? pvRate : null) : (pvRate ?? batteryRate));
  return {
    id: r.id,
    number: r.number,
    kind: r.kind,
    status: r.status,
    issuedOn: r.issued_on,
    jobNumber: r.job_number,
    jobId: r.job_id,
    creditPurchaseNumber: r.purchase_number,
    units: Number(r.units),
    unitPriceCents: rate,
    totalCents: Number(r.total_cents),
    taxCents: Number(r.tax_cents),
    refundedCents: Number(r.refunded_cents),
    paymentReference: r.payment_reference,
  };
}

/** "lena.ng@example.test" → "l•••@example.test" (receipt delivery panels never show full addresses). */
export function maskEmail(email: string): string {
  const [local, domain] = email.trim().split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** Latest receipt delivery of an invoice (C35 "Receipt delivery"); queued until the message service picks it up. */
export async function deliveryOf(tx: Tx, inv: Pick<InvoiceRowDb, 'id' | 'billedToEmail'>): Promise<InvoiceDelivery | null> {
  const row = firstRow<{ recipient_masked: string; channel: string; status: string; sent_at: Date | string | null; last_error: string | null }>(
    await tx.execute(sql`select recipient_masked, channel, status, sent_at, last_error from message_deliveries
      where related_entity_type = 'invoice' and related_entity_id = ${inv.id} order by queued_at desc limit 1`),
  );
  if (row) {
    return {
      recipient: row.recipient_masked,
      channel: row.channel,
      status: row.status,
      sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
      failureReason: ['failed', 'bounced'].includes(row.status) ? (row.last_error ?? null) : null,
    };
  }
  if (!inv.billedToEmail) return null;
  return { recipient: maskEmail(inv.billedToEmail), channel: 'email', status: 'queued', sentAt: null, failureReason: null };
}

