import { ApiProperty } from '@nestjs/swagger';

export class EstimateJobSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty() status!: string;
  @ApiProperty({ enum: ['PV', 'PVB'] }) jobType!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-17' }) installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true }) siteState!: string | null;
  @ApiProperty({ type: String, nullable: true }) sitePostcode!: string | null;
  @ApiProperty() materialVersion!: number;
}

/** One row of the C20 "Certificate quantity" table (stc_estimate_components). */
export class EstimateComponentView {
  @ApiProperty({ enum: ['pv', 'battery'] }) component!: 'pv' | 'battery';
  @ApiProperty({ example: 'Solar PV' }) label!: string;
  @ApiProperty({ enum: ['ok', 'unavailable'] }) status!: 'ok' | 'unavailable';
  @ApiProperty({ type: Number, nullable: true }) quantity!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'Unrounded quantity before the rule’s rounding.' }) unroundedQuantity!: string | null;
  @ApiProperty({ type: String, nullable: true }) roundingMode!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) ruleVersionId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'PV • v6' }) ruleLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) ruleSetCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) ruleEffectiveFrom!: string | null;
  @ApiProperty({ type: String, nullable: true }) ruleParametersHash!: string | null;
  @ApiProperty() ruleIsIllustrative!: boolean;
  @ApiProperty({ type: String, nullable: true }) referenceSourceName!: string | null;
  @ApiProperty({ type: String, nullable: true }) unavailableReason!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'quantity × reference rate (cents); null without a rate.' }) externalValueCents!: number | null;
  @ApiProperty({ type: Object, description: 'Inputs used for this component.' }) inputs!: Record<string, unknown>;
  @ApiProperty({ type: Object, nullable: true, description: 'Intermediate values for review.' }) trace!: Record<string, unknown> | null;
}

export class EstimateSnapshotView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: Number, nullable: true }) snapshotNo!: number | null;
  @ApiProperty({ enum: ['current', 'invalidated', 'superseded', 'unavailable', 'pending_review', 'rejected'], description: 'Effective status: a current snapshot of an edited job reads as invalidated.' })
  status!: string;
  @ApiProperty({ enum: ['verified_rule', 'example_only', 'manual_reconciliation', 'entered_quantities'] }) basis!: string;
  @ApiProperty({ type: Number, nullable: true }) jobVersion!: number | null;
  @ApiProperty({ type: Number, nullable: true }) pvStcs!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryStcs!: number | null;
  @ApiProperty({ type: Number, nullable: true }) totalStcs!: number | null;
  @ApiProperty({ type: String, nullable: true }) pvRuleLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) batteryRuleLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) unavailableReason!: string | null;
  @ApiProperty({ type: Object }) inputs!: Record<string, unknown>;
  @ApiProperty({ type: Number, nullable: true }) referenceRateCents!: number | null;
  @ApiProperty({ type: String, nullable: true }) referenceSource!: string | null;
  @ApiProperty({ type: Number, nullable: true }) externalValueCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) installationPriceInclGstCents!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'installation price − external value (cents).' }) customerBalanceCents!: number | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true }) reconciliationReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) reconciliationSource!: string | null;
  @ApiProperty({ type: String, nullable: true }) rejectionReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) calculatedByName!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) calculatedBy!: string | null;
  @ApiProperty() calculatedAt!: string;
  @ApiProperty({ type: String, nullable: true }) secondReviewerName!: string | null;
  @ApiProperty({ type: String, nullable: true }) secondReviewedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) previousEstimateId!: string | null;
  @ApiProperty({ type: String, nullable: true }) supersededAt!: string | null;
  @ApiProperty() rowVersion!: number;
}

export class EstimateInvalidation {
  @ApiProperty({ example: 'Changed dcKw, panelCount' }) reason!: string;
  @ApiProperty({ type: String, nullable: true }) changedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) materialChangeId!: string | null;
}

export class EstimateFee {
  @ApiProperty() available!: boolean;
  @ApiProperty({ type: String, nullable: true, example: 'Your plan has no published rate.' }) unavailableReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) planName!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) planVersionId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) pvRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) billableUnits!: number | null;
  @ApiProperty({ type: Number, nullable: true }) amountCents!: number | null;
}

export class MissingEstimateInput {
  @ApiProperty({ example: 'installationDate' }) field!: string;
  @ApiProperty({ example: 'Installation date' }) label!: string;
}

export class EstimateActions {
  @ApiProperty() canRecalculate!: boolean;
  @ApiProperty() canEditExternalValues!: boolean;
  @ApiProperty() canReconcile!: boolean;
  @ApiProperty() canReviewReconciliation!: boolean;
  @ApiProperty({ type: String, nullable: true }) reviewBlockedReason!: string | null;
}

/** C20 GET /jobs/:jobId/estimate. */
export class JobEstimateResponse {
  @ApiProperty({ type: EstimateJobSummary }) job!: EstimateJobSummary;
  @ApiProperty({ type: EstimateSnapshotView, nullable: true, description: 'Live snapshot (current, invalidated or unavailable); null before the first calculation.' })
  current!: EstimateSnapshotView | null;
  @ApiProperty({ type: [EstimateComponentView] }) components!: EstimateComponentView[];
  @ApiProperty({ type: EstimateInvalidation, nullable: true }) invalidation!: EstimateInvalidation | null;
  @ApiProperty({ type: EstimateFee }) fee!: EstimateFee;
  @ApiProperty({ type: [EstimateSnapshotView], description: 'All snapshots, newest first.' }) history!: EstimateSnapshotView[];
  @ApiProperty({ type: EstimateSnapshotView, nullable: true }) pendingReconciliation!: EstimateSnapshotView | null;
  @ApiProperty({ type: [MissingEstimateInput], description: 'Job inputs still needed before a calculation can run.' }) missingInputs!: MissingEstimateInput[];
  @ApiProperty({ type: EstimateActions }) actions!: EstimateActions;
}

export class ComparisonComponent {
  @ApiProperty({ enum: ['pv', 'battery'] }) component!: 'pv' | 'battery';
  @ApiProperty({ type: Number, nullable: true }) previousQuantity!: number | null;
  @ApiProperty({ type: Number, nullable: true }) newQuantity!: number | null;
  @ApiProperty({ type: String, nullable: true }) previousRuleLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) newRuleLabel!: string | null;
}

export class ComparisonInputChange {
  @ApiProperty() key!: string;
  @ApiProperty({ nullable: true }) previous!: unknown;
  @ApiProperty({ nullable: true }) next!: unknown;
}

/** C20 "Compare" modal. */
export class EstimateComparisonResponse {
  @ApiProperty({ type: EstimateSnapshotView }) snapshot!: EstimateSnapshotView;
  @ApiProperty({ type: EstimateSnapshotView }) against!: EstimateSnapshotView;
  @ApiProperty({ type: [ComparisonComponent] }) components!: ComparisonComponent[];
  @ApiProperty({ type: Number, nullable: true }) previousTotal!: number | null;
  @ApiProperty({ type: Number, nullable: true }) newTotal!: number | null;
  @ApiProperty({ type: [ComparisonInputChange] }) changedInputs!: ComparisonInputChange[];
}

export class CalculatorRuleOption {
  @ApiProperty({ enum: ['pv', 'battery'] }) technology!: 'pv' | 'battery';
  @ApiProperty() available!: boolean;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'PV • v6' }) ruleLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) ruleVersionId!: string | null;
  @ApiProperty() isIllustrative!: boolean;
  @ApiProperty({ type: [Number], description: 'PV deeming period options (1..maximum on the date).' }) deemingYears!: number[];
  @ApiProperty({ type: [String] }) systemClasses!: string[];
  @ApiProperty({ type: [String] }) configurations!: string[];
  @ApiProperty({ type: String, nullable: true }) maxEligibleKw!: string | null;
  @ApiProperty({ type: String, nullable: true }) minUsableKwh!: string | null;
  @ApiProperty({ type: String, nullable: true }) maxUsableKwh!: string | null;
}

export class CalculatorPlan {
  @ApiProperty({ format: 'uuid' }) planVersionId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: Number, nullable: true }) pvRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryRateCents!: number | null;
}

/** UI-CA-10 GET /calculator/context. */
export class CalculatorContextResponse {
  @ApiProperty({ type: CalculatorPlan, nullable: true }) plan!: CalculatorPlan | null;
  @ApiProperty({ example: '2026-12-17' }) installationDate!: string;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
  @ApiProperty({ type: [String] }) states!: string[];
  @ApiProperty({ type: [CalculatorRuleOption] }) rules!: CalculatorRuleOption[];
}

export class CalculatorRuleVersion {
  @ApiProperty({ enum: ['pv', 'battery'] }) component!: 'pv' | 'battery';
  @ApiProperty({ format: 'uuid' }) ruleVersionId!: string;
  @ApiProperty() ruleLabel!: string;
  @ApiProperty() isIllustrative!: boolean;
}

export class CalculatorReason {
  @ApiProperty({ enum: ['pv', 'battery', 'all'] }) component!: string;
  @ApiProperty() code!: string;
  @ApiProperty() message!: string;
}

/** UI-CA-10 POST /calculator/estimates. */
export class CalculatorEstimateResponse {
  @ApiProperty({ format: 'uuid' }) estimateId!: string;
  @ApiProperty({ enum: ['current', 'unavailable'] }) status!: 'current' | 'unavailable';
  @ApiProperty({ enum: ['rules', 'quantities'] }) mode!: string;
  @ApiProperty({ enum: ['verified_rule', 'example_only', 'entered_quantities'] }) basis!: string;
  @ApiProperty({ type: Number, nullable: true }) pvQuantity!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryQuantity!: number | null;
  @ApiProperty({ type: Number, nullable: true }) totalQuantity!: number | null;
  @ApiProperty({ type: [CalculatorRuleVersion] }) ruleVersions!: CalculatorRuleVersion[];
  @ApiProperty({ type: Number, nullable: true }) referenceRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) externalValueCents!: number | null;
  @ApiProperty({ type: EstimateFee }) fee!: EstimateFee;
  @ApiProperty({ type: [CalculatorReason] }) reasons!: CalculatorReason[];
  @ApiProperty() calculatedAt!: string;
}
