import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ASSET_FLAGS, ASSET_KINDS, ASSET_REVIEW_STATUSES, LOCATION_STATUSES, SERIAL_STATUSES } from '../../../database/schema';
import { PagedResponse } from '../../../common/http/pagination';
import { OVERLAY_STATES } from '../capture-rules';


export class SignedUrlResponse {
  @ApiProperty()
  url!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiPropertyOptional({ enum: ['preview', 'original', 'export'] })
  variant?: 'preview' | 'original' | 'export';

  @ApiPropertyOptional({ description: 'True when no metadata-free delivery copy exists and the original was signed instead.' })
  originalServed?: boolean;
}

// ================================================================== C13 gallery

export class GalleryItem {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty({ example: 'IMG-1048-06' }) reference!: string;
  @ApiProperty({ example: 'Panel 03 • JA123' }) caption!: string;
  @ApiProperty({ enum: ASSET_KINDS }) kind!: string;
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() taskCode!: string;
  @ApiProperty() taskLabel!: string;
  @ApiProperty() stage!: string;
  @ApiProperty() stageLabel!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty({ format: 'date-time', description: 'Device capture time (UTC).' }) capturedAt!: string;
  @ApiProperty({ example: '19 Dec 2026, 10:42', description: 'Capture time in the site time zone.' }) capturedAtLocal!: string;
  @ApiProperty({ type: String, nullable: true }) capturedByName!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Server distance to the site pin, metres (unrounded).' }) distanceM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) radiusM!: number | null;
  @ApiProperty({ enum: LOCATION_STATUSES }) locationStatus!: string;
  @ApiProperty({ enum: OVERLAY_STATES }) overlayState!: string;
  @ApiProperty({ enum: ASSET_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty({ enum: ASSET_FLAGS, isArray: true }) flags!: string[];
  @ApiProperty() integrityOk!: boolean;
  @ApiProperty({ type: String, nullable: true }) serial!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Signed metadata-free preview (short-lived); null while it is being prepared.' }) previewUrl!: string | null;
  @ApiProperty() rowVersion!: number;
}

export class MissingSlot {
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() taskCode!: string;
  @ApiProperty() taskLabel!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty() stageLabel!: string;
  @ApiProperty({ description: 'Time-sensitive evidence whose stage has closed: it cannot be recreated.' }) historic!: boolean;
}

export class FilterOption {
  @ApiProperty() value!: string;
  @ApiProperty() label!: string;
}

export class GalleryFilters {
  @ApiProperty({ type: [FilterOption] }) stages!: FilterOption[];
  @ApiProperty({ type: [FilterOption] }) installers!: FilterOption[];
  @ApiProperty({ type: [FilterOption] }) tasks!: FilterOption[];
  @ApiProperty({ type: [FilterOption] }) equipmentLines!: FilterOption[];
}

export class GalleryCounts {
  @ApiProperty() total!: number;
  @ApiProperty() pendingReview!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() flagged!: number;
  @ApiProperty() restricted!: number;
  @ApiProperty() locationAttention!: number;
}

export class SerialRegisterEntry {
  @ApiProperty({ format: 'uuid' }) serialId!: string;
  @ApiProperty() serial!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty({ enum: SERIAL_STATUSES }) status!: string;
  @ApiProperty({ enum: ['matched', 'mismatch', 'no_pattern'] }) formatCheck!: string;
  @ApiProperty({ enum: ['barcode', 'qr', 'manual_correction'] }) captureMethod!: string;
  @ApiProperty({ type: String, nullable: true }) symbology!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: ['job', 'company', 'platform'] }) duplicateScope!: string | null;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty({ format: 'date-time' }) capturedAt!: string;
  @ApiProperty() capturedAtLocal!: string;
  @ApiProperty({ type: String, nullable: true }) capturedByName!: string | null;
  @ApiProperty({ format: 'uuid' }) frameAssetId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) labelAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true }) correctionNote!: string | null;
  @ApiProperty() rowVersion!: number;
}

export class SerialRegisterLine {
  @ApiProperty({ format: 'uuid' }) equipmentLineId!: string;
  @ApiProperty() category!: string;
  @ApiProperty() productLabel!: string;
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() taskLabel!: string;
  @ApiProperty() required!: number;
  @ApiProperty() captured!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() missing!: number;
  @ApiProperty() duplicates!: number;
  @ApiProperty({ type: [SerialRegisterEntry] }) serials!: SerialRegisterEntry[];
}

export class SerialRegisterResponse {
  @ApiProperty({ type: [SerialRegisterLine] }) lines!: SerialRegisterLine[];
  @ApiProperty() required!: number;
  @ApiProperty() captured!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() timezone!: string;
}

export class GalleryResponse {
  @ApiProperty({ type: [GalleryItem] }) items!: GalleryItem[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
  @ApiProperty({ type: GalleryCounts }) counts!: GalleryCounts;
  @ApiProperty({ type: [MissingSlot] }) missingSlots!: MissingSlot[];
  @ApiProperty({ type: SerialRegisterResponse }) serialRegister!: SerialRegisterResponse;
  @ApiProperty({ type: GalleryFilters }) filters!: GalleryFilters;
  @ApiProperty() timezone!: string;
  @ApiProperty({ description: 'False when the job has no confirmed site pin (distances cannot be computed).' }) sitePinConfirmed!: boolean;
  @ApiProperty() canReview!: boolean;
  @ApiProperty() canViewOriginal!: boolean;
  @ApiProperty() jobVersion!: number;
}

// ================================================================== C14 viewer

export class AllowedDecision {
  @ApiProperty() allowed!: boolean;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiPropertyOptional({ description: 'A note of 10–500 characters is required.' }) noteRequired?: boolean;
}

export class ViewerAllowed {
  @ApiProperty({ type: AllowedDecision }) accept!: AllowedDecision;
  @ApiProperty({ type: AllowedDecision }) flag!: AllowedDecision;
  @ApiProperty({ type: AllowedDecision }) release!: AllowedDecision;
  @ApiProperty({ type: AllowedDecision }) viewOriginal!: AllowedDecision;
  @ApiProperty({ type: AllowedDecision }) export!: AllowedDecision;
}

export class ViewerLocation {
  @ApiProperty({ enum: LOCATION_STATUSES }) status!: string;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: Number, nullable: true }) latitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) longitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) accuracyM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) fixAgeS!: number | null;
  @ApiProperty({ type: String, nullable: true }) fixAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) provider!: string | null;
  @ApiProperty() mock!: boolean;
  @ApiProperty({ type: Number, nullable: true }) siteLatitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) siteLongitude!: number | null;
  @ApiProperty({ type: Number, nullable: true }) sitePinVersion!: number | null;
  @ApiProperty({ type: Number, nullable: true }) distanceM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) deviceDistanceM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) radiusM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) accuracyLimitM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) maxFixAgeS!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) withinRadius!: boolean | null;
  @ApiProperty() exceptionAccepted!: boolean;
}

export class ViewerCapture {
  @ApiProperty() captureSource!: string;
  @ApiProperty({ example: 'In-app camera' }) methodLabel!: string;
  @ApiProperty({ format: 'date-time' }) deviceCapturedAt!: string;
  @ApiProperty({ description: 'Device local time with offset, as reported.' }) deviceLocalTime!: string;
  @ApiProperty() capturedAtLocal!: string;
  @ApiProperty({ format: 'date-time', description: 'Authoritative server receipt time.' }) serverReceivedAt!: string;
  @ApiProperty() serverReceivedAtLocal!: string;
  @ApiProperty({ type: Number, nullable: true }) clockDriftS!: number | null;
  @ApiProperty({ type: String, nullable: true }) capturedByName!: string | null;
  @ApiProperty({ type: String, nullable: true }) deviceLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) appVersion!: string | null;
  @ApiProperty({ enum: ['online', 'offline'] }) connectivity!: string;
  @ApiProperty({ type: String, nullable: true }) cameraFacing!: string | null;
  @ApiProperty({ type: Number, nullable: true }) widthPx!: number | null;
  @ApiProperty({ type: Number, nullable: true }) heightPx!: number | null;
  @ApiProperty() contentType!: string;
  @ApiProperty() byteSize!: number;
}

export class ViewerIntegrity {
  @ApiProperty() sha256!: string;
  @ApiProperty() deviceSha256!: string;
  @ApiProperty() matches!: boolean;
}

export class ViewerSerial {
  @ApiProperty({ format: 'uuid' }) serialId!: string;
  @ApiProperty() serial!: string;
  @ApiProperty({ type: String, nullable: true }) decodedValue!: string | null;
  @ApiProperty() captureMethod!: string;
  @ApiProperty({ type: String, nullable: true }) symbology!: string | null;
  @ApiProperty() formatCheck!: string;
  @ApiProperty({ type: String, nullable: true }) serialPattern!: string | null;
  @ApiProperty({ enum: SERIAL_STATUSES }) status!: string;
  @ApiProperty({ type: String, nullable: true }) duplicateScope!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Job number of the duplicate within this company; never another company’s.' }) duplicateJobNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) correctionReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) correctionNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) productLabel!: string | null;
  @ApiProperty() rowVersion!: number;
}

export class ViewerAttempt {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() attemptNo!: number;
  @ApiProperty({ example: '01 / original' }) label!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true }) assetReference!: string | null;
  @ApiProperty({ type: String, nullable: true }) reviewStatus!: string | null;
  @ApiProperty({ type: String, nullable: true }) capturedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) capturedAtLocal!: string | null;
  @ApiProperty() current!: boolean;
}

export class ViewerDecision {
  @ApiProperty() decision!: string;
  @ApiProperty({ type: String, nullable: true }) reviewerName!: string | null;
  @ApiProperty({ format: 'date-time' }) decidedAt!: string;
  @ApiProperty() decidedAtLocal!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) reasonCode!: string | null;
  @ApiProperty() bulk!: boolean;
}

export class EvidenceViewerResponse {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ example: 'Battery module 05' }) title!: string;
  @ApiProperty() caption!: string;
  @ApiProperty({ enum: ASSET_KINDS }) kind!: string;
  @ApiProperty() job!: { id: string; jobNumber: string; status: string; version: number; locked: boolean };
  @ApiProperty() task!: { id: string; code: string; label: string; stage: string; stageLabel: string; groupLabel: string | null; evidenceType: string; status: string; requiredQuantity: number; acceptedQuantity: number };
  @ApiProperty() slot!: { slotNo: number; label: string | null };
  @ApiProperty({ type: ViewerCapture }) capture!: ViewerCapture;
  @ApiProperty({ type: ViewerLocation }) location!: ViewerLocation;
  @ApiProperty({ type: ViewerIntegrity }) integrity!: ViewerIntegrity;
  @ApiProperty({ type: ViewerSerial, nullable: true }) serial!: ViewerSerial | null;
  @ApiProperty({ type: [ViewerAttempt] }) attempts!: ViewerAttempt[];
  @ApiProperty({ type: [ViewerDecision] }) decisions!: ViewerDecision[];
  @ApiProperty({ enum: ASSET_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty({ type: String, nullable: true }) reviewNote!: string | null;
  @ApiProperty({ type: String, nullable: true }) reviewedByName!: string | null;
  @ApiProperty({ type: String, nullable: true }) reviewedAt!: string | null;
  @ApiProperty({ enum: OVERLAY_STATES }) overlayState!: string;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) restrictedReasonLabel!: string | null;
  @ApiProperty() restrictedReleased!: boolean;
  @ApiProperty({ enum: ASSET_FLAGS, isArray: true }) flags!: string[];
  @ApiProperty({ type: String, nullable: true }) supersededByAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewUrl!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewExpiresAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) previousAssetId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) nextAssetId!: string | null;
  @ApiProperty({ type: ViewerAllowed }) allowed!: ViewerAllowed;
  @ApiProperty() rowVersion!: number;
  @ApiProperty() timezone!: string;
}

export class AssetDecisionResult {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty({ enum: ASSET_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty() restrictedReleased!: boolean;
  @ApiProperty() task!: { id: string; status: string; acceptedQuantity: number; requiredQuantity: number };
}

export class BulkSkipped {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty({ enum: ['not_pending', 'location_exception', 'integrity_mismatch', 'restricted_review', 'own_capture', 'open_issue', 'version_conflict'] }) reason!: string;
}

export class BulkDecisionResult {
  @ApiProperty({ format: 'uuid' }) bulkDecisionId!: string;
  @ApiProperty({ type: [String] }) accepted!: string[];
  @ApiProperty({ type: [BulkSkipped] }) skipped!: BulkSkipped[];
}

export class SerialDecisionResult {
  @ApiProperty({ format: 'uuid' }) serialId!: string;
  @ApiProperty({ enum: SERIAL_STATUSES }) status!: string;
  @ApiProperty() rowVersion!: number;
  @ApiProperty() task!: { id: string; status: string; acceptedQuantity: number; requiredQuantity: number };
}

export class ExportResponse {
  @ApiProperty({ format: 'uuid' }) exportId!: string;
  @ApiProperty({ enum: ['queued', 'building', 'ready', 'failed', 'expired'] }) status!: string;
  @ApiProperty() assetCount!: number;
  @ApiProperty() includeMetadata!: boolean;
  @ApiProperty({ type: Number, nullable: true }) byteSize!: number | null;
  @ApiProperty({ type: String, nullable: true }) sha256!: string | null;
  @ApiProperty({ type: String, nullable: true }) expiresAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty() downloadCount!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class RecoveryGrantResponse {
  @ApiProperty({ format: 'uuid' }) grantId!: string;
  @ApiProperty({ format: 'uuid' }) memberId!: string;
  @ApiProperty({ type: String, nullable: true }) memberName!: string | null;
  @ApiProperty({ format: 'uuid' }) deviceId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) jobId!: string | null;
  @ApiProperty() reason!: string;
  @ApiProperty({ enum: ['active', 'closed', 'expired', 'revoked'] }) status!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: Number, nullable: true }) maxAssets!: number | null;
  @ApiProperty() uploadedCount!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class RecoveryGrantList {
  @ApiProperty({ type: [RecoveryGrantResponse] }) items!: RecoveryGrantResponse[];
}

// ================================================================== UI-CA-06 evidence review

export class EvidenceReviewRow {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) reference!: string | null;
  @ApiProperty({ type: String, nullable: true }) customerName!: string | null;
  @ApiProperty({ type: String, nullable: true }) siteAddress!: string | null;
  @ApiProperty() jobType!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'DC capacity in kW.' }) pvCapacityKw!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Latest estimate; null when none has been calculated.' }) estimatedStcs!: number | null;
  @ApiProperty() required!: number;
  @ApiProperty() received!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() pendingReview!: number;
  @ApiProperty() flagged!: number;
  @ApiProperty() restricted!: number;
  @ApiProperty() locationFlags!: number;
  @ApiProperty() duplicateSerials!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true }) installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true }) installerNames!: string | null;
}

export class EvidenceReviewTabCounts {
  @ApiProperty() needs_review!: number;
  @ApiProperty() flagged!: number;
  @ApiProperty() missing!: number;
  @ApiProperty() complete!: number;
  @ApiProperty() all!: number;
}

export class EvidenceReviewPage extends PagedResponse<EvidenceReviewRow> {
  @ApiProperty({ type: [EvidenceReviewRow] }) items!: EvidenceReviewRow[];
  @ApiProperty({ type: EvidenceReviewTabCounts }) counts!: EvidenceReviewTabCounts;
  @ApiProperty({ type: [FilterOption] }) installers!: FilterOption[];
  @ApiProperty() timezone!: string;
}

// ================================================================== field

export class AttemptResponse {
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty() attemptNo!: number;
  @ApiProperty({ enum: ['original', 'resubmission'] }) kind!: string;
  @ApiProperty() status!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ description: 'True when the client id matched an existing attempt.' }) existing!: boolean;
}

export class PresignedTarget {
  @ApiProperty({ enum: ['PUT'] }) method!: 'PUT';
  @ApiProperty() url!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) headers!: Record<string, string>;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class UploadPartTargetResponse extends PresignedTarget {
  @ApiProperty() partNo!: number;
  @ApiProperty() sizeBytes!: number;
}

export class UploadPlanResponse {
  @ApiProperty({ enum: ['open', 'completed', 'verified', 'failed', 'aborted', 'expired'] }) status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) uploadId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Set when the original is already registered as an asset.' }) assetId!: string | null;
  @ApiProperty({ enum: ['single', 'multipart'], nullable: true }) mode!: 'single' | 'multipart' | null;
  @ApiProperty() partSize!: number;
  @ApiProperty() partCount!: number;
  @ApiProperty({ type: String, nullable: true }) expiresAt!: string | null;
  @ApiProperty() resumed!: boolean;
  @ApiProperty({ type: PresignedTarget, nullable: true }) single!: PresignedTarget | null;
  @ApiProperty({ type: [UploadPartTargetResponse] }) parts!: UploadPartTargetResponse[];
  @ApiProperty({ type: [Number] }) uploadedParts!: number[];
}

export class UploadCompleteResponse {
  @ApiProperty({ format: 'uuid' }) uploadId!: string;
  @ApiProperty() verified!: boolean;
  @ApiProperty() status!: string;
  @ApiProperty() sha256!: string;
  @ApiProperty({ format: 'date-time', description: 'Authoritative server time the file was received.' }) serverReceivedAt!: string;
}

export class UploadStatusItem {
  @ApiProperty() clientAssetId!: string;
  @ApiProperty({ enum: ['not_found', 'uploading', 'verified', 'failed', 'registered'] }) state!: string;
  @ApiProperty({ type: String, nullable: true }) uploadId!: string | null;
  @ApiProperty({ type: String, nullable: true }) assetId!: string | null;
  @ApiProperty({ type: String, nullable: true }) serverReceivedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) errorCode!: string | null;
}

export class UploadStatusResponse {
  @ApiProperty({ type: [UploadStatusItem] }) items!: UploadStatusItem[];
}

export class RegisterAssetResponse {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: ['pending', 'restricted_review', 'accepted', 'flagged', 'returned', 'on_hold', 'superseded', 'duplicate_blocked'] }) reviewState!: string;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty({ enum: LOCATION_STATUSES }) locationStatus!: string;
  @ApiProperty({ type: Number, nullable: true }) distanceMServer!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) withinRadius!: boolean | null;
  @ApiProperty({ enum: ASSET_FLAGS, isArray: true }) flags!: string[];
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty({ format: 'uuid' }) attemptId!: string;
  @ApiProperty({ description: 'True when the client asset id matched an asset already registered.' }) existing!: boolean;
}

export class FieldAssetResponse {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid' }) taskId!: string;
  @ApiProperty() slotNo!: number;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty() kind!: string;
  @ApiProperty() caption!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty() locationStatus!: string;
  @ApiProperty({ type: Number, nullable: true }) distanceM!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) withinRadius!: boolean | null;
  @ApiProperty({ type: Number, nullable: true }) accuracyM!: number | null;
  @ApiProperty({ format: 'date-time' }) deviceCapturedAt!: string;
  @ApiProperty() capturedAtLocal!: string;
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty() serverReceivedAtLocal!: string;
  @ApiProperty() sha256!: string;
  @ApiProperty({ enum: ASSET_FLAGS, isArray: true }) flags!: string[];
  @ApiProperty({ type: String, nullable: true }) serial!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewUrl!: string | null;
  @ApiProperty({ type: String, nullable: true }) previewExpiresAt!: string | null;
  @ApiProperty() timezone!: string;
}

export class CaptureEventResponse {
  @ApiProperty({ format: 'uuid' }) eventId!: string;
  @ApiProperty({ format: 'date-time' }) serverReceivedAt!: string;
  @ApiProperty() existing!: boolean;
}

export class DuplicateExisting {
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) slotLabel!: string | null;
  @ApiProperty() capturedAtLocal!: string;
  @ApiProperty({ type: String, nullable: true }) recordedByName!: string | null;
  @ApiProperty() status!: string;
}

export class DuplicateCheckResponse {
  @ApiProperty() duplicate!: boolean;
  @ApiProperty({ type: String, nullable: true, enum: ['job', 'tenant', 'platform'] }) scope!: 'job' | 'tenant' | 'platform' | null;
  @ApiProperty({ type: DuplicateExisting, nullable: true, description: 'Never present for platform scope.' }) existing!: DuplicateExisting | null;
  @ApiProperty() normalizedValue!: string;
  @ApiProperty({ enum: ['matched', 'mismatch', 'no_pattern'] }) formatCheck!: string;
}

export class RegisterSerialResponse {
  @ApiProperty({ format: 'uuid' }) serialId!: string;
  @ApiProperty({ enum: SERIAL_STATUSES }) status!: string;
  @ApiProperty({ enum: ['matched', 'mismatch', 'no_pattern'] }) formatCheck!: string;
  @ApiProperty({ type: String, nullable: true, enum: ['job', 'tenant', 'platform'] }) duplicateScope!: string | null;
  @ApiProperty({ type: String, nullable: true }) restrictedReason!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) supersededSerialId!: string | null;
  @ApiProperty() existing!: boolean;
  @ApiProperty({ type: DuplicateExisting, nullable: true, description: 'The earlier record in the same company (duplicateScope tenant). Null for other companies, where only the fact is disclosed.' }) duplicateOf!: DuplicateExisting | null;
}
