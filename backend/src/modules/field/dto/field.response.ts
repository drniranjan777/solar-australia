/* Swagger response shapes of the field app API (docs/contracts/field-api.md). Nullable fields are required and nullable. */
import { ApiProperty } from '@nestjs/swagger';
import { CREDENTIAL_TYPES } from '../../../database/schema';

const TONES = ['g', 'y', 'r', 'b', 'n', 'v'];

export class FieldStatusChip {
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: TONES }) tone!: string;
  @ApiProperty({ description: 'lucide icon key' }) icon!: string;
}

export class FieldProgress {
  @ApiProperty({ description: 'Required capture requirements the server holds in full.' }) complete!: number;
  @ApiProperty({ description: 'Required capture requirements (never 0/0 shown as complete).' }) applicable!: number;
  @ApiProperty({ description: 'floor(complete × 100 / applicable).' }) percent!: number;
}

export class FieldNextAction {
  @ApiProperty({ enum: ['check_in', 'resubmit', 'capture', 'handoff', 'none'] }) type!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) taskId!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) issueId!: string | null;
}

export class FieldVisit {
  @ApiProperty({ format: 'uuid' }) visitId!: string;
  @ApiProperty() visitNo!: number;
  @ApiProperty({ enum: ['installation', 'inspection', 'site_check', 'return_visit'] }) visitType!: string;
  @ApiProperty({ description: 'Visit label, e.g. "Installation".' }) label!: string;
  @ApiProperty({ format: 'date-time' }) startsAt!: string;
  @ApiProperty({ format: 'date-time' }) endsAt!: string;
  @ApiProperty({ description: '"08:00 AEDT" in the company time zone.' }) startLocal!: string;
  @ApiProperty({ enum: ['scheduled', 'in_progress', 'completed', 'cancelled'] }) status!: string;
}

export class FieldAddress {
  @ApiProperty({ type: String, nullable: true, description: '"18 Linden Road, Brighton"' }) line!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '"18 Linden Road, Brighton VIC 3186"' }) full!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '"Linden Road"' }) street!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
  @ApiProperty({ type: String, nullable: true }) postcode!: string | null;
}

export class FieldJobListItem {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: FieldVisit, nullable: true }) visit!: FieldVisit | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: FieldAddress }) address!: FieldAddress;
  @ApiProperty({ enum: ['PV', 'PVB'] }) jobType!: string;
  @ApiProperty({ description: '"PV" or "PV + battery"' }) jobTypeLabel!: string;
  @ApiProperty({ type: String, nullable: true }) customerName!: string | null;
  @ApiProperty() status!: string;
  @ApiProperty({ type: FieldStatusChip }) fieldStatus!: FieldStatusChip;
  @ApiProperty({ type: FieldProgress }) progress!: FieldProgress;
  @ApiProperty({ description: 'Offline package version; compare with the cached package to detect a stale one.' }) packageVersion!: number;
  @ApiProperty({ description: 'Job revision sent back as jobVersion with captures and check-ins.' }) materialVersion!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) submittedAt!: string | null;
}

export class FieldJobList {
  @ApiProperty({ type: [FieldJobListItem] }) items!: FieldJobListItem[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
  @ApiProperty({ enum: ['today', 'upcoming', 'completed'] }) scope!: string;
  @ApiProperty({ format: 'date', description: 'Today in the company time zone.' }) today!: string;
}

export class FieldCredential {
  @ApiProperty({ format: 'uuid' }) credentialId!: string;
  @ApiProperty({ enum: CREDENTIAL_TYPES }) type!: string;
  @ApiProperty() typeLabel!: string;
  @ApiProperty() number!: string;
  @ApiProperty({ type: String, nullable: true, description: '"PV and storage"' }) scopeLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Issuing state of a licence.' }) state!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) validTo!: string | null;
  @ApiProperty({ enum: ['verified', 'expiring', 'expired', 'pending', 'rejected'] }) status!: string;
}

export class FieldAppSettings {
  @ApiProperty() offlineSessionMaxHours!: number;
  @ApiProperty({ description: 'Days after a verified upload before the app may delete its local original.' }) localPurgeDays!: number;
  @ApiProperty() upcomingDays!: number;
  @ApiProperty() completedDays!: number;
  @ApiProperty({ description: 'Most job packages one "Prepare offline jobs" run downloads.' }) prepareOfflineMaxJobs!: number;
  @ApiProperty({ type: String, nullable: true, description: 'Oldest supported app version; null when not enforced.' }) minAppVersion!: string | null;
  @ApiProperty({ description: 'Largest job document the API accepts (M52), in bytes.' }) documentMaxBytes!: number;
  @ApiProperty({ type: [String], description: 'Accepted job document types (M52).' }) documentMimeTypes!: string[];
}

export class FieldLocationNotice {
  @ApiProperty() version!: string;
}

export class FieldMeResponse {
  @ApiProperty({ type: [FieldCredential], description: 'The caller’s current credentials; superseded and revoked ones are left out.' }) credentials!: FieldCredential[];
  @ApiProperty({ description: 'False when none of the caller’s roles needs a credential.' }) credentialsRequired!: boolean;
  @ApiProperty({ enum: ['verified', 'expiring', 'expired', 'pending', 'missing', 'not_applicable'] }) credentialStatus!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) credentialExpiresOn!: string | null;
  @ApiProperty({ type: FieldAppSettings }) settings!: FieldAppSettings;
  @ApiProperty({ type: FieldLocationNotice }) locationNotice!: FieldLocationNotice;
}

export class FieldHomeUser {
  @ApiProperty() firstName!: string;
  @ApiProperty() initials!: string;
}

export class FieldHomeCounts {
  @ApiProperty() jobsToday!: number;
  @ApiProperty({ description: 'Open returned items owned by the caller.' }) openCorrections!: number;
  @ApiProperty() unreadNotifications!: number;
}

export class FieldHomePriority {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: FieldAddress }) address!: FieldAddress;
  @ApiProperty({ type: FieldStatusChip }) status!: FieldStatusChip;
  @ApiProperty({ type: FieldProgress }) progress!: FieldProgress;
  @ApiProperty({ type: FieldNextAction }) nextAction!: FieldNextAction;
  @ApiProperty({ type: FieldVisit, nullable: true }) visit!: FieldVisit | null;
}

export class FieldHomeUpNext {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) street!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) startsAt!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '"17 Dec • 08:00 AEDT"' }) startLocal!: string | null;
  @ApiProperty({ type: String, nullable: true }) visitLabel!: string | null;
}

export class FieldHomeResponse {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() timezone!: string;
  @ApiProperty({ type: FieldHomeUser }) user!: FieldHomeUser;
  @ApiProperty({ type: FieldHomeCounts }) counts!: FieldHomeCounts;
  @ApiProperty({ type: FieldHomePriority, nullable: true }) priority!: FieldHomePriority | null;
  @ApiProperty({ type: [FieldHomeUpNext] }) upNext!: FieldHomeUpNext[];
}

export class FieldSitePin {
  @ApiProperty({ format: 'uuid', description: 'site_pin_history id (send as sitePinVersionId).' }) pinVersionId!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
}

export class FieldSite {
  @ApiProperty({ format: 'uuid' }) siteId!: string;
  @ApiProperty({ type: FieldAddress }) address!: FieldAddress;
  @ApiProperty({ type: FieldSitePin, nullable: true, description: 'Confirmed pin; null when none is confirmed (check-in is then refused).' }) pin!: FieldSitePin | null;
  @ApiProperty({ description: 'IANA time zone of the site (company zone when unset).' }) timezone!: string;
  @ApiProperty({ type: String, nullable: true }) accessNote!: string | null;
}

export class FieldSystem {
  @ApiProperty({ type: Number, nullable: true }) dcKw!: number | null;
  @ApiProperty({ type: Number, nullable: true }) acKw!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryUsableKwh!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryNominalKwh!: number | null;
  @ApiProperty() panelCount!: number;
  @ApiProperty() inverterCount!: number;
  @ApiProperty() batteryModuleCount!: number;
}

export class FieldTeamMember {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() initials!: string;
  @ApiProperty({ type: [String] }) jobRoles!: string[];
  @ApiProperty() roleLabel!: string;
  @ApiProperty() isLead!: boolean;
}

export class FieldJobPermissions {
  @ApiProperty() canCheckIn!: boolean;
  @ApiProperty() canCapture!: boolean;
  @ApiProperty() canRaiseIssue!: boolean;
  @ApiProperty() canSign!: boolean;
  @ApiProperty({ description: 'Field lead with evidence.capture.' }) canSubmit!: boolean;
  @ApiProperty() canSeeContacts!: boolean;
}

export class FieldTemplateRef {
  @ApiProperty({ format: 'uuid' }) templateVersionId!: string;
  @ApiProperty({ description: 'Checklist code, e.g. "PVB".' }) code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() versionNo!: number;
}

export class FieldJobDetail {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ enum: ['PV', 'PVB'] }) jobType!: string;
  @ApiProperty() jobTypeLabel!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: FieldStatusChip }) fieldStatus!: FieldStatusChip;
  @ApiProperty() readOnly!: boolean;
  @ApiProperty() materialVersion!: number;
  @ApiProperty() packageVersion!: number;
  @ApiProperty({ type: FieldTemplateRef, nullable: true }) template!: FieldTemplateRef | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: FieldVisit, nullable: true }) visit!: FieldVisit | null;
  @ApiProperty({ type: FieldSite, nullable: true }) site!: FieldSite | null;
  @ApiProperty({ type: FieldSystem }) system!: FieldSystem;
  @ApiProperty({ type: [FieldTeamMember] }) team!: FieldTeamMember[];
  @ApiProperty({ type: String, nullable: true }) customerName!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Additional details shared with the field team.' }) notes!: string | null;
  @ApiProperty({ type: [String] }) myRoles!: string[];
  @ApiProperty() isLead!: boolean;
  @ApiProperty({ type: FieldProgress }) progress!: FieldProgress;
  @ApiProperty({ type: FieldNextAction }) nextAction!: FieldNextAction;
  @ApiProperty({ type: FieldJobPermissions }) permissions!: FieldJobPermissions;
}

export class FieldLocationPolicy {
  @ApiProperty() required!: boolean;
  @ApiProperty() radiusM!: number;
  @ApiProperty() accuracyLimitM!: number;
  @ApiProperty() maxFixAgeS!: number;
}

export class FieldSlot {
  @ApiProperty({ format: 'uuid' }) slotId!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: ['required', 'not_required'] }) applicability!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) equipmentLineId!: string | null;
  @ApiProperty({ type: Number, nullable: true }) unitNo!: number | null;
  @ApiProperty({ type: Number, nullable: true }) moduleNo!: number | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) subjectMemberId!: string | null;
  @ApiProperty({ enum: ['missing', 'received', 'accepted', 'flagged', 'restricted', 'duplicate', 'not_required'] }) state!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) serialId!: string | null;
  @ApiProperty({ type: String, nullable: true }) serialValue!: string | null;
}

export class FieldOpenIssueRef {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: ['correction', 'hold'] }) kind!: string;
  @ApiProperty() status!: string;
}

export class FieldPackageTask {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() stage!: string;
  @ApiProperty({ type: String, nullable: true }) stageLabel!: string | null;
  @ApiProperty() displayOrder!: number;
  @ApiProperty() evidenceType!: string;
  @ApiProperty() instruction!: string;
  @ApiProperty({ type: String, nullable: true, enum: ['front', 'rear'] }) cameraDefault!: string | null;
  @ApiProperty() correctionPolicy!: string;
  @ApiProperty() timeSensitive!: boolean;
  @ApiProperty({ type: FieldLocationPolicy }) locationPolicy!: FieldLocationPolicy;
  @ApiProperty() acceptsBarcode!: boolean;
  @ApiProperty({ type: String, nullable: true }) groupCode!: string | null;
  @ApiProperty({ type: String, nullable: true }) groupLabel!: string | null;
  @ApiProperty() handoffGroup!: string;
  @ApiProperty({ description: 'Milestone this requirement must be met by; field_submission counts for the hand-off.' }) requiredBefore!: string;
  @ApiProperty({ enum: ['required', 'not_required'] }) applicability!: string;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty() requiredQuantity!: number;
  @ApiProperty() received!: number;
  @ApiProperty() acceptedQuantity!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ enum: ['complete', 'in_progress', 'not_started', 'attention', 'on_hold', 'locked', 'not_required'] }) state!: string;
  @ApiProperty({ type: String, nullable: true }) lockedReason!: string | null;
  @ApiProperty({ type: [String], format: 'uuid', description: 'Task ids this one depends on.' }) dependsOn!: string[];
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assigneeMemberId!: string | null;
  @ApiProperty({ type: String, nullable: true }) assigneeName!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) subjectMemberId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) equipmentLineId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) stageClosedAt!: string | null;
  @ApiProperty() isMine!: boolean;
  @ApiProperty() canCapture!: boolean;
  @ApiProperty({ type: String, nullable: true }) captureBlockedReason!: string | null;
  @ApiProperty({ type: FieldOpenIssueRef, nullable: true }) openIssue!: FieldOpenIssueRef | null;
  @ApiProperty({ type: [FieldSlot] }) slots!: FieldSlot[];
}

export class FieldEquipmentLine {
  @ApiProperty({ format: 'uuid' }) equipmentLineId!: string;
  @ApiProperty() lineNo!: number;
  @ApiProperty({ enum: ['panel', 'inverter', 'battery'] }) category!: string;
  @ApiProperty() brand!: string;
  @ApiProperty() model!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty({ type: Number, nullable: true }) panelW!: number | null;
  @ApiProperty({ type: Number, nullable: true }) acKw!: number | null;
  @ApiProperty({ type: Number, nullable: true }) usableKwh!: number | null;
  @ApiProperty({ type: Number, nullable: true }) nominalKwh!: number | null;
  @ApiProperty({ type: Number, nullable: true }) moduleCount!: number | null;
  @ApiProperty({ type: String, nullable: true }) serialUnit!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Catalogue serial pattern (advisory format check on the device).' }) serialPattern!: string | null;
}

export class FieldKnownSerial {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty({ description: 'Normalised value (no spaces, upper case).' }) value!: string;
  @ApiProperty() status!: string;
}

export class FieldPackageIssue {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) taskId!: string | null;
  @ApiProperty({ type: [String] }) slotIds!: string[];
  @ApiProperty() reasonCode!: string;
  @ApiProperty({ type: String, nullable: true }) instructions!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
}

export class FieldPackageSignature {
  @ApiProperty({ format: 'uuid' }) requestId!: string;
  @ApiProperty() signerRole!: string;
  @ApiProperty() signerName!: string;
  @ApiProperty() status!: string;
  @ApiProperty() isMine!: boolean;
}

export class FieldCaptureSettings {
  @ApiProperty() radiusM!: number;
  @ApiProperty() accuracyLimitM!: number;
  @ApiProperty() maxFixAgeS!: number;
  @ApiProperty() clockDriftToleranceS!: number;
  @ApiProperty() distanceMismatchM!: number;
}

export class FieldPackage {
  @ApiProperty({ description: 'Package schema version of this response.' }) schemaVersion!: number;
  @ApiProperty() packageVersion!: number;
  @ApiProperty() materialVersion!: number;
  @ApiProperty({ description: 'Same value as the ETag header.' }) etag!: string;
  @ApiProperty({ format: 'date-time' }) generatedAt!: string;
  @ApiProperty({ type: FieldJobDetail }) job!: FieldJobDetail;
  @ApiProperty({ type: FieldCaptureSettings, description: 'Platform defaults; each task carries its own applied location policy.' }) captureDefaults!: FieldCaptureSettings;
  @ApiProperty({ type: [FieldEquipmentLine] }) equipment!: FieldEquipmentLine[];
  @ApiProperty({ type: [FieldPackageTask] }) tasks!: FieldPackageTask[];
  @ApiProperty({ type: [FieldKnownSerial], description: 'Live serials already on this job (offline duplicate pre-check, M12).' }) knownSerials!: FieldKnownSerial[];
  @ApiProperty({ type: [FieldPackageIssue], description: 'Active issues owned by the caller.' }) myIssues!: FieldPackageIssue[];
  @ApiProperty({ type: [FieldPackageSignature] }) signatures!: FieldPackageSignature[];
}

export class FieldChecklistMember {
  @ApiProperty() name!: string;
  @ApiProperty() initials!: string;
  @ApiProperty({ type: [String] }) jobRoles!: string[];
  @ApiProperty() roleLabel!: string;
}

export class FieldChecklistGroup {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty() stage!: string;
  @ApiProperty() order!: number;
  @ApiProperty({ type: [String], format: 'uuid' }) taskIds!: string[];
  @ApiProperty() done!: number;
  @ApiProperty() required!: number;
  @ApiProperty({ description: 'Server-acknowledged (equals done; the app overlays its own queue).' }) synced!: number;
  @ApiProperty() held!: number;
  @ApiProperty({ enum: ['complete', 'in_progress', 'not_started', 'attention', 'on_hold', 'locked', 'not_required'] }) state!: string;
  @ApiProperty({ enum: TONES }) tone!: string;
  @ApiProperty() icon!: string;
  @ApiProperty() timeSensitive!: boolean;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) lockedReason!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) issueId!: string | null;
}

export class FieldChecklistResponse {
  @ApiProperty({ enum: ['mine', 'all'] }) view!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) templateLabel!: string | null;
  @ApiProperty({ type: FieldChecklistMember }) member!: FieldChecklistMember;
  @ApiProperty({ description: 'Active corrections and holds on the listed requirements.' }) alertsCount!: number;
  @ApiProperty({ type: FieldProgress }) summary!: FieldProgress;
  @ApiProperty({ type: [FieldChecklistGroup] }) groups!: FieldChecklistGroup[];
  @ApiProperty({ type: FieldNextAction }) nextAction!: FieldNextAction;
}

export class FieldTaskDetail extends FieldPackageTask {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: FieldEquipmentLine, nullable: true }) equipmentLine!: FieldEquipmentLine | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) currentAttemptId!: string | null;
}

export class FieldAttemptHistoryItem {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() attemptNo!: number;
  @ApiProperty({ enum: ['original', 'resubmission'] }) kind!: string;
  @ApiProperty({ description: '"01 / original"' }) label!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ format: 'date-time' }) receivedAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) submittedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) byName!: string | null;
  @ApiProperty({ type: Number, nullable: true }) receivedCount!: number | null;
  @ApiProperty({ type: Number, nullable: true }) requiredCount!: number | null;
  @ApiProperty({ type: String, nullable: true }) issueReference!: string | null;
  @ApiProperty({ type: String, nullable: true }) issueReasonCode!: string | null;
}

export class FieldTaskHistory {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty({ type: [FieldAttemptHistoryItem] }) attempts!: FieldAttemptHistoryItem[];
}

export class FieldPhone {
  @ApiProperty() e164!: string;
  @ApiProperty() display!: string;
}

export class FieldContactsJob {
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
}

export class FieldContactsCustomer {
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: FieldPhone, nullable: true, description: 'Only with customers.contact_details.' }) phone!: FieldPhone | null;
  @ApiProperty() callable!: boolean;
}

export class FieldContactsPerson {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() initials!: string;
  @ApiProperty() roleLabel!: string;
  @ApiProperty({ type: FieldPhone, nullable: true }) phone!: FieldPhone | null;
}

export class FieldContactsTeamMember extends FieldContactsPerson {
  @ApiProperty({ type: [String] }) jobRoles!: string[];
  @ApiProperty() isLead!: boolean;
  @ApiProperty({ type: [String], description: 'Requirement groups assigned, e.g. "Stage photos".' }) assignmentSummary!: string[];
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
}

export class FieldContactsResponse {
  @ApiProperty({ type: FieldContactsJob }) job!: FieldContactsJob;
  @ApiProperty({ type: FieldContactsCustomer }) customer!: FieldContactsCustomer;
  @ApiProperty({ type: FieldContactsPerson, nullable: true, description: 'Account manager of the job, when set.' }) companyContact!: FieldContactsPerson | null;
  @ApiProperty({ type: [FieldContactsTeamMember] }) team!: FieldContactsTeamMember[];
}

export class FieldEquipmentRow {
  @ApiProperty({ description: 'Task code' }) key!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty({ type: [String], format: 'uuid' }) slotIds!: string[];
  @ApiProperty() done!: number;
  @ApiProperty() required!: number;
  @ApiProperty() synced!: number;
  @ApiProperty() state!: string;
  @ApiProperty({ type: [String] }) serialValues!: string[];
  @ApiProperty() isMine!: boolean;
  @ApiProperty({ type: String, nullable: true }) assigneeName!: string | null;
}

export class FieldEquipmentResponse {
  @ApiProperty({ type: FieldEquipmentLine }) line!: FieldEquipmentLine;
  @ApiProperty({ type: [FieldEquipmentRow] }) rows!: FieldEquipmentRow[];
}

export class FieldCheckInResponse {
  @ApiProperty({ format: 'uuid' }) checkInId!: string;
  @ApiProperty({ enum: ['in_range', 'out_of_range', 'low_accuracy', 'stale_fix', 'no_fix', 'mock_location', 'review_requested'] }) status!: string;
  @ApiProperty({ description: 'Satisfies CHK-01 (in range, or relying on a site review request).' }) accepted!: boolean;
  @ApiProperty({ type: [String] }) flags!: string[];
  @ApiProperty({ type: Number, nullable: true, description: 'Unrounded server geodesic distance (m).' }) distanceMServer!: number | null;
  @ApiProperty({ type: Number, nullable: true }) distanceMDevice!: number | null;
  @ApiProperty() radiusM!: number;
  @ApiProperty() accuracyLimitM!: number;
  @ApiProperty() maxFixAgeS!: number;
  @ApiProperty({ type: Boolean, nullable: true }) withinRadius!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) accuracyOk!: boolean | null;
  @ApiProperty() sitePinVersionNo!: number;
  @ApiProperty({ format: 'date-time', description: 'Authoritative server receipt time.' }) serverReceivedAt!: string;
  @ApiProperty({ description: '"08:36 AEDT" in the site time zone.' }) receivedLocal!: string;
  @ApiProperty() jobStatus!: string;
  @ApiProperty({ description: 'True when this call returned an earlier check-in with the same clientCheckInId.' }) replayed!: boolean;
}

export class FieldSiteReviewResponse {
  @ApiProperty({ format: 'uuid' }) requestId!: string;
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty({ description: 'REQ-… reference.' }) reference!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: Number, nullable: true }) distanceMServer!: number | null;
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty() replayed!: boolean;
}

export class FieldHandoffIncomplete {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() captured!: number;
  @ApiProperty() required!: number;
  @ApiProperty({ type: String, nullable: true }) assigneeName!: string | null;
}

export class FieldHandoffIssue {
  @ApiProperty({ format: 'uuid' }) issueId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true }) taskLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) dueAt!: string | null;
}

export class FieldHandoffRow {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
  @ApiProperty() captured!: number;
  @ApiProperty() required!: number;
  @ApiProperty() synced!: number;
  @ApiProperty() heldCount!: number;
  @ApiProperty({ type: [String] }) holdReferences!: string[];
}

export class FieldHandoffReview {
  @ApiProperty({ enum: ['not_submitted', 'waiting', 'in_review', 'changes_requested', 'approved', 'on_hold', 'cancelled'] }) status!: string;
  @ApiProperty({ type: String, nullable: true }) reviewerName!: string | null;
}

export class FieldHandoffLead {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
}

export class FieldHandoffResponse {
  @ApiProperty({ type: [FieldHandoffRow] }) rows!: FieldHandoffRow[];
  @ApiProperty({ type: [FieldHandoffIncomplete] }) otherIncomplete!: FieldHandoffIncomplete[];
  @ApiProperty({ type: [FieldHandoffIssue] }) openCorrections!: FieldHandoffIssue[];
  @ApiProperty({ type: [FieldHandoffIssue] }) holds!: FieldHandoffIssue[];
  @ApiProperty({ type: FieldHandoffLead, nullable: true }) lead!: FieldHandoffLead | null;
  @ApiProperty() isLead!: boolean;
  @ApiProperty() checkedIn!: boolean;
  @ApiProperty({ description: 'All checks pass and the caller may submit now.' }) canSubmit!: boolean;
  @ApiProperty({ type: [String], description: 'NOT_FIELD_LEAD, NOT_CHECKED_IN, FIELD_WORK_INCOMPLETE, OPEN_CORRECTION, ALREADY_SUBMITTED, JOB_NOT_ACTIVE' }) blockedReasons!: string[];
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) submittedAt!: string | null;
  @ApiProperty({ type: FieldHandoffReview }) review!: FieldHandoffReview;
  @ApiProperty() materialVersion!: number;
}

export class FieldSubmissionResponse {
  @ApiProperty({ format: 'uuid' }) submissionId!: string;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiProperty({ description: '"17 Dec 2026 • 13:04 AEDT"' }) submittedLocal!: string;
  @ApiProperty() jobStatus!: string;
  @ApiProperty() materialVersion!: number;
  @ApiProperty({ type: FieldHandoffReview }) review!: FieldHandoffReview;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ type: [String] }) heldReferences!: string[];
  @ApiProperty({ type: [FieldHandoffRow] }) rows!: FieldHandoffRow[];
  @ApiProperty() replayed!: boolean;
}

export class FieldTimeResponse {
  @ApiProperty({ format: 'date-time' }) serverTimeUtc!: string;
}
