import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { COMPANY_DISPLAY_STATUSES } from '../../platform-companies/company-status';

export class ReportRange {
  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timeZone!: string;
}

/** S02 KPI row (BRD p5: active companies, paid units, net receipts, failures). */
export class DashboardSummary {
  @ApiProperty({ type: ReportRange })
  range!: ReportRange;

  /** Companies shown Active or Expiring at range end (plan filter applies). */
  @ApiProperty({ example: 48 })
  activeCompanies!: number;

  /** Distinct states and territories of those companies. */
  @ApiProperty({ example: 5 })
  regions!: number;

  /** Σ billable units of billing events settled in range (gross; reversals are reported in S14). */
  @ApiProperty({ example: 82640 })
  paidStcs!: number;

  @ApiProperty({ example: 30120 })
  pvStcs!: number;

  @ApiProperty({ example: 52520 })
  batteryStcs!: number;

  /** Current certificate estimates of jobs not yet billed (never part of paid totals). */
  @ApiProperty({ example: 4120 })
  estimatedStcs!: number;

  @ApiProperty({ example: 3305600 })
  capturedCents!: number;

  @ApiProperty({ example: 64000 })
  refundsCents!: number;

  @ApiProperty({ example: 3241600 })
  netReceiptsCents!: number;

  @ApiProperty({ example: 6 })
  failedPayments!: number;

  /** Failed attempts flagged by reconciliation, or whose billing event or purchase is still unpaid and not cancelled. */
  @ApiProperty({ example: 2 })
  needInvestigation!: number;
}

export class PaidUnitsPoint {
  /** First day of the bucket (YYYY-MM-DD, platform time zone). */
  @ApiProperty({ type: String, format: 'date' })
  date!: string;

  @ApiProperty()
  paidUnits!: number;

  @ApiProperty()
  pvUnits!: number;

  @ApiProperty()
  batteryUnits!: number;

  /** Certificate estimates (not billed): a separate series, never added to paid units. */
  @ApiProperty()
  estimatedUnits!: number;
}

export class PaidUnitsSeries {
  @ApiProperty({ type: ReportRange })
  range!: ReportRange;

  @ApiProperty({ enum: ['day', 'week', 'month'] })
  interval!: 'day' | 'week' | 'month';

  @ApiProperty({ type: [PaidUnitsPoint] })
  points!: PaidUnitsPoint[];
}

export class PlanShare {
  /** Null for companies without a subscription. */
  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  planId!: string | null;

  @ApiProperty({ example: 'Growth' })
  planName!: string;

  @ApiProperty({ example: 27 })
  companies!: number;
}

export class CompaniesByPlan {
  @ApiProperty({ example: 48 })
  total!: number;

  @ApiProperty({ type: [PlanShare] })
  items!: PlanShare[];
}

export class JobStatusCount {
  @ApiProperty({ enum: ['assigned', 'in_progress', 'in_review', 'rework', 'approved', 'exported'] })
  state!: string;

  @ApiProperty({ example: 'In review' })
  label!: string;

  @ApiProperty({ example: 12 })
  count!: number;
}

export class JobsByStatus {
  @ApiProperty({ type: [JobStatusCount] })
  items!: JobStatusCount[];
}

export class CompanyActivityRow {
  @ApiProperty({ format: 'uuid' })
  companyId!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;

  @ApiPropertyOptional({ nullable: true, example: 'VIC' })
  state!: string | null;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiPropertyOptional({ nullable: true, example: 'Growth' })
  planName!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, format: 'date' })
  validUntil!: string | null;

  @ApiProperty({ example: 3240 })
  paidStcs!: number;

  /** Captured service fees less refunds in range (amounts actually charged, never recomputed). */
  @ApiProperty({ example: 129600 })
  serviceFeesCents!: number;

  /** Current certificate estimates not yet billed (BRD p5 "Show estimated units for each company"). */
  @ApiProperty({ example: 120 })
  estimatedStcs!: number;

  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  lastActivityAt!: string | null;
}

export class CompanyActivityList {
  @ApiProperty({ type: [CompanyActivityRow] })
  items!: CompanyActivityRow[];
}

// ---------------------------------------------------------------- S19

/** S19 KPIs and the "Revenue reconciliation" panel. */
export class ReportSummary extends DashboardSummary {
  @ApiProperty({ enum: ['transaction', 'installation'] })
  basis!: 'transaction' | 'installation';

  /** Open reconciliation items (not range-bound). */
  @ApiProperty({ example: 2 })
  openDiscrepancies!: number;

  /** Tax collected; null while the platform tax policy is "to be confirmed" (BRD p11, p18). */
  @ApiPropertyOptional({ nullable: true })
  taxCents!: number | null;

  @ApiProperty({ example: 'to_be_confirmed' })
  taxPolicy!: string;
}

export class CompanyReportRow extends CompanyActivityRow {}

export class CompanyReportPage extends PagedResponse<CompanyReportRow> {
  @ApiProperty({ type: [CompanyReportRow] })
  items!: CompanyReportRow[];
}

export class RateVersionRow {
  @ApiProperty({ format: 'uuid' })
  planVersionId!: string;

  @ApiProperty({ format: 'uuid' })
  planId!: string;

  /** "Growth • v3". */
  @ApiProperty({ example: 'Growth • v3' })
  label!: string;

  @ApiPropertyOptional({ nullable: true, example: 40 })
  pvRateCents!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 40 })
  batteryRateCents!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 35 })
  creditUnitPriceCents!: number | null;

  @ApiProperty({ example: 3240 })
  paidUnits!: number;

  @ApiProperty({ example: 129600 })
  capturedCents!: number;

  @ApiProperty({ example: 0 })
  refundsCents!: number;

  @ApiProperty({ example: 129600 })
  netCents!: number;
}

export class RateVersionList {
  @ApiProperty({ type: ReportRange })
  range!: ReportRange;

  @ApiProperty({ type: [RateVersionRow] })
  items!: RateVersionRow[];
}

// ---------------------------------------------------------------- pilot measures (BRD p2-49)

export class PersonName {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class PilotBaseline {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'paid_units' })
  measure!: string;

  @ApiProperty({ example: 'Paid units' })
  measureLabel!: string;

  @ApiPropertyOptional({ nullable: true })
  dimension!: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  companyId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Bayline Solar' })
  companyName!: string | null;

  @ApiProperty({ type: String, format: 'date' })
  periodStart!: string;

  @ApiProperty({ type: String, format: 'date' })
  periodEnd!: string;

  /** Decimal value as text (up to 4 decimal places). */
  @ApiProperty({ example: '1250.0000' })
  value!: string;

  @ApiProperty({ example: 'units' })
  unit!: string;

  @ApiPropertyOptional({ nullable: true })
  sampleSize!: number | null;

  @ApiProperty()
  source!: string;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty({ enum: ['proposed', 'approved', 'rejected', 'superseded'] })
  status!: string;

  @ApiProperty({ type: PersonName })
  recordedBy!: PersonName;

  @ApiPropertyOptional({ type: PersonName, nullable: true })
  decidedBy!: PersonName | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  decidedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  decisionNote!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

export class PilotBaselineList {
  @ApiProperty({ type: [PilotBaseline] })
  items!: PilotBaseline[];
}

export class PilotMeasureRow {
  @ApiProperty({ example: 'paid_units' })
  measure!: string;

  @ApiProperty({ example: 'Paid units' })
  label!: string;

  @ApiProperty({ example: 'units' })
  unit!: string;

  /** Approved baseline in force (platform-wide, or the filtered company's). */
  @ApiPropertyOptional({ type: PilotBaseline, nullable: true })
  baseline!: PilotBaseline | null;

  /** Value for the selected range; null when this measure is reported elsewhere (see currentSource). */
  @ApiPropertyOptional({ nullable: true })
  current!: number | null;

  @ApiPropertyOptional({ nullable: true })
  currentSampleSize!: number | null;

  /** Where the current value comes from, or why it is not computed on S19. */
  @ApiProperty()
  currentSource!: string;

  /** Baselines waiting for a second person's approval. */
  @ApiProperty()
  proposedCount!: number;
}

export class PilotMeasureList {
  @ApiProperty({ type: ReportRange })
  range!: ReportRange;

  @ApiProperty({ type: [PilotMeasureRow] })
  items!: PilotMeasureRow[];
}
