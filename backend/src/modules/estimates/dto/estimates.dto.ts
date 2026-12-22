import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AU_STATES } from '../../stc-rules/engine/types';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL_3 = /^\d{1,6}(\.\d{1,3})?$/;
const POSTCODE = /^\d{4}$/;
const MAX_CENTS = 100_000_000_00;

export const CALCULATOR_MODES = ['rules', 'quantities'] as const;
export type CalculatorMode = (typeof CALCULATOR_MODES)[number];
export const CALCULATOR_JOB_TYPES = ['PV', 'PVB'] as const;
export const RECONCILIATION_DECISIONS = ['approve', 'reject'] as const;

/** C20 "Recalculate": a new snapshot from the job's current inputs and the rules in force. */
export class RecalculateEstimateDto {
  @ApiPropertyOptional({ maxLength: 500, description: 'Why the estimate is recalculated (shown in the calculation log).' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** C20 "External values" modal. Never affects the quantity or the platform fee. */
export class ExternalValuesDto {
  @ApiProperty({ description: 'rowVersion of the estimate snapshot shown.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, description: 'Reference rate per STC in cents; null clears it.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  referenceRateCents?: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120, description: 'Where the reference rate comes from; required with a rate.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceSource?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, description: 'Installation price incl. GST in cents; null clears it.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  installationPriceInclGstCents?: number | null;
}

export class ComparisonQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Snapshot to compare with; defaults to the snapshot it replaced.' })
  @IsOptional()
  @IsUUID()
  against?: string;
}

/** BRD p11 manual reconciliation: externally verified quantities with a reason and source, for second review. */
export class ReconcileEstimateDto {
  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  pvStcs!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, description: 'Required for PV + battery jobs.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  batteryStcs?: number | null;

  @ApiProperty({ minLength: 10, maxLength: 1000 })
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason!: string;

  @ApiProperty({ minLength: 1, maxLength: 200, description: 'Source of the verified quantity, e.g. a registry record reference.' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  source!: string;
}

export class ReviewReconciliationDto {
  @ApiProperty({ enum: RECONCILIATION_DECISIONS })
  @IsIn(RECONCILIATION_DECISIONS)
  decision!: (typeof RECONCILIATION_DECISIONS)[number];

  @ApiPropertyOptional({ maxLength: 1000, description: 'Required to reject.' })
  @ValidateIf((o: ReviewReconciliationDto) => o.decision === 'reject')
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason?: string;
}

export class CalculatorContextQueryDto {
  @ApiPropertyOptional({ example: '2026-12-17', description: 'Installation date for the rule options (defaults to today in the company time zone).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'installationDate must be YYYY-MM-DD' })
  installationDate?: string;

  @ApiPropertyOptional({ enum: AU_STATES })
  @IsOptional()
  @IsIn(AU_STATES)
  state?: string;
}

/** UI-CA-10 inputs: from system details (rules) or verified quantities. */
export class CalculatorInputsDto {
  @ApiPropertyOptional({ enum: CALCULATOR_JOB_TYPES })
  @IsOptional()
  @IsIn(CALCULATOR_JOB_TYPES)
  jobType?: (typeof CALCULATOR_JOB_TYPES)[number];

  @ApiPropertyOptional({ example: '2026-12-17' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'installationDate must be YYYY-MM-DD' })
  installationDate?: string;

  @ApiPropertyOptional({ example: '3186' })
  @IsOptional()
  @Matches(POSTCODE, { message: 'postcode must be four digits' })
  postcode?: string;

  @ApiPropertyOptional({ enum: AU_STATES })
  @IsOptional()
  @IsIn(AU_STATES)
  state?: string;

  @ApiPropertyOptional({ example: '11', description: 'kW DC, up to 3 decimals.' })
  @IsOptional()
  @Matches(DECIMAL_3, { message: 'pvCapacityKw must be a number with up to 3 decimals' })
  pvCapacityKw?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  deemingYears?: number;

  @ApiPropertyOptional({ description: 'PV system class from the rule version’s valid inputs.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  systemClass?: string;

  @ApiPropertyOptional({ example: '30' })
  @IsOptional()
  @Matches(DECIMAL_3, { message: 'batteryUsableKwh must be a number with up to 3 decimals' })
  batteryUsableKwh?: string;

  @ApiPropertyOptional({ description: 'Battery configuration from the rule version’s valid inputs.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  batteryConfiguration?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  pvQuantity?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  batteryQuantity?: number;
}

export class CalculatorEstimateDto {
  @ApiProperty({ enum: CALCULATOR_MODES })
  @IsIn(CALCULATOR_MODES)
  mode!: CalculatorMode;

  @ApiProperty({ type: CalculatorInputsDto })
  @ValidateNested()
  @Type(() => CalculatorInputsDto)
  inputs!: CalculatorInputsDto;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, description: 'External value per STC in cents (illustrative).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  referenceRateCents?: number | null;
}
