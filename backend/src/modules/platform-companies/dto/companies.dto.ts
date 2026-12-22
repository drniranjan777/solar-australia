import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { AU_STATES, IsAbn, IsAuState } from '../../../common/validation/au';
import { COMPANY_SUSPENSION_REASONS } from '../../../database/schema';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_MESSAGE = 'Enter a date as YYYY-MM-DD.';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Company time zones offered on S04/S22 (IANA). */
export const COMPANY_TIMEZONES = [
  'Australia/Melbourne',
  'Australia/Sydney',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Hobart',
  'Australia/Broken_Hill',
  'Australia/Lord_Howe',
  'Australia/Eucla',
] as const;

/** Reasons offered when creating a company (BRD-p15-23). */
export const CREATE_REASON_CODES = ['new_company', 'customer_request', 'correction', 'other'] as const;
/** Reasons offered by the S04 reason modal and renew/reactivate. */
export const CHANGE_REASON_CODES = ['renewal', 'plan_change', 'correction', 'customer_request', 'security', 'other'] as const;
export type ChangeReasonCode = (typeof CHANGE_REASON_CODES)[number];

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const digitsOnly = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, '') || undefined : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const csv = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : Array.isArray(value)
      ? value
      : undefined;

export class ListCompaniesQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Comma-separated plan ids.', example: 'b3c…,9f1…' })
  @IsOptional()
  @Transform(csv)
  @IsUUID('4', { each: true, message: 'Choose plans from the list.' })
  plan?: string[];

  @ApiPropertyOptional({ description: 'Comma-separated states (VIC,NSW).' })
  @IsOptional()
  @Transform(csv)
  @IsIn(AU_STATES, { each: true, message: 'Choose states from the list.' })
  state?: string[];

  @ApiPropertyOptional({ description: 'Comma-separated display statuses (active,expiring,invited,suspended,expired,archived). Archived companies are listed only when chosen.' })
  @IsOptional()
  @Transform(csv)
  @IsIn(['active', 'expiring', 'invited', 'suspended', 'expired', 'archived'], { each: true, message: 'Choose statuses from the list.' })
  status?: string[];
}

export class CompanyAdminInputDto {
  @ApiProperty({ example: 'Marcus Lee', maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter the administrator’s full name.' })
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: 'marcus@bayline.example' })
  @Transform(lower)
  @IsEmail({}, { message: 'Enter a valid work email.' })
  @MaxLength(254)
  email!: string;
}

export class CompanyProfileInputDto {
  @ApiProperty({ example: 'Bayline Solar Pty Ltd', maxLength: 160 })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter the legal name.' })
  @MaxLength(160)
  legalName!: string;

  @ApiProperty({ example: 'Bayline Solar', maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter the trading name.' })
  @MaxLength(120)
  tradingName!: string;

  @ApiPropertyOptional({ example: '51824753556', description: '11 digits (spaces ignored); ATO checksum.' })
  @IsOptional()
  @Transform(digitsOnly)
  @IsAbn()
  abn?: string;

  @ApiProperty({ enum: AU_STATES })
  @IsAuState()
  state!: string;

  @ApiProperty({ enum: COMPANY_TIMEZONES })
  @IsIn(COMPANY_TIMEZONES, { message: 'Choose a time zone from the list.' })
  timezone!: string;
}

export class CreateCompanyDto extends CompanyProfileInputDto {
  @ApiProperty({ type: CompanyAdminInputDto })
  @ValidateNested()
  @Type(() => CompanyAdminInputDto)
  admin!: CompanyAdminInputDto;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'Choose a plan.' })
  planId!: string;

  @ApiProperty({ example: '2026-07-01', description: 'At most 12 months ahead (staged rollout, BRD-p18-45).' })
  @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE })
  validFrom!: string;

  @ApiProperty({ example: '2027-06-30' })
  @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE })
  validUntil!: string;

  @ApiProperty({ enum: CREATE_REASON_CODES, description: 'Recorded change reason (BRD-p15-23).' })
  @IsIn(CREATE_REASON_CODES, { message: 'Choose a reason.' })
  reasonCode!: (typeof CREATE_REASON_CODES)[number];

  @ApiPropertyOptional({ maxLength: 500, description: 'Required when the reason is Other.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reasonNote?: string;

  @ApiPropertyOptional({ description: 'Create even though a similar company exists (after 409 POSSIBLE_DUPLICATE).' })
  @IsOptional()
  @IsBoolean()
  confirmDuplicate?: boolean;
}

export class SubscriptionInputDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4', { message: 'Choose a plan.' }) planId!: string;
  @ApiProperty({ example: '2026-07-01' }) @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE }) validFrom!: string;
  @ApiProperty({ example: '2027-06-30' }) @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE }) validUntil!: string;
}

export class ChangeReasonDto {
  @ApiProperty({ enum: CHANGE_REASON_CODES })
  @IsIn(CHANGE_REASON_CODES, { message: 'Choose a reason.' })
  code!: ChangeReasonCode;

  @ApiPropertyOptional({ maxLength: 500, description: 'Required for Other.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateCompanyDto {
  @ApiProperty({ type: CompanyProfileInputDto })
  @ValidateNested()
  @Type(() => CompanyProfileInputDto)
  company!: CompanyProfileInputDto;

  @ApiPropertyOptional({ type: SubscriptionInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SubscriptionInputDto)
  subscription?: SubscriptionInputDto;

  @ApiPropertyOptional({ type: CompanyAdminInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CompanyAdminInputDto)
  primaryAdmin?: CompanyAdminInputDto;

  @ApiPropertyOptional({ type: ChangeReasonDto, description: 'Required when the administrator, email, plan or dates change.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChangeReasonDto)
  reason?: ChangeReasonDto;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class SuspendCompanyDto {
  @ApiProperty({ enum: COMPANY_SUSPENSION_REASONS })
  @IsIn(COMPANY_SUSPENSION_REASONS, { message: 'Choose a reason.' })
  reason!: (typeof COMPANY_SUSPENSION_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 500, description: 'Internal note (platform only); required for Other.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ example: '2027-01-15', description: 'Review date, after today.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE })
  reviewOn?: string;

  @ApiPropertyOptional({ description: 'Sign everyone out now (security incidents; default on for them).' })
  @IsOptional()
  @IsBoolean()
  revokeSessions?: boolean;
}

export class ReactivateCompanyDto {
  @ApiProperty({ type: ChangeReasonDto })
  @ValidateNested()
  @Type(() => ChangeReasonDto)
  reason!: ChangeReasonDto;
}

export class RenewCompanyDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4', { message: 'Choose a plan.' }) planId!: string;

  @ApiProperty({ example: '2027-06-30' })
  @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE })
  validUntil!: string;

  @ApiProperty({ type: ChangeReasonDto })
  @ValidateNested()
  @Type(() => ChangeReasonDto)
  reason!: ChangeReasonDto;
}

export class ArchiveCompanyDto {
  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Enter a reason.' })
  @MinLength(5, { message: 'Enter a reason of at least 5 characters.' })
  @MaxLength(500)
  reason!: string;
}

export class UsageQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Calendar month (platform time zone); default the current month.' })
  @IsOptional()
  @Matches(MONTH, { message: 'Enter a month as YYYY-MM.' })
  month?: string;
}

export class PlanOptionsQueryDto {
  @ApiPropertyOptional({ example: '2026-12-19', description: 'Date the plan version must be effective on; default today.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: ISO_DATE_MESSAGE })
  on?: string;
}
