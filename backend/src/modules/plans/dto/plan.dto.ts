import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BILLING_CYCLES, BILLING_TRIGGERS, JOB_TYPES, PLAN_STATUSES, RATE_ENTRY_UNITS } from '../../../database/schema';

/** S06 "Validity" options in months (default 12). */
export const VALIDITY_MONTH_OPTIONS = [1, 3, 6, 12, 24] as const;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Version terms shared by "create plan" (S06 /plans/new) and draft autosave (S06 PATCH). */
export class PlanTermsDto {
  @ApiPropertyOptional({ enum: VALIDITY_MONTH_OPTIONS, example: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsIn(VALIDITY_MONTH_OPTIONS, { message: 'Choose a validity of 1, 3, 6, 12 or 24 months.' })
  validityMonths?: number;

  /** S06 "User limit" (1–10,000); null clears it while drafting. */
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 10000, example: 25 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of users.' })
  @Min(1, { message: 'Enter a user limit between 1 and 10,000.' })
  @Max(10000, { message: 'Enter a user limit between 1 and 10,000.' })
  userLimit?: number | null;

  /** S06 "Included STCs" per subscription period. */
  @ApiPropertyOptional({ minimum: 0, maximum: 1000000, example: 0 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of STCs.' })
  @Min(0, { message: "Included STCs can't be negative." })
  @Max(1000000, { message: 'Enter at most 1,000,000 included STCs.' })
  includedUnits?: number;

  /** First day the version applies (YYYY-MM-DD, platform time zone); null clears it while drafting. */
  @ApiPropertyOptional({ type: String, format: 'date', nullable: true, example: '2027-01-01' })
  @IsOptional()
  @IsString()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  effectiveFrom?: string | null;

  @ApiPropertyOptional({ enum: BILLING_TRIGGERS, example: 'first_approved_export' })
  @IsOptional()
  @IsIn(BILLING_TRIGGERS, { message: 'Only "First approved export" is available in the pilot.' })
  billingTrigger?: string;

  /** S06 "Renewal". */
  @ApiPropertyOptional({ enum: BILLING_CYCLES, example: 'annual' })
  @IsOptional()
  @IsIn(BILLING_CYCLES)
  billingCycle?: string;

  /** S06 "Eligible job types" (at least one). */
  @ApiPropertyOptional({ enum: JOB_TYPES, isArray: true, example: ['PV', 'PVB'] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one job type.' })
  @ArrayMaxSize(JOB_TYPES.length)
  @IsIn(JOB_TYPES, { each: true, message: 'Battery-only and solar water heater jobs are outside the pilot.' })
  eligibleJobTypes?: string[];

  /** S06 "Overage": true = charge the plan rate per STC; false = block exports until credits are purchased. */
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  overageAllowed?: boolean;

  /** S06 "Feature flags": codes from GET /platform/feature-flags. */
  @ApiPropertyOptional({ type: [String], example: ['prepaid_credits'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  features?: string[];

  /** PV STC service fee per unit in whole cents (0–100,000). */
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, maximum: 100000, example: 40 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of cents. Fractional cents are not allowed.' })
  @Min(0, { message: "Rate can't be negative." })
  @Max(100000, { message: 'Enter at most 100,000 cents (A$1,000.00).' })
  pvRateCents?: number | null;

  /** Battery STC service fee per unit in whole cents (0–100,000). */
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, maximum: 100000, example: 40 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of cents. Fractional cents are not allowed.' })
  @Min(0, { message: "Rate can't be negative." })
  @Max(100000, { message: 'Enter at most 100,000 cents (A$1,000.00).' })
  batteryRateCents?: number | null;

  /** Unit the administrator typed the price in (S06 "Price unit"); stored values are always cents. */
  @ApiPropertyOptional({ enum: RATE_ENTRY_UNITS, example: 'cents' })
  @IsOptional()
  @IsIn(RATE_ENTRY_UNITS)
  enteredUnit?: string;

  /** Price per prepaid credit unit (C46); null = prepaid credits are not offered on this plan. */
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 100000, example: 40 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of cents. Fractional cents are not allowed.' })
  @Min(1, { message: 'Enter a credit price of at least 1 cent, or leave it empty.' })
  @Max(100000, { message: 'Enter at most 100,000 cents (A$1,000.00).' })
  creditUnitPriceCents?: number | null;
}

/** Draft fields including an optional name (PATCH). */
export class PlanVersionFieldsDto extends PlanTermsDto {
  /** S06 "Plan name" (2–40 characters, unique among non-archived plans ignoring case). */
  @ApiPropertyOptional({ minLength: 2, maxLength: 40, example: 'Growth' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 40, { message: 'Enter a plan name of 2 to 40 characters.' })
  name?: string;
}

/** POST /platform/plans: a new plan with its Draft v1 (S06 /plans/new). */
export class CreatePlanDto extends PlanTermsDto {
  @ApiProperty({ minLength: 2, maxLength: 40, example: 'Usage based' })
  @Transform(trim)
  @IsString({ message: 'Enter a plan name.' })
  @Length(2, 40, { message: 'Enter a plan name of 2 to 40 characters.' })
  name!: string;

  /** Optional card description (≤ 200 characters). */
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  description?: string;
}

/** PATCH /platform/plans/:planId/versions/:versionId (draft autosave). */
export class UpdatePlanVersionDto extends PlanVersionFieldsDto {
  /** rowVersion of the draft the client edited (409 STALE_VERSION when someone saved first). */
  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST /platform/plans/:planId/versions: a new draft copied from an existing version. */
export class CreatePlanVersionDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Version to copy; defaults to the active version (else the latest).' })
  @IsOptional()
  @IsUUID()
  basedOnVersionId?: string;
}

/** POST …/versions/:versionId/schedule (S06 "Schedule rate" modal). */
export class SchedulePlanVersionDto {
  @ApiProperty({ maxLength: 500, example: 'Rates held for 2027.' })
  @Transform(trim)
  @IsString({ message: 'Enter a change note.' })
  @Length(1, 500, { message: 'Enter a change note of up to 500 characters.' })
  changeNote!: string;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST …/versions/:versionId/cancel. */
export class CancelPlanVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500, example: 'Pricing decision deferred.' })
  @Transform(trim)
  @IsString({ message: 'Enter a reason.' })
  @Length(3, 500, { message: 'Enter a reason of 3 to 500 characters.' })
  reason!: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** DELETE …/versions/:versionId?rowVersion= (discard a draft). */
export class DiscardPlanVersionQueryDto {
  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/**
 * POST …/versions/:versionId/fee-preview. Quantities default to billing.feePreviewSample; rates and
 * included units default to the stored version (overrides preview unsaved draft values).
 */
export class FeePreviewDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 1000000, example: 65 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  pvUnits?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000000, example: 154 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  batteryUnits?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000, example: 40 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of cents. Fractional cents are not allowed.' })
  @Min(0, { message: "Rate can't be negative." })
  @Max(100000)
  pvRateCents?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100000, example: 40 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number of cents. Fractional cents are not allowed.' })
  @Min(0, { message: "Rate can't be negative." })
  @Max(100000)
  batteryRateCents?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000000, example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  includedUnits?: number;
}

/** GET /platform/plans?status= */
export class PlanListQueryDto {
  @ApiPropertyOptional({ enum: PLAN_STATUSES, description: 'Only plans in this status (archived plans are excluded unless asked for).' })
  @IsOptional()
  @IsIn(PLAN_STATUSES)
  status?: string;
}
