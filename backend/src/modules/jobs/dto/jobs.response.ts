import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES, JOB_TYPES } from '../../../database/schema/_common';
import {
  CUSTOMER_TYPES,
  JOB_DUPLICATE_KINDS,
  JOB_EQUIPMENT_LISTING_STATES,
  JOB_EQUIPMENT_SNAPSHOT_STATUSES,
  JOB_ESTIMATE_STATUSES,
  JOB_STATUSES,
  SITE_GEOCODE_STATUSES,
  SITE_PIN_SOURCES,
  SITE_PIN_STATUSES,
  WIZARD_STEPS,
} from '../../../database/schema/work';
import { CustomerView } from '../../customers/dto/customers.response';

export const ISSUE_SEVERITIES = ['required', 'format', 'conflict', 'warning', 'before_approval'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

// ------------------------------------------------------------------ list (C02, C33)
export class IdName {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
}

export class MemberRef {
  @ApiProperty({ format: 'uuid' })
  memberId!: string;
  @ApiProperty()
  name!: string;
}

export class JobListCustomer {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  displayName!: string | null;
}

export class JobListSite {
  @ApiProperty({ type: String, nullable: true })
  shortAddress!: string | null;
  @ApiProperty({ type: String, nullable: true })
  suburb!: string | null;
  @ApiProperty({ type: String, nullable: true })
  state!: string | null;
  @ApiProperty({ type: String, nullable: true })
  postcode!: string | null;
}

export class JobSystem {
  @ApiProperty({ type: String, nullable: true, example: '11.000', description: 'Null without panels, or while a panel line has no rating (never a partial sum); panelCount tells them apart.' })
  dcKw!: string | null;
  @ApiProperty({ type: String, nullable: true })
  acKw!: string | null;
  @ApiProperty({ type: String, nullable: true })
  batteryUsableKwh!: string | null;
  @ApiProperty({ description: 'Panels on the job. Above 0 with dcKw null: the capacity is not entered.' })
  panelCount!: number;
  @ApiProperty({ description: 'Battery modules on the job. Above 0 with batteryUsableKwh null: the capacity is not entered.' })
  batteryModuleCount!: number;
}

export class JobEstimateSummary {
  @ApiProperty({ enum: JOB_ESTIMATE_STATUSES })
  status!: string;
  @ApiProperty({ type: Number, nullable: true })
  totalStcs!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  pvStcs!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  batteryStcs!: number | null;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}

export class ExternalStatusView {
  @ApiProperty({ example: 'submitted' })
  code!: string;
  @ApiProperty({ example: 'Submitted' })
  label!: string;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  updatedAt!: string | null;
}

export class JobListItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
  @ApiProperty({ enum: JOB_TYPES })
  jobType!: string;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ format: 'date-time' })
  statusChangedAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' })
  installationDate!: string | null;
  @ApiProperty({ type: JobListCustomer, nullable: true })
  customer!: JobListCustomer | null;
  @ApiProperty({ type: JobListSite, nullable: true })
  site!: JobListSite | null;
  @ApiProperty({ type: JobSystem })
  system!: JobSystem;
  @ApiProperty({ type: JobEstimateSummary })
  estimate!: JobEstimateSummary;
  @ApiProperty({ type: MemberRef, nullable: true })
  leadInstaller!: MemberRef | null;
  @ApiProperty({ type: ExternalStatusView, nullable: true })
  externalStatus!: ExternalStatusView | null;
  @ApiPropertyOptional({ enum: WIZARD_STEPS, description: 'Drafts only.' })
  wizardStep?: string;
  @ApiPropertyOptional({ description: 'Drafts only: required items still missing.' })
  missingCount?: number;
  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
  @ApiProperty({ description: 'Can be selected for the selection summary and export.' })
  selectable!: boolean;
}

export class JobPage extends PagedResponse<JobListItem> {
  @ApiProperty({ type: [JobListItem] })
  items!: JobListItem[];
}

export class JobCounts {
  @ApiProperty() all!: number;
  @ApiProperty() assigned!: number;
  @ApiProperty() inProgress!: number;
  @ApiProperty() review!: number;
  @ApiProperty() corrections!: number;
  @ApiProperty() approved!: number;
  @ApiProperty() exported!: number;
  @ApiProperty() drafts!: number;
}

export class JobPartnerOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ enum: ['active', 'inactive'] })
  status!: string;
  @ApiProperty()
  isDefault!: boolean;
}

export class CodeLabel {
  @ApiProperty()
  code!: string;
  @ApiProperty()
  label!: string;
}

export class JobFilterOptions {
  @ApiProperty({ type: [JobPartnerOption] })
  partners!: JobPartnerOption[];
  @ApiProperty({ type: [JobPartnerOption] })
  retailers!: JobPartnerOption[];
  @ApiProperty({ type: [MemberRef] })
  installers!: MemberRef[];
  @ApiProperty({ type: [MemberRef] })
  accountManagers!: MemberRef[];
  @ApiProperty({ type: [CodeLabel] })
  externalStatuses!: CodeLabel[];
  @ApiProperty({ enum: JOB_TYPES, isArray: true, description: 'Job types of the company’s current plan version.' })
  eligibleJobTypes!: string[];
  @ApiProperty({ type: String, nullable: true, description: 'Company default job type (company settings).' })
  defaultJobType!: string | null;
}

export class SelectionRate {
  @ApiProperty({ type: Number, nullable: true })
  pvRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  batteryRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  versionNo!: number | null;
}

export class SelectionSummary {
  @ApiProperty() count!: number;
  @ApiProperty() stcs!: number;
  @ApiProperty() pvStcs!: number;
  @ApiProperty() batteryStcs!: number;
  @ApiProperty({ description: 'Selected jobs without a current estimate.' })
  unavailableCount!: number;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Indicative platform fee in cents (needs billing.read).' })
  feeCents?: number | null;
  @ApiProperty()
  feeAvailable!: boolean;
  @ApiProperty({ type: SelectionRate })
  rate!: SelectionRate;
}

// ------------------------------------------------------------------ job read model
export class AllowedAction {
  @ApiProperty()
  allowed!: boolean;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}

export class PostalAddressView {
  @ApiProperty() line1!: string;
  @ApiProperty({ type: String, nullable: true }) line2!: string | null;
  @ApiProperty() suburb!: string;
  @ApiProperty() state!: string;
  @ApiProperty() postcode!: string;
}

export class JobSiteView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true }) unitType!: string | null;
  @ApiProperty({ type: String, nullable: true }) unitNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) streetNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) streetName!: string | null;
  @ApiProperty({ type: String, nullable: true }) streetType!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
  @ApiProperty({ type: String, nullable: true }) postcode!: string | null;
  @ApiProperty({ type: String, nullable: true }) formattedAddress!: string | null;
  @ApiProperty({ type: String, nullable: true }) timezone!: string | null;
  @ApiProperty({ type: Number, nullable: true }) addressLatitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) addressLongitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) latitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) longitude!: number | null;
  @ApiProperty() pinVersion!: number;
  @ApiProperty({ enum: SITE_PIN_STATUSES }) pinStatus!: string;
  @ApiProperty({ type: String, nullable: true, enum: SITE_PIN_SOURCES }) pinSource!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) pinConfirmedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) pinConfirmedByName!: string | null;
  @ApiProperty({ enum: SITE_GEOCODE_STATUSES }) geocodeStatus!: string;
  @ApiProperty() postalSameAsSite!: boolean;
  @ApiProperty({ type: PostalAddressView, nullable: true }) postalAddress!: PostalAddressView | null;
  @ApiProperty({ type: String, nullable: true }) accessNotes!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Metres between the shown pin and the address point.' }) distanceFromAddressM!: number | null;
  @ApiProperty({ description: 'Other jobs use this site (changes apply to them too).' }) sharedWithOtherJobs!: boolean;
}

export class BatteryAnswersView {
  @ApiProperty({ type: Boolean, nullable: true }) aggregatedControl!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) defaultsChanged!: boolean | null;
  @ApiProperty({ type: String, nullable: true }) changedSettings!: string | null;
}

/** A capacity is null without lines of its category, and as soon as one line has no rating (never a partial sum); the counts tell them apart. */
export class JobTotals {
  @ApiProperty({ type: String, nullable: true }) dcKw!: string | null;
  @ApiProperty({ type: String, nullable: true }) acKw!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '1.10' }) dcAcRatio!: string | null;
  @ApiProperty({ type: String, nullable: true }) batteryNominalKwh!: string | null;
  @ApiProperty({ type: String, nullable: true }) batteryUsableKwh!: string | null;
  @ApiProperty() panelCount!: number;
  @ApiProperty() inverterCount!: number;
  @ApiProperty() batteryModuleCount!: number;
}

export class PreviousSystemView {
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: Number, nullable: true }) installedYear!: number | null;
  @ApiProperty({ type: Number, nullable: true }) capacityKw!: number | null;
}

export class WizardState {
  @ApiProperty({ enum: WIZARD_STEPS }) step!: string;
  @ApiProperty({ enum: WIZARD_STEPS, isArray: true }) completedSteps!: string[];
  @ApiProperty({ enum: WIZARD_STEPS, isArray: true }) visitedSteps!: string[];
}

export class CancellationView {
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty() reasonCode!: string;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}

export class JobView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) reference!: string | null;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ enum: JOB_TYPES }) jobType!: string;
  @ApiProperty({ enum: JOB_STATUSES }) status!: string;
  @ApiProperty({ format: 'date-time' }) statusChangedAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: IdName, nullable: true }) partner!: IdName | null;
  @ApiProperty({ type: IdName, nullable: true }) retailer!: IdName | null;
  @ApiProperty({ type: MemberRef, nullable: true }) accountManager!: MemberRef | null;
  @ApiProperty({ type: String, nullable: true, enum: CUSTOMER_TYPES }) clientType!: string | null;
  @ApiProperty({ type: CustomerView, nullable: true }) customer!: CustomerView | null;
  @ApiProperty({ type: JobSiteView, nullable: true }) site!: JobSiteView | null;
  @ApiProperty({ type: String, nullable: true }) siteTimezone!: string | null;
  @ApiProperty({ type: String, nullable: true }) gridConnection!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Masked ("•••••••4821") unless the reader holds jobs.edit.' }) nmi!: string | null;
  @ApiProperty() nmiMasked!: boolean;
  @ApiProperty({ type: String, nullable: true }) meterNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) gridApplicationRef!: string | null;
  @ApiProperty({ type: String, nullable: true }) classification!: string | null;
  @ApiProperty({ type: PreviousSystemView, nullable: true }) previousSystem!: PreviousSystemView | null;
  @ApiProperty({ type: String, nullable: true }) buildingStatus!: string | null;
  @ApiProperty({ type: String, nullable: true }) propertyUse!: string | null;
  @ApiProperty({ type: Number, nullable: true }) storeys!: number | null;
  @ApiProperty({ type: String, nullable: true }) mounting!: string | null;
  @ApiProperty({ type: String, nullable: true }) deemingPeriodMode!: string | null;
  @ApiProperty({ type: Number, nullable: true }) deemingPeriodYears!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'PV system class (BRD p11), from rule-options pv.systemClasses.' }) pvSystemClass!: string | null;
  @ApiProperty({ type: Boolean, nullable: true }) previousFailedClaim!: boolean | null;
  @ApiProperty({ type: String, nullable: true }) previousFailedClaimNotes!: string | null;
  @ApiProperty({ type: Boolean, nullable: true }) multipleSystemsAtAddress!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) meterBoxSeparate!: boolean | null;
  @ApiProperty() requiredBoardCount!: number;
  @ApiProperty() coesRequired!: boolean;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty({ type: BatteryAnswersView }) battery!: BatteryAnswersView;
  @ApiProperty({ type: JobTotals }) totals!: JobTotals;
  @ApiProperty({ type: JobEstimateSummary }) estimate!: JobEstimateSummary;
  @ApiProperty({ type: ExternalStatusView, nullable: true }) externalStatus!: ExternalStatusView | null;
  @ApiProperty({ type: WizardState }) wizard!: WizardState;
  @ApiProperty({ enum: ['not_checked', 'incomplete', 'ready'] }) validationStatus!: string;
  @ApiProperty() missingRequiredCount!: number;
  @ApiProperty({ type: CancellationView, nullable: true }) cancellation!: CancellationView | null;
  @ApiProperty({ description: 'Optimistic-lock version (rowVersion).' }) version!: number;
  @ApiProperty({ description: 'Material revision ("v2").' }) revision!: number;
  @ApiProperty({ type: Number, nullable: true }) approvedRevision!: number | null;
  @ApiProperty({ type: 'object', additionalProperties: { $ref: '#/components/schemas/AllowedAction' } }) allowedActions!: Record<string, AllowedAction>;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

// ------------------------------------------------------------------ validation (§0.9, C38)
export class StepState {
  @ApiProperty() complete!: boolean;
  @ApiProperty() issueCount!: number;
}

export class ValidationSteps {
  @ApiProperty({ type: StepState }) customer!: StepState;
  @ApiProperty({ type: StepState }) site!: StepState;
  @ApiProperty({ type: StepState }) equipment!: StepState;
  @ApiProperty({ type: StepState }) details!: StepState;
  @ApiProperty({ type: StepState }) team!: StepState;
  @ApiProperty({ type: StepState }) review!: StepState;
}

export class ValidationIssue {
  @ApiProperty({ example: 'customer.first_name_required' }) code!: string;
  @ApiProperty({ enum: WIZARD_STEPS }) step!: string;
  @ApiProperty({ type: String, nullable: true, example: 'customer.firstName' }) field!: string | null;
  @ApiProperty({ enum: ISSUE_SEVERITIES }) severity!: IssueSeverity;
  @ApiProperty() message!: string;
}

export class ValidationCheck {
  @ApiProperty({ example: 'equipment_listing' }) code!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['pass', 'fail', 'warning', 'not_checked'] }) result!: string;
  @ApiProperty({ type: String, nullable: true }) detail!: string | null;
}

export class DuplicateRef {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ enum: JOB_DUPLICATE_KINDS }) kind!: string;
  @ApiProperty({ enum: JOB_STATUSES }) status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true }) siteShortAddress!: string | null;
  @ApiProperty({ type: Number, nullable: true }) dateDifferenceDays!: number | null;
  @ApiProperty({ type: String, nullable: true, enum: ['site', 'customer'] }) matchedOn!: string | null;
  @ApiProperty({ type: [String] }) sharedModels!: string[];
  @ApiProperty({ type: Number, nullable: true }) maxQuantityDifferencePercent!: number | null;
  @ApiProperty({ enum: ['open', 'acknowledged'] }) warningStatus!: string;
  @ApiProperty() message!: string;
}

export class JobValidation {
  @ApiProperty() canAssign!: boolean;
  @ApiProperty({ type: ValidationSteps }) steps!: ValidationSteps;
  @ApiProperty({ type: [ValidationIssue] }) issues!: ValidationIssue[];
  @ApiProperty({ type: [ValidationCheck] }) checks!: ValidationCheck[];
  @ApiProperty({ type: [ValidationIssue] }) beforeApproval!: ValidationIssue[];
  @ApiProperty({ type: [DuplicateRef] }) duplicates!: DuplicateRef[];
  @ApiProperty() missingRequiredCount!: number;
  @ApiProperty({ format: 'date-time' }) checkedAt!: string;
}

export class JobDuplicates {
  @ApiProperty({ type: [DuplicateRef] }) reference!: DuplicateRef[];
  @ApiProperty({ type: [DuplicateRef] }) siteDate!: DuplicateRef[];
  @ApiProperty({ type: [DuplicateRef] }) similarEquipment!: DuplicateRef[];
}

export class JobMutationResult {
  @ApiProperty({ type: JobView }) job!: JobView;
  @ApiProperty({ type: JobValidation }) validation!: JobValidation;
}

export class JobCustomerResult extends JobMutationResult {
  @ApiProperty({ type: CustomerView }) customer!: CustomerView;
}

export class JobSiteResult extends JobMutationResult {
  @ApiProperty({ type: JobSiteView }) site!: JobSiteView;
}

// ------------------------------------------------------------------ equipment (C05, C11)
export class EquipmentSnapshotView {
  @ApiProperty() manufacturer!: string;
  @ApiProperty() brand!: string;
  @ApiProperty({ type: String, nullable: true }) series!: string | null;
  @ApiProperty() model!: string;
  @ApiProperty() variant!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ type: String, nullable: true }) listingId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) approvedOn!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) expiresOn!: string | null;
  @ApiProperty() verificationStatus!: string;
  @ApiProperty({ type: String, nullable: true }) panelW!: string | null;
  @ApiProperty({ type: String, nullable: true }) nominalAcKw!: string | null;
  @ApiProperty({ type: String, nullable: true }) maxDcLoadingRatio!: string | null;
  @ApiProperty({ type: String, nullable: true }) nominalKwh!: string | null;
  @ApiProperty({ type: String, nullable: true }) usableKwh!: string | null;
  @ApiProperty({ type: Number, nullable: true }) moduleCount!: number | null;
  @ApiProperty({ format: 'date-time' }) takenAt!: string;
}

export class EquipmentLine {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() lineNo!: number;
  @ApiProperty({ enum: EQUIPMENT_CATEGORIES }) category!: string;
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty({ format: 'uuid' }) productVersionId!: string;
  @ApiProperty({ type: EquipmentSnapshotView }) snapshot!: EquipmentSnapshotView;
  @ApiProperty({ enum: JOB_EQUIPMENT_SNAPSHOT_STATUSES }) snapshotStatus!: string;
  @ApiProperty({ type: String, nullable: true, enum: JOB_EQUIPMENT_LISTING_STATES }) listingState!: string | null;
  @ApiProperty() quantity!: number;
  @ApiProperty({ example: '500 W' }) unitRatingLabel!: string;
  @ApiProperty({ example: '11 kW DC' }) totalLabel!: string;
  @ApiProperty({ enum: ['verified', 'pending_verification', 'expired_at_installation', 'stale_snapshot', 'retired'] }) verificationStatus!: string;
  @ApiProperty({ type: [String] }) warnings!: string[];
}

export class EquipmentResponse {
  @ApiProperty({ type: [EquipmentLine] }) lines!: EquipmentLine[];
  @ApiProperty({ type: JobTotals }) totals!: JobTotals;
  @ApiProperty({ type: BatteryAnswersView }) battery!: BatteryAnswersView;
  @ApiProperty({ type: [ValidationIssue] }) warnings!: ValidationIssue[];
  @ApiProperty() version!: number;
}

export class EquipmentMutationResult {
  @ApiProperty({ type: EquipmentLine, nullable: true }) line!: EquipmentLine | null;
  @ApiProperty({ type: JobTotals }) totals!: JobTotals;
  @ApiProperty({ type: JobValidation }) validation!: JobValidation;
  @ApiProperty() version!: number;
  @ApiProperty() revision!: number;
}

// ------------------------------------------------------------------ rule options (C05, C06)
export class DeemingOption {
  @ApiProperty({ enum: ['maximum', 'specified'] }) mode!: string;
  @ApiProperty() years!: number;
  @ApiProperty({ example: 'Maximum (5 years)' }) label!: string;
}

export class RuleVersionRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty() isIllustrative!: boolean;
}

export class PanelCountMinimum {
  @ApiProperty() value!: number;
  @ApiProperty({ enum: ['rule', 'setting'] }) source!: string;
}

export class BatteryRuleOptions {
  @ApiProperty() available!: boolean;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ type: RuleVersionRef, nullable: true }) ruleVersion!: RuleVersionRef | null;
  @ApiProperty({ type: String, nullable: true }) minUsableKwh!: string | null;
  @ApiProperty({ type: String, nullable: true }) maxUsableKwh!: string | null;
  @ApiProperty({ type: [String] }) configurations!: string[];
}

export class RuleOptions {
  @ApiProperty() available!: boolean;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ type: RuleVersionRef, nullable: true }) ruleVersion!: RuleVersionRef | null;
  @ApiProperty({ type: [DeemingOption] }) deemingPeriods!: DeemingOption[];
  @ApiProperty({ type: [String], description: 'PV system classes eligible under the rule version (BRD p11).' }) systemClasses!: string[];
  @ApiProperty({ type: String, nullable: true, description: 'PV maximum eligible capacity in kW.' }) maxEligibleKw!: string | null;
  @ApiProperty({ type: PanelCountMinimum, nullable: true }) minPanelCount!: PanelCountMinimum | null;
  @ApiProperty() panelCount!: number;
  @ApiProperty({ type: String, nullable: true }) panelCountWarning!: string | null;
  @ApiProperty({ type: BatteryRuleOptions, nullable: true }) battery!: BatteryRuleOptions | null;
}

// ------------------------------------------------------------------ overview (C09)
export class OverviewBlocker {
  @ApiProperty() type!: string;
  @ApiProperty({ enum: ['critical', 'warning'] }) severity!: string;
  @ApiProperty() title!: string;
  @ApiProperty() message!: string;
  @ApiProperty() targetRoute!: string;
}

export class OverviewCustomer {
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null;
  @ApiProperty({ type: String, nullable: true }) mobile!: string | null;
  @ApiProperty({ type: String, nullable: true }) mobileMissingReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) emailMissingReason!: string | null;
  @ApiProperty() contactDetailsVisible!: boolean;
}

export class OverviewSite {
  @ApiProperty({ type: String, nullable: true }) formattedAddress!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
  @ApiProperty({ type: Number, nullable: true }) latitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) longitude!: number | null;
  @ApiProperty() pinVersion!: number;
  @ApiProperty({ enum: SITE_PIN_STATUSES }) pinStatus!: string;
}

export class OverviewRequirements {
  @ApiProperty() completedGroups!: number;
  @ApiProperty() totalGroups!: number;
}

export class OverviewSystem {
  @ApiProperty({ type: String, nullable: true }) solarKwDc!: string | null;
  @ApiProperty({ type: String, nullable: true }) inverterKwAc!: string | null;
  @ApiProperty({ type: String, nullable: true }) dcAcRatio!: string | null;
  @ApiProperty({ type: String, nullable: true }) storageNominalKwh!: string | null;
  @ApiProperty({ type: String, nullable: true }) storageUsableKwh!: string | null;
  @ApiProperty({ description: 'Panels on the job. Above 0 with solarKwDc null: the capacity is not entered.' }) panelCount!: number;
  @ApiProperty() inverterCount!: number;
  @ApiProperty() batteryModuleCount!: number;
}

export class OverviewEstimate {
  @ApiProperty({ enum: JOB_ESTIMATE_STATUSES }) status!: string;
  @ApiProperty({ type: Number, nullable: true }) totalQuantity!: number | null;
  @ApiProperty({ example: 'PV and battery' }) componentsLabel!: string;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}

export class JobOverview {
  @ApiProperty({ type: OverviewCustomer, nullable: true }) customer!: OverviewCustomer | null;
  @ApiProperty({ type: OverviewSite, nullable: true }) site!: OverviewSite | null;
  @ApiProperty({ type: OverviewRequirements }) requirements!: OverviewRequirements;
  @ApiProperty({ type: [OverviewBlocker] }) blockers!: OverviewBlocker[];
  @ApiProperty({ type: OverviewSystem }) system!: OverviewSystem;
  @ApiProperty({ type: OverviewEstimate }) estimate!: OverviewEstimate;
  @ApiProperty({ type: ExternalStatusView, nullable: true }) externalStatus!: ExternalStatusView | null;
  @ApiProperty({ type: [CodeLabel] }) externalStatusOptions!: CodeLabel[];
  @ApiProperty({ type: String, nullable: true }) reference!: string | null;
  @ApiProperty({ type: String, nullable: true }) gridConnection!: string | null;
  @ApiProperty({ type: String, nullable: true, description: "Always masked to the last four characters (\"••••••3456\"); §0.2 read-only views." }) nmi!: string | null;
}

export class StatusHistoryItem {
  @ApiProperty({ type: String, nullable: true, enum: JOB_STATUSES }) fromStatus!: string | null;
  @ApiProperty({ enum: JOB_STATUSES }) toStatus!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ type: String, nullable: true }) reasonCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) actorName!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class StatusHistory {
  @ApiProperty({ type: [StatusHistoryItem] }) items!: StatusHistoryItem[];
}
