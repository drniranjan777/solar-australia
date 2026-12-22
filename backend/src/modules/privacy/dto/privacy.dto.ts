import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  LAWFUL_DISCLOSURE_CATEGORIES,
  type LawfulDisclosureCategory,
  PRIVACY_REQUEST_KINDS,
  PRIVACY_REQUEST_STATUSES,
  type PrivacyRequestKind,
  type PrivacyRequestStatus,
} from '../../../database/schema';

/** Channels and sources a person can choose; "system" and "retention" belong to the retention check. */
export const RECORDED_CHANNELS = ['email', 'phone', 'post', 'in_person'] as const;
export const RECORDED_SOURCES = ['customer', 'representative'] as const;

export class PrivacyRequestQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: PRIVACY_REQUEST_STATUSES })
  @IsOptional()
  @IsIn(PRIVACY_REQUEST_STATUSES)
  status?: PrivacyRequestStatus;

  @ApiPropertyOptional({ enum: PRIVACY_REQUEST_KINDS })
  @IsOptional()
  @IsIn(PRIVACY_REQUEST_KINDS)
  kind?: PrivacyRequestKind;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

/** Fields to correct; absent = unchanged, null = removed. Values are validated with the customer rules. */
export class PrivacyCorrectionDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  firstName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  organisationName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  abn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 254 })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  mobile?: string | null;
}

export class CreatePrivacyRequestDto {
  @ApiProperty({ enum: PRIVACY_REQUEST_KINDS })
  @IsIn(PRIVACY_REQUEST_KINDS)
  kind!: PrivacyRequestKind;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId!: string;

  @ApiProperty({ enum: RECORDED_SOURCES })
  @IsIn(RECORDED_SOURCES)
  source!: (typeof RECORDED_SOURCES)[number];

  @ApiProperty({ enum: RECORDED_CHANNELS })
  @IsIn(RECORDED_CHANNELS)
  receivedChannel!: (typeof RECORDED_CHANNELS)[number];

  @ApiProperty({ format: 'date-time', description: 'Not in the future.' })
  @IsISO8601({ strict: true })
  receivedAt!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  details?: string;

  @ApiPropertyOptional({ type: PrivacyCorrectionDto, description: 'Required for a correction, refused otherwise.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PrivacyCorrectionDto)
  correction?: PrivacyCorrectionDto;
}

export class PrivacyVersionDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class VerifyIdentityDto extends PrivacyVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'How identity was checked. Never document numbers.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  identityCheck!: string;
}

export class DecidePrivacyRequestDto extends PrivacyVersionDto {
  @ApiPropertyOptional({ maxLength: 1000, description: 'Required to reject or withdraw.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export const LEGAL_HOLD_STATES = ['active', 'released', 'all'] as const;

export class LegalHoldQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: LEGAL_HOLD_STATES, default: 'active' })
  @IsOptional()
  @IsIn(LEGAL_HOLD_STATES)
  state?: (typeof LEGAL_HOLD_STATES)[number];
}

export class PlaceLegalHoldDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Exactly one of customerId and jobId.' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  @ApiProperty({ minLength: 3, maxLength: 1000 })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;

  @ApiPropertyOptional({ maxLength: 120, description: 'Matter or case reference.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalReference?: string;
}

export class ReleaseLegalHoldDto extends PrivacyVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 1000 })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class RecordDisclosureDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'customerId, jobId or both.' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  @ApiProperty({ minLength: 2, maxLength: 200 })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  recipientOrganisation!: string;

  @ApiProperty({ minLength: 2, maxLength: 300, description: 'Authority as the requester stated it. Recorded, not assessed.' })
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  statedAuthority!: string;

  @ApiProperty({ enum: LAWFUL_DISCLOSURE_CATEGORIES, isArray: true })
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(LAWFUL_DISCLOSURE_CATEGORIES.length)
  @IsIn(LAWFUL_DISCLOSURE_CATEGORIES, { each: true })
  categories!: LawfulDisclosureCategory[];

  @ApiProperty({ minLength: 3, maxLength: 1000 })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  purpose!: string;

  @ApiProperty({ format: 'date', description: 'Not in the future.' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use a date in the format YYYY-MM-DD.' })
  disclosedOn!: string;

  @ApiProperty({ format: 'uuid', description: 'User who authorised it: another member holding privacy.approve.' })
  @IsUUID()
  authorisedByUserId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Entry this one corrects.' })
  @IsOptional()
  @IsUUID()
  correctsEntryId?: string;
}
