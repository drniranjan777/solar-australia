import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { PAYMENT_MODES, RECONCILIATION_REASONS, RECONCILIATION_RESOLUTIONS, RECONCILIATION_STATUSES, REFUND_REASON_CODES } from '../../../database/schema';
import { TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../payment-labels';

// ---------------------------------------------------------------- shared refs

export class PersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rory Bell' })
  name!: string;
}

export class CompanyRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;
}

export class RecordRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'SL-1048' })
  reference!: string;
}

// ---------------------------------------------------------------- S15 gateway

export class ProviderOption {
  @ApiProperty({ example: 'sandbox' })
  key!: string;

  @ApiProperty({ example: 'Hosted gateway (sandbox simulator)' })
  label!: string;

  /** Only adapters that can process real money may be saved for the live environment. */
  @ApiProperty()
  supportsLive!: boolean;
}

export class ProviderList {
  @ApiProperty({ type: [ProviderOption] })
  items!: ProviderOption[];
}

export class TestResultSummary {
  @ApiProperty()
  ok!: boolean;

  /** Redacted provider message. */
  @ApiProperty()
  message!: string;
}

/** Masked gateway configuration of one environment (secrets are never returned). */
export class GatewayConfig {
  @ApiProperty({ enum: PAYMENT_MODES })
  environment!: 'sandbox' | 'live';

  @ApiPropertyOptional({ nullable: true, example: 'sandbox' })
  providerKey!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Hosted gateway (sandbox simulator)' })
  providerLabel!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'demo_au_018' })
  merchantId!: string | null;

  @ApiProperty({ enum: ['AUD'] })
  currency!: 'AUD';

  @ApiPropertyOptional({ nullable: true, example: '5321' })
  apiKeyLast4!: string | null;

  /** Where the stored key lives: typed into S15 (sealed) or the deployment's secret manager (environment). */
  @ApiPropertyOptional({ nullable: true, enum: ['stored', 'environment'] })
  apiKeySource!: 'stored' | 'environment' | null;

  @ApiPropertyOptional({ nullable: true, example: '2026' })
  webhookSecretLast4!: string | null;

  @ApiPropertyOptional({ nullable: true, enum: ['stored', 'environment'] })
  webhookSecretSource!: 'stored' | 'environment' | null;

  @ApiProperty({ example: '/webhooks/payment' })
  callbackPath!: string;

  @ApiProperty({ example: 'https://api.example.test/api/v1/webhooks/payment' })
  callbackUrl!: string;

  @ApiProperty({ enum: ['not_configured', 'untested', 'connected', 'error', 'disabled'] })
  configStatus!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastTestAt!: string | null;

  @ApiPropertyOptional({ type: TestResultSummary, nullable: true })
  lastTestResult!: TestResultSummary | null;

  @ApiProperty({ enum: ['not_received', 'verified', 'failing'] })
  webhookSignature!: string;

  /** This environment processes checkouts now. */
  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ example: 3 })
  rowVersion!: number;
}

export class GatewayTestResult {
  @ApiProperty({ enum: ['passed', 'failed'] })
  result!: 'passed' | 'failed';

  @ApiProperty()
  message!: string;

  @ApiProperty({ format: 'date-time' })
  testedAt!: string;

  /** Whether the signed test webhook verified through POST /webhooks/payment (null when not attempted). */
  @ApiPropertyOptional({ nullable: true })
  webhookVerified!: boolean | null;
}

export class LiveGateItem {
  @ApiProperty({ example: 'sandbox_reconciliation' })
  kind!: string;

  @ApiProperty({ example: 'Reconciled sandbox payment (Finance)' })
  label!: string;

  @ApiProperty()
  satisfied!: boolean;

  /** RR-### of the approved release readiness item. */
  @ApiPropertyOptional({ nullable: true, example: 'RR-004' })
  reference!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'TX-3519' })
  subjectLabel!: string | null;
}

/** BRD p18-36: Finance evidence required before live payments (enforced when readiness.enforcedGates lists live_payments). */
export class LiveGateCheck {
  @ApiProperty()
  enforced!: boolean;

  @ApiProperty()
  satisfied!: boolean;

  @ApiProperty({ type: [LiveGateItem] })
  items!: LiveGateItem[];
}

/** S15 "Connection health". */
export class PaymentHealth {
  @ApiProperty()
  configured!: boolean;

  @ApiPropertyOptional({ nullable: true, enum: PAYMENT_MODES })
  activeEnvironment!: 'sandbox' | 'live' | null;

  @ApiPropertyOptional({ nullable: true })
  providerKey!: string | null;

  @ApiPropertyOptional({ nullable: true })
  providerLabel!: string | null;

  @ApiProperty({ enum: ['not_configured', 'untested', 'connected', 'error', 'disabled'] })
  configStatus!: string;

  @ApiProperty({ enum: ['not_received', 'verified', 'failing'] })
  webhookSignature!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastWebhookAt!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastTestAt!: string | null;

  @ApiPropertyOptional({ type: TestResultSummary, nullable: true })
  lastTestResult!: TestResultSummary | null;

  /** Open reconciliation items for unmatched provider events and amount mismatches. */
  @ApiProperty({ example: 2 })
  unmatchedEvents!: number;

  @ApiProperty()
  liveEnabled!: boolean;

  @ApiProperty()
  liveConfigured!: boolean;

  /** The live configuration passed its last connection test. */
  @ApiProperty()
  liveConfigTested!: boolean;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  liveActivatedAt!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  liveActivatedBy!: PersonRef | null;

  @ApiProperty({ type: LiveGateCheck })
  liveGate!: LiveGateCheck;
}

// ---------------------------------------------------------------- UI-05 transactions

export class TransactionItem {
  /** payments.id or refunds.id (the detail route accepts both). */
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['payment', 'refund'] })
  kind!: 'payment' | 'refund';

  /** Original payment (equals id for payments). */
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ example: 'TX-3519' })
  reference!: string;

  /** Capture or confirmation time; creation time for attempts that never settled. */
  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ type: CompanyRef })
  company!: CompanyRef;

  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: string;

  @ApiProperty({ example: 'Export payment' })
  typeLabel!: string;

  /** "SL-1048 • report v2" or "CR-301". */
  @ApiPropertyOptional({ nullable: true, example: 'SL-1048 • report v2' })
  subjectLabel!: string | null;

  /** Negative for refunds. */
  @ApiProperty({ example: 219 })
  units!: number;

  /** Negative for refunds. */
  @ApiProperty({ example: 8760 })
  amountCents!: number;

  @ApiProperty({ enum: TRANSACTION_STATUSES })
  status!: string;

  @ApiProperty({ example: 'Paid' })
  statusLabel!: string;

  @ApiProperty({ enum: PAYMENT_MODES })
  mode!: string;

  /** Provider payment or refund id (never card data). */
  @ApiPropertyOptional({ nullable: true })
  providerReference!: string | null;
}

/** UI-05 KPI row (cash basis, by transaction date). */
export class TransactionTotals {
  @ApiProperty({ example: 3305600 })
  capturedCents!: number;

  @ApiProperty({ example: 412 })
  capturedCount!: number;

  @ApiProperty({ example: 64000 })
  refundedCents!: number;

  @ApiProperty({ example: 6 })
  refundCount!: number;

  @ApiProperty({ example: 3241600 })
  netCents!: number;

  @ApiProperty({ example: 4 })
  needsAttention!: number;

  @ApiProperty({ example: 2 })
  failedCount!: number;

  @ApiProperty({ example: 2 })
  unmatchedCount!: number;

  @ApiProperty({ example: 0 })
  refundApprovals!: number;
}

export class TransactionPage extends PagedResponse<TransactionItem> {
  @ApiProperty({ type: [TransactionItem] })
  items!: TransactionItem[];

  @ApiProperty({ type: TransactionTotals })
  totals!: TransactionTotals;

  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;
}

/** One row of the UI-05 "Needs attention" queue. */
export class AttentionItem {
  @ApiProperty({ enum: ['reconciliation', 'failed_payment', 'refund_approval'] })
  kind!: 'reconciliation' | 'failed_payment' | 'refund_approval';

  /** Reconciliation item, payment or refund id (by kind). */
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  receivedAt!: string;

  /** "Failed payment TX-3516" or "Provider event evt_…9832". */
  @ApiProperty()
  sourceLabel!: string;

  @ApiPropertyOptional({ type: CompanyRef, nullable: true })
  company!: CompanyRef | null;

  @ApiPropertyOptional({ nullable: true, example: 2600 })
  amountCents!: number | null;

  @ApiProperty({ example: 'card_declined' })
  reason!: string;

  @ApiProperty({ example: 'Card declined' })
  reasonLabel!: string;

  /** Payment to open in S16, when known. */
  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  paymentId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'REC-0004' })
  reference!: string | null;
}

export class AttentionPage extends PagedResponse<AttentionItem> {
  @ApiProperty({ type: [AttentionItem] })
  items!: AttentionItem[];
}

// ---------------------------------------------------------------- S16 detail

export class TimelineItem {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'payment_verified' })
  kind!: string;

  @ApiProperty({ example: 'Payment verified' })
  title!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  /** "event 9832", "INV-881", "RES-0091 • 80 units". */
  @ApiPropertyOptional({ nullable: true })
  reference!: string | null;

  @ApiProperty({ example: 'paid' })
  status!: string;

  @ApiProperty({ example: 'Paid' })
  statusLabel!: string;

  @ApiProperty({ enum: ['g', 'y', 'r', 'b', 'n', 'v'] })
  tone!: string;

  /** S18-A activity event, when one was recorded. */
  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  auditEventId!: string | null;
}

export class RefundableSummary {
  /** Captured − confirmed refunds − open requests. */
  @ApiProperty({ example: 8760 })
  maximumCents!: number;

  /** Units not yet reversed or requested. */
  @ApiProperty({ example: 219 })
  unitsRemaining!: number;

  /** Credit purchases: unused units that can still be reversed. */
  @ApiPropertyOptional({ nullable: true })
  unusedCreditUnits!: number | null;

  @ApiProperty()
  refundable!: boolean;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;
}

export class RefundRequestView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CS-1942' })
  reference!: string;

  @ApiProperty({ example: 800 })
  amountCents!: number;

  @ApiProperty({ example: 20 })
  unitsConcerned!: number;

  @ApiProperty()
  pvUnits!: number;

  @ApiProperty()
  batteryUnits!: number;

  @ApiProperty({ enum: REFUND_REASON_CODES })
  reasonCode!: string;

  @ApiProperty({ example: 'Incorrect quantity' })
  reasonLabel!: string;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;

  @ApiProperty({ example: 'pending_approval' })
  status!: string;

  /** S16 pill value (statusPill domain "refund"). */
  @ApiProperty({ example: 'awaiting_approval' })
  displayStatus!: string;

  @ApiProperty({ example: 'Awaiting approval' })
  statusLabel!: string;

  @ApiProperty({ type: PersonRef })
  requestedBy!: PersonRef;

  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;

  @ApiProperty({ type: PersonRef })
  approver!: PersonRef;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  decidedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  decisionNote!: string | null;

  /** TX-#### of the reversal once the provider confirmed it. */
  @ApiPropertyOptional({ nullable: true, example: 'TX-3520' })
  transactionReference!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  confirmedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  failureMessage!: string | null;

  @ApiProperty()
  rowVersion!: number;
}

export class TransactionViewer {
  @ApiProperty()
  canRequestRefund!: boolean;

  /** The signed-in user is the named approver of the open request. */
  @ApiProperty()
  canDecide!: boolean;

  /** The signed-in user requested the open request. */
  @ApiProperty()
  canWithdraw!: boolean;

  /** "Check with provider" for a pending checkout. */
  @ApiProperty()
  canVerify!: boolean;
}

export class TransactionDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['payment', 'refund'] })
  kind!: 'payment' | 'refund';

  /** The original payment (same as id for payments). */
  @ApiProperty({ format: 'uuid' })
  paymentId!: string;

  @ApiProperty({ example: 'TX-3519' })
  reference!: string;

  /** S16 heading event label: "Export paid", "Checkout", "Credit purchase", "Reversal". */
  @ApiProperty({ example: 'Export paid' })
  eventLabel!: string;

  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: string;

  @ApiProperty({ example: 'Export payment' })
  typeLabel!: string;

  @ApiProperty({ type: CompanyRef })
  company!: CompanyRef;

  @ApiProperty({ enum: TRANSACTION_STATUSES })
  status!: string;

  @ApiProperty({ example: 'Paid' })
  statusLabel!: string;

  @ApiProperty({ enum: PAYMENT_MODES })
  mode!: string;

  @ApiPropertyOptional({ nullable: true, example: 'sandbox' })
  provider!: string | null;

  @ApiPropertyOptional({ nullable: true })
  providerLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  providerPaymentId!: string | null;

  @ApiProperty({ enum: ['hosted', 'credits', 'credits_and_hosted'] })
  method!: string;

  /** Billable units (credit purchases: credits bought). Refund rows: units reversed. */
  @ApiProperty({ example: 219 })
  units!: number;

  @ApiProperty()
  creditsAppliedUnits!: number;

  @ApiPropertyOptional({ nullable: true, example: 40 })
  pvRateCents!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 40 })
  batteryRateCents!: number | null;

  /** Captured amount (stays the captured value after refunds). Refund rows: the refunded amount. */
  @ApiProperty({ example: 8760 })
  amountCents!: number;

  @ApiProperty({ example: 0 })
  refundedCents!: number;

  @ApiProperty({ example: 0 })
  refundedUnits!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  confirmedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  verifiedVia!: string | null;

  @ApiPropertyOptional({ nullable: true })
  failureCategory!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Card declined' })
  failureLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  failureMessage!: string | null;

  @ApiPropertyOptional({ type: RecordRef, nullable: true })
  job!: RecordRef | null;

  @ApiPropertyOptional({ type: RecordRef, nullable: true })
  quote!: RecordRef | null;

  @ApiPropertyOptional({ type: RecordRef, nullable: true })
  creditPurchase!: RecordRef | null;

  /** For refund rows: the payment this reverses. */
  @ApiPropertyOptional({ type: RecordRef, nullable: true })
  original!: RecordRef | null;

  @ApiProperty({ type: [TimelineItem] })
  timeline!: TimelineItem[];

  @ApiProperty({ type: RefundableSummary })
  refundable!: RefundableSummary;

  @ApiPropertyOptional({ type: RefundRequestView, nullable: true })
  openRefund!: RefundRequestView | null;

  @ApiProperty({ type: [RefundRequestView] })
  refunds!: RefundRequestView[];

  /** Earliest time "Check with provider" may run again (billing.paymentLookupCooldownSeconds). */
  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  nextLookupAt!: string | null;

  @ApiProperty({ type: TransactionViewer })
  viewer!: TransactionViewer;

  @ApiProperty()
  rowVersion!: number;
}

export class RefundApproverOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rory Bell' })
  name!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Finance approver' })
  title!: string | null;
}

export class RefundApproverList {
  @ApiProperty({ type: [RefundApproverOption] })
  items!: RefundApproverOption[];
}

export class CreatedRefundRequest {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CS-1942' })
  reference!: string;

  @ApiProperty({ example: 'awaiting_approval' })
  status!: string;

  @ApiProperty({ type: PersonRef })
  approver!: PersonRef;
}

// ---------------------------------------------------------------- reconciliation

export class ReconciliationItemDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'REC-0004' })
  reference!: string;

  @ApiProperty({ enum: RECONCILIATION_REASONS })
  reason!: string;

  @ApiProperty({ example: 'No matching billing event' })
  reasonLabel!: string;

  @ApiProperty({ enum: RECONCILIATION_STATUSES })
  status!: string;

  @ApiProperty({ example: 'sandbox' })
  provider!: string;

  @ApiPropertyOptional({ nullable: true, enum: PAYMENT_MODES })
  mode!: string | null;

  @ApiProperty({ example: 'pi_sbx_…9832' })
  providerReference!: string;

  @ApiPropertyOptional({ nullable: true })
  amountCents!: number | null;

  @ApiPropertyOptional({ nullable: true })
  expectedAmountCents!: number | null;

  @ApiProperty({ example: 'AUD' })
  currency!: string;

  @ApiProperty({ format: 'date-time' })
  receivedAt!: string;

  /** Webhook signature of the provider event ("verified"), or null when the item came from a reconciliation run. */
  @ApiPropertyOptional({ nullable: true, enum: ['verified'] })
  signature!: 'verified' | null;

  @ApiPropertyOptional({ nullable: true })
  providerEventType!: string | null;

  @ApiPropertyOptional({ type: CompanyRef, nullable: true })
  company!: CompanyRef | null;

  @ApiPropertyOptional({ type: RecordRef, nullable: true })
  payment!: RecordRef | null;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty({ enum: RECONCILIATION_RESOLUTIONS, isArray: true })
  allowedResolutions!: string[];

  @ApiPropertyOptional({ nullable: true, enum: RECONCILIATION_RESOLUTIONS })
  resolution!: string | null;

  @ApiPropertyOptional({ nullable: true })
  resolutionLabel!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  resolvedBy!: PersonRef | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  resolvedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  resolutionNote!: string | null;

  @ApiProperty()
  rowVersion!: number;
}

export class BillingEventCandidate {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: CompanyRef })
  company!: CompanyRef;

  @ApiPropertyOptional({ nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;

  @ApiProperty({ example: 'quoted' })
  status!: string;

  @ApiProperty({ example: 219 })
  totalUnits!: number;

  @ApiPropertyOptional({ nullable: true, example: 'Q-1842' })
  quoteNumber!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 8760 })
  quoteTotalCents!: number | null;

  /** The provider amount equals the quote total (required to match). */
  @ApiProperty()
  amountMatches!: boolean;
}

export class BillingEventCandidateList {
  @ApiProperty({ type: [BillingEventCandidate] })
  items!: BillingEventCandidate[];
}

/** Response of POST /webhooks/payment (2xx once stored). */
export class WebhookReceiptResponse {
  @ApiProperty({ example: true })
  received!: true;

  @ApiProperty({ example: 'processed' })
  status!: string;
}
