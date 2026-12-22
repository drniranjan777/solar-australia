/**
 * Request DTOs of the S07 STC rules API. Shapes and formats are validated here (400 with dotted field
 * paths such as "parameters.capacityBands.1.upperKwh"); cross-row rules (contiguous bands, ratings for
 * every zone, last band = maximum) are reported on the version as validation issues and block
 * submission, so a draft can be saved while it is being completed.
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { STC_REVISION_REASONS, STC_ROUNDING_MODES, STC_RULE_VERSION_STATUSES, type StcRevisionReason, type StcRoundingMode, type StcRuleVersionStatus } from '../../../database/schema';
import { AU_STATES } from '../engine/types';

export const TECHNOLOGIES = ['pv', 'battery'] as const;
export type Technology = (typeof TECHNOLOGIES)[number];

const DECIMAL = /^\d{1,7}(\.\d{1,6})?$/;
const DECIMAL_MESSAGE = 'Enter a number such as 14 or 0.6 (no units, no commas).';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'Enter a date as YYYY-MM-DD.';
const POSTCODE = /^\d{4}$/;
const POSTCODE_MESSAGE = 'Enter a four-digit postcode (keep leading zeros, e.g. 0800).';

// ------------------------------------------------------------------ lists

export class ListRuleVersionsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: TECHNOLOGIES })
  @IsOptional()
  @IsIn(TECHNOLOGIES)
  technology?: Technology;

  @ApiPropertyOptional({ enum: STC_RULE_VERSION_STATUSES })
  @IsOptional()
  @IsIn(STC_RULE_VERSION_STATUSES)
  status?: StcRuleVersionStatus;
}

// ------------------------------------------------------------------ parameter tables

export class CapacityBandDto {
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(50) ordinal!: number;
  @ApiProperty({ example: '0' }) @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) lowerKwh!: string;
  @ApiProperty() @IsBoolean() lowerInclusive!: boolean;
  @ApiProperty({ example: '14' }) @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) upperKwh!: string;
  @ApiProperty({ example: '1.0000', description: 'Share of the full factor, 0–1.' })
  @IsString()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  factorShare!: string;
}

export class DateBandDto {
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(100) ordinal!: number;
  @ApiProperty({ example: '2026-05-01' }) @IsString() @Matches(ISO_DATE, { message: DATE_MESSAGE }) installedFrom!: string;
  @ApiProperty({ type: String, nullable: true, example: null })
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  installedTo!: string | null;
  @ApiProperty({ example: '6.8000' }) @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) factor!: string;
  @ApiProperty({ example: 'STCs per kWh' }) @IsString() @MaxLength(40) factorUnit!: string;
}

export class PostcodeZoneDto {
  @ApiProperty({ example: '3000' }) @IsString() @Matches(POSTCODE, { message: POSTCODE_MESSAGE }) postcodeFrom!: string;
  @ApiProperty({ example: '3999' }) @IsString() @Matches(POSTCODE, { message: POSTCODE_MESSAGE }) postcodeTo!: string;
  @ApiProperty({ example: 4 }) @IsInt() @Min(1) @Max(99) zone!: number;
}

export class ZoneRatingDto {
  @ApiProperty({ example: 4 }) @IsInt() @Min(1) @Max(99) zone!: number;
  @ApiProperty({ example: '1.185' }) @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) rating!: string;
  @ApiProperty({ example: 'MWh/kW' }) @IsString() @MaxLength(40) ratingUnit!: string;
}

export class DeemingPeriodDto {
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(100) ordinal!: number;
  @ApiProperty({ example: '2026-01-01' }) @IsString() @Matches(ISO_DATE, { message: DATE_MESSAGE }) installedFrom!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31' })
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  installedTo!: string | null;
  @ApiProperty({ example: 5 }) @IsInt() @Min(1) @Max(99) years!: number;
}

/** Parameter tables; the method decides which are used (unused tables are ignored and not stored). */
export class RuleParametersDto {
  @ApiPropertyOptional({ type: [PostcodeZoneDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => PostcodeZoneDto)
  postcodeZones?: PostcodeZoneDto[];

  @ApiPropertyOptional({ type: [ZoneRatingDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(99)
  @ValidateNested({ each: true })
  @Type(() => ZoneRatingDto)
  zoneRatings?: ZoneRatingDto[];

  @ApiPropertyOptional({ type: [DeemingPeriodDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DeemingPeriodDto)
  deemingPeriods?: DeemingPeriodDto[];

  @ApiPropertyOptional({ type: [CapacityBandDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CapacityBandDto)
  capacityBands?: CapacityBandDto[];

  @ApiPropertyOptional({ type: [DateBandDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DateBandDto)
  dateBands?: DateBandDto[];
}

export class ValidInputsDto {
  @ApiPropertyOptional({ example: '100', description: 'PV: maximum eligible capacity in kW.' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  maxEligibleKw?: string;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  minUsableKwh?: string;

  @ApiPropertyOptional({ example: '50' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  maxUsableKwh?: string;

  @ApiPropertyOptional({ type: [String], example: ['ac_coupled', 'dc_coupled'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  configurations?: string[];

  @ApiPropertyOptional({ type: [String], description: 'PV system classes eligible under this version (BRD p11).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  systemClasses?: string[];

  @ApiPropertyOptional({ example: 4, description: 'PV: panel count below which the job wizard warns (BRD p3).' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  minPanelCount?: number;
}

// ------------------------------------------------------------------ versions

export class CreateRuleVersionDto {
  @ApiProperty({ enum: TECHNOLOGIES })
  @IsIn(TECHNOLOGIES)
  technology!: Technology;

  /** Copy parameters, valid inputs, region, reference and fixtures from this version ("Based on"); blank when omitted. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  basedOnVersionId?: string;

  @ApiProperty({ enum: STC_REVISION_REASONS })
  @IsIn(STC_REVISION_REASONS)
  revisionReason!: StcRevisionReason;

  @ApiPropertyOptional({ maxLength: 500, description: 'Required when the reason is "other".' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  revisionNote?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;
}

export class UpdateRuleVersionDto {
  @ApiProperty({ description: 'rowVersion of the version you edited (409 STALE_VERSION when someone saved first).' })
  @IsInt()
  @Min(1)
  rowVersion!: number;

  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) name?: string;

  @ApiPropertyOptional({ type: [String], enum: AU_STATES, description: 'Empty = all of Australia.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsIn(AU_STATES, { each: true })
  regions?: string[];

  @ApiPropertyOptional({ example: '2026-05-01' })
  @IsOptional()
  @IsString()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  effectiveFrom?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  effectiveTo?: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  referenceSourceId?: string | null;

  @ApiPropertyOptional({ maxLength: 500, description: 'Citation within the source (document, calculator capture or page).' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  sourceReference?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }, { message: 'Enter a web address starting with https://' })
  @MaxLength(500)
  sourceUrl?: string | null;

  @ApiPropertyOptional({ enum: STC_ROUNDING_MODES }) @IsOptional() @IsIn(STC_ROUNDING_MODES) roundingMode?: StcRoundingMode;

  @ApiPropertyOptional({ description: '"Rounding confirmed against the reference". Changing the rounding mode clears it.' })
  @IsOptional()
  @IsBoolean()
  roundingConfirmed?: boolean;

  @ApiPropertyOptional({ enum: STC_REVISION_REASONS }) @IsOptional() @IsIn(STC_REVISION_REASONS) revisionReason?: StcRevisionReason;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) revisionNote?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) changeNote?: string | null;

  @ApiPropertyOptional({ description: 'Illustrative demo values: never serve real estimates in production.' })
  @IsOptional()
  @IsBoolean()
  isIllustrative?: boolean;

  @ApiPropertyOptional({ type: RuleParametersDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RuleParametersDto)
  parameters?: RuleParametersDto;

  @ApiPropertyOptional({ type: ValidInputsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ValidInputsDto)
  validInputs?: ValidInputsDto;
}

export class SubmitRuleVersionDto {
  @ApiProperty() @IsInt() @Min(1) rowVersion!: number;
}

export const APPROVAL_INPUTS = ['approve', 'return'] as const;
export type ApprovalInput = (typeof APPROVAL_INPUTS)[number];

export class RuleApprovalDto {
  @ApiProperty({ enum: APPROVAL_INPUTS })
  @IsIn(APPROVAL_INPUTS)
  decision!: ApprovalInput;

  @ApiPropertyOptional({ maxLength: 1000, description: 'Required to return a version.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class RetireRuleVersionDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @IsNotEmpty({ message: 'Enter the reason for retiring this version.' })
  @MaxLength(500)
  reason!: string;
}

// ------------------------------------------------------------------ fixtures

export class FixtureInputsDto {
  @ApiProperty({ example: '2026-05-01' }) @IsString() @Matches(ISO_DATE, { message: DATE_MESSAGE }) installationDate!: string;

  @ApiPropertyOptional({ example: '3186' }) @IsOptional() @IsString() @Matches(POSTCODE, { message: POSTCODE_MESSAGE }) postcode?: string;

  @ApiPropertyOptional({ example: '11' }) @IsOptional() @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) capacityKw?: string;

  @ApiPropertyOptional({ example: '14.00' }) @IsOptional() @IsString() @Matches(DECIMAL, { message: DECIMAL_MESSAGE }) usableKwh?: string;

  @ApiPropertyOptional({ example: 'dc_coupled' }) @IsOptional() @IsString() @MaxLength(60) configuration?: string;

  @ApiPropertyOptional({ example: 5 }) @IsOptional() @IsInt() @Min(1) @Max(99) deemingYears?: number;

  @ApiPropertyOptional({ example: 'grid_connected' }) @IsOptional() @IsString() @MaxLength(60) systemClass?: string;
}

export class CreateFixtureDto {
  @ApiProperty({ maxLength: 160, example: 'Usable 14.00 kWh • installed 01/05/2026' })
  @IsString()
  @IsNotEmpty({ message: 'Enter a name for the fixture.' })
  @MaxLength(160)
  name!: string;

  @ApiProperty({ type: FixtureInputsDto })
  @ValidateNested()
  @Type(() => FixtureInputsDto)
  inputs!: FixtureInputsDto;

  @ApiProperty({ description: 'Whole STCs from the reference calculator.', example: 95 })
  @IsInt({ message: 'Enter the expected STCs as a whole number.' })
  @Min(0)
  @Max(10_000_000)
  expectedStcs!: number;

  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() referenceSourceId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Date the reference result was captured.' })
  @IsOptional()
  @IsString()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  referenceCapturedOn?: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'Evidence note or citation for the expected result.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  source?: string;
}

// ------------------------------------------------------------------ reference sources

export class CreateReferenceSourceDto {
  @ApiProperty({ maxLength: 160, example: 'CER entitlements' })
  @IsString()
  @IsNotEmpty({ message: 'Enter the name of the reference source.' })
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }, { message: 'Enter a web address starting with https://' })
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

export class UpdateReferenceSourceDto {
  @ApiProperty() @IsInt() @Min(1) rowVersion!: number;

  @ApiPropertyOptional({ maxLength: 160 }) @IsOptional() @IsString() @IsNotEmpty() @MaxLength(160) name?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] }, { message: 'Enter a web address starting with https://' })
  @MaxLength(500)
  url?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}
