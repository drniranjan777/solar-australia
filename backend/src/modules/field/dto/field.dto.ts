import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { JOB_PACKAGE_DOWNLOAD_TRIGGERS, SITE_REVIEW_REASONS, type JobPackageDownloadTrigger, type SiteReviewReason } from '../../../database/schema';
import { CaptureFixDto } from '../../evidence/dto/evidence.dto';

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const FIELD_JOB_SCOPES = ['today', 'upcoming', 'completed'] as const;
export type FieldJobScope = (typeof FIELD_JOB_SCOPES)[number];

export class FieldJobsQueryDto {
  @ApiPropertyOptional({ enum: FIELD_JOB_SCOPES, default: 'today', description: 'M22 Today, M42 Upcoming, M43 Completed.' })
  @IsOptional()
  @IsIn(FIELD_JOB_SCOPES)
  scope?: FieldJobScope;

  @ApiPropertyOptional({ description: 'Job number, job name, street, suburb or customer name.', maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: 'Opaque cursor from the previous page (nextCursor).' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class FieldPackageQueryDto {
  @ApiPropertyOptional({ enum: JOB_PACKAGE_DOWNLOAD_TRIGGERS, default: 'job_opened', description: 'What made the app download the package (field-app-1 §0.6).' })
  @IsOptional()
  @IsIn(JOB_PACKAGE_DOWNLOAD_TRIGGERS)
  trigger?: JobPackageDownloadTrigger;
}

export const CHECKLIST_VIEWS = ['mine', 'all'] as const;
export type ChecklistView = (typeof CHECKLIST_VIEWS)[number];

export class FieldChecklistQueryDto {
  @ApiPropertyOptional({ enum: CHECKLIST_VIEWS, default: 'mine', description: 'mine = requirements assigned to the caller (M05/M34/M36 role views); all = the whole job.' })
  @IsOptional()
  @IsIn(CHECKLIST_VIEWS)
  view?: ChecklistView;
}

const LOCATION_PERMISSIONS = ['granted', 'denied', 'precise_off'] as const;

/** M06 "Start arrival evidence" (CHK-01). Queued offline and idempotent on clientCheckInId. */
export class CheckInDto {
  @ApiProperty({ format: 'uuid', description: 'Generated on the device per arrival; the idempotency key of the offline queue item.' })
  @IsUUID()
  clientCheckInId!: string;

  @ApiPropertyOptional({ type: CaptureFixDto, nullable: true, description: 'Fix from the high-accuracy stream, exactly as reported; null when there was none. Never replaced by the site pin.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaptureFixDto)
  fix?: CaptureFixDto | null;

  @ApiPropertyOptional({ enum: LOCATION_PERMISSIONS, default: 'granted' })
  @IsOptional()
  @IsIn(LOCATION_PERMISSIONS)
  locationPermission?: (typeof LOCATION_PERMISSIONS)[number];

  @ApiProperty({ description: 'Device time with its UTC offset, as recorded at the tap (e.g. 2026-12-17T08:36:12+11:00).' })
  @IsString()
  @Matches(ISO_WITH_OFFSET, { message: 'deviceTime must be ISO 8601 with an offset' })
  deviceTime!: string;

  @ApiPropertyOptional({ description: 'Unrounded geodesic distance the device computed to the pin version it held.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  distanceMDevice?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'site_pin_history id from the job package. Defaults to the confirmed pin.' })
  @IsOptional()
  @IsUUID()
  sitePinVersionId?: string;

  @ApiProperty({ description: 'Job revision (materialVersion) of the package the device held.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  jobVersion!: number;

  @ApiProperty({ enum: ['online', 'offline'] })
  @IsIn(['online', 'offline'])
  connectivity!: 'online' | 'offline';

  @ApiPropertyOptional({ description: '(device now) − (last server time + monotonic elapsed) in seconds, from the app’s server-time anchor (GET /field/time).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  clockDriftS?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Visit of the job the arrival belongs to (defaults to today’s booked visit).' })
  @IsOptional()
  @IsUUID()
  visitId?: string;
}

/** M09 / M30 site_review mode: "Request site review". */
export class SiteReviewRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Generated on the device; idempotency key of the queued request.' })
  @IsUUID()
  clientRequestId!: string;

  @ApiProperty({ enum: SITE_REVIEW_REASONS })
  @IsIn(SITE_REVIEW_REASONS)
  reason!: SiteReviewReason;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  note!: string;

  @ApiPropertyOptional({ type: CaptureFixDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaptureFixDto)
  fix?: CaptureFixDto | null;

  @ApiPropertyOptional({ description: 'Unrounded distance the device computed to its pin version.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  distanceMDevice?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Pin version the request is about (defaults to the confirmed pin).' })
  @IsOptional()
  @IsUUID()
  sitePinVersionId?: string;

  @ApiPropertyOptional({ description: 'Device time with offset when the request was raised.' })
  @IsOptional()
  @IsString()
  @Matches(ISO_WITH_OFFSET, { message: 'deviceTime must be ISO 8601 with an offset' })
  deviceTime?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'clientCheckInId of the arrival this request belongs to.' })
  @IsOptional()
  @IsUUID()
  checkInClientId?: string;

  @ApiPropertyOptional({ enum: ['online', 'offline'] })
  @IsOptional()
  @IsIn(['online', 'offline'])
  connectivity?: 'online' | 'offline';
}

export class DeviceSummaryRowDto {
  @ApiProperty({ maxLength: 40 })
  @IsString()
  @MaxLength(40)
  key!: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  captured!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  required!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  synced!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  held!: number;
}

export class DeviceSummaryDto {
  @ApiProperty({ type: [DeviceSummaryRowDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DeviceSummaryRowDto)
  rows!: DeviceSummaryRowDto[];

  @ApiProperty({ description: 'Items still in the device upload queue.' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  queueCount!: number;
}

/** M51 "Send to the office". */
export class FieldSubmissionDto {
  @ApiProperty({ format: 'uuid', description: 'Generated on the device; a replay returns the original submission.' })
  @IsUUID()
  clientSubmissionId!: string;

  @ApiProperty({ description: 'Device time with offset at the tap.' })
  @IsString()
  @Matches(ISO_WITH_OFFSET, { message: 'deviceTime must be ISO 8601 with an offset' })
  deviceTime!: string;

  @ApiProperty({ type: DeviceSummaryDto, description: 'Completeness the device computed offline (kept as evidence; the server re-validates).' })
  @ValidateNested()
  @Type(() => DeviceSummaryDto)
  deviceSummary!: DeviceSummaryDto;
}
