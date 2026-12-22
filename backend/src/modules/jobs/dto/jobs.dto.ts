import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { AU_STATES } from '../../../common/validation/au';
import { JOB_TYPES } from '../../../database/schema/_common';
import {
  CUSTOMER_TYPES,
  DEEMING_PERIOD_MODES,
  GRID_CONNECTION_TYPES,
  JOB_AUDIT_ISSUE_STATES,
  JOB_BUILDING_STATUSES,
  JOB_CANCEL_REASONS,
  JOB_CLASSIFICATIONS,
  JOB_MOUNTING_TYPES,
  JOB_PROPERTY_USES,
  JOB_STATUSES,
  SITE_PIN_SOURCES,
  WIZARD_STEPS,
} from '../../../database/schema/work';
import { CustomerFieldsDto } from '../../customers/dto/customers.dto';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const toArray = ({ value }: { value: unknown }) =>
  value === undefined || value === null || value === '' ? undefined : (Array.isArray(value) ? value : String(value).split(',')).map((v) => String(v).trim()).filter(Boolean);
const toBool = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

export const JOB_TABS = ['all', 'assigned', 'in_progress', 'review', 'corrections', 'approved', 'exported', 'drafts'] as const;
export type JobTab = (typeof JOB_TABS)[number];

/** Filters shared by the list, counts and CSV export (company-admin-1 §0.7). */
export class JobFiltersDto {
  @ApiPropertyOptional({ maxLength: 100, description: 'Free text: job number, reference, name, customer, suburb, postcode. Never put it in the address bar.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: JOB_TYPES })
  @IsOptional()
  @IsIn(JOB_TYPES)
  jobType?: (typeof JOB_TYPES)[number];

  @ApiPropertyOptional({ type: [String], description: 'Membership ids (any installer on the active team).' })
  @IsOptional()
  @Transform(toArray)
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  installerIds?: string[];

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date in the format YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date in the format YYYY-MM-DD.' })
  to?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(toArray)
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  partnerIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(toArray)
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  retailerIds?: string[];

  @ApiPropertyOptional({ enum: CUSTOMER_TYPES })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  clientType?: (typeof CUSTOMER_TYPES)[number];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(toArray)
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  accountManagerIds?: string[];

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  productVerified?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  installationVerified?: boolean;

  @ApiPropertyOptional({ enum: JOB_STATUSES, isArray: true, description: 'When present the list ignores the tab.' })
  @IsOptional()
  @Transform(toArray)
  @IsIn(JOB_STATUSES, { each: true })
  status?: Array<(typeof JOB_STATUSES)[number]>;

  @ApiPropertyOptional({ enum: JOB_AUDIT_ISSUE_STATES })
  @IsOptional()
  @IsIn(JOB_AUDIT_ISSUE_STATES)
  auditIssues?: (typeof JOB_AUDIT_ISSUE_STATES)[number];

  @ApiPropertyOptional({
    description: 'C01 "Action needed": jobs in correction or on hold, or with an active blocker review issue (the same predicate as the dashboard KPI).',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  actionNeeded?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'External registry status codes (platform setting jobs.externalStatusOptions).' })
  @IsOptional()
  @Transform(toArray)
  @Matches(/^[a-z][a-z0-9_]{0,39}$/, { each: true })
  @ArrayMaxSize(20)
  externalStatus?: string[];
}

export class JobListQueryDto extends JobFiltersDto {
  @ApiPropertyOptional({ enum: JOB_TABS, default: 'all' })
  @IsOptional()
  @IsIn(JOB_TABS)
  tab?: JobTab;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @ApiPropertyOptional({ example: 'installationDate:desc', description: 'installationDate | jobNumber | estimatedStcs | createdAt, with :asc or :desc' })
  @IsOptional()
  @Matches(/^(installationDate|jobNumber|estimatedStcs|createdAt|updatedAt):(asc|desc)$/, { message: 'sort must be installationDate, jobNumber, estimatedStcs, createdAt or updatedAt with :asc or :desc' })
  sort?: string;
}

export class JobExportQueryDto extends JobListQueryDto {
  @ApiPropertyOptional({ type: [String], description: 'Export only these jobs (selected rows).' })
  @IsOptional()
  @Transform(toArray)
  @IsUUID('all', { each: true })
  @ArrayMaxSize(500)
  ids?: string[];
}

export class SelectionSummaryDto {
  @ApiProperty({ type: [String], maxItems: 500 })
  @IsUUID('all', { each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  jobIds!: string[];
}

// ------------------------------------------------------------------ create and autosave
export class PreviousSystemDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ minimum: 1990 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1990)
  @Max(2100)
  installedYear?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  capacityKw?: number;
}

/** Job fields editable in C03, C04 (grid), C05 (battery answers) and C06. Absent = unchanged, null = cleared. */
export class JobFieldsDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  reference?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  partnerId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  retailerId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  accountManagerMembershipId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date', description: 'YYYY-MM-DD (the UI enters DD/MM/YYYY).' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  installationDate?: string | null;

  @ApiPropertyOptional({ enum: CUSTOMER_TYPES, nullable: true })
  @IsOptional()
  @IsIn(CUSTOMER_TYPES)
  clientType?: (typeof CUSTOMER_TYPES)[number] | null;

  @ApiPropertyOptional({ enum: GRID_CONNECTION_TYPES, nullable: true })
  @IsOptional()
  @IsIn(GRID_CONNECTION_TYPES)
  gridConnection?: (typeof GRID_CONNECTION_TYPES)[number] | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: '10 or 11 letters and digits.' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  nmi?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  meterNumber?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  gridApplicationRef?: string | null;

  @ApiPropertyOptional({ enum: JOB_CLASSIFICATIONS, nullable: true })
  @IsOptional()
  @IsIn(JOB_CLASSIFICATIONS)
  classification?: (typeof JOB_CLASSIFICATIONS)[number] | null;

  @ApiPropertyOptional({ type: PreviousSystemDto, nullable: true })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PreviousSystemDto)
  previousSystem?: PreviousSystemDto | null;

  @ApiPropertyOptional({ enum: JOB_BUILDING_STATUSES, nullable: true })
  @IsOptional()
  @IsIn(JOB_BUILDING_STATUSES)
  buildingStatus?: (typeof JOB_BUILDING_STATUSES)[number] | null;

  @ApiPropertyOptional({ enum: JOB_PROPERTY_USES, nullable: true })
  @IsOptional()
  @IsIn(JOB_PROPERTY_USES)
  propertyUse?: (typeof JOB_PROPERTY_USES)[number] | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 3, description: '3 = three or more storeys.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  storeys?: number | null;

  @ApiPropertyOptional({ enum: JOB_MOUNTING_TYPES, nullable: true })
  @IsOptional()
  @IsIn(JOB_MOUNTING_TYPES)
  mounting?: (typeof JOB_MOUNTING_TYPES)[number] | null;

  @ApiPropertyOptional({ enum: DEEMING_PERIOD_MODES, nullable: true })
  @IsOptional()
  @IsIn(DEEMING_PERIOD_MODES)
  deemingPeriodMode?: (typeof DEEMING_PERIOD_MODES)[number] | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  deemingPeriodYears?: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60, description: 'PV system class, one of rule-options pv.systemClasses (BRD p11).' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  pvSystemClass?: string | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  previousFailedClaim?: boolean | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  previousFailedClaimNotes?: string | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  multipleSystemsAtAddress?: boolean | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  meterBoxSeparate?: boolean | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  requiredBoardCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  coesRequired?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class CreateJobDto extends JobFieldsDto {
  @ApiProperty({ enum: JOB_TYPES })
  @IsIn(JOB_TYPES)
  jobType!: (typeof JOB_TYPES)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'Existing customer to link (C03 "Use existing customer").' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class BatteryAnswersDto {
  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  aggregatedControl?: boolean | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  defaultsChanged?: boolean | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  changedSettings?: string | null;
}

export class UpdateJobDto extends JobFieldsDto {
  @ApiProperty({ example: 3, description: 'The job version you edited (409 STALE_VERSION when it changed).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ enum: JOB_TYPES, description: 'Switching PV + battery → PV needs removeBatteryLines when battery lines exist.' })
  @IsOptional()
  @IsIn(JOB_TYPES)
  jobType?: (typeof JOB_TYPES)[number];

  @ApiPropertyOptional({ type: BatteryAnswersDto, description: 'C05 battery questions (applied to every battery line).' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BatteryAnswersDto)
  battery?: BatteryAnswersDto;

  @ApiPropertyOptional({ description: 'Confirms removal of battery lines when switching to PV.' })
  @IsOptional()
  @IsBoolean()
  removeBatteryLines?: boolean;

  @ApiPropertyOptional({ enum: WIZARD_STEPS, description: 'Step the user is on (recorded as visited).' })
  @IsOptional()
  @IsIn(WIZARD_STEPS)
  wizardStep?: (typeof WIZARD_STEPS)[number];

  @ApiPropertyOptional({ maxLength: 1000, description: 'Required for a material change after assignment (C09 "Edit this job?").' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class CancelJobDto {
  @ApiProperty({ enum: JOB_CANCEL_REASONS })
  @IsIn(JOB_CANCEL_REASONS)
  reason!: (typeof JOB_CANCEL_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 500, description: 'Required for "other".' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class PutJobCustomerDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Link an existing customer (the draft site is detached when it belongs to another customer).' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ type: CustomerFieldsDto, description: 'Create the draft customer, or update the linked one.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CustomerFieldsDto)
  customer?: CustomerFieldsDto;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class PostalAddressDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  line1!: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  line2?: string;

  @ApiProperty({ maxLength: 60 })
  @IsString()
  @MaxLength(60)
  suburb!: string;

  @ApiProperty({ enum: AU_STATES })
  @IsIn(AU_STATES)
  state!: (typeof AU_STATES)[number];

  @ApiProperty({ example: '3186' })
  @IsString()
  @MaxLength(4)
  postcode!: string;
}

export class PinPlacementDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({ enum: SITE_PIN_SOURCES })
  @IsIn(SITE_PIN_SOURCES)
  source!: (typeof SITE_PIN_SOURCES)[number];
}

export class PutJobSiteDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'Use another site of the job’s customer.' })
  @IsOptional()
  @IsUUID()
  siteId?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  unitType?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 10 })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  unitNumber?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 12 })
  @IsOptional()
  @IsString()
  @MaxLength(12)
  streetNumber?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  streetName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  streetType?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  suburb?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, enum: AU_STATES })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  state?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  postcode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Suggestion chosen from GET /geo/address-suggestions; the server looks up its point.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  placeId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  postalSameAsSite?: boolean;

  @ApiPropertyOptional({ type: PostalAddressDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => PostalAddressDto)
  postalAddress?: PostalAddressDto | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  accessNotes?: string | null;

  @ApiPropertyOptional({ type: PinPlacementDto, nullable: true, description: 'Unconfirmed pin placement; confirm with POST /sites/:siteId/pin.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PinPlacementDto)
  pin?: PinPlacementDto | null;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class AddEquipmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ minimum: 1, maximum: 9999 })
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number from 1.' })
  @Min(1, { message: 'Enter a whole number from 1.' })
  @Max(9999, { message: 'Enter a whole number up to 9,999.' })
  quantity!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class UpdateEquipmentDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 9999 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number from 1.' })
  @Min(1, { message: 'Enter a whole number from 1.' })
  @Max(9999, { message: 'Enter a whole number up to 9,999.' })
  quantity?: number;

  @ApiPropertyOptional({ description: 'Replace the snapshot with the product’s current catalogue revision.' })
  @IsOptional()
  @IsBoolean()
  refreshSnapshot?: boolean;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RemoveEquipmentQueryDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ExternalStatusDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ type: String, nullable: true, description: 'A code from platform setting jobs.externalStatusOptions; null clears it.' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,39}$/)
  status!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  externalReference?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
