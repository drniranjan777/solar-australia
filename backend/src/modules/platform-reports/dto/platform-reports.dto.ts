import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { JOB_TYPES, PILOT_BASELINE_STATUSES, PILOT_MEASURE_UNITS, PILOT_MEASURES } from '../../../database/schema';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Filters shared by S02 and S19 (all optional; persisted in the page URL). */
export class ReportFiltersDto {
  @ApiPropertyOptional({ type: String, format: 'date', description: 'First day, inclusive (platform time zone). Default: 1st of this month.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'Last day, inclusive. Default: today.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Plan: companies on it now; money and units priced by its rate versions.' })
  @IsOptional()
  @IsUUID()
  planId?: string;

  @ApiPropertyOptional({ enum: JOB_TYPES })
  @IsOptional()
  @IsIn(JOB_TYPES)
  jobType?: (typeof JOB_TYPES)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'One company (BRD p5 drill-down by company).' })
  @IsOptional()
  @IsUUID()
  companyId?: string;
}

/** S19 adds the counting basis (BRD p5: cash reports by transaction date, operational by installation date). */
export class PlatformReportFiltersDto extends ReportFiltersDto {
  @ApiPropertyOptional({ enum: ['transaction', 'installation'], default: 'transaction' })
  @IsOptional()
  @IsIn(['transaction', 'installation'])
  basis?: 'transaction' | 'installation';
}

export class SeriesQueryDto extends ReportFiltersDto {
  @ApiPropertyOptional({ enum: ['day', 'week', 'month'], description: 'Default: day up to 62 days, week up to 6 months, month beyond.' })
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  interval?: 'day' | 'week' | 'month';
}

export class CompanyActivityQueryDto extends ReportFiltersDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 20, default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

export const COMPANY_REPORT_SORTS = [
  'code:asc',
  'code:desc',
  'tradingName:asc',
  'tradingName:desc',
  'paidUnits:asc',
  'paidUnits:desc',
  'serviceFees:asc',
  'serviceFees:desc',
  'validUntil:asc',
  'validUntil:desc',
  'status:asc',
  'status:desc',
] as const;

export class CompanyReportQueryDto extends PlatformReportFiltersDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 10;

  @ApiPropertyOptional({ enum: COMPANY_REPORT_SORTS, default: 'code:desc' })
  @IsOptional()
  @IsIn(COMPANY_REPORT_SORTS, { message: 'Choose a supported sort.' })
  sort?: (typeof COMPANY_REPORT_SORTS)[number];
}

export const REPORT_EXPORT_SECTIONS = ['companies', 'daily', 'rate-versions', 'reconciliation'] as const;

export class ReportExportQueryDto extends PlatformReportFiltersDto {
  @ApiProperty({ enum: REPORT_EXPORT_SECTIONS })
  @IsIn(REPORT_EXPORT_SECTIONS, { message: 'Choose what to export.' })
  section!: (typeof REPORT_EXPORT_SECTIONS)[number];
}

export class BaselineListQueryDto {
  @ApiPropertyOptional({ enum: PILOT_BASELINE_STATUSES })
  @IsOptional()
  @IsIn(PILOT_BASELINE_STATUSES)
  status?: (typeof PILOT_BASELINE_STATUSES)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;
}

/** POST /platform/reports/pilot-baselines (BRD p2-49: record a baseline for a pilot measure). */
export class RecordBaselineDto {
  @ApiProperty({ enum: PILOT_MEASURES })
  @IsIn(PILOT_MEASURES, { message: 'Choose a pilot measure.' })
  measure!: (typeof PILOT_MEASURES)[number];

  @ApiPropertyOptional({ maxLength: 80, description: 'Breakdown value, e.g. a return reason code.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  dimension?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Omit for a platform-wide baseline.' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiProperty({ type: String, format: 'date' })
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  periodStart!: string;

  @ApiProperty({ type: String, format: 'date' })
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  periodEnd!: string;

  @ApiProperty({ example: 82.5 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter a number with up to 4 decimal places.' })
  @Min(0)
  @Max(9_999_999_999)
  value!: number;

  @ApiProperty({ enum: PILOT_MEASURE_UNITS })
  @IsIn(PILOT_MEASURE_UNITS)
  unit!: (typeof PILOT_MEASURE_UNITS)[number];

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sampleSize?: number;

  @ApiProperty({ minLength: 3, maxLength: 500, example: 'S19 export for 01/11/2026–30/11/2026' })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Describe how the value was measured.' })
  @MaxLength(500)
  source!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DecideBaselineDto {
  @ApiPropertyOptional({ maxLength: 500, description: 'Required to reject.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
