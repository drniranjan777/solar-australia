import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { AU_STATES, IsAbn, IsAuPhone, IsAuPostcode } from '../../../common/validation/au';
import { COMPANY_PARTNER_KINDS, CUSTOMER_UPDATE_CHANNELS, JOB_TYPES, MESSAGE_CHANNELS, NOTIFICATION_LEAD_TIMES_MINUTES } from '../../../database/schema';
import { AU_TIMEZONES, CREDENTIAL_WARNING_MAX_DAYS, CREDENTIAL_WARNING_MIN_DAYS } from '../company-settings.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Blank strings clear optional fields (null), so a form can send every field. */
const blankToNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() || null : value);
const digitsOrNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, '') || null : value);

class VersionedDto {
  @ApiProperty({ example: 3, description: 'rowVersion from the last read (409 STALE_VERSION when someone saved first).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** PATCH /company/profile (C28 "Business details"). Legal name and ABN are platform-managed and not accepted. */
export class UpdateCompanyProfileDto extends VersionedDto {
  @ApiProperty({ minLength: 2, maxLength: 120, example: 'Bayline Solar' })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter a trading name of at least 2 characters.' })
  @MaxLength(120, { message: 'Use 120 characters or fewer.' })
  tradingName!: string;

  @ApiProperty({ enum: AU_STATES, example: 'VIC' })
  @IsIn(AU_STATES, { message: 'Choose a state or territory.' })
  state!: (typeof AU_STATES)[number];

  @ApiProperty({ enum: AU_TIMEZONES, example: 'Australia/Melbourne' })
  @IsIn(AU_TIMEZONES, { message: 'Choose an Australian time zone.' })
  timezone!: (typeof AU_TIMEZONES)[number];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 254, example: 'office@example.test' })
  @IsOptional()
  @Transform(lower)
  @ValidateIf((_o, v) => v !== null)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  officeEmail?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '(03) 5550 0100', description: 'Australian landline or mobile; stored in E.164.' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(20)
  @IsAuPhone({ message: 'Enter an Australian phone number, e.g. (03) 5550 0100.' })
  phone?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 160, example: '30 Bay Road' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(160)
  addressLine?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 80, example: 'Brighton' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(80)
  suburb?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '3186' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @IsAuPostcode({ message: 'Enter a 4-digit postcode.' })
  postcode?: string | null;

  @ApiProperty({ enum: CUSTOMER_UPDATE_CHANNELS, example: 'email_sms' })
  @IsIn(CUSTOMER_UPDATE_CHANNELS, { message: 'Choose how customers receive job updates.' })
  customerUpdateChannels!: (typeof CUSTOMER_UPDATE_CHANNELS)[number];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(120)
  contactName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 160, description: 'Name invoices are addressed to.' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(160)
  billingName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 254 })
  @IsOptional()
  @Transform(lower)
  @ValidateIf((_o, v) => v !== null)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  billingEmail?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 200, example: 'https://bayline.example.test' })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(200)
  @Matches(/^https?:\/\/[^\s]+\.[^\s]+$/i, { message: 'Enter a web address starting with https://.' })
  website?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid', description: 'Active retailer to pre-select on new jobs (company_partners kind retailer).' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID('all', { message: 'Choose a retailer from the list.' })
  defaultRetailerId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid', description: 'Active authorised partner to pre-select on new jobs.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID('all', { message: 'Choose a partner from the list.' })
  defaultPartnerId?: string | null;
}

/** PATCH /company/defaults (C28 "Job defaults"): company keys of companies.settings. */
export class UpdateCompanyDefaultsDto extends VersionedDto {
  @ApiPropertyOptional({ enum: JOB_TYPES, nullable: true, description: 'Job type pre-selected in the new-job wizard (pilot types only); null = none.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsIn(JOB_TYPES, { message: 'Choose an available job type.' })
  defaultJobType?: (typeof JOB_TYPES)[number] | null;

  @ApiPropertyOptional({ type: Boolean, description: 'Default for "COES required" on new jobs.' })
  @IsOptional()
  @IsBoolean()
  coesRequiredDefault?: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: CREDENTIAL_WARNING_MIN_DAYS, maximum: CREDENTIAL_WARNING_MAX_DAYS, description: 'Days before expiry a credential shows as Expiring; null = platform default.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number of days.' })
  @Min(CREDENTIAL_WARNING_MIN_DAYS, { message: `Enter at least ${CREDENTIAL_WARNING_MIN_DAYS} day.` })
  @Max(CREDENTIAL_WARNING_MAX_DAYS, { message: `Enter ${CREDENTIAL_WARNING_MAX_DAYS} days or fewer.` })
  credentialExpiryWarningDays?: number | null;

  @ApiPropertyOptional({ type: Boolean, description: 'Show team phone numbers on the field app team sheet (M33).' })
  @IsOptional()
  @IsBoolean()
  fieldShareTeamPhone?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: '08:00', description: 'Business hours opening time HH:MM (C07 arrival default, C31 day columns). Send both times, or both null to clear.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Enter a time as HH:MM.' })
  businessHoursStart?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '16:00', description: 'Business hours closing time HH:MM; later than the opening time.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Enter a time as HH:MM.' })
  businessHoursEnd?: string | null;
}

/** PUT /company/notification-policies/:eventKey (C28 notification modal). */
export class UpdateNotificationPolicyDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true, example: ['push', 'email'] })
  @IsIn(MESSAGE_CHANNELS, { each: true, message: 'Choose push, email or SMS.' })
  @ArrayMaxSize(MESSAGE_CHANNELS.length)
  channels!: Array<(typeof MESSAGE_CHANNELS)[number]>;

  @ApiPropertyOptional({ enum: NOTIFICATION_LEAD_TIMES_MINUTES, nullable: true, description: 'Due-task reminders only: minutes before the due time.' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Type(() => Number)
  @IsIn(NOTIFICATION_LEAD_TIMES_MINUTES, { message: 'Choose when the reminder is sent.' })
  leadTimeMinutes?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'rowVersion of the saved policy (omit or null when the defaults were shown).' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion?: number | null;
}

/** GET /company/partners */
export class PartnerListQueryDto {
  @ApiPropertyOptional({ enum: COMPANY_PARTNER_KINDS })
  @IsOptional()
  @IsIn(COMPANY_PARTNER_KINDS)
  kind?: (typeof COMPANY_PARTNER_KINDS)[number];

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'all'], default: 'all' })
  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status?: 'active' | 'inactive' | 'all';
}

/** POST /company/partners (BRD-p18-06: companies maintain their partner and retailer lists). */
export class CreatePartnerDto {
  @ApiProperty({ enum: COMPANY_PARTNER_KINDS })
  @IsIn(COMPANY_PARTNER_KINDS, { message: 'Choose partner or retailer.' })
  kind!: (typeof COMPANY_PARTNER_KINDS)[number];

  @ApiProperty({ minLength: 2, maxLength: 120, example: 'Southern Partners' })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter a name of at least 2 characters.' })
  @MaxLength(120, { message: 'Use 120 characters or fewer.' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '51824753556' })
  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_o, v) => v !== null)
  @IsAbn({ message: 'Enter a valid 11-digit ABN.' })
  abn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 254 })
  @IsOptional()
  @Transform(lower)
  @ValidateIf((_o, v) => v !== null)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  contactEmail?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(20)
  @IsAuPhone({ message: 'Enter an Australian phone number.' })
  contactPhone?: string | null;

  @ApiPropertyOptional({ type: Boolean, description: 'Make it the default of its kind (pre-selected on new jobs).' })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

/** PATCH /company/partners/:partnerId: rename, contacts, default, deactivate or reactivate. */
export class UpdatePartnerDto extends VersionedDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter a name of at least 2 characters.' })
  @MaxLength(120, { message: 'Use 120 characters or fewer.' })
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(digitsOrNull)
  @ValidateIf((_o, v) => v !== null)
  @IsAbn({ message: 'Enter a valid 11-digit ABN.' })
  abn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 254 })
  @IsOptional()
  @Transform(lower)
  @ValidateIf((_o, v) => v !== null)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  contactEmail?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(blankToNull)
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(20)
  @IsAuPhone({ message: 'Enter an Australian phone number.' })
  contactPhone?: string | null;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ enum: ['active', 'inactive'], description: 'inactive hides it from new jobs; existing jobs keep it.' })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

/** Multipart body of POST /company/branding/logo. */
export class LogoUploadDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'PNG or JPEG, at most 2 MB.' })
  @IsOptional()
  file?: unknown;

  @ApiProperty({ example: '3', description: 'Company rowVersion.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** DELETE /company/branding/logo?rowVersion= */
export class LogoRemoveQueryDto extends VersionedDto {}
