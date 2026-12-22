import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { ISSUE_KINDS, ISSUE_REASON_CODES, ISSUE_RESOLUTIONS, ISSUE_STATUSES, JOB_STATUSES, LOCATION_STATUSES, REVIEW_QUEUE_ITEM_TYPES } from '../../../database/schema';

const DISPLAY_STATUSES = ['draft', 'waiting_for_assignee', 'resubmitted', 'compliance_hold', 'closed', 'cancelled'] as const;
const TONES = ['g', 'y', 'r', 'b', 'n'] as const;

export class IssuePersonRef {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
}

export class AssigneeRef extends IssuePersonRef {
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Installer' }) roleLabel!: string | null;
}

// ================================================================== readiness (C18, C45, C19)

export class SerialCount {
  @ApiProperty() accepted!: number;
  @ApiProperty() received!: number;
  @ApiProperty() required!: number;
}

export class SerialCounts {
  @ApiProperty({ type: SerialCount }) pv!: SerialCount;
  @ApiProperty({ type: SerialCount }) inverter!: SerialCount;
  @ApiProperty({ type: SerialCount }) battery!: SerialCount;
}

export class SignatureCount {
  @ApiProperty() signed!: number;
  @ApiProperty() required!: number;
}

export class ReadinessOpenItemResponse {
  @ApiProperty({ example: 'serials_incomplete' }) code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() count!: number;
}

export class JobReadinessResponse {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ example: 'SL-1048' }) jobNumber!: string;
  @ApiProperty({ enum: JOB_STATUSES }) jobStatus!: string;
  @ApiProperty({ description: 'rowVersion of the job (expectedVersion for POST /reviews).' }) rowVersion!: number;
  @ApiProperty({ description: 'Current material revision ("v2").' }) revision!: number;
  @ApiProperty({ type: Number, nullable: true }) approvedRevision!: number | null;
  @ApiProperty({ type: String, nullable: true }) installerName!: string | null;
  @ApiProperty({ enum: ['passed', 'pending', 'failed'] }) productVerification!: string;
  @ApiProperty({ enum: ['passed', 'awaiting_decision', 'open_issues'] }) installationVerification!: string;
  @ApiProperty({ type: SerialCounts }) serialCounts!: SerialCounts;
  @ApiProperty() pendingEvidenceTasks!: number;
  @ApiProperty() gpsExceptions!: number;
  @ApiProperty({ type: SignatureCount }) signatures!: SignatureCount;
  @ApiProperty({ enum: ['reviewed', 'pending', 'missing', 'not_required'] }) certificates!: string;
  @ApiProperty() holds!: number;
  @ApiProperty() otherIssues!: number;
  @ApiProperty({ enum: ['current', 'invalidated', 'unavailable'] }) estimateStatus!: string;
  @ApiProperty({ description: 'The current estimate was calculated with an example (illustrative) rule version; approval stays blocked (open item "estimate").' })
  estimateExampleOnly!: boolean;
  @ApiProperty({ type: [ReadinessOpenItemResponse] }) openItems!: ReadinessOpenItemResponse[];
  @ApiProperty() openItemCount!: number;
  @ApiProperty({ enum: ['ready', 'blocked'] }) overall!: 'ready' | 'blocked';
}

export class ApproveJobResponse {
  @ApiProperty({ enum: ['approved'] }) status!: 'approved';
  @ApiProperty({ example: 2 }) approvedRevision!: number;
  @ApiProperty() jobNumber!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) resolvedIssueId!: string | null;
}

// ================================================================== issues

export class IssueSummary {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ example: 'AUD-79' }) issueNumber!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ enum: ISSUE_KINDS }) kind!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) taskId!: string | null;
  @ApiProperty({ type: String, nullable: true }) taskLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) stageLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Slot or task label ("Module 06").' }) targetLabel!: string | null;
  @ApiProperty({ enum: ISSUE_REASON_CODES }) reasonCode!: string;
  @ApiProperty() reasonLabel!: string;
  @ApiProperty({ type: AssigneeRef, nullable: true }) assignee!: AssigneeRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '17 Dec • 14:30' }) dueLocal!: string | null;
  @ApiProperty() overdue!: boolean;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty({ enum: DISPLAY_STATUSES }) displayStatus!: string;
  @ApiProperty({ format: 'date-time' }) raisedAt!: string;
  @ApiProperty({ example: '17 Dec • 11:14' }) raisedLocal!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) resubmittedAt!: string | null;
}

export class JobIssueList {
  @ApiProperty({ type: [IssueSummary] }) items!: IssueSummary[];
  @ApiProperty({ description: 'Company time zone used for the local labels.' }) timezone!: string;
}

export class IssueTabCounts {
  @ApiProperty() open!: number;
  @ApiProperty() resubmitted!: number;
  @ApiProperty() compliance_hold!: number;
  @ApiProperty() overdue!: number;
  @ApiProperty() closed!: number;
}

/** UI-CA-09 "All reasons" filter option: a reason code used by an issue in scope. */
export class IssueReasonOption {
  @ApiProperty({ enum: ISSUE_REASON_CODES }) code!: string;
  @ApiProperty() label!: string;
}

/** UI-CA-09 "Assignee" filter option: a membership that owns an issue in scope. */
export class IssueAssigneeOption {
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty() name!: string;
}

export class IssuesPage extends PagedResponse<IssueSummary> {
  @ApiProperty({ type: [IssueSummary] }) items!: IssueSummary[];
  @ApiProperty({ type: IssueTabCounts }) counts!: IssueTabCounts;
  @ApiProperty({ type: [IssueReasonOption], description: 'Reasons used by issues in scope (filter options).' }) reasons!: IssueReasonOption[];
  @ApiProperty({ type: [IssueAssigneeOption], description: 'Assignees of issues in scope (filter options).' }) assignees!: IssueAssigneeOption[];
  @ApiProperty() timezone!: string;
}

export class IssueCreated {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ example: 'AUD-79' }) issueNumber!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty({ enum: DISPLAY_STATUSES }) displayStatus!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ enum: JOB_STATUSES }) jobStatus!: string;
}

export class IssueSlot {
  @ApiProperty({ format: 'uuid' }) slotId!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['not_required', 'missing', 'received', 'restricted', 'flagged', 'duplicate', 'accepted'] }) state!: string;
  @ApiProperty({ description: 'Named by this issue.' }) requested!: boolean;
}

export class IssueTask {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() stage!: string;
  @ApiProperty() stageLabel!: string;
  @ApiProperty() evidenceType!: string;
  @ApiProperty() status!: string;
  @ApiProperty() acceptedQuantity!: number;
  @ApiProperty() requiredQuantity!: number;
  @ApiProperty() timeSensitive!: boolean;
  @ApiProperty() correctionPolicy!: string;
}

export class AttemptHistoryItem {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() attemptNo!: number;
  @ApiProperty({ enum: ['original', 'resubmission'] }) kind!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ example: 'incomplete' }) outcomeLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) at!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '11:14' }) atLocal!: string | null;
  @ApiProperty({ example: 'Returned by Nina Patel' }) actorLabel!: string;
  @ApiProperty({ example: '5 / 6' }) resultCount!: string;
  @ApiProperty({ enum: TONES }) tone!: string;
}

export class ResubmissionItem {
  @ApiProperty({ format: 'uuid' }) slotId!: string;
  @ApiProperty() slotLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'IMG-1048-06' }) assetReference!: string | null;
  @ApiProperty({ type: String, nullable: true }) assetStatus!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) serialId!: string | null;
  @ApiProperty({ type: String, nullable: true }) serialValue!: string | null;
  @ApiProperty({ type: String, nullable: true }) serialStatus!: string | null;
  @ApiProperty({ type: Number, nullable: true }) serialRowVersion!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Label photo of the serial (C45).' }) labelAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time', description: 'Original device capture time.' }) capturedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) capturedAtLocal!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Server distance to the site pin, metres (unrounded).' }) distanceM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) accuracyM!: number | null;
  @ApiProperty({ description: 'Carried forward from an earlier attempt.' }) carriedForward!: boolean;
  @ApiProperty({ enum: ['clear', 'duplicate_in_job', 'duplicate_in_company', 'possible_duplicate_external'] }) duplicateCheck!: string;
  @ApiProperty({ type: String, nullable: true }) duplicateJobNumber!: string | null;
}

export class IssueResubmission {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() attemptNo!: number;
  @ApiProperty() attemptStatus!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) submittedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) submittedAtLocal!: string | null;
  @ApiProperty({ type: IssuePersonRef }) submittedBy!: IssuePersonRef;
  @ApiProperty({ type: String, nullable: true, description: 'Assignee note (M16).' }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) reasonText!: string | null;
  @ApiProperty({ type: String, nullable: true }) changeKind!: string | null;
  @ApiProperty() receivedCount!: number;
  @ApiProperty() requiredCount!: number;
  @ApiProperty({ type: [ResubmissionItem] }) items!: ResubmissionItem[];
  @ApiProperty({ description: 'The current user captured or resubmitted this work (independent review).' }) ownWork!: boolean;
}

export class FailedDelivery {
  @ApiProperty({ enum: ['email', 'sms', 'push'] }) channel!: string;
  @ApiProperty({ format: 'date-time' }) failedAt!: string;
  @ApiProperty() failedAtLocal!: string;
}

export class IssueRelated {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() issueNumber!: string;
  @ApiProperty({ enum: DISPLAY_STATUSES }) displayStatus!: string;
}

export class IssueDetail {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() issueNumber!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ enum: JOB_STATUSES }) jobStatus!: string;
  @ApiProperty({ enum: ISSUE_KINDS }) kind!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty({ enum: DISPLAY_STATUSES }) displayStatus!: string;
  @ApiProperty() statusLabel!: string;
  @ApiProperty({ enum: ISSUE_REASON_CODES }) reasonCode!: string;
  @ApiProperty() reasonLabel!: string;
  @ApiProperty({ type: String, nullable: true }) reasonText!: string | null;
  @ApiProperty({ type: String, nullable: true }) instructions!: string | null;
  @ApiProperty() correctionPath!: string;
  @ApiProperty() round!: number;
  @ApiProperty({ type: IssueTask, nullable: true }) task!: IssueTask | null;
  @ApiProperty({ type: [IssueSlot] }) slots!: IssueSlot[];
  @ApiProperty({ type: [String], format: 'uuid' }) slotIds!: string[];
  @ApiProperty() targetLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) attemptId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) attemptNo!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) serialId!: string | null;
  @ApiProperty({ type: AssigneeRef, nullable: true }) assignee!: AssigneeRef | null;
  @ApiProperty({ type: IssuePersonRef, nullable: true }) raisedBy!: IssuePersonRef | null;
  @ApiProperty({ format: 'date-time' }) raisedAt!: string;
  @ApiProperty() raisedAtLocal!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) dueAtLocal!: string | null;
  @ApiProperty() overdue!: boolean;
  @ApiProperty({ type: [String], enum: ['in_app', 'email', 'sms'] }) notifyChannels!: string[];
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) sentAt!: string | null;
  @ApiProperty({ description: 'Accepted records of the task that stay untouched.' }) preservedCount!: number;
  @ApiProperty({ type: [FailedDelivery] }) failedDeliveries!: FailedDelivery[];
  @ApiProperty({ type: IssueResubmission, nullable: true }) resubmission!: IssueResubmission | null;
  @ApiProperty({ type: [AttemptHistoryItem] }) attempts!: AttemptHistoryItem[];
  @ApiProperty({ type: String, nullable: true, enum: ISSUE_RESOLUTIONS }) resolution!: string | null;
  @ApiProperty({ type: String, nullable: true }) resolutionNote!: string | null;
  @ApiProperty({ type: IssuePersonRef, nullable: true }) resolvedBy!: IssuePersonRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) resolvedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) resolvedAtLocal!: string | null;
  @ApiProperty({ type: IssueRelated, nullable: true, description: 'Correction this hold was escalated from.' }) escalatedFrom!: IssueRelated | null;
  @ApiProperty({ type: IssueRelated, nullable: true, description: 'Hold this correction was escalated into.' }) escalatedTo!: IssueRelated | null;
  @ApiProperty({ type: [String], description: 'Decisions the current user may take now.' }) allowedActions!: string[];
  @ApiProperty() timezone!: string;
}

export class IssueDecisionResult {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty({ enum: DISPLAY_STATUSES }) displayStatus!: string;
  @ApiProperty() round!: number;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ enum: JOB_STATUSES }) jobStatus!: string;
}

export class NotificationRetryResult {
  @ApiProperty({ description: 'Failed deliveries queued again.' }) retried!: number;
  @ApiProperty({ type: [String] }) channels!: string[];
}

export class IssueFieldPreviewResponse {
  @ApiProperty({ example: 'Correction request' }) title!: string;
  @ApiProperty({ example: 'Action required' }) statusLabel!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ example: 'Module 06' }) targetLabel!: string;
  @ApiProperty({ example: 'Requested by Nina Patel at 11:14 AEDT' }) requestedLine!: string;
  @ApiProperty({ type: String, nullable: true }) instructions!: string | null;
  @ApiProperty({ type: String, nullable: true }) assigneeName!: string | null;
  @ApiProperty({ example: 'Due today' }) dueLabel!: string;
  @ApiProperty({ type: String, nullable: true, example: '14:30 AEDT' }) dueTime!: string | null;
  @ApiProperty({ example: 'Accepted serials' }) countLabel!: string;
  @ApiProperty() acceptedCount!: number;
  @ApiProperty() requiredCount!: number;
  @ApiProperty({ type: String, nullable: true, example: '01' }) attemptLabel!: string | null;
}

export class ReasonOption {
  @ApiProperty({ enum: ISSUE_REASON_CODES }) code!: string;
  @ApiProperty() label!: string;
}

export class FormSlot {
  @ApiProperty({ format: 'uuid' }) slotId!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty() label!: string;
  @ApiProperty() state!: string;
}

export class FormTask {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() label!: string;
  @ApiProperty() stageLabel!: string;
  @ApiProperty() evidenceType!: string;
  @ApiProperty() status!: string;
  @ApiProperty() acceptedQuantity!: number;
  @ApiProperty() requiredQuantity!: number;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) latestAttemptId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) latestAttemptNo!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Current assignee (default "Assign to").' }) assigneeUserId!: string | null;
  @ApiProperty({ description: 'Stage passed: retakes are blocked; missing originals escalate to compliance.' }) stagePassed!: boolean;
  @ApiProperty() timeSensitive!: boolean;
  @ApiProperty({ type: [FormSlot] }) slots!: FormSlot[];
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Most relevant evidence item of the task (C15 photo).' }) contextAssetId!: string | null;
}

export class FormAssignee {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) roleLabel!: string | null;
  @ApiProperty() hasEmail!: boolean;
  @ApiProperty({ description: 'SMS can be offered.' }) hasVerifiedMobile!: boolean;
}

export class FormActivity {
  @ApiProperty() label!: string;
  @ApiProperty({ type: String, nullable: true }) atLocal!: string | null;
  @ApiProperty({ type: String, nullable: true }) actorName!: string | null;
  @ApiProperty({ enum: TONES }) tone!: string;
  @ApiProperty() pill!: string;
  @ApiProperty({ enum: ['attempt', 'issue', 'draft'] }) kind!: string;
}

export class FormDefaults {
  @ApiProperty({ format: 'date-time' }) dueAt!: string;
  @ApiProperty({ type: [String] }) notifyChannels!: string[];
}

export class IssueFormOptions {
  @ApiProperty({ type: [FormTask] }) tasks!: FormTask[];
  @ApiProperty({ type: [FormAssignee] }) assignees!: FormAssignee[];
  @ApiProperty({ type: [ReasonOption] }) reasons!: ReasonOption[];
  @ApiProperty({ type: [ReasonOption] }) holdReasons!: ReasonOption[];
  @ApiProperty({ type: FormDefaults }) defaults!: FormDefaults;
  @ApiProperty({ type: [FormActivity] }) activity!: FormActivity[];
  @ApiProperty({ type: IssueRelated, nullable: true, description: 'Unsent draft for the selected task.' }) draft!: (IssueRelated & { rowVersion: number }) | null;
  @ApiProperty({ type: [IssueRelated], description: 'Active issues on the selected task.' }) openIssues!: IssueRelated[];
  @ApiProperty({ description: 'Approved or exported: the form is read-only.' }) locked!: boolean;
  @ApiProperty({ type: String, nullable: true }) lockedReason!: string | null;
  @ApiProperty() timezone!: string;
  @ApiProperty({ example: 'AEDT' }) timezoneAbbreviation!: string;
}

// ================================================================== serial verification (C45)

export class SerialVerificationResponse {
  @ApiProperty({ format: 'uuid' }) serialId!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true, example: 'BC-5' }) model!: string | null;
  @ApiProperty({ example: 'Module 06' }) slotLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) labelAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) frameAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Short-lived inline preview of the label photo (or scan frame); null while the preview is prepared.' }) labelPreviewUrl!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) labelPreviewExpiresAt!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Value decoded from the barcode (null for a manual correction).' }) decodedValue!: string | null;
  @ApiProperty({ description: 'Value held in the serial register.' }) registerValue!: string;
  @ApiProperty({ description: 'Decoded value differs from the register.' }) mismatch!: boolean;
  @ApiProperty({ format: 'date-time' }) originalCaptureAt!: string;
  @ApiProperty() originalCaptureLocal!: string;
  @ApiProperty({ format: 'date-time' }) receivedAt!: string;
  @ApiProperty() receivedLocal!: string;
  @ApiProperty({ enum: ['clear', 'duplicate_in_job', 'duplicate_in_company', 'possible_duplicate_external'] }) duplicateCheck!: string;
  @ApiProperty({ type: String, nullable: true }) duplicateJobNumber!: string | null;
  @ApiProperty({ example: 'barcode' }) captureMethod!: string;
  @ApiProperty({ example: 'Barcode scan' }) captureMethodLabel!: string;
  @ApiProperty({ type: String, nullable: true }) correctionReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) correctionNote!: string | null;
  @ApiProperty({ type: IssuePersonRef }) capturedBy!: IssuePersonRef;
  @ApiProperty({ description: 'The current user captured or resubmitted this work.' }) ownWork!: boolean;
}

// ================================================================== review queue (C18)

export class ReviewQueueItem {
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ enum: REVIEW_QUEUE_ITEM_TYPES }) itemType!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ example: 'Module 06 received' }) subject!: string;
  @ApiProperty() blocking!: boolean;
  @ApiProperty({ format: 'date-time' }) waitingSince!: string;
  @ApiProperty() waitingLocal!: string;
  @ApiProperty() sourceType!: string;
  @ApiProperty({ format: 'uuid' }) sourceId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) issueId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) documentId!: string | null;
  @ApiProperty({ description: 'Web route of the item’s target (C14, C16, C17, C19, C40, C44).' }) target!: string;
  @ApiProperty({ type: AssigneeRef, nullable: true }) reviewer!: AssigneeRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Location flags: accuracy in metres.' }) accuracyM!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Location flags: distance to the site pin in metres.' }) distanceM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) radiusM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) accuracyLimitM!: number | null;
  @ApiProperty({ enum: LOCATION_STATUSES, nullable: true, description: 'Location flags: the server’s result for the capture. Null for other item types.' }) locationStatus!: string | null;
  @ApiProperty({ type: Boolean, nullable: true, description: 'Location flags: whether the capture has coordinates ("missing" also covers a job without a site pin).' }) hasPosition!: boolean | null;
}

export class QueueReviewerOption {
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty() name!: string;
}

export class ReviewQueuePage extends PagedResponse<ReviewQueueItem> {
  @ApiProperty({ type: [ReviewQueueItem] }) items!: ReviewQueueItem[];
  @ApiProperty({ type: [QueueReviewerOption] }) reviewers!: QueueReviewerOption[];
  @ApiProperty() timezone!: string;
}

// ================================================================== field

export class FieldIssueListItem {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: ['correction', 'compliance_hold'] }) type!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() targetLabel!: string;
  @ApiProperty() reasonLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty() overdue!: boolean;
}

export class FieldIssueList {
  @ApiProperty({ type: [FieldIssueListItem] }) items!: FieldIssueListItem[];
}

export class NameRef {
  @ApiProperty() name!: string;
}

export class FieldIssueReviewer {
  @ApiProperty({ example: 'Nina Patel' }) name!: string;
  @ApiProperty() firstName!: string;
}

export class FieldTaskCounts {
  @ApiProperty() label!: string;
  @ApiProperty() received!: number;
  @ApiProperty() required!: number;
}

export class FieldLatestResubmission {
  @ApiProperty({ example: '02' }) attemptLabel!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) serverReceivedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ['pending', 'accepted', 'returned'] }) decision!: string | null;
  @ApiProperty({ type: FieldTaskCounts }) task!: FieldTaskCounts;
}

export class FieldIssueDetail {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: ['correction', 'compliance_hold'] }) type!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) taskId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) slotId!: string | null;
  @ApiProperty({ type: [String], format: 'uuid' }) slotIds!: string[];
  @ApiProperty() targetLabel!: string;
  @ApiProperty({ enum: ISSUE_REASON_CODES }) reasonCode!: string;
  @ApiProperty() reasonLabel!: string;
  @ApiProperty({ type: String, nullable: true }) instructions!: string | null;
  @ApiProperty({ type: NameRef, nullable: true }) requestedBy!: NameRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) requestedAt!: string | null;
  @ApiProperty({ type: NameRef, nullable: true }) assignee!: NameRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ example: 'Accepted serials' }) countLabel!: string;
  @ApiProperty() acceptedCount!: number;
  @ApiProperty() requiredCount!: number;
  @ApiProperty({ type: Number, nullable: true }) returnedAttemptNo!: number | null;
  @ApiProperty() correctionPolicy!: string;
  @ApiProperty({ type: FieldIssueReviewer, nullable: true }) reviewer!: FieldIssueReviewer | null;
  @ApiProperty({ type: String, nullable: true, enum: ISSUE_RESOLUTIONS }) resolution!: string | null;
  @ApiProperty({ type: String, nullable: true }) resolutionNote!: string | null;
  @ApiProperty({ type: NameRef, nullable: true, description: 'Who closed the request (M15).' }) resolvedBy!: NameRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) resolvedAt!: string | null;
  @ApiProperty({ description: 'Approval of the job is blocked by this issue.' }) submissionBlocked!: boolean;
  @ApiProperty() stageLabel!: string;
  @ApiProperty() taskLabel!: string;
  @ApiProperty({ format: 'date-time' }) raisedAt!: string;
  @ApiProperty({ type: String, nullable: true }) raisedByName!: string | null;
  @ApiProperty({ description: 'The current user owns the issue and may resubmit or escalate.' }) canAct!: boolean;
  @ApiProperty({ type: FieldLatestResubmission, nullable: true }) latestResubmission!: FieldLatestResubmission | null;
}

export class HoldCreated {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ example: 'HOLD-03' }) reference!: string;
  @ApiProperty({ enum: ['under_assessment'] }) status!: string;
  @ApiProperty() blocksApproval!: boolean;
  @ApiProperty({ enum: ['held'] }) taskStatus!: string;
}

export class EscalationCreated {
  @ApiProperty({ format: 'uuid' }) holdIssueId!: string;
  @ApiProperty() holdReference!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) status!: string;
}

export class ResubmissionResult {
  @ApiProperty() attemptNo!: number;
  @ApiProperty({ example: '02' }) attemptLabel!: string;
  @ApiProperty({ enum: ISSUE_STATUSES }) issueStatus!: string;
  @ApiProperty({ example: 'pending_review' }) taskStatus!: string;
  @ApiProperty({ type: NameRef, nullable: true }) reviewer!: NameRef | null;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty({ type: FieldTaskCounts }) task!: FieldTaskCounts;
  @ApiProperty() targetLabel!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) changeKind!: string | null;
}
