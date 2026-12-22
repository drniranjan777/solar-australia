/*
 * Invoice content: receipt lines from the frozen quote or credit purchase, the PDF spec (C35, BRD p12
 * "create a receipt"), and the receipt email (templates payment_receipt / credit_purchase_receipt).
 * Pure formatting: amounts come from stored rows; nothing is recalculated from today's prices.
 */
import { sql } from 'drizzle-orm';
import { formatLocalDateTime, formatLongDate } from '../../common/utils/dates';
import { formatAud } from '../../common/utils/money';
import type { DirectMessageInput } from '../../core/notifications/notifier.service';
import type { PdfDocumentSpec } from '../../core/pdf';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import type { feeQuotes, invoiceLines, invoices } from '../../database/schema';
import { TAX_POLICY_LABELS } from './billing-context';

type InvoiceRow = typeof invoices.$inferSelect;
type LineRow = typeof invoiceLines.$inferSelect;
type QuoteRow = typeof feeQuotes.$inferSelect;

export interface DraftLine {
  component: LineRow['component'];
  description: string;
  units: number | null;
  unitPriceCents: number | null;
  amountCents: number;
}

/** Lines of an export receipt: PV and battery at the quoted rates, then included units and credits as reductions. */
export function serviceFeeLines(quote: QuoteRow, creditsUnits: number, creditsValueCents: number): DraftLine[] {
  const lines: DraftLine[] = [];
  if (quote.pvUnits > 0) lines.push({ component: 'pv', description: 'PV service units', units: quote.pvUnits, unitPriceCents: quote.pvRateCents, amountCents: quote.pvAmountCents });
  if (quote.batteryUnits > 0) {
    lines.push({ component: 'battery', description: 'Battery service units', units: quote.batteryUnits, unitPriceCents: quote.batteryRateCents, amountCents: quote.batteryAmountCents });
  }
  if (quote.allowanceUnits > 0) {
    lines.push({ component: 'included_units', description: 'Included plan units applied', units: quote.allowanceUnits, unitPriceCents: null, amountCents: -quote.includedValueCents });
  }
  if (creditsUnits > 0) lines.push({ component: 'credits_applied', description: 'Prepaid units applied', units: creditsUnits, unitPriceCents: null, amountCents: -creditsValueCents });
  return lines;
}

const pdfAud = (cents: number) => formatAud(cents);

/** C35 receipt as a PDF (stored under companies/<id>/invoices/). */
export function invoicePdfSpec(
  inv: InvoiceRow,
  lines: Array<Pick<LineRow, 'description' | 'units' | 'unitPriceCents' | 'amountCents'>>,
  context: { timezone: string; paymentReference: string | null; jobNumber: string | null; purchaseNumber: string | null; method: string | null },
): PdfDocumentSpec {
  const paid = inv.status === 'issued';
  const pill = paid
    ? { text: 'Paid', tone: 'g' as const }
    : inv.status === 'void'
      ? { text: 'Void', tone: 'n' as const }
      : { text: inv.status === 'refunded' ? 'Refunded' : 'Part refunded', tone: 'b' as const };
  const reference = context.method === 'credits' ? 'Prepaid credits' : (context.paymentReference ?? 'Included plan units');
  const keyRows = [
    { label: 'Billed to', value: inv.billedToName },
    { label: 'ABN', value: inv.billedToAbn ?? null },
    { label: 'Issue date', value: formatLongDate(inv.issuedOn) },
    { label: 'Payment', value: reference },
    inv.kind === 'credit_purchase' ? { label: 'Purchase', value: context.purchaseNumber } : { label: 'Job', value: context.jobNumber },
  ];
  const issuer = [inv.issuerName, inv.issuerAbn ? `ABN ${inv.issuerAbn.replace(/^(\d{2})(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4')}` : null, inv.issuerAddress, inv.issuerEmail, inv.issuerPhone]
    .filter(Boolean)
    .join(' | ');
  return {
    title: `Invoice ${inv.number}`,
    subject: inv.kind === 'credit_purchase' ? 'Prepaid credits receipt' : 'Platform service charge receipt',
    createdAt: inv.issuedAt,
    brandName: 'Solara',
    header: { title: 'Payment receipt', right: inv.number },
    footer: { left: inv.issuerFooter ?? `${inv.issuerName} | Issued ${formatLocalDateTime(inv.issuedAt, context.timezone)}` },
    blocks: [
      { type: 'pill', text: pill.text, tone: pill.tone },
      { type: 'heading', text: `Invoice ${inv.number}`, level: 1 },
      { type: 'paragraph', text: issuer, tone: 'muted' },
      { type: 'keyValue', rows: keyRows, columns: 2 },
      {
        type: 'table',
        columns: [
          { key: 'description', header: 'Description', width: 3 },
          { key: 'units', header: 'Units', align: 'right' },
          { key: 'rate', header: 'Rate', align: 'right' },
          { key: 'amount', header: 'Amount', align: 'right' },
        ],
        rows: lines.map((l) => ({
          description: l.description,
          units: l.units === null ? '' : l.units.toLocaleString('en-AU'),
          rate: l.unitPriceCents === null ? '' : pdfAud(l.unitPriceCents),
          amount: pdfAud(l.amountCents),
        })),
        footerRows: [
          { description: 'Subtotal', units: '', rate: '', amount: pdfAud(inv.subtotalCents) },
          ...(inv.taxPolicy === 'gst_exclusive' || inv.taxPolicy === 'gst_inclusive'
            ? [{ description: inv.taxPolicy === 'gst_inclusive' ? 'Includes GST' : 'GST', units: '', rate: '', amount: pdfAud(inv.taxCents) }]
            : []),
          { description: 'Total', units: '', rate: '', amount: pdfAud(inv.totalCents) },
        ],
      },
      { type: 'amount', label: 'Amount received', value: pdfAud(inv.amountReceivedCents) },
      ...(inv.refundedCents > 0 ? [{ type: 'keyValue' as const, rows: [{ label: 'Refunded', value: pdfAud(inv.refundedCents) }, { label: 'Net received', value: pdfAud(inv.amountReceivedCents - inv.refundedCents) }] }] : []),
      { type: 'paragraph', text: `${TAX_POLICY_LABELS[inv.taxPolicy]}. Tax fields depend on the agreed billing policy.`, tone: 'small' },
      { type: 'paragraph', text: 'Platform service fees are separate from certificate value and certificate quantities.', tone: 'small' },
    ],
  };
}

/** Receipt email of an invoice (first send and C35 "Resend receipt"). */
export async function receiptMessage(tx: Tx, inv: InvoiceRow, to: string): Promise<DirectMessageInput> {
  const info = firstRow<{ trading_name: string; reference: string | null; units: number | null; job_number: string | null; purchase_number: string | null; closing: number | null; purchase_units: number | null }>(
    await tx.execute(sql`select c.trading_name, p.reference, p.units, j.job_number, cp.number as purchase_number, cp.closing_balance as closing, cp.units as purchase_units
      from invoices i
      join companies c on c.id = i.company_id
      left join payments p on p.id = i.payment_id
      left join jobs j on j.id = i.job_id
      left join credit_purchases cp on cp.id = i.credit_purchase_id
      where i.id = ${inv.id}`),
  );
  const common = {
    channel: 'email' as const,
    to: { email: to, name: inv.billedToName },
    companyId: inv.companyId,
    relatedEntityType: 'invoice',
    relatedEntityId: inv.id,
  };
  if (inv.kind === 'credit_purchase') {
    return {
      ...common,
      templateKey: 'credit_purchase_receipt',
      variables: {
        'recipient.first_name': inv.billedToName,
        'company.name': info?.trading_name ?? inv.billedToName,
        'purchase.number': info?.purchase_number ?? '',
        'purchase.units': (info?.purchase_units ?? 0).toLocaleString('en-AU'),
        'payment.amount': formatAud(inv.amountReceivedCents),
        'balance.after': info?.closing === null || info?.closing === undefined ? '' : Number(info.closing).toLocaleString('en-AU'),
        'invoice.number': inv.number,
      },
    };
  }
  return {
    ...common,
    templateKey: 'payment_receipt',
    variables: {
      'recipient.first_name': inv.billedToName,
      'company.name': info?.trading_name ?? inv.billedToName,
      'payment.reference': info?.reference ?? 'Included plan units',
      'invoice.number': inv.number,
      'payment.amount': formatAud(inv.amountReceivedCents),
      'payment.units': Number(info?.units ?? 0).toLocaleString('en-AU'),
      'job.number': info?.job_number ?? '',
    },
  };
}
