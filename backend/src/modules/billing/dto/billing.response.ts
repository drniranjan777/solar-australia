import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { TAX_POLICIES, type TaxPolicy } from '../../../database/schema';

/** A reason an action is blocked (rendered by the client as an alert or tooltip). */
export class BillingBlocker {
  @ApiProperty({ example: 'no_published_rate' })
  code!: string;

  @ApiProperty({ example: 'No published price for your plan.' })
  message!: string;
}

// ------------------------------------------------------------------ C21 summary

export class BillingRate {
  @ApiProperty({ format: 'uuid' })
  versionId!: string;

  @ApiProperty({ example: 40 })
  pvRateCents!: number;

  @ApiProperty({ example: 40 })
  batteryRateCents!: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  effectiveFrom!: string | null;
}

export class BillingPlan {
  @ApiProperty({ example: 'Growth', nullable: true, type: String })
  name!: string | null;

  @ApiProperty({ type: BillingRate, nullable: true, description: 'Rate version in force; null when no price is published.' })
  rate!: BillingRate | null;

  @ApiProperty({ type: BillingRate, nullable: true, description: 'Next scheduled rate version (prices apply prospectively).' })
  upcomingRate!: BillingRate | null;

  @ApiProperty({ example: 25, nullable: true, type: Number })
  userLimit!: number | null;

  @ApiProperty({ example: true })
  overageAllowed!: boolean;

  @ApiProperty({ example: 40, nullable: true, type: Number, description: 'Credit unit price in cents; null when credits are not offered.' })
  creditUnitPriceCents!: number | null;
}

export class BillingSubscription {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'active' })
  status!: string;

  @ApiProperty({ type: String, format: 'date' })
  startsOn!: string;

  @ApiProperty({ type: String, format: 'date' })
  endsOn!: string;

  @ApiProperty({ example: 0 })
  includedUnits!: number;

  @ApiProperty({ example: 0 })
  includedUnitsUsed!: number;

  @ApiProperty({ example: false, description: 'Ends within companies.renewalWarningDays.' })
  renewalDue!: boolean;

  @ApiProperty({ example: 12 })
  daysToRenewal!: number;
}

export class BillingSeats {
  @ApiProperty({ example: 18 })
  used!: number;

  @ApiProperty({ example: 25, nullable: true, type: Number })
  limit!: number | null;
}

export class BillingMonthUsage {
  @ApiProperty({ example: 'December' })
  monthName!: string;

  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiProperty({ example: 3240, description: 'Units paid in the month less units reversed in the month.' })
  paidUnits!: number;

  @ApiProperty({ example: 129600, description: 'Fees of exports settled in the month (credits at fee value) less refunds; tax excluded.' })
  serviceFeesCents!: number;
}

export class BillingCredits {
  @ApiProperty({ example: 80 })
  available!: number;

  @ApiProperty({ example: 0 })
  reserved!: number;

  @ApiProperty({ example: 120 })
  used!: number;
}

export class BillingCreditPurchase {
  @ApiProperty({ example: true })
  enabled!: boolean;

  @ApiProperty({ example: 40, nullable: true, type: Number })
  unitPriceCents!: number | null;

  @ApiProperty({ example: 1 })
  minUnits!: number;

  @ApiProperty({ example: 100000 })
  maxUnits!: number;

  @ApiProperty({ example: null, nullable: true, type: Number })
  minimumChargeCents!: number | null;

  @ApiProperty({ example: 12, nullable: true, type: Number })
  creditExpiryMonths!: number | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  pendingPaymentId!: string | null;

  @ApiProperty({ type: [BillingBlocker] })
  blockers!: BillingBlocker[];
}

export class BillingInvoicing {
  @ApiProperty({ example: true, description: 'False until the platform configures billing.invoiceIssuer; receipts are then held.' })
  issuerConfigured!: boolean;

  @ApiProperty({ example: 0, description: 'Settled payments and exports still waiting for a receipt.' })
  awaitingReceipt!: number;
}

export class BillingSummaryCompany {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;

  @ApiProperty({ example: 'active' })
  status!: string;

  @ApiProperty({ example: false })
  restricted!: boolean;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

export class BillingSummary {
  @ApiProperty({ type: BillingSummaryCompany })
  company!: BillingSummaryCompany;

  @ApiProperty({ type: BillingPlan })
  plan!: BillingPlan;

  @ApiProperty({ type: BillingSubscription, nullable: true })
  subscription!: BillingSubscription | null;

  @ApiProperty({ type: BillingSeats })
  seats!: BillingSeats;

  @ApiProperty({ type: BillingMonthUsage })
  usage!: BillingMonthUsage;

  @ApiProperty({ type: BillingCredits })
  credits!: BillingCredits;

  @ApiProperty({ example: 2, description: 'Exports waiting for payment (open, quoted, failed or pending payment).' })
  unpaidExports!: number;

  @ApiProperty({ type: BillingCreditPurchase })
  creditPurchase!: BillingCreditPurchase;

  @ApiProperty({ enum: TAX_POLICIES })
  taxPolicy!: TaxPolicy;

  @ApiProperty({ example: 'Tax treatment to be confirmed' })
  taxPolicyLabel!: string;

  @ApiProperty({ type: BillingInvoicing })
  invoicing!: BillingInvoicing;

  @ApiProperty({ example: true })
  gatewayAvailable!: boolean;

  @ApiProperty({ type: [BillingBlocker], description: 'Why export fees cannot be charged now (no plan, no published rate).' })
  blockers!: BillingBlocker[];
}

// ------------------------------------------------------------------ fee estimate

export class FeeEstimateResult {
  @ApiProperty({ format: 'uuid' })
  rateVersionId!: string;

  @ApiProperty({ example: 40 })
  pvRateCents!: number;

  @ApiProperty({ example: 40 })
  batteryRateCents!: number;

  @ApiProperty({ example: 2600 })
  pvFeeCents!: number;

  @ApiProperty({ example: 6160 })
  batteryFeeCents!: number;

  @ApiProperty({ example: 8760 })
  totalFeeCents!: number;

  @ApiProperty({ example: 219 })
  totalUnits!: number;

  @ApiProperty({ example: 810300, nullable: true, type: Number })
  externalValueCents!: number | null;
}

// ------------------------------------------------------------------ invoices

export class InvoiceRow {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'INV-881' })
  number!: string;

  @ApiProperty({ enum: ['service_fee', 'credit_purchase', 'subscription', 'credit_note'] })
  kind!: string;

  @ApiProperty({ enum: ['issued', 'partially_refunded', 'refunded', 'void'] })
  status!: string;

  @ApiProperty({ type: String, format: 'date' })
  issuedOn!: string;

  @ApiProperty({ example: 'SL-1048', nullable: true, type: String })
  jobNumber!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  jobId!: string | null;

  @ApiProperty({ example: 'CR-301', nullable: true, type: String })
  creditPurchaseNumber!: string | null;

  @ApiProperty({ example: 219 })
  units!: number;

  @ApiProperty({ example: 40, nullable: true, type: Number, description: 'Null when PV and battery rates differ ("Mixed").' })
  unitPriceCents!: number | null;

  @ApiProperty({ example: 8760 })
  totalCents!: number;

  @ApiProperty({ example: 0 })
  taxCents!: number;

  @ApiProperty({ example: 0 })
  refundedCents!: number;

  @ApiProperty({ example: 'TX-3519', nullable: true, type: String })
  paymentReference!: string | null;
}

export class InvoicePage extends PagedResponse<InvoiceRow> {
  @ApiProperty({ type: [InvoiceRow] })
  items!: InvoiceRow[];
}

export class InvoiceLineView {
  @ApiProperty({ example: 1 })
  lineNo!: number;

  @ApiProperty({ enum: ['pv', 'battery', 'included_units', 'credits_applied', 'credits_purchase', 'subscription', 'refund', 'tax'] })
  component!: string;

  @ApiProperty({ example: 'PV service units' })
  description!: string;

  @ApiProperty({ example: 65, nullable: true, type: Number })
  units!: number | null;

  @ApiProperty({ example: 40, nullable: true, type: Number })
  unitPriceCents!: number | null;

  @ApiProperty({ example: 2600 })
  amountCents!: number;
}

export class InvoiceDelivery {
  @ApiProperty({ example: 'a•••s@example.test' })
  recipient!: string;

  @ApiProperty({ example: 'email' })
  channel!: string;

  @ApiProperty({ example: 'sent', description: 'queued, sending, sent, delivered, retry, failed, bounced or cancelled.' })
  status!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  failureReason!: string | null;
}

export class InvoiceRefundView {
  @ApiProperty({ example: 'RF-0012' })
  reference!: string;

  @ApiProperty({ example: 4000 })
  amountCents!: number;

  @ApiProperty({ example: 100 })
  units!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt!: string | null;
}

export class InvoicePaymentRef {
  @ApiProperty({ example: 'TX-3519' })
  reference!: string;

  @ApiProperty({ example: 'hosted' })
  method!: string;
}

export class InvoiceRecordRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'SL-1048' })
  number!: string;
}

export class InvoiceDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'INV-881' })
  number!: string;

  @ApiProperty({ enum: ['service_fee', 'credit_purchase', 'subscription', 'credit_note'] })
  kind!: string;

  @ApiProperty({ enum: ['issued', 'partially_refunded', 'refunded', 'void'] })
  status!: string;

  @ApiProperty({ example: 'Bayline Solar Pty Ltd' })
  billedToName!: string;

  @ApiProperty({ nullable: true, type: String })
  billedToAbn!: string | null;

  @ApiProperty({ type: String, format: 'date' })
  issueDate!: string;

  @ApiProperty({ example: 'Solara Platform Pty Ltd' })
  issuerName!: string;

  @ApiProperty({ nullable: true, type: String })
  issuerAbn!: string | null;

  @ApiProperty({ nullable: true, type: String })
  issuerFooter!: string | null;

  @ApiProperty({ description: 'The payment; null for included-unit receipts.', nullable: true, type: () => InvoicePaymentRef })
  payment!: InvoicePaymentRef | null;

  @ApiProperty({ nullable: true, type: () => InvoiceRecordRef })
  job!: InvoiceRecordRef | null;

  @ApiProperty({ nullable: true, type: () => InvoiceRecordRef })
  creditPurchase!: InvoiceRecordRef | null;

  @ApiProperty({ type: [InvoiceLineView] })
  lines!: InvoiceLineView[];

  @ApiProperty({ type: [InvoiceRefundView] })
  refunds!: InvoiceRefundView[];

  @ApiProperty({ example: 8760 })
  subtotalCents!: number;

  @ApiProperty({ enum: TAX_POLICIES })
  taxPolicy!: TaxPolicy;

  @ApiProperty({ example: 'Tax treatment to be confirmed' })
  taxPolicyLabel!: string;

  @ApiProperty({ example: 0 })
  taxCents!: number;

  @ApiProperty({ example: 8760 })
  totalCents!: number;

  @ApiProperty({ example: 0 })
  creditsAppliedUnits!: number;

  @ApiProperty({ example: 8760 })
  amountReceivedCents!: number;

  @ApiProperty({ example: 0 })
  refundedCents!: number;

  @ApiProperty({ example: 0, description: 'Total less amount received (outstanding).' })
  balanceCents!: number;

  @ApiProperty({ enum: ['pending', 'ready', 'failed'] })
  pdfStatus!: string;

  @ApiProperty({ type: InvoiceDelivery, nullable: true })
  delivery!: InvoiceDelivery | null;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

export class SignedUrl {
  @ApiProperty()
  url!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
}

export class ReceiptResent {
  @ApiProperty({ example: 'a•••s@example.test' })
  recipient!: string;

  @ApiProperty({ example: 2, description: 'Resends left in the current hour.' })
  remaining!: number;
}

// ------------------------------------------------------------------ C22 billing event

export class QuoteView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Q-1842' })
  number!: string;

  @ApiProperty({ enum: ['active', 'expired', 'accepted', 'superseded'] })
  status!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ format: 'uuid' })
  planVersionId!: string;

  @ApiProperty({ example: 65 })
  pvUnits!: number;

  @ApiProperty({ example: 154 })
  batteryUnits!: number;

  @ApiProperty({ example: 219 })
  totalUnits!: number;

  @ApiProperty({ example: 40 })
  pvRateCents!: number;

  @ApiProperty({ example: 40 })
  batteryRateCents!: number;

  @ApiProperty({ example: 2600 })
  pvAmountCents!: number;

  @ApiProperty({ example: 6160 })
  batteryAmountCents!: number;

  @ApiProperty({ example: 0 })
  includedUnitsApplied!: number;

  @ApiProperty({ example: 0 })
  includedValueCents!: number;

  @ApiProperty({ example: 65 })
  chargeablePvUnits!: number;

  @ApiProperty({ example: 154 })
  chargeableBatteryUnits!: number;

  @ApiProperty({ example: 8760, description: 'Fee after included units, before credits and tax.' })
  feeCents!: number;

  @ApiProperty({ example: 80 })
  creditBalanceUnits!: number;

  @ApiProperty({ example: 80 })
  creditsApplied!: number;

  @ApiProperty({ example: 3200 })
  creditsValueCents!: number;

  @ApiProperty({ enum: TAX_POLICIES })
  taxPolicy!: TaxPolicy;

  @ApiProperty({ nullable: true, type: Number })
  taxRateBp!: number | null;

  @ApiProperty({ example: 0 })
  taxCents!: number;

  @ApiProperty({ example: 8760, description: 'Amount payable by hosted checkout (no credits).' })
  totalCents!: number;

  @ApiProperty({ example: 'AUD' })
  currency!: string;
}

export class BillingEventSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['export', 'delta'] })
  kind!: string;

  @ApiProperty({ example: 'quoted' })
  status!: string;

  @ApiProperty({ example: 'First approved export' })
  triggerLabel!: string;

  @ApiProperty({ example: 2 })
  jobVersion!: number;

  @ApiProperty({ example: 65 })
  pvUnits!: number;

  @ApiProperty({ example: 154 })
  batteryUnits!: number;

  @ApiProperty({ example: 219 })
  totalUnits!: number;

  @ApiProperty({ example: 0 })
  priorPaidUnits!: number;

  @ApiProperty({ example: 0, description: 'Delta credit (fewer units than paid) awaiting or after agreement.' })
  creditUnits!: number;

  @ApiProperty({ example: 0 })
  creditValueCents!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  agreedAt!: string | null;

  @ApiProperty({ nullable: true, type: String })
  settlement!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paidAt!: string | null;

  @ApiProperty({ example: 3 })
  rowVersion!: number;
}

export class BillingJobRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'SL-1048' })
  number!: string;

  @ApiProperty({ nullable: true, type: String })
  name!: string | null;

  @ApiProperty({ example: 'approved' })
  status!: string;
}

export class BillingReportRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 2 })
  version!: number;

  @ApiProperty({ example: 'ready' })
  status!: string;
}

export class BillingEventCredits {
  @ApiProperty({ example: 80 })
  available!: number;

  @ApiProperty({ example: 0 })
  reserved!: number;

  @ApiProperty({ example: 80, description: 'Credits applied with "Use prepaid units" (from the quote).' })
  applicableUnits!: number;

  @ApiProperty({ example: 3200 })
  applicableValueCents!: number;

  @ApiProperty({ example: 5560, nullable: true, type: Number, description: 'Payable with "Use prepaid units" (tax recomputed on the balance).' })
  payableWithCreditsCents!: number | null;

  @ApiProperty({ example: 0, nullable: true, type: Number })
  taxWithCreditsCents!: number | null;
}

export class BillingDefaults {
  @ApiProperty({ example: 'Bayline Solar Pty Ltd' })
  billingName!: string;

  @ApiProperty({ example: 'accounts@example.test', nullable: true, type: String })
  receiptEmail!: string | null;
}

export class BillingEventView {
  @ApiProperty({ type: BillingEventSummary })
  event!: BillingEventSummary;

  @ApiProperty({ type: BillingJobRef })
  job!: BillingJobRef;

  @ApiProperty({ type: BillingReportRef, nullable: true })
  reportVersion!: BillingReportRef | null;

  @ApiProperty({ type: QuoteView, nullable: true })
  quote!: QuoteView | null;

  @ApiProperty({ type: BillingEventCredits })
  credits!: BillingEventCredits;

  @ApiProperty({ type: BillingDefaults })
  defaults!: BillingDefaults;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  pendingPaymentId!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  paidPaymentId!: string | null;

  @ApiProperty({ example: true })
  gatewayAvailable!: boolean;

  @ApiProperty({ example: true, description: 'The member holds billing.checkout.' })
  canCheckout!: boolean;

  @ApiProperty({ enum: TAX_POLICIES })
  taxPolicy!: TaxPolicy;

  @ApiProperty({ example: 'Tax treatment to be confirmed' })
  taxPolicyLabel!: string;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;

  @ApiProperty({ type: [BillingBlocker] })
  blockers!: BillingBlocker[];
}

export class CheckoutResult {
  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Null when included units settled the export (no payment).' })
  paymentId!: string | null;

  @ApiProperty({ enum: ['pending', 'succeeded', 'covered'] })
  status!: string;

  @ApiProperty({ nullable: true, type: String, description: 'Provider-hosted checkout page; null when nothing is collected.' })
  redirectUrl!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  billingEventId!: string | null;
}

export class ExportGateView {
  @ApiProperty({ enum: ['paid', 'covered', 'not_required', 'payment_required', 'pending_payment', 'agreement_required', 'blocked'] })
  state!: string;

  @ApiProperty({ format: 'uuid' })
  jobId!: string;

  @ApiProperty({ nullable: true, type: Number })
  jobVersion!: number | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  billingEventId!: string | null;

  @ApiProperty({ enum: ['export', 'delta'], nullable: true, type: String })
  kind!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  paidPaymentId!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  pendingPaymentId!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  invoiceId!: string | null;

  @ApiProperty({ nullable: true, type: String, example: '/billing/checkout/0f0c…' })
  checkoutPath!: string | null;

  @ApiProperty({ type: [BillingBlocker] })
  blockers!: BillingBlocker[];
}

// ------------------------------------------------------------------ payment status (C23, C36, C47, C49)

export class PaymentStatusDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'TX-3519' })
  reference!: string;

  @ApiProperty({ enum: ['export_fee', 'credit_purchase'] })
  purpose!: string;

  @ApiProperty({ enum: ['hosted', 'credits', 'credits_and_hosted'] })
  method!: string;

  @ApiProperty({ enum: ['created', 'pending', 'succeeded', 'failed', 'cancelled', 'expired', 'refunded', 'partially_refunded'] })
  status!: string;

  @ApiProperty({ example: 8760 })
  amountCents!: number;

  @ApiProperty({ example: 'AUD' })
  currency!: string;

  @ApiProperty({ example: 219 })
  units!: number;

  @ApiProperty({ example: 0 })
  creditsAppliedUnits!: number;

  @ApiProperty({ nullable: true, type: String, example: 'card_declined' })
  failureCategory!: string | null;

  @ApiProperty({ nullable: true, type: String })
  failureMessage!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'webhook' })
  verifiedVia!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  verifiedAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the attempt failed, expired or was cancelled (C36 polls for a late success for 10 minutes from here).',
  })
  closedAt!: string | null;

  @ApiProperty({ description: 'Refunded so far in integer cents (AUD); 0 unless refunded or partially refunded.', example: 0 })
  refundedCents!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sessionExpiresAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Earliest time "Check status" may run again.' })
  refreshAvailableAt!: string | null;

  @ApiProperty({ nullable: true, type: String, description: 'Hosted page to resume a pending checkout (only while its session is open).' })
  checkoutUrl!: string | null;

  @ApiProperty({ nullable: true, type: String })
  billingName!: string | null;

  @ApiProperty({ nullable: true, type: String })
  receiptEmail!: string | null;

  @ApiProperty({ example: 'sandbox', enum: ['sandbox', 'live'] })
  mode!: string;
}

export class PaymentSteps {
  @ApiProperty({ example: true })
  checkoutStarted!: boolean;

  @ApiProperty({ example: false })
  providerResponded!: boolean;

  @ApiProperty({ example: false })
  verified!: boolean;
}

export class PaymentEventRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'paid' })
  status!: string;

  @ApiProperty({ enum: ['export', 'delta'] })
  kind!: string;

  @ApiProperty({ example: 2 })
  jobVersion!: number;

  @ApiProperty({ example: 219 })
  totalUnits!: number;

  @ApiProperty({ example: 219 })
  paidUnits!: number;

  @ApiProperty({ example: 8760 })
  feeCents!: number;
}

export class PaymentInvoiceRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'INV-881' })
  number!: string;

  @ApiProperty({ example: 'issued' })
  status!: string;

  @ApiProperty({ enum: ['pending', 'ready', 'failed'] })
  pdfStatus!: string;

  @ApiProperty({ type: InvoiceDelivery, nullable: true })
  delivery!: InvoiceDelivery | null;
}

export class PaymentReportRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 2 })
  version!: number;

  @ApiProperty({ example: 'ready' })
  status!: string;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true, description: 'Frozen cover snapshot (ReportCover) once generated.' })
  cover!: Record<string, unknown> | null;
}

export class PaymentPurchaseRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CR-301' })
  number!: string;

  @ApiProperty({ example: 500 })
  units!: number;

  @ApiProperty({ example: 40 })
  unitPriceCents!: number;

  @ApiProperty({ example: 'paid' })
  status!: string;

  @ApiProperty({ example: 80, nullable: true, type: Number })
  openingBalance!: number | null;

  @ApiProperty({ example: 580, nullable: true, type: Number })
  closingBalance!: number | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  expiresOn!: string | null;
}

export class PaymentCompanyRef {
  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;
}

export class PaymentPlanRef {
  @ApiProperty({ example: 'Growth' })
  name!: string;
}

export class PaymentStatusView {
  @ApiProperty({ type: PaymentStatusDetail })
  payment!: PaymentStatusDetail;

  @ApiProperty({ type: QuoteView, nullable: true })
  quote!: QuoteView | null;

  @ApiProperty({ type: PaymentEventRef, nullable: true })
  billingEvent!: PaymentEventRef | null;

  @ApiProperty({ type: BillingJobRef, nullable: true })
  job!: BillingJobRef | null;

  @ApiProperty({ type: PaymentInvoiceRef, nullable: true })
  invoice!: PaymentInvoiceRef | null;

  @ApiProperty({ type: PaymentReportRef, nullable: true })
  report!: PaymentReportRef | null;

  @ApiProperty({ type: PaymentPurchaseRef, nullable: true })
  creditPurchase!: PaymentPurchaseRef | null;

  @ApiProperty({ type: () => PaymentCompanyRef })
  company!: PaymentCompanyRef;

  @ApiProperty({ type: () => PaymentPlanRef, nullable: true })
  plan!: PaymentPlanRef | null;

  @ApiProperty({ type: PaymentSteps })
  steps!: PaymentSteps;

  @ApiProperty({ example: 80 })
  creditsAvailable!: number;

  @ApiProperty({ example: false, description: 'Pending longer than billing.pendingWarningMinutes.' })
  pendingWarning!: boolean;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

// ------------------------------------------------------------------ C46 credit purchases

export class CreditPurchasePreview {
  @ApiProperty({ example: 500 })
  units!: number;

  @ApiProperty({ example: 40 })
  unitPriceCents!: number;

  @ApiProperty({ example: 20000 })
  amountCents!: number;

  @ApiProperty({ example: 0 })
  taxCents!: number;

  @ApiProperty({ example: 20000 })
  totalCents!: number;

  @ApiProperty({ example: 80 })
  balanceBefore!: number;

  @ApiProperty({ example: 580 })
  balanceAfter!: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  expiresOn!: string | null;

  @ApiProperty({ enum: TAX_POLICIES })
  taxPolicy!: TaxPolicy;

  @ApiProperty({ example: 'Tax treatment to be confirmed' })
  taxPolicyLabel!: string;
}

export class CreditPurchaseCreated {
  @ApiProperty({ format: 'uuid' })
  creditPurchaseId!: string;

  @ApiProperty({ example: 'CR-301' })
  number!: string;

  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty()
  redirectUrl!: string;
}
