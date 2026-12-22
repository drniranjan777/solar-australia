import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ASSET_KINDS,
  CAPTURE_DISCARD_REASONS,
  CAPTURE_NETWORK_TYPES,
  GPS_FIX_PROVIDERS,
  ISSUE_REASON_CODES,
  REVIEW_CONFIRMATIONS,
  SERIAL_CORRECTION_REASONS,
  SERIAL_SYMBOLOGIES,
  TASK_STAGES,
  type AssetKind,
  type CaptureDiscardReason,
  type CaptureNetworkType,
  type GpsFixProvider,
  type IssueReasonCode,
  type ReviewConfirmation,
  type SerialCorrectionReason,
  type SerialSymbology,
  type TaskStage,
} from '../../../database/schema';
import { CAMERA_DEFAULTS } from '../../../database/schema';

const SHA256 = /^[0-9a-f]{64}$/;
const CLIENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
const csv = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? value.split(',').map((v) => v.trim()).filter(Boolean) : undefined;

// ================================================================== company: gallery (C13)

export const GALLERY_STATUS_FILTERS = ['synced', 'pending_review', 'accepted', 'flagged', 'returned', 'restricted'] as const;
export type GalleryStatusFilter = (typeof GALLERY_STATUS_FILTERS)[number];

export const GALLERY_SECTIONS = ['equipment', 'attendance'] as const;
export type GallerySection = (typeof GALLERY_SECTIONS)[number];

export class EvidenceListQueryDto {
  @ApiPropertyOptional({ description: 'Caption, reference, slot label, serial or task code.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: TASK_STAGES })
  @IsOptional()
  @IsIn(TASK_STAGES)
  stage?: TaskStage;

  @ApiPropertyOptional({ format: 'uuid', description: 'Membership of the person who captured.' })
  @IsOptional()
  @IsUUID()
  installerId?: string;

  @ApiPropertyOptional({ enum: GALLERY_STATUS_FILTERS })
  @IsOptional()
  @IsIn(GALLERY_STATUS_FILTERS)
  status?: GalleryStatusFilter;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  taskId?: string;

  @ApiPropertyOptional({
    enum: GALLERY_SECTIONS,
    description: 'C13 section: "attendance" = installer attendance selfies (task evidence section attendance); "equipment" = every other equipment and site tile. Also narrows missingSlots.',
  })
  @IsOptional()
  @IsIn(GALLERY_SECTIONS)
  section?: GallerySection;

  @ApiPropertyOptional({ format: 'uuid', description: 'Job equipment line (serial evidence of that line).' })
  @IsOptional()
  @IsUUID()
  equipmentLineId?: string;

  @ApiPropertyOptional({ description: 'Opaque cursor from nextCursor.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 60, default: 24 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  limit?: number;
}

export class FileQueryDto {
  @ApiPropertyOptional({ enum: ['preview', 'original'], default: 'preview' })
  @IsOptional()
  @IsIn(['preview', 'original'])
  variant?: 'preview' | 'original';
}

export const ASSET_DECISIONS = ['accept', 'flag', 'release'] as const;
export type AssetDecision = (typeof ASSET_DECISIONS)[number];

export class AssetDecisionDto {
  @ApiProperty({ enum: ASSET_DECISIONS, description: 'release lets a restricted-review capture count once checked (reason required).' })
  @IsIn(ASSET_DECISIONS)
  decision!: AssetDecision;

  @ApiPropertyOptional({
    description: 'Reviewer note, 10–500 characters; required to accept a capture whose location is not green, to flag, and to release.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ enum: ISSUE_REASON_CODES, description: 'Why the item was flagged.' })
  @IsOptional()
  @IsIn(ISSUE_REASON_CODES)
  reasonCode?: IssueReasonCode;

  @ApiPropertyOptional({ enum: REVIEW_CONFIRMATIONS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(REVIEW_CONFIRMATIONS, { each: true })
  confirmations?: ReviewConfirmation[];

  @ApiProperty({ description: 'rowVersion of the asset as displayed.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class BulkDecisionDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assetIds!: string[];

  @ApiProperty({ enum: ['accept'] })
  @IsIn(['accept'])
  decision!: 'accept';
}

export class CreateExportDto {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1, maxItems: 500 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  assetIds!: string[];

  @ApiPropertyOptional({ default: true, description: 'Add metadata.csv (capture time, GPS, distance, hashes) to the archive.' })
  @IsOptional()
  @IsBoolean()
  includeMetadata?: boolean;
}

export const SERIAL_DECISIONS = ['accept', 'reject', 'release'] as const;
export type SerialDecision = (typeof SERIAL_DECISIONS)[number];

export class SerialDecisionDto {
  @ApiProperty({ enum: SERIAL_DECISIONS })
  @IsIn(SERIAL_DECISIONS)
  decision!: SerialDecision;

  @ApiPropertyOptional({ maxLength: 500, description: 'Required (10–500 characters) to reject or release.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ enum: REVIEW_CONFIRMATIONS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(REVIEW_CONFIRMATIONS, { each: true })
  confirmations?: ReviewConfirmation[];

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class CreateRecoveryGrantDto {
  @ApiProperty({ format: 'uuid', description: 'Membership of the person who holds the originals.' })
  @IsUUID()
  memberId!: string;

  @ApiProperty({ format: 'uuid', description: 'Device holding the originals (from the member’s device list).' })
  @IsUUID()
  deviceId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Limit the grant to one job.' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  maxAssets?: number;
}

export class RevokeRecoveryGrantDto {
  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;
}

// ================================================================== company: evidence review (UI-CA-06)

export const EVIDENCE_REVIEW_TABS = ['needs_review', 'flagged', 'missing', 'complete', 'all'] as const;
export type EvidenceReviewTab = (typeof EVIDENCE_REVIEW_TABS)[number];

export class EvidenceReviewQueryDto {
  @ApiPropertyOptional({ enum: EVIDENCE_REVIEW_TABS, default: 'needs_review' })
  @IsOptional()
  @IsIn(EVIDENCE_REVIEW_TABS)
  tab?: EvidenceReviewTab;

  @ApiPropertyOptional({ description: 'Job number, reference, customer or suburb.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ['PV', 'BATTERY', 'PV_BATTERY'] })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  jobType?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Membership of an installer on the job.' })
  @IsOptional()
  @IsUUID()
  installerId?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  installedFrom?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  installedTo?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

// ================================================================== field (M07–M14, M27–M29, M45–M47, M49, M50, M55)

export class OpenAttemptDto {
  @ApiProperty({ description: 'Client attempt id (UUID made on the device); a retry returns the same attempt.' })
  @IsString()
  @Matches(CLIENT_ID)
  clientAttemptId!: string;

  @ApiPropertyOptional({ description: 'Job material version the device held (offline conflict detection).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobVersion?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Checklist version the device held.' })
  @IsOptional()
  @IsUUID()
  templateVersionId?: string;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  appVersion?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Issue this attempt answers (resubmission of a returned task).' })
  @IsOptional()
  @IsUUID()
  issueId?: string;

  @ApiPropertyOptional({ minLength: 10, maxLength: 500, description: 'What was corrected (resubmissions).' })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reasonText?: string;
}

export const SUBMIT_CHANGE_KINDS = ['serial_added', 'evidence_replaced', 'document_added'] as const;

export class SubmitAttemptDto {
  @ApiPropertyOptional({ description: 'Device time of the Submit tap (ISO 8601 with offset); stored as reported.' })
  @IsOptional()
  @IsDateString({ strict: true })
  deviceSubmittedAt?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ enum: SUBMIT_CHANGE_KINDS, description: 'Resubmissions only.' })
  @IsOptional()
  @IsIn(SUBMIT_CHANGE_KINDS)
  changeKind?: (typeof SUBMIT_CHANGE_KINDS)[number];
}

export class StartUploadDto {
  @ApiProperty({ description: 'Client asset id (UUID made at the shutter); the upload key.' })
  @IsString()
  @Matches(CLIENT_ID)
  clientAssetId!: string;

  @ApiProperty({ description: 'SHA-256 of the original bytes, lower-case hex.' })
  @Matches(SHA256, { message: 'sha256 must be 64 lower-case hex characters' })
  sha256!: string;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  @MaxLength(100)
  mimeType!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  taskId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Authorised recovery grant (uploads from a revoked device).' })
  @IsOptional()
  @IsUUID()
  recoveryGrantId?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  deviceQueuedAt?: string;
}

export class UploadPartDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  partNo!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  etag!: string;
}

export class CompleteUploadDto {
  @ApiPropertyOptional({ type: [UploadPartDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => UploadPartDto)
  parts?: UploadPartDto[];

  @ApiPropertyOptional({ description: 'Upload attempts the device made (BRD p2 upload retries).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  clientAttemptCount?: number;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,64}$/)
  clientLastErrorCode?: string;
}

export class UploadStatusQueryDto {
  @ApiProperty({ description: 'Comma-separated client asset ids (up to 100).' })
  @Transform(csv)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @Matches(CLIENT_ID, { each: true })
  clientAssetIds!: string[];
}

export class CaptureFixDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Reported horizontal accuracy in metres; null when the device did not report one (evaluated as poor accuracy).' })
  @ValidateIf((o: CaptureFixDto) => o.accuracyM !== null)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  accuracyM!: number | null;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  fixAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  fixAgeS?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  altitudeM?: number;

  @ApiPropertyOptional({ enum: GPS_FIX_PROVIDERS })
  @IsOptional()
  @IsIn(GPS_FIX_PROVIDERS)
  provider?: GpsFixProvider;

  @ApiPropertyOptional({ description: 'The operating system marked the reading as simulated.' })
  @IsOptional()
  @IsBoolean()
  mock?: boolean;
}

export class CaptureAdvisoryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  blurScore?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  faceDetected?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  labelReadable?: boolean;
}

export class RegisterAssetDto {
  @ApiProperty({ description: 'Client asset id; also the idempotency key (a retry returns the same asset).' })
  @IsString()
  @Matches(CLIENT_ID)
  clientAssetId!: string;

  @ApiProperty({ description: 'Client attempt id the capture belongs to (opened if new).' })
  @IsString()
  @Matches(CLIENT_ID)
  clientAttemptId!: string;

  @ApiProperty({ format: 'uuid', description: 'Checklist slot (job_task_slots.id).' })
  @IsUUID()
  slotId!: string;

  @ApiProperty({ enum: ASSET_KINDS })
  @IsIn(ASSET_KINDS)
  kind!: AssetKind;

  @ApiProperty({ format: 'uuid', description: 'Verified upload carrying the original.' })
  @IsUUID()
  uploadId!: string;

  @ApiProperty({
    description: 'How the file was produced: in_app_camera, scanner, or recovery_upload under a grant. Anything else (gallery, file picker) is refused.',
    example: 'in_app_camera',
  })
  @IsString()
  @MaxLength(40)
  captureSource!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  recoveryGrantId?: string;

  @ApiProperty({ description: 'SHA-256 the device computed over the original as saved.' })
  @Matches(SHA256, { message: 'sha256 must be 64 lower-case hex characters' })
  sha256!: string;

  @ApiProperty({ format: 'date-time', description: 'Device capture time with its UTC offset, as captured.' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/, { message: 'deviceCapturedAt must be ISO 8601 with an offset' })
  deviceCapturedAt!: string;

  @ApiPropertyOptional({ example: 'Australia/Melbourne' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  siteTimezone?: string;

  @ApiPropertyOptional({ type: CaptureFixDto, nullable: true, description: 'Null when no fix was available; never replaced by the site pin.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaptureFixDto)
  fix?: CaptureFixDto | null;

  @ApiPropertyOptional({ enum: ['granted', 'denied', 'precise_off'], default: 'granted' })
  @IsOptional()
  @IsIn(['granted', 'denied', 'precise_off'])
  locationPermission?: 'granted' | 'denied' | 'precise_off';

  @ApiPropertyOptional({ description: 'Unrounded distance the device computed to the pin version it held.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  distanceMDevice?: number;

  @ApiPropertyOptional({ description: 'Site pin version the device measured against.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sitePinVersion?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobVersion?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  templateVersionId?: string;

  @ApiProperty({ enum: ['online', 'offline'] })
  @IsIn(['online', 'offline'])
  connectivity!: 'online' | 'offline';

  @ApiPropertyOptional({ enum: CAPTURE_NETWORK_TYPES })
  @IsOptional()
  @IsIn(CAPTURE_NETWORK_TYPES)
  networkType?: CaptureNetworkType;

  @ApiPropertyOptional({ enum: CAMERA_DEFAULTS })
  @IsOptional()
  @IsIn(CAMERA_DEFAULTS)
  cameraFacing?: 'front' | 'rear';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  width?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  height?: number;

  @ApiPropertyOptional({ example: 'image/jpeg' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mimeType?: string;

  @ApiPropertyOptional({ description: '(device now) − (last server time + monotonic elapsed), seconds.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  clockDriftS?: number;

  @ApiPropertyOptional({ type: CaptureAdvisoryDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaptureAdvisoryDto)
  advisory?: CaptureAdvisoryDto;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  appVersion?: string;
}

export class CaptureEventDto {
  @ApiProperty({ description: 'Client id of the discarded capture.' })
  @IsString()
  @Matches(CLIENT_ID)
  clientAssetId!: string;

  @ApiProperty({ enum: ['discarded'] })
  @IsIn(['discarded'])
  type!: 'discarded';

  @ApiPropertyOptional({ enum: CAPTURE_DISCARD_REASONS, default: 'retake' })
  @IsOptional()
  @IsIn(CAPTURE_DISCARD_REASONS)
  reason?: CaptureDiscardReason;

  @ApiPropertyOptional({ enum: ASSET_KINDS })
  @IsOptional()
  @IsIn(ASSET_KINDS)
  kind?: AssetKind;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  slotId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(CLIENT_ID)
  clientAttemptId?: string;

  @ApiProperty()
  @Matches(SHA256, { message: 'sha256 must be 64 lower-case hex characters' })
  sha256!: string;

  @ApiProperty({ format: 'date-time', description: 'Device time of the discard.' })
  @IsDateString({ strict: true })
  deviceTime!: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  deviceCapturedAt?: string;

  @ApiPropertyOptional({ type: CaptureFixDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaptureFixDto)
  fix?: CaptureFixDto | null;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  appVersion?: string;
}

export class DuplicateCheckQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  taskId!: string;

  @ApiProperty({ maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  value!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Slot being scanned (its equipment line decides the model).' })
  @IsOptional()
  @IsUUID()
  slotId?: string;
}

export class RegisterSerialDto {
  @ApiProperty({ description: 'Client serial id; a retry returns the same record.' })
  @IsString()
  @Matches(CLIENT_ID)
  clientSerialId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  slotId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Job equipment line; defaults to the slot’s line.' })
  @IsOptional()
  @IsUUID()
  equipmentLineId?: string;

  @ApiProperty({ maxLength: 128, description: 'Serial as read or typed.' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  value!: string;

  @ApiPropertyOptional({ maxLength: 512, description: 'Raw decoded barcode payload (scans).' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  decodedValue?: string;

  @ApiPropertyOptional({ enum: SERIAL_SYMBOLOGIES })
  @IsOptional()
  @IsIn(SERIAL_SYMBOLOGIES)
  symbology?: SerialSymbology;

  @ApiProperty({ enum: ['barcode', 'qr', 'manual_correction'] })
  @IsIn(['barcode', 'qr', 'manual_correction'])
  decodeMethod!: 'barcode' | 'qr' | 'manual_correction';

  @ApiProperty({ description: 'Client asset id of the registered scan frame (or label photo for manual entries).' })
  @IsString()
  @Matches(CLIENT_ID)
  sourceClientAssetId!: string;

  @ApiPropertyOptional({ description: 'Client asset id of an additional label photo.' })
  @IsOptional()
  @IsString()
  @Matches(CLIENT_ID)
  labelClientAssetId?: string;

  @ApiPropertyOptional({ enum: SERIAL_CORRECTION_REASONS })
  @IsOptional()
  @IsIn(SERIAL_CORRECTION_REASONS)
  correctionReason?: SerialCorrectionReason;

  @ApiPropertyOptional({ minLength: 10, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({ format: 'date-time', description: 'Device time of the scan or entry.' })
  @IsDateString({ strict: true })
  capturedAt!: string;
}
