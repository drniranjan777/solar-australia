/** Response shapes of the S07 STC rules API (documented for Swagger and mirrored in super-admin api.ts). */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import {
  STC_FIXTURE_STATUSES,
  STC_METHOD_CODES,
  STC_REVISION_REASONS,
  STC_ROUNDING_MODES,
  STC_RULE_VERSION_STATUSES,
  STC_TEST_RUN_STATUSES,
  type StcFixtureStatus,
  type StcMethodCode,
  type StcRevisionReason,
  type StcRoundingMode,
  type StcRuleVersionStatus,
  type StcTestRunStatus,
} from '../../../database/schema';
import type { Technology } from './stc-rules.dto';

export class PersonRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Ava Cooper' }) name!: string;
}

export class VersionRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 3 }) versionNo!: number;
}

export class ReferenceSourceRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'CER entitlements' }) name!: string;
  @ApiProperty({ type: String, nullable: true }) url!: string | null;
}

export class StcRuleVersionSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['pv', 'battery'] }) technology!: Technology;
  @ApiProperty({ format: 'uuid' }) ruleSetId!: string;
  @ApiProperty({ example: 'BATTERY' }) ruleSetCode!: string;
  @ApiProperty({ example: 4 }) versionNo!: number;
  @ApiProperty({ example: 'Capacity bands' }) name!: string;
  @ApiProperty({ enum: STC_RULE_VERSION_STATUSES }) status!: StcRuleVersionStatus;
  @ApiProperty({ enum: STC_METHOD_CODES }) methodCode!: StcMethodCode;
  @ApiProperty({ example: 'Capacity bands', description: 'Rule library summary of the method.' }) methodLabel!: string;
  @ApiProperty({ type: [String], description: 'State codes; empty = all of Australia.' }) regions!: string[];
  @ApiProperty({ example: '2026-05-01' }) effectiveFrom!: string;
  @ApiProperty({ type: String, nullable: true }) effectiveTo!: string | null;
  @ApiProperty({ description: 'Illustrative demo values (never for real estimates).' }) isIllustrative!: boolean;
  @ApiProperty({ enum: STC_REVISION_REASONS, nullable: true }) revisionReason!: StcRevisionReason | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) publishedAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class StcRuleVersionPage extends PagedResponse<StcRuleVersionSummary> {
  @ApiProperty({ type: [StcRuleVersionSummary] }) items!: StcRuleVersionSummary[];
  /** Technologies with no verified (non-illustrative) version in force today: estimates show "Estimate unavailable". */
  @ApiProperty({ type: [String], enum: ['pv', 'battery'] }) notConfigured!: Technology[];
  /** Technologies served today only by an illustrative version (development and staging). */
  @ApiProperty({ type: [String], enum: ['pv', 'battery'] }) illustrativeOnly!: Technology[];
}

export class ValidationIssueItem {
  @ApiProperty({ example: 'parameters.capacityBands.1.lowerKwh' }) path!: string;
  @ApiProperty() message!: string;
}

export class LockReasonItem {
  @ApiProperty({ example: 'fixtures_not_matched' }) code!: string;
  @ApiProperty() message!: string;
}

export class BoundaryTestItem {
  @ApiProperty({ enum: ['postcodeZones', 'zoneRatings', 'deemingPeriods', 'capacityBands', 'dateBands'] }) table!: string;
  @ApiProperty({ description: 'Row index in the table as stored (ordinal order).' }) index!: number;
  @ApiProperty({ enum: ['matched', 'review', 'mismatch', 'not_run'] }) status!: 'matched' | 'review' | 'mismatch' | 'not_run';
  @ApiProperty({ type: [String] }) fixtureIds!: string[];
}

export class FixturesSummary {
  @ApiProperty() total!: number;
  @ApiProperty() matched!: number;
  @ApiProperty() mismatch!: number;
  @ApiProperty() error!: number;
  @ApiProperty() notRun!: number;
}

export class TestRunResultItem {
  @ApiProperty({ format: 'uuid' }) testCaseId!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Name of the fixture (null when it was deleted since).' }) fixtureName!: string | null;
  @ApiProperty() expectedStcs!: number;
  @ApiProperty({ type: Number, nullable: true }) actualStcs!: number | null;
  @ApiProperty({ enum: ['matched', 'mismatch', 'error'] }) status!: 'matched' | 'mismatch' | 'error';
  @ApiPropertyOptional() error?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Intermediate values for review.' }) trace?: Record<string, unknown>;
}

export class StcTestRunItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: STC_TEST_RUN_STATUSES }) status!: StcTestRunStatus;
  @ApiProperty() parametersHash!: string;
  @ApiProperty({ description: 'True when the run used the version’s current parameters, rounding and fixtures.' }) current!: boolean;
  @ApiProperty({ enum: STC_ROUNDING_MODES }) roundingMode!: StcRoundingMode;
  @ApiProperty({ example: 'stc-engine/1.0.0' }) engineVersion!: string;
  @ApiProperty() totalCount!: number;
  @ApiProperty() matchedCount!: number;
  @ApiProperty() mismatchCount!: number;
  @ApiProperty() errorCount!: number;
  @ApiProperty({ type: [TestRunResultItem] }) results!: TestRunResultItem[];
  @ApiProperty({ type: PersonRef, nullable: true }) startedBy!: PersonRef | null;
  @ApiProperty({ format: 'date-time' }) startedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) finishedAt!: string | null;
}

export class StcTestRunPage extends PagedResponse<StcTestRunItem> {
  @ApiProperty({ type: [StcTestRunItem] }) items!: StcTestRunItem[];
}

export class ApprovalItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() submissionNo!: number;
  @ApiProperty({ description: 'Decision of the current review round.' }) currentRound!: boolean;
  @ApiProperty({ type: PersonRef }) reviewer!: PersonRef;
  @ApiProperty({ enum: ['approved', 'returned'] }) decision!: 'approved' | 'returned';
  @ApiProperty({ type: String, nullable: true }) comment!: string | null;
  @ApiProperty({ format: 'date-time' }) decidedAt!: string;
}

export class VersionActions {
  @ApiProperty() canEdit!: boolean;
  @ApiProperty() canSubmit!: boolean;
  @ApiProperty() canRunTests!: boolean;
  @ApiProperty() canApprove!: boolean;
  @ApiProperty() canReturn!: boolean;
  @ApiProperty() canRetire!: boolean;
  @ApiProperty() canDelete!: boolean;
  @ApiProperty() canCreateVersion!: boolean;
  /** Why approve is not offered to this user (e.g. they authored the version). */
  @ApiProperty({ type: String, nullable: true }) approveBlockedReason!: string | null;
}

export class StcRuleVersionDetail extends StcRuleVersionSummary {
  @ApiProperty({ example: 'Small-scale battery' }) ruleSetName!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Parameter tables (StcRuleParameters).' }) parameters!: Record<string, unknown>;
  @ApiProperty({ type: String, nullable: true, description: 'SHA-256 of the canonical parameters JSON.' }) parametersHash!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'Valid inputs (StcValidInputs).' }) validInputs!: Record<string, unknown>;
  @ApiProperty({ enum: STC_ROUNDING_MODES }) roundingMode!: StcRoundingMode;
  @ApiProperty() roundingConfirmed!: boolean;
  @ApiProperty({ type: PersonRef, nullable: true }) roundingConfirmedBy!: PersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) roundingConfirmedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) revisionNote!: string | null;
  @ApiProperty({ type: ReferenceSourceRef, nullable: true }) referenceSource!: ReferenceSourceRef | null;
  @ApiProperty() sourceReference!: string;
  @ApiProperty({ type: String, nullable: true }) sourceUrl!: string | null;
  @ApiProperty({ type: String, nullable: true }) changeNote!: string | null;
  @ApiProperty({ type: VersionRef, nullable: true }) basedOnVersion!: VersionRef | null;
  @ApiProperty({ type: VersionRef, nullable: true, description: 'Successor that closed this version’s period.' }) closedByVersion!: VersionRef | null;
  @ApiProperty({ type: PersonRef, nullable: true }) createdBy!: PersonRef | null;
  @ApiProperty() submissionNo!: number;
  @ApiProperty({ type: PersonRef, nullable: true }) submittedBy!: PersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) submittedAt!: string | null;
  @ApiProperty({ description: 'Distinct approvals needed (copied at submission; the current setting while in draft).' }) requiredApprovals!: number;
  @ApiProperty({ description: 'Approvals recorded in the current review round.' }) approvalsRecorded!: number;
  @ApiProperty({ type: PersonRef, nullable: true }) verifiedBy!: PersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) verifiedAt!: string | null;
  @ApiProperty({ type: PersonRef, nullable: true }) publishedBy!: PersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) supersededAt!: string | null;
  @ApiProperty({ type: PersonRef, nullable: true }) retiredBy!: PersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) retiredAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) retiredReason!: string | null;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ type: [ValidationIssueItem] }) validationIssues!: ValidationIssueItem[];
  @ApiProperty({ type: [LockReasonItem], description: 'Why the version cannot be submitted (empty = ready for review).' }) lockReasons!: LockReasonItem[];
  @ApiProperty({ type: [BoundaryTestItem] }) boundaryTests!: BoundaryTestItem[];
  @ApiProperty({ type: FixturesSummary }) fixturesSummary!: FixturesSummary;
  @ApiProperty({ type: StcTestRunItem, nullable: true }) latestTestRun!: StcTestRunItem | null;
  @ApiProperty({ type: [ApprovalItem] }) approvals!: ApprovalItem[];
  @ApiProperty({ type: VersionActions }) actions!: VersionActions;
}

export class StcFixtureItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'StcFixtureInputs.' }) inputs!: Record<string, unknown>;
  @ApiProperty() expectedStcs!: number;
  @ApiProperty({ type: ReferenceSourceRef, nullable: true }) referenceSource!: ReferenceSourceRef | null;
  @ApiProperty({ type: String, nullable: true }) referenceCapturedOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) source!: string | null;
  @ApiProperty({ type: Number, nullable: true }) lastResult!: number | null;
  @ApiProperty({ enum: STC_FIXTURE_STATUSES }) lastStatus!: StcFixtureStatus;
  @ApiProperty({ type: String, nullable: true }) lastError!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastRunAt!: string | null;
  @ApiProperty({ type: PersonRef, nullable: true }) createdBy!: PersonRef | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class StcFixtureList {
  @ApiProperty({ type: [StcFixtureItem] }) items!: StcFixtureItem[];
}

export class StcReferenceSourceItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) url!: string | null;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'Rule versions citing this source.' }) versionCount!: number;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class StcReferenceSourceList {
  @ApiProperty({ type: [StcReferenceSourceItem] }) items!: StcReferenceSourceItem[];
}

export class OptionItem {
  @ApiProperty() value!: string;
  @ApiProperty() label!: string;
}

export class MethodColumn {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['decimal', 'share', 'integer', 'postcode', 'date', 'text', 'boolean'] }) kind!: string;
  @ApiPropertyOptional() decimals?: number;
  @ApiPropertyOptional() optional?: boolean;
}

export class MethodTable {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ type: [MethodColumn] }) columns!: MethodColumn[];
  @ApiProperty() requiresFixturePerRow!: boolean;
}

export class MethodValidInput {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['decimal', 'integer', 'string_list'] }) kind!: string;
  @ApiProperty() required!: boolean;
}

export class MethodItem {
  @ApiProperty({ enum: STC_METHOD_CODES }) code!: StcMethodCode;
  @ApiProperty({ enum: ['pv', 'battery'] }) technology!: Technology;
  @ApiProperty() label!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ type: [MethodTable] }) tables!: MethodTable[];
  @ApiProperty({ type: [MethodValidInput] }) validInputs!: MethodValidInput[];
  @ApiProperty({ type: [String] }) fixtureInputs!: string[];
}

/** S07 "Control checks" and the vocabularies the page renders. */
export class StcRuleControls {
  @ApiProperty({ description: 'Setting stcRules.requiredReviewers: distinct approvals, never the author.' }) requiredReviewers!: number;
  @ApiProperty({ enum: ['block_estimate'] }) missingRuleBehaviour!: 'block_estimate';
  @ApiProperty() engineVersion!: string;
  @ApiProperty({ description: 'Illustrative versions may serve estimates in this environment (never in production).' }) illustrativeAllowed!: boolean;
  @ApiProperty({ example: 'development' }) environment!: string;
  @ApiProperty({ type: [MethodItem] }) methods!: MethodItem[];
  @ApiProperty({ type: [OptionItem] }) roundingModes!: OptionItem[];
  @ApiProperty({ type: [OptionItem] }) revisionReasons!: OptionItem[];
  @ApiProperty({ type: [OptionItem] }) regions!: OptionItem[];
}
