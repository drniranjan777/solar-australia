import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { JOB_TYPES } from '../../../database/schema/_common';
import {
  CAMERA_DEFAULTS,
  CORRECTION_POLICIES,
  EVIDENCE_TYPES,
  QUANTITY_RULES,
  TASK_APPLICABILITIES,
  TASK_CHECK_CODES,
  TASK_EVIDENCE_SECTIONS,
  TASK_HANDOFF_GROUPS,
  TASK_REQUIRED_BEFORE,
  TASK_ROLE_TYPES,
  TASK_STAGES,
  TEMPLATE_VALIDATION_CODES,
  TEMPLATE_VALIDATION_STATUSES,
  TEMPLATE_VERSION_STATUSES,
} from '../../../database/schema/master';
import { READINESS_ITEM_KINDS, READINESS_ITEM_STATUSES } from '../../../database/schema/platform';

export class PreviewSampleView {
  @ApiProperty({ example: 22 }) panels!: number;
  @ApiProperty({ example: 1 }) inverters!: number;
  @ApiProperty({ example: 6 }) batteryModules!: number;
  @ApiProperty({ example: 1 }) installers!: number;
}

export class ValidationProblemView {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  definitionId!: string | null;

  /** Task code of the definition, when the problem belongs to one. */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'BAT-03' })
  taskCode!: string | null;

  @ApiProperty({ enum: TEMPLATE_VALIDATION_CODES })
  code!: string;

  @ApiProperty({ example: 'Dependency cycle: BAT-03 → BAT-02 → BAT-03' })
  message!: string;
}

export class ValidationView {
  @ApiProperty({ enum: TEMPLATE_VALIDATION_STATUSES })
  status!: string;

  @ApiProperty()
  passed!: boolean;

  @ApiProperty({ type: [ValidationProblemView] })
  problems!: ValidationProblemView[];

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  validatedAt!: string | null;
}

/** One checklist version (UI-08 row, S11 "Checklist templates" row, UI-08-A "Versions" row). */
export class TemplateVersionSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) templateId!: string;
  @ApiProperty({ example: 'Solar and storage' }) templateName!: string;
  @ApiProperty({ example: 'solar-and-storage' }) templateCode!: string;
  @ApiProperty({ enum: JOB_TYPES }) jobType!: string;
  @ApiProperty({ example: 'PV + battery' }) jobTypeLabel!: string;
  @ApiProperty({ example: 5 }) versionNo!: number;
  @ApiProperty({ enum: TEMPLATE_VERSION_STATUSES }) status!: string;
  @ApiProperty({ example: 'Draft' }) statusLabel!: string;
  /** Task definitions in the version (UI-08 "Items"). */
  @ApiProperty({ example: 25 }) itemCount!: number;
  /** Distinct capture stages (Arrival … Completion; S11 "Stages"). */
  @ApiProperty({ example: 6 }) stageCount!: number;
  /** Calendar date in the platform time zone ("01 Jan 2027"); null for unscheduled drafts. */
  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-01-01' }) effectiveFrom!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) effectiveAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) changeNote!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) authorId!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Ava Cooper' }) authorName!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) approverId!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Morgan Ellis' }) approverName!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) submittedAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) approvedAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) publishedAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) archivedAt!: string | null;
  /** Last change of the version (S11 "Last change"). */
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ enum: TEMPLATE_VALIDATION_STATUSES }) validationStatus!: string;
  @ApiProperty({ example: 0 }) problemCount!: number;
  /** The template's version in effect for new assignments. */
  @ApiProperty() isCurrent!: boolean;
  /** Jobs pinned to this version (aggregate across companies; UI-08-A "Jobs on this version"). */
  @ApiProperty({ example: 0 }) jobCount!: number;
}

/** A checklist template (one per job type) with its versions, newest first. */
export class ChecklistTemplateSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'solar-and-storage' }) code!: string;
  @ApiProperty({ example: 'Solar and storage' }) name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ enum: JOB_TYPES }) jobType!: string;
  @ApiProperty({ example: 'PV + battery' }) jobTypeLabel!: string;
  /** Whether the job type is enabled on the platform (S21 job types). */
  @ApiProperty() jobTypeEnabled!: boolean;
  @ApiProperty({ enum: ['active', 'archived'] }) status!: string;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) currentPublishedVersionId!: string | null;
  /** Open draft or version in review (one per template). */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) openVersionId!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) scheduledVersionId!: string | null;
  @ApiProperty({ type: [TemplateVersionSummary] }) versions!: TemplateVersionSummary[];
}

export class ChecklistTemplateList {
  @ApiProperty({ type: [ChecklistTemplateSummary] }) items!: ChecklistTemplateSummary[];
}

export class VersionStatusCounts {
  @ApiProperty() all!: number;
  @ApiProperty() published!: number;
  @ApiProperty() drafts!: number;
  @ApiProperty() archived!: number;
}

export class TemplateVersionPage extends PagedResponse<TemplateVersionSummary> {
  @ApiProperty({ type: [TemplateVersionSummary] }) items!: TemplateVersionSummary[];
  /** Tab counts (UI-08 "All versions 4 · Published 2 · Drafts 1 · Archived 1"). */
  @ApiProperty({ type: VersionStatusCounts }) counts!: VersionStatusCounts;
}

/** Definition row inside a version (S13 links, S12 dependency picker, UI-08-A). */
export class TaskDefinitionSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'BAT-03' }) code!: string;
  @ApiProperty({ example: 'Battery serials' }) label!: string;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty({ example: 'Storage' }) stageLabel!: string;
  @ApiProperty() displayOrder!: number;
  @ApiProperty({ enum: JOB_TYPES, isArray: true }) jobTypes!: string[];
  @ApiProperty({ enum: EVIDENCE_TYPES }) evidenceType!: string;
  @ApiProperty({ example: 'Barcode or QR + photo' }) evidenceLabel!: string;
  @ApiProperty({ enum: TASK_ROLE_TYPES, isArray: true }) eligibleRoles!: string[];
  /** First allowed role ("Technician"). */
  @ApiProperty({ example: 'Technician' }) primaryRoleLabel!: string;
  @ApiProperty({ type: [String], example: ['Technician', 'Installer'] }) roleLabels!: string[];
  @ApiProperty({ enum: QUANTITY_RULES }) quantityRule!: string;
  /** "1 per module", "1 per installer", "1 per job". */
  @ApiProperty({ example: '1 per module' }) quantityLabel!: string;
  @ApiProperty({ enum: TASK_APPLICABILITIES }) applicability!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) previewGroup!: string | null;
  /** Validation problems naming this definition. */
  @ApiProperty() problemCount!: number;
}

export class AssignmentGroupView {
  @ApiProperty({ example: 'battery_serials' }) code!: string;
  @ApiProperty({ example: 'Battery module serials' }) label!: string;
  @ApiProperty({ example: 'Battery serials' }) shortLabel!: string;
  @ApiProperty({ enum: ['field', 'declaration'] }) kind!: string;
  @ApiProperty({ enum: JOB_TYPES, isArray: true }) jobTypes!: string[];
}

/** Release readiness register item linked to the version or template (BRD p8-29, p9-35; S21). */
export class ReadinessReferenceView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'RR-014' }) reference!: string;
  @ApiProperty({ enum: READINESS_ITEM_KINDS }) kind!: string;
  @ApiProperty({ example: 'PVB checklist v5 battery evidence' }) title!: string;
  @ApiProperty({ enum: READINESS_ITEM_STATUSES }) status!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) gate!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) documentReference!: string | null;
  @ApiProperty({ example: 'business_owner' }) requiredApproverRole!: string;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) approvedAt!: string | null;
}

/** An approval the register must hold before this version can be published. */
export class ReadinessRequirementView {
  @ApiProperty({ enum: ['battery_evidence', 'template_publication'] }) requirement!: string;
  @ApiProperty({ example: 'Battery evidence confirmed by the business owner' }) label!: string;
  @ApiProperty() satisfied!: boolean;
  /** RR-### of the approved item that satisfies it. */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'RR-014' }) reference!: string | null;
}

export class ApprovalDecisionView {
  @ApiProperty({ enum: ['approved', 'returned'] }) decision!: string;
  @ApiProperty() submissionNo!: number;
  @ApiProperty({ format: 'uuid' }) reviewerId!: string;
  @ApiProperty({ example: 'Morgan Ellis' }) reviewerName!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) comment!: string | null;
  @ApiProperty({ format: 'date-time' }) decidedAt!: string;
}

/** GET …/versions/:versionId (S12 heading, S13, UI-08-A "Publication"). */
export class TemplateVersionDetail extends TemplateVersionSummary {
  @ApiPropertyOptional({ type: String, nullable: true }) templateDescription!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) basedOnVersionId!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) basedOnVersionNo!: number | null;
  /** Default comparison for "Compare with v{n}" and the publish summary. */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) compareVersionId!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) compareVersionNo!: number | null;
  @ApiProperty() submissionNo!: number;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) submittedById!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) submittedByName!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' }) supersededAt!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) archiveReason!: string | null;
  @ApiProperty({ type: PreviewSampleView }) previewDefaults!: PreviewSampleView;
  @ApiProperty({ type: ValidationView }) validation!: ValidationView;
  @ApiProperty({ type: [TaskDefinitionSummary] }) definitions!: TaskDefinitionSummary[];
  @ApiProperty({ type: [AssignmentGroupView] }) assignmentGroups!: AssignmentGroupView[];
  @ApiProperty({ type: [ReadinessReferenceView] }) readiness!: ReadinessReferenceView[];
  @ApiProperty({ type: [ReadinessRequirementView] }) readinessRequirements!: ReadinessRequirementView[];
  @ApiProperty({ type: [ApprovalDecisionView] }) decisions!: ApprovalDecisionView[];
  /** Another version of the same template already scheduled (S13 409 "v{n} is already scheduled from {date}."). */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'v6 is already scheduled from 01 Jan 2027.' }) scheduledConflict!: string | null;
  @ApiProperty() rowVersion!: number;
}

/** GET /platform/checklist-templates/:templateId (UI-08-A). */
export class ChecklistTemplateDetail extends ChecklistTemplateSummary {}

export class LocationPolicyView {
  @ApiProperty() required!: boolean;
  @ApiPropertyOptional({ type: Boolean, nullable: true }) strict!: boolean | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) radiusMetres!: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) maxAccuracyMetres!: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) maxFixAgeSeconds!: number | null;
}

/** Platform defaults used when a location policy leaves a value empty (BRD p9 pilot values). */
export class LocationDefaultsView {
  @ApiProperty({ example: 50 }) radiusMetres!: number;
  @ApiProperty({ example: 20 }) maxAccuracyMetres!: number;
  @ApiProperty({ example: 30 }) maxFixAgeSeconds!: number;
}

export class CheckDependencyView {
  @ApiProperty({ enum: TASK_CHECK_CODES }) code!: string;
  @ApiProperty({ example: 'Exact serial match' }) label!: string;
  @ApiProperty() required!: boolean;
}

export class TaskDependencyView {
  @ApiProperty({ format: 'uuid' }) dependsOnId!: string;
  @ApiProperty({ example: 'BAT-02' }) code!: string;
  @ApiProperty({ example: 'Module labels' }) label!: string;
  @ApiProperty({ enum: EVIDENCE_TYPES }) evidenceType!: string;
  @ApiProperty() required!: boolean;
}

export class VersionRefView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ enum: TEMPLATE_VERSION_STATUSES }) status!: string;
  @ApiProperty({ example: 'Draft' }) statusLabel!: string;
  @ApiProperty({ format: 'uuid' }) templateId!: string;
  @ApiProperty({ example: 'Solar and storage' }) templateName!: string;
  @ApiProperty({ enum: JOB_TYPES }) jobType!: string;
  /** Only drafts are editable. */
  @ApiProperty() editable!: boolean;
  @ApiProperty({ type: PreviewSampleView }) previewDefaults!: PreviewSampleView;
}

/** GET …/versions/:versionId/definitions/:definitionId (S12). */
export class TaskDefinitionDetail {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: VersionRefView }) version!: VersionRefView;
  @ApiProperty({ format: 'uuid' }) libraryItemId!: string;
  /** Codes are fixed after their first publication. */
  @ApiProperty() codeLocked!: boolean;
  @ApiProperty({ example: 'BAT-03' }) code!: string;
  @ApiProperty({ example: 'Battery serials' }) label!: string;
  @ApiProperty() instructions!: string;
  @ApiProperty() displayOrder!: number;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) stageLabel!: string | null;
  @ApiProperty({ enum: JOB_TYPES, isArray: true }) jobTypes!: string[];
  @ApiProperty({ enum: TASK_APPLICABILITIES }) applicability!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) conditionKey!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ enum: EVIDENCE_TYPES }) evidenceType!: string;
  @ApiPropertyOptional({ enum: CAMERA_DEFAULTS, nullable: true }) cameraDefault!: string | null;
  @ApiProperty({ enum: TASK_ROLE_TYPES, isArray: true }) eligibleRoles!: string[];
  @ApiProperty() requiresAccreditation!: boolean;
  @ApiProperty({ enum: QUANTITY_RULES }) quantityRule!: string;
  @ApiPropertyOptional({ type: String, nullable: true, enum: ['panel', 'inverter', 'battery'] }) quantityCategory!: string | null;
  @ApiProperty() minCount!: number;
  @ApiProperty({ example: '1 per module' }) quantityLabel!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty({ enum: TASK_REQUIRED_BEFORE }) requiredBefore!: string;
  @ApiProperty({ type: LocationPolicyView }) locationPolicy!: LocationPolicyView;
  @ApiProperty({ type: LocationDefaultsView }) locationDefaults!: LocationDefaultsView;
  @ApiProperty({ enum: CORRECTION_POLICIES }) correctionPolicy!: string;
  @ApiProperty() timeSensitive!: boolean;
  @ApiProperty() allowSharedEnclosure!: boolean;
  @ApiProperty() acceptsBarcode!: boolean;
  @ApiProperty({ type: [CheckDependencyView] }) checks!: CheckDependencyView[];
  @ApiProperty({ type: [TaskDependencyView] }) dependencies!: TaskDependencyView[];
  @ApiPropertyOptional({ type: String, nullable: true }) checklistGroupCode!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) checklistGroupLabel!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) assignmentGroupCode!: string | null;
  @ApiProperty({ enum: TASK_HANDOFF_GROUPS }) handoffGroup!: string;
  @ApiProperty({ enum: TASK_EVIDENCE_SECTIONS }) evidenceSection!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) viewerTitle!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) galleryCaption!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) previewIcon!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) previewGroup!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) reviewScreens!: string | null;
  @ApiProperty({ type: [ValidationProblemView] }) problems!: ValidationProblemView[];
  /** Readiness approvals of the version's location tolerances (BRD p9-35) and battery evidence (BRD p8-29). */
  @ApiProperty({ type: [ReadinessReferenceView] }) readiness!: ReadinessReferenceView[];
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty() rowVersion!: number;
}

/** Where a task code appears (S11 Edit: open the draft, or start one). */
export class TaskDefinitionPlacement {
  @ApiProperty({ format: 'uuid' }) templateId!: string;
  @ApiProperty({ example: 'Solar and storage' }) templateName!: string;
  @ApiProperty({ format: 'uuid' }) versionId!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ enum: TEMPLATE_VERSION_STATUSES }) versionStatus!: string;
  @ApiProperty({ format: 'uuid' }) definitionId!: string;
}

/** S11 "Task definitions" row: the latest definition of each task code (open draft first, else published). */
export class TaskDefinitionRow {
  @ApiProperty({ format: 'uuid' }) definitionId!: string;
  @ApiProperty({ format: 'uuid' }) templateVersionId!: string;
  @ApiProperty({ example: 'BAT-03' }) code!: string;
  @ApiProperty({ example: 'Battery serials' }) label!: string;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty({ example: 'Storage' }) stageLabel!: string;
  @ApiProperty({ example: 'Technician' }) primaryRoleLabel!: string;
  @ApiProperty({ type: [String] }) roleLabels!: string[];
  @ApiProperty({ example: '1 per module' }) quantityLabel!: string;
  @ApiProperty() displayOrder!: number;
  @ApiProperty({ enum: TEMPLATE_VERSION_STATUSES }) latestStatus!: string;
  /** Open drafts that contain this code. */
  @ApiProperty({ type: [TaskDefinitionPlacement] }) drafts!: TaskDefinitionPlacement[];
  /** Published (current) versions that contain this code. */
  @ApiProperty({ type: [TaskDefinitionPlacement] }) published!: TaskDefinitionPlacement[];
}

export class TaskDefinitionList {
  @ApiProperty({ type: [TaskDefinitionRow] }) items!: TaskDefinitionRow[];
  @ApiProperty() total!: number;
}

export class PreviewRequirementView {
  @ApiProperty({ type: [String], format: 'uuid' }) definitionIds!: string[];
  @ApiProperty({ type: [String], example: ['BAT-02', 'BAT-03'] }) codes!: string[];
  @ApiProperty({ example: 'Module serials' }) label!: string;
  @ApiProperty({ example: 'Technician' }) roleLabel!: string;
  @ApiProperty({ example: 6 }) quantity!: number;
  @ApiProperty({ example: 'scans' }) noun!: string;
  /** Lucide icon key. */
  @ApiProperty({ example: 'scan' }) icon!: string;
  @ApiProperty() applicable!: boolean;
  @ApiPropertyOptional({ type: String, nullable: true }) reason!: string | null;
}

/** POST …/versions/:versionId/preview (S13). */
export class ChecklistPreview {
  @ApiProperty({ format: 'uuid' }) templateVersionId!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ enum: TEMPLATE_VERSION_STATUSES }) status!: string;
  @ApiProperty() templateName!: string;
  @ApiProperty({ enum: JOB_TYPES }) jobType!: string;
  @ApiProperty({ type: PreviewSampleView }) sample!: PreviewSampleView;
  @ApiProperty({ type: [PreviewRequirementView] }) requirements!: PreviewRequirementView[];
  @ApiProperty({ type: ValidationView }) validation!: ValidationView;
  @ApiProperty() itemCount!: number;
  @ApiProperty() stageCount!: number;
}

export class DiffEntryView {
  @ApiProperty({ example: 'BAT-03' }) taskCode!: string;
  @ApiProperty({ enum: ['added', 'removed', 'changed'] }) change!: string;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'minCount' }) field!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Minimum count' }) fieldLabel!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) previous!: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) next!: string | null;
}

export class DiffSummaryView {
  @ApiProperty() added!: number;
  @ApiProperty() changed!: number;
  @ApiProperty() removed!: number;
}

/** GET …/versions/:versionId/diff (UI-08-A "Changes from v{n}", S13 publish summary). */
export class TemplateVersionDiff {
  @ApiProperty({ format: 'uuid' }) versionId!: string;
  @ApiProperty() versionNo!: number;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' }) againstVersionId!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) againstVersionNo!: number | null;
  @ApiProperty({ type: DiffSummaryView }) summary!: DiffSummaryView;
  @ApiProperty({ type: [DiffEntryView] }) entries!: DiffEntryView[];
}

export class ApproverView {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ example: 'Morgan Ellis' }) name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ example: 'Compliance' }) roleName!: string;
}

export class ApproverList {
  @ApiProperty({ type: [ApproverView] }) items!: ApproverView[];
}
