import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BILLING_CYCLES, BILLING_TRIGGERS, JOB_TYPES, PLAN_STATUSES, PLAN_VERSION_STATUSES, RATE_ENTRY_UNITS } from '../../../database/schema';

export class PersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

/** Version summary used on S05 cards. */
export class PlanVersionSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 3 })
  versionNo!: number;

  @ApiProperty({ example: 'Growth' })
  name!: string;

  @ApiProperty({ enum: PLAN_VERSION_STATUSES })
  status!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 40 })
  pvRateCents!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 40 })
  batteryRateCents!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 25 })
  userLimit!: number | null;

  @ApiProperty({ enum: JOB_TYPES, isArray: true })
  eligibleJobTypes!: string[];

  @ApiProperty({ enum: BILLING_CYCLES })
  billingCycle!: string;

  @ApiProperty({ example: 0 })
  includedUnits!: number;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveFrom!: string | null;

  /** Last day the version applies (inclusive). */
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveTo!: string | null;
}

export class ScheduledVersionRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 4 })
  versionNo!: number;

  @ApiProperty({ type: String, format: 'date', example: '2027-01-01' })
  effectiveFrom!: string;
}

/** S05 plan card. */
export class PlanCard {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'growth' })
  code!: string;

  @ApiProperty({ example: 'Growth' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: PLAN_STATUSES })
  status!: string;

  /** S05 card order. */
  @ApiProperty({ example: 20 })
  sortOrder!: number;

  /** Companies whose active subscription is on this plan (archived companies excluded). */
  @ApiProperty({ example: 27 })
  companiesCount!: number;

  /** "active" when a version is in force today; "pending" shows "To be confirmed". */
  @ApiProperty({ enum: ['active', 'pending'] })
  pricing!: 'active' | 'pending';

  @ApiPropertyOptional({ type: PlanVersionSummary, nullable: true })
  activeVersion!: PlanVersionSummary | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  draftVersionId!: string | null;

  @ApiPropertyOptional({ type: ScheduledVersionRef, nullable: true })
  scheduledVersion!: ScheduledVersionRef | null;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class PlanList {
  @ApiProperty({ type: [PlanCard] })
  items!: PlanCard[];
}

/** S05 "Price history" row. */
export class PlanVersionHistoryRow {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 4 })
  versionNo!: number;

  @ApiProperty({ example: 'Growth' })
  name!: string;

  @ApiProperty({ enum: PLAN_VERSION_STATUSES })
  status!: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveFrom!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveTo!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  pvRateCents!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  batteryRateCents!: number | null;

  /** Who scheduled the version, else who last edited it. */
  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  updatedBy!: PersonRef | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PlanVersionHistory {
  @ApiProperty({ format: 'uuid' })
  planId!: string;

  @ApiProperty({ example: 'Growth' })
  planName!: string;

  @ApiProperty({ type: [PlanVersionHistoryRow] })
  items!: PlanVersionHistoryRow[];
}

/** One plan with its versions (S06 header). */
export class PlanDetail extends PlanCard {
  @ApiProperty({ type: [PlanVersionHistoryRow] })
  versions!: PlanVersionHistoryRow[];
}

/** S06 editable rate version. */
export class PlanVersionDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  planId!: string;

  @ApiProperty({ example: 'Growth', description: 'Current plan name (changes when a version activates).' })
  planName!: string;

  @ApiProperty({ enum: PLAN_STATUSES })
  planStatus!: string;

  @ApiProperty({ example: 4 })
  versionNo!: number;

  @ApiProperty({ enum: PLAN_VERSION_STATUSES })
  status!: string;

  /** True only for drafts. */
  @ApiProperty()
  editable!: boolean;

  @ApiProperty({ example: 'Growth' })
  name!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  basedOnVersionId!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  basedOnVersionNo!: number | null;

  @ApiProperty({ enum: BILLING_CYCLES })
  billingCycle!: string;

  @ApiProperty({ example: 12 })
  validityMonths!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  userLimit!: number | null;

  @ApiProperty({ example: 0 })
  includedUnits!: number;

  @ApiProperty()
  overageAllowed!: boolean;

  @ApiProperty({ enum: BILLING_TRIGGERS })
  billingTrigger!: string;

  @ApiProperty({ example: 0 })
  priceCents!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  pvRateCents!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  batteryRateCents!: number | null;

  @ApiProperty({ enum: RATE_ENTRY_UNITS })
  enteredUnit!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  creditUnitPriceCents!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  creditExpiryMonths!: number | null;

  @ApiProperty({ example: 'AUD' })
  currency!: string;

  @ApiProperty({ type: [String] })
  features!: string[];

  @ApiProperty({ enum: JOB_TYPES, isArray: true })
  eligibleJobTypes!: string[];

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveFrom!: string | null;

  /** Last day the version applies (inclusive); set when a successor is scheduled. */
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  effectiveTo!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  changeNote!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  createdBy!: PersonRef | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  updatedBy!: PersonRef | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  publishedBy!: PersonRef | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  publishedAt!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  activatedAt!: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  archivedAt!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  cancelledBy!: PersonRef | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  cancelReason!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: 3 })
  rowVersion!: number;
}

/** POST /platform/plans result. */
export class CreatedPlan {
  @ApiProperty({ format: 'uuid' })
  planId!: string;

  @ApiProperty({ format: 'uuid' })
  versionId!: string;

  @ApiProperty({ type: PlanVersionDetail })
  version!: PlanVersionDetail;
}

/** S06 "Affected companies" row. */
export class AffectedCompany {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'VIC' })
  state!: string | null;

  /** Subscription "Valid until" (inclusive). */
  @ApiProperty({ type: String, format: 'date', example: '2026-12-31' })
  validUntil!: string;

  /** Active and invited members (seats in use). */
  @ApiProperty({ example: 18 })
  seatsUsed!: number;

  /** Negotiated seat limit of the company's subscription; null = the plan's user limit applies. */
  @ApiPropertyOptional({ type: Number, nullable: true })
  seatLimitOverride!: number | null;

  /** True when seats in use exceed this version's user limit (non-blocking warning). */
  @ApiProperty()
  exceedsUserLimit!: boolean;
}

export class VersionOverlap {
  @ApiProperty({ format: 'uuid' })
  versionId!: string;

  @ApiProperty({ example: 4 })
  versionNo!: number;

  @ApiProperty({ enum: PLAN_VERSION_STATUSES })
  status!: string;

  @ApiProperty({ type: String, format: 'date' })
  effectiveFrom!: string;
}

export class ImpactIssue {
  @ApiProperty({ example: 'pvRateCents' })
  field!: string;

  @ApiProperty({ example: 'Enter the PV rate.' })
  message!: string;
}

/** S06 "Publication impact" and the schedule modal table. */
export class PlanVersionImpact {
  @ApiProperty({ example: 27 })
  count!: number;

  @ApiProperty({ type: [AffectedCompany] })
  companies!: AffectedCompany[];

  @ApiProperty({ example: 'AUD' })
  currency!: string;

  /** Existing quotes and payments keep the version they snapshotted (BRD p5, p12). */
  @ApiProperty({ enum: ['unchanged'] })
  existingPayments!: 'unchanged';

  /** Companies whose seats in use exceed this version's user limit (non-blocking). */
  @ApiProperty({ example: 0 })
  seatWarnings!: number;

  /** Scheduled or active versions that start on or after this draft's effective date (blocks scheduling). */
  @ApiProperty({ type: [VersionOverlap] })
  overlaps!: VersionOverlap[];

  /** Validation problems that block scheduling. */
  @ApiProperty({ type: [ImpactIssue] })
  issues!: ImpactIssue[];

  /** review_needed | ready (drafts), else the version status. */
  @ApiProperty({ enum: ['review_needed', 'ready', 'scheduled', 'active', 'archived', 'cancelled'] })
  draftStatus!: string;

  /** Today in the platform time zone (earliest allowed effective date). */
  @ApiProperty({ type: String, format: 'date' })
  today!: string;
}

/** S06 dark panel. */
export class FeePreview {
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

  @ApiProperty({ example: 0 })
  includedUnits!: number;

  @ApiProperty({ example: 0 })
  includedApplied!: number;

  @ApiProperty({ example: 0 })
  includedPvUnits!: number;

  @ApiProperty({ example: 0 })
  includedBatteryUnits!: number;

  @ApiProperty({ example: 65 })
  billablePvUnits!: number;

  @ApiProperty({ example: 154 })
  billableBatteryUnits!: number;

  @ApiProperty({ example: 2600 })
  pvAmountCents!: number;

  @ApiProperty({ example: 6160 })
  batteryAmountCents!: number;

  @ApiProperty({ example: 0 })
  includedValueCents!: number;

  @ApiProperty({ example: 2600 })
  pvFeeCents!: number;

  @ApiProperty({ example: 6160 })
  batteryFeeCents!: number;

  /** Fee before any separate tax. */
  @ApiProperty({ example: 8760 })
  totalCents!: number;

  @ApiProperty({ enum: ['pv_first', 'battery_first'] })
  allocation!: string;
}

/** Feature flag option (S06 multi-select). */
export class FeatureFlagOption {
  @ApiProperty({ example: 'prepaid_credits' })
  code!: string;

  @ApiProperty({ example: 'Prepaid STC credits' })
  label!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;
}

export class FeatureFlagList {
  @ApiProperty({ type: [FeatureFlagOption] })
  items!: FeatureFlagOption[];
}

export class SelectOption {
  @ApiProperty({ example: 'PV' })
  value!: string;

  @ApiProperty({ example: 'Solar PV' })
  label!: string;

  @ApiProperty()
  enabled!: boolean;

  /** Why a disabled option can't be chosen ("Outside the pilot", "Needs finance approval"). */
  @ApiPropertyOptional({ type: String, nullable: true })
  disabledReason!: string | null;
}

export class FeePreviewSample {
  @ApiProperty({ example: 65 })
  pvUnits!: number;

  @ApiProperty({ example: 154 })
  batteryUnits!: number;
}

/** Release-readiness state of the Finance billing-trigger decision (BRD p12-03). */
export class BillingTriggerDecision {
  @ApiProperty({ example: 'billing_trigger_alternatives' })
  gate!: string;

  /** True once an approved register item unlocks other billing events. */
  @ApiProperty()
  approved!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'RR-012' })
  itemReference!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'pending_approval' })
  itemStatus!: string | null;
}

/** GET /platform/plans/options: data-driven choices for S06. */
export class PlanFormOptions {
  @ApiProperty({ type: [Number], example: [1, 3, 6, 12, 24] })
  validityMonths!: number[];

  @ApiProperty({ type: [SelectOption] })
  billingCycles!: SelectOption[];

  @ApiProperty({ type: [SelectOption] })
  billingEvents!: SelectOption[];

  @ApiProperty({ type: BillingTriggerDecision })
  billingTriggerDecision!: BillingTriggerDecision;

  @ApiProperty({ type: [SelectOption] })
  jobTypes!: SelectOption[];

  @ApiProperty({ type: [FeatureFlagOption] })
  featureFlags!: FeatureFlagOption[];

  @ApiProperty({ type: FeePreviewSample })
  feePreviewSample!: FeePreviewSample;

  @ApiProperty({ enum: ['pv_first', 'battery_first'] })
  includedUnitsAllocation!: string;

  /** Today in the platform time zone. */
  @ApiProperty({ type: String, format: 'date' })
  today!: string;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

/** Result of the activation sweep (scheduler and tests). */
export class PlanActivationResult {
  @ApiProperty()
  activated!: number;

  @ApiProperty()
  archived!: number;
}
