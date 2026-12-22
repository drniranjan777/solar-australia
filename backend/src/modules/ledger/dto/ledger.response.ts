import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { CREDIT_ADJUSTMENT_STATUSES, LEDGER_ENTRY_TYPES } from '../../../database/schema';
import { LEDGER_EVENT_TYPES } from '../ledger-labels';

export class LedgerPersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rory Bell' })
  name!: string;
}

export class LedgerCompanyRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;

  @ApiProperty({ example: 'active' })
  status!: string;
}

/** S14 KPI row. */
export class LedgerSummary {
  /** Billable units of export events settled in the period. */
  @ApiProperty({ example: 82640 })
  paidUnits!: number;

  /** Units held by active reservations now (not period-bound). */
  @ApiProperty({ example: 1308 })
  reservedUnits!: number;

  @ApiProperty({ example: 16 })
  reservedJobCount!: number;

  /** Units of refunds confirmed in the period. */
  @ApiProperty({ example: 1600 })
  reversedUnits!: number;

  /** Available prepaid credits now. */
  @ApiProperty({ example: 9460 })
  availableCredits!: number;

  /** Current job STC estimates calculated in the period (BRD p5-25: estimated units, never billed). */
  @ApiProperty({ example: 12034 })
  estimatedUnits!: number;

  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiPropertyOptional({ type: LedgerCompanyRef, nullable: true })
  company!: LedgerCompanyRef | null;
}

export class LedgerTarget {
  @ApiProperty({ enum: ['payment', 'adjustment'] })
  type!: 'payment' | 'adjustment';

  @ApiProperty({ format: 'uuid' })
  id!: string;
}

/** S14 row (read model over payments, refunds, reservations, adjustments and ledger entries). */
export class LedgerEntryItem {
  @ApiProperty({ enum: ['payment', 'refund', 'reservation', 'adjustment', 'ledger_entry'] })
  rowType!: string;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'TX-3519' })
  reference!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ type: LedgerCompanyRef })
  company!: LedgerCompanyRef;

  @ApiProperty({ enum: LEDGER_EVENT_TYPES })
  eventType!: string;

  @ApiProperty({ example: 'Export paid' })
  eventLabel!: string;

  /** Signed units (reversals and removals negative). */
  @ApiProperty({ example: 219 })
  units!: number;

  /** Signed integer cents; null for unit-only rows. */
  @ApiPropertyOptional({ type: Number, nullable: true, example: 8760 })
  amountCents!: number | null;

  @ApiProperty({ example: 'paid' })
  status!: string;

  @ApiProperty({ example: 'Paid' })
  statusLabel!: string;

  /** Where a row click goes (S16 transaction or S14-A adjustment); null = not clickable. */
  @ApiPropertyOptional({ type: LedgerTarget, nullable: true })
  target!: LedgerTarget | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;
}

export class LedgerEntryPage extends PagedResponse<LedgerEntryItem> {
  @ApiProperty({ type: [LedgerEntryItem] })
  items!: LedgerEntryItem[];
}

export class LedgerCompanyOption extends LedgerCompanyRef {}

export class LedgerCompanyOptionList {
  @ApiProperty({ type: [LedgerCompanyOption] })
  items!: LedgerCompanyOption[];
}

export class PendingAdjustmentRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CS-1830' })
  reference!: string;

  @ApiProperty({ example: 20 })
  units!: number;
}

/** GET /platform/companies/:companyId/credits (S25 balance panel, S14 company position). */
export class CompanyCredits {
  @ApiProperty({ type: LedgerCompanyRef })
  company!: LedgerCompanyRef;

  @ApiProperty({ example: 80 })
  availableUnits!: number;

  @ApiProperty({ example: 0 })
  reservedUnits!: number;

  @ApiProperty({ example: 140 })
  usedUnits!: number;

  /** Sum of the company's current job STC estimates (BRD p5-25; certificate estimates, not credits). */
  @ApiProperty({ example: 1204 })
  estimatedUnits!: number;

  @ApiProperty({ type: [PendingAdjustmentRef] })
  pendingAdjustments!: PendingAdjustmentRef[];
}

export class ReviewerOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rory Bell' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Finance lead' })
  title!: string | null;
}

export class ReviewerList {
  @ApiProperty({ type: [ReviewerOption] })
  items!: ReviewerOption[];
}

export class LedgerEntryRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'LE-000412' })
  reference!: string;
}

export class AdjustmentViewer {
  @ApiProperty()
  isRequester!: boolean;

  @ApiProperty()
  isReviewer!: boolean;

  @ApiProperty()
  canApprove!: boolean;

  @ApiProperty()
  canReject!: boolean;

  @ApiProperty()
  canWithdraw!: boolean;
}

/** S14-A credit adjustment. */
export class CreditAdjustmentDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CS-1834' })
  reference!: string;

  @ApiProperty({ type: LedgerCompanyRef })
  company!: LedgerCompanyRef;

  @ApiProperty({ enum: ['add', 'remove'] })
  direction!: 'add' | 'remove';

  /** Signed units (+20 add, −20 remove). */
  @ApiProperty({ example: 20 })
  units!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  reasonCode!: string | null;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ enum: CREDIT_ADJUSTMENT_STATUSES })
  status!: string;

  /** Read-model status (awaiting_approval for pending). */
  @ApiProperty({ example: 'awaiting_approval' })
  displayStatus!: string;

  @ApiProperty({ example: 'Awaiting approval' })
  statusLabel!: string;

  @ApiProperty({ type: LedgerPersonRef })
  requestedBy!: LedgerPersonRef;

  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;

  @ApiProperty({ type: LedgerPersonRef })
  secondReviewer!: LedgerPersonRef;

  @ApiPropertyOptional({ type: LedgerPersonRef, nullable: true })
  decidedBy!: LedgerPersonRef | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  decidedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  decisionNote!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  withdrawnAt!: string | null;

  /** Available units before and after approval (set when approved). */
  @ApiPropertyOptional({ type: Number, nullable: true })
  availableBefore!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  availableAfter!: number | null;

  /** Live available units of the company. */
  @ApiProperty({ example: 80 })
  currentAvailableUnits!: number;

  /** currentAvailableUnits + units (what approval would leave). */
  @ApiProperty({ example: 100 })
  projectedAvailableUnits!: number;

  @ApiPropertyOptional({ type: LedgerEntryRef, nullable: true })
  ledgerEntry!: LedgerEntryRef | null;

  @ApiProperty({ type: AdjustmentViewer })
  viewer!: AdjustmentViewer;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class CreditAdjustmentPage extends PagedResponse<CreditAdjustmentDetail> {
  @ApiProperty({ type: [CreditAdjustmentDetail] })
  items!: CreditAdjustmentDetail[];
}

export class CreatedCreditAdjustment {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CS-1834' })
  reference!: string;

  @ApiProperty({ example: 'awaiting_approval' })
  status!: string;

  @ApiProperty({ type: LedgerPersonRef })
  secondReviewer!: LedgerPersonRef;
}

/** Company credit statement row (GET /billing/credits/ledger). */
export class CreditStatementItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'LE-000412' })
  reference!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ enum: LEDGER_ENTRY_TYPES })
  entryType!: string;

  @ApiProperty({ example: 'Credits used' })
  label!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ example: -20 })
  units!: number;

  @ApiProperty()
  availableDelta!: number;

  @ApiProperty()
  reservedDelta!: number;

  @ApiProperty()
  usedDelta!: number;

  @ApiProperty()
  availableAfter!: number;

  @ApiProperty()
  reservedAfter!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  amountCents!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  jobNumber!: string | null;
}

export class CreditBalanceView {
  @ApiProperty({ example: 80 })
  availableUnits!: number;

  @ApiProperty({ example: 0 })
  reservedUnits!: number;

  @ApiProperty({ example: 140 })
  usedUnits!: number;
}

/** C21 "Credit ledger" month grid: units by entry type over the statement's from/to range. */
export class CreditPeriodTotals {
  @ApiProperty({ description: 'Available credits before the range starts (0 when no from date).', example: 120 })
  openingAvailable!: number;
  @ApiProperty({ example: 500 }) purchases!: number;
  @ApiProperty({ description: 'Grants, plan allowances, opening balances and agreed delta credits.', example: 0 }) grants!: number;
  @ApiProperty({ description: 'Credits reserved for checkouts in the range.', example: 219 }) holds!: number;
  @ApiProperty({ description: 'Holds released back to available (failed, expired or cancelled checkouts).', example: 0 }) releases!: number;
  @ApiProperty({ description: 'Reserved credits consumed by settled exports.', example: 219 }) usedUnits!: number;
  @ApiProperty({ description: 'Units reversed by refunds.', example: 0 }) reversals!: number;
  @ApiProperty({ description: 'Net signed manual adjustments.', example: 0 }) adjustments!: number;
  @ApiProperty({ example: 0 }) expired!: number;
  @ApiProperty({ description: 'Opening plus every available-credit movement in the range.', example: 401 }) closingAvailable!: number;
}

export class CreditStatement extends PagedResponse<CreditStatementItem> {
  @ApiProperty({ type: [CreditStatementItem] })
  items!: CreditStatementItem[];

  @ApiProperty({ type: CreditBalanceView })
  balance!: CreditBalanceView;

  @ApiProperty({ type: CreditPeriodTotals })
  totals!: CreditPeriodTotals;
}
