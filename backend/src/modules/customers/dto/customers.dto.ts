import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CUSTOMER_CONTACT_CHANNELS, CUSTOMER_MISSING_CHANNEL_REASONS, CUSTOMER_TYPES, SITE_PIN_SOURCES } from '../../../database/schema/work';

const toArray = ({ value }: { value: unknown }) => (value === undefined || value === null || value === '' ? undefined : Array.isArray(value) ? value : [value]);

export class MissingChannelReasonDto {
  @ApiProperty({ enum: CUSTOMER_MISSING_CHANNEL_REASONS })
  @IsIn(CUSTOMER_MISSING_CHANNEL_REASONS)
  code!: (typeof CUSTOMER_MISSING_CHANNEL_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 200, description: 'Required for "other".' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class MissingChannelReasonsDto {
  @ApiPropertyOptional({ type: MissingChannelReasonDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => MissingChannelReasonDto)
  phone?: MissingChannelReasonDto | null;

  @ApiPropertyOptional({ type: MissingChannelReasonDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => MissingChannelReasonDto)
  mobile?: MissingChannelReasonDto | null;

  @ApiPropertyOptional({ type: MissingChannelReasonDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => MissingChannelReasonDto)
  email?: MissingChannelReasonDto | null;
}

/** Customer fields (C03 customer block, UI-CA-03 "Edit details"). Absent = unchanged, null = cleared. */
export class CustomerFieldsDto {
  @ApiPropertyOptional({ enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  type?: (typeof CUSTOMER_TYPES)[number];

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

  @ApiPropertyOptional({ type: String, nullable: true, description: '11 digits, spaces ignored; ATO check digit.' })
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

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Australian phone, e.g. (03) 5550 0110.' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Australian mobile, e.g. 0491 570 006.' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  mobile?: string | null;

  @ApiPropertyOptional({ type: MissingChannelReasonsDto, nullable: true })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => MissingChannelReasonsDto)
  missingChannelReasons?: MissingChannelReasonsDto | null;

  @ApiPropertyOptional({ enum: CUSTOMER_CONTACT_CHANNELS, nullable: true })
  @IsOptional()
  @IsIn(CUSTOMER_CONTACT_CHANNELS)
  preferredChannel?: (typeof CUSTOMER_CONTACT_CHANNELS)[number] | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

/** PATCH /customers/:customerId */
export class UpdateCustomerDto extends CustomerFieldsDto {
  @ApiProperty({ example: 3, description: 'rowVersion of the customer you edited (409 STALE_VERSION when it changed).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST /customers/:customerId/archive and /restore */
export class ArchiveCustomerDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Kept in the audit history.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export const CUSTOMER_ARCHIVE_FILTERS = ['active', 'archived', 'all'] as const;

export const CUSTOMER_RECENT_FILTERS = ['any', '30', '90', '365', 'none'] as const;

/** GET /customers (C32) */
export class CustomerQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  type?: (typeof CUSTOMER_TYPES)[number];

  @ApiPropertyOptional({ type: [String], description: 'Suburbs (repeat the parameter).' })
  @IsOptional()
  @Transform(toArray)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  suburbs?: string[];

  @ApiPropertyOptional({ enum: CUSTOMER_RECENT_FILTERS, description: 'Jobs created in the last N days; none = no jobs.' })
  @IsOptional()
  @IsIn(CUSTOMER_RECENT_FILTERS)
  recent?: (typeof CUSTOMER_RECENT_FILTERS)[number];

  @ApiPropertyOptional({ enum: CUSTOMER_ARCHIVE_FILTERS, default: 'active' })
  @IsOptional()
  @IsIn(CUSTOMER_ARCHIVE_FILTERS)
  archived?: (typeof CUSTOMER_ARCHIVE_FILTERS)[number];
}

export class SuburbQueryDto {
  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

/** POST /customers/match (values in the body, never in URLs). */
export class MatchCustomerDto {
  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  mobile?: string;

  @ApiPropertyOptional({ maxLength: 254 })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Customer already linked to the draft (excluded from the matches).' })
  @IsOptional()
  @IsUUID()
  excludeCustomerId?: string;
}

/** POST /sites/:siteId/pin (C04 "Confirm pin"). */
export class ConfirmPinDto {
  @ApiProperty({ example: -37.9091 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 144.9924 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({ enum: SITE_PIN_SOURCES })
  @IsIn(SITE_PIN_SOURCES)
  source!: (typeof SITE_PIN_SOURCES)[number];

  @ApiProperty({ example: 0, description: 'The pin version shown on screen (409 STALE_VERSION when it changed).' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedPinVersion!: number;

  @ApiPropertyOptional({ maxLength: 500, description: 'Required when the site belongs to an assigned job.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class GeoSuggestionQueryDto {
  @ApiProperty({ minLength: 3, maxLength: 120 })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  q!: string;

  @ApiPropertyOptional({ maxLength: 100, description: 'Client session token, grouping one address search for billing providers.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9-]+$/)
  sessionToken?: string;
}

export class GeoDetailsQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9-]+$/)
  sessionToken?: string;
}
