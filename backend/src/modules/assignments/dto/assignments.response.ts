import { ApiProperty } from '@nestjs/swagger';
import { CREDENTIAL_SCOPES, CREDENTIAL_TYPES, JOB_ROLES, JOB_TEAM_AVAILABILITY_STATUSES, JOB_TEAM_CREDENTIAL_STATUSES, TASK_STAGES } from '../../../database/schema';
import { JobValidation, JobView, ValidationIssue } from '../../jobs/dto/jobs.response';

const TONES = ['g', 'y', 'r', 'b', 'n'] as const;

// ------------------------------------------------------------------ shared pieces
export class CredentialCheckView {
  @ApiProperty({ enum: JOB_TEAM_CREDENTIAL_STATUSES }) status!: string;
  @ApiProperty({ example: 'Verified' }) label!: string;
  @ApiProperty({ enum: TONES }) tone!: string;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) expiresOn!: string | null;
  @ApiProperty({ enum: CREDENTIAL_TYPES, nullable: true }) credentialType!: string | null;
}

export class BookingConflict {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ example: 'SL-1052' }) jobNumber!: string;
  @ApiProperty({ format: 'date-time' }) startsAt!: string;
  @ApiProperty({ format: 'date-time' }) endsAt!: string;
}

export class AvailabilityView {
  @ApiProperty({ enum: JOB_TEAM_AVAILABILITY_STATUSES }) status!: string;
  @ApiProperty({ type: [BookingConflict] }) conflicts!: BookingConflict[];
  @ApiProperty({ type: String, nullable: true, example: 'On leave' }) note!: string | null;
}

// ------------------------------------------------------------------ C07 plan
export class TemplateVersionRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'PVB v4' }) label!: string;
  @ApiProperty() versionNo!: number;
}

export class PlanTeamMemberView {
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: JOB_ROLES }) jobRole!: string;
  @ApiProperty({ example: 'Installer' }) jobRoleLabel!: string;
  @ApiProperty() isPrimary!: boolean;
  @ApiProperty({ type: CredentialCheckView }) credentialCheck!: CredentialCheckView;
  @ApiProperty({ type: AvailabilityView }) availability!: AvailabilityView;
  @ApiProperty({ type: String, nullable: true, example: 'Stage photos +1' }) assignmentSummary!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ description: 'True once the person was notified (assigned jobs).' }) notified!: boolean;
}

export class PlanGroupView {
  @ApiProperty({ example: 'stage_photos' }) code!: string;
  @ApiProperty({ example: 'Start, mid and end selfies' }) label!: string;
  @ApiProperty({ example: 'Stage photos' }) shortLabel!: string;
  @ApiProperty({ enum: ['field', 'declaration'] }) kind!: string;
  @ApiProperty({ enum: JOB_ROLES, isArray: true }) eligibleRoles!: string[];
  @ApiProperty({ type: [String] }) taskCodes!: string[];
  @ApiProperty({ description: 'A task is created for each installer (BRD p6 "Each required installer").' }) perInstaller!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assigneeMemberId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty() applicable!: boolean;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '15:00', description: 'Template default due time (site time).' }) defaultDueTime!: string | null;
}

export class PlanArrival {
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) scheduledStartAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) scheduledEndAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '08:00', description: 'Company business hours start (default arrival).' }) defaultStart!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '16:00' }) defaultEnd!: string | null;
}

export class PreviewTask {
  @ApiProperty({ example: 'PV-04' }) code!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty() requiredQuantity!: number;
  @ApiProperty({ enum: ['required', 'not_required'] }) applicability!: string;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) groupCode!: string | null;
}

export class DispatchPreview {
  @ApiProperty() crewCount!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'PV-04 required quantity; null when not required.' }) panelScans!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Battery serial scans; null for PV jobs ("Not required").' }) batteryScans!: number | null;
  @ApiProperty() signatureRoles!: number;
  @ApiProperty({ type: [PreviewTask] }) tasks!: PreviewTask[];
}

export class DispatchCheckIssue {
  @ApiProperty() code!: string;
  @ApiProperty({ type: String, nullable: true }) field!: string | null;
  @ApiProperty() step!: string;
  @ApiProperty() message!: string;
}

export class DispatchCheck {
  @ApiProperty({ enum: ['site', 'equipment', 'team', 'details', 'duplicates', 'subscription', 'template', 'before_approval'] }) key!: string;
  @ApiProperty({ enum: ['ready', 'required', 'review', 'later'] }) state!: string;
  @ApiProperty({ example: 'Site confirmed' }) title!: string;
  @ApiProperty({ example: 'Pin and address' }) detail!: string;
  @ApiProperty({ type: String, nullable: true, example: 'site', description: 'Wizard step to fix it.' }) targetStep!: string | null;
  @ApiProperty({ type: [DispatchCheckIssue] }) issues!: DispatchCheckIssue[];
}

export class EstimateSummaryView {
  @ApiProperty({ example: 'current' }) status!: string;
  @ApiProperty({ type: Number, nullable: true }) totalStcs!: number | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}

export class AssignmentPlanResponse {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ description: 'Job rowVersion to send as expectedVersion.' }) version!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ description: 'True while the plan can be saved (draft and jobs.assign).' }) editable!: boolean;
  @ApiProperty({ description: 'Assigned jobs change through POST /reassignments.' }) reassignment!: boolean;
  @ApiProperty({ type: TemplateVersionRef, nullable: true }) templateVersion!: TemplateVersionRef | null;
  @ApiProperty({ type: String, nullable: true, description: 'Why no checklist is available.' }) templateMessage!: string | null;
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: [PlanTeamMemberView] }) team!: PlanTeamMemberView[];
  @ApiProperty({ type: [PlanGroupView] }) groups!: PlanGroupView[];
  @ApiProperty({ type: PlanArrival }) arrival!: PlanArrival;
  @ApiProperty({ type: DispatchPreview }) preview!: DispatchPreview;
  @ApiProperty({ type: [ValidationIssue], description: 'Team, group and arrival issues (step "team").' }) issues!: ValidationIssue[];
  @ApiProperty({ type: JobValidation, description: 'Job validation merged with the team issues; canAssign covers both.' }) validation!: JobValidation;
  @ApiProperty({ type: [DispatchCheck] }) checks!: DispatchCheck[];
  @ApiProperty({ type: EstimateSummaryView }) estimate!: EstimateSummaryView;
}

export class AssignmentPlanSaveResult {
  @ApiProperty({ type: AssignmentPlanResponse }) plan!: AssignmentPlanResponse;
  @ApiProperty({ type: JobValidation }) validation!: JobValidation;
}

// ------------------------------------------------------------------ candidates
export class TeamCandidate {
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ example: 'LC' }) initials!: string;
  @ApiProperty({ enum: JOB_ROLES, isArray: true }) jobRoles!: string[];
  @ApiProperty({ enum: JOB_ROLES, description: 'Default job role (the requested role when eligible, else the first).' }) defaultJobRole!: string;
  @ApiProperty({ type: CredentialCheckView, description: 'Credential check for the default job role on this job.' }) credentialCheck!: CredentialCheckView;
  @ApiProperty({ type: AvailabilityView }) availability!: AvailabilityView;
  @ApiProperty({ example: 'Booked 10:00–12:00 on SL-1052' }) availabilityText!: string;
  @ApiProperty() onJob!: boolean;
}

export class TeamCandidateList {
  @ApiProperty({ type: [TeamCandidate] }) items!: TeamCandidate[];
}

// ------------------------------------------------------------------ dispatch and reassignment
export class AssignmentResult {
  @ApiProperty({ type: JobView }) job!: JobView;
  @ApiProperty() tasksCreated!: number;
  @ApiProperty({ description: 'People notified.' }) notified!: number;
}

export class ReassignmentResult {
  @ApiProperty({ type: JobView }) job!: JobView;
  @ApiProperty() tasksMoved!: number;
  @ApiProperty({ format: 'uuid' }) reassignmentId!: string;
}

// ------------------------------------------------------------------ C10 team
export class JobTeamAssignment {
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: JOB_ROLES }) jobRole!: string;
  @ApiProperty() jobRoleLabel!: string;
  @ApiProperty() isPrimary!: boolean;
  @ApiProperty({ enum: ['verified', 'active', 'expiring', 'unverified', 'expired', 'removed'] }) credentialStatus!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) credentialExpiresOn!: string | null;
  @ApiProperty({ type: String, nullable: true }) assignmentSummary!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ enum: ['planned', 'active', 'removed'] }) status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) notifiedAt!: string | null;
}

export class InstallerRecord {
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() isPrimary!: boolean;
  @ApiProperty({ type: String, nullable: true, example: 'Demo • 0192' }) accreditation!: string | null;
  @ApiProperty({ enum: CREDENTIAL_SCOPES, nullable: true }) scope!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'PV and storage' }) scopeLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) validUntil!: string | null;
}

export class AssignmentHistoryItem {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['crew_notified', 'task_reassigned', 'plan_updated', 'member_removed'] }) type!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, nullable: true }) detail!: string | null;
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty({ type: String, nullable: true }) actorName!: string | null;
  @ApiProperty({ enum: ['sent', 'reassigned', 'saved', 'removed'] }) state!: string;
}

export class JobTeamResponse {
  @ApiProperty({ type: [JobTeamAssignment] }) assignments!: JobTeamAssignment[];
  @ApiProperty({ type: [InstallerRecord], description: 'Empty without team.read.' }) installerRecords!: InstallerRecord[];
  @ApiProperty({ description: 'False when the viewer lacks team.read (installer records hidden).' }) credentialsVisible!: boolean;
  @ApiProperty({ type: [AssignmentHistoryItem] }) history!: AssignmentHistoryItem[];
  @ApiProperty({ type: [String], description: 'Blocking credential alerts ("Leo Chen’s accreditation expired on …").' }) alerts!: string[];
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
}

// ------------------------------------------------------------------ C12 requirements
export const REQUIREMENT_STATES = ['complete', 'attention', 'in_progress', 'on_hold', 'not_required', 'not_started'] as const;

export class RequirementGroup {
  @ApiProperty({ example: 'battery_serials' }) key!: string;
  @ApiProperty({ example: 'Battery serials' }) label!: string;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty({ type: [String], format: 'uuid' }) taskIds!: string[];
  @ApiProperty({ format: 'uuid', description: 'Task to focus or open for this group.' }) primaryTaskId!: string;
  @ApiProperty({ enum: REQUIREMENT_STATES }) state!: string;
  @ApiProperty() received!: number;
  @ApiProperty() required!: number;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
}

export class RequirementSlot {
  @ApiProperty() slotNo!: number;
  @ApiProperty({ example: 'Module 06' }) label!: string;
  @ApiProperty({ type: String, nullable: true, example: '250384761029', description: 'Serial or caption received for the slot.' }) record!: string | null;
  @ApiProperty({ enum: ['complete', 'received', 'missing', 'flagged', 'duplicate', 'resubmitted', 'not_required'] }) state!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
}

export class LatestRecord {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty({ type: Number, nullable: true }) slotNo!: number | null;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) serial!: string | null;
  @ApiProperty({ type: String, nullable: true }) capturedByName!: string | null;
  @ApiProperty({ format: 'date-time' }) capturedAt!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'Metres from the site pin (logged location read).' }) distanceM!: number | null;
}

export class TaskDetail {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ example: 'Battery serials' }) groupLabel!: string;
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty() evidenceType!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ enum: REQUIREMENT_STATES }) state!: string;
  @ApiProperty() received!: number;
  @ApiProperty() required!: number;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) assigneeName!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ example: 'Modules', description: 'Slot table heading (serial unit plural or "Photos").' }) slotNoun!: string;
  @ApiProperty({ type: [RequirementSlot] }) slots!: RequirementSlot[];
  @ApiProperty({ type: LatestRecord, nullable: true }) latest!: LatestRecord | null;
  @ApiProperty({ description: 'Time-sensitive task whose stage has passed without evidence (T07).' }) historicMissing!: boolean;
  @ApiProperty({ type: [String], format: 'uuid', description: 'Other tasks of the same checklist group.' }) siblingTaskIds!: string[];
}

export class RequirementsResponse {
  @ApiProperty({ example: 'PV checklist' }) title!: string;
  @ApiProperty() jobType!: string;
  @ApiProperty() completedGroups!: number;
  @ApiProperty() totalGroups!: number;
  @ApiProperty({ type: [RequirementGroup] }) groups!: RequirementGroup[];
  @ApiProperty({ type: TaskDetail, nullable: true }) focus!: TaskDetail | null;
  @ApiProperty({ description: 'False for drafts (checklist not generated yet).' }) generated!: boolean;
  @ApiProperty({ type: TemplateVersionRef, nullable: true }) templateVersion!: TemplateVersionRef | null;
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
}

// ------------------------------------------------------------------ field preview
export class FieldPreviewTask {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: REQUIREMENT_STATES }) state!: string;
  @ApiProperty() received!: number;
  @ApiProperty() required!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
}

export class FieldPreviewStage {
  @ApiProperty({ enum: TASK_STAGES }) stage!: string;
  @ApiProperty({ example: 'Arrival' }) label!: string;
  @ApiProperty({ type: [FieldPreviewTask] }) tasks!: FieldPreviewTask[];
}

export class FieldPreviewPerson {
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: JOB_ROLES }) jobRole!: string;
}

export class FieldPreviewResponse {
  @ApiProperty({ type: [FieldPreviewPerson] }) people!: FieldPreviewPerson[];
  @ApiProperty({ type: FieldPreviewPerson, nullable: true }) viewAs!: FieldPreviewPerson | null;
  @ApiProperty({ type: [FieldPreviewStage] }) stages!: FieldPreviewStage[];
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
}
