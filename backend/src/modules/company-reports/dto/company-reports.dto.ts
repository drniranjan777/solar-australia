import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * C27 range on the installation date (BRD p5), inclusive, in the company time zone. Default month to
 * date; at most reports.operationsMaxRangeDays days ("Choose a range of up to 12 months.").
 */
export class OperationsQueryDto {
  @ApiPropertyOptional({ format: 'date', example: '2026-12-01' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date in the format YYYY-MM-DD.' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-12-17' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date in the format YYYY-MM-DD.' })
  to?: string;
}

/** C27 "Installation reports" (UI-12): installation date descending, 20 rows a page by default. */
export class InstallationsQueryDto extends OperationsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

/** C27 figures with a drill-down. */
export const OPERATIONS_MEASURES = ['submitted', 'first_pass', 'returned', 'exported', 'estimate_unavailable', 'incomplete_serials', 'upload_retries', 'jobs'] as const;
export type OperationsMeasure = (typeof OPERATIONS_MEASURES)[number];

export class OperationsJobsQueryDto extends InstallationsQueryDto {
  @ApiProperty({ enum: OPERATIONS_MEASURES })
  @IsIn(OPERATIONS_MEASURES)
  measure!: OperationsMeasure;

  @ApiPropertyOptional({ maxLength: 60, description: 'Return reason group; with measure=returned only.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  reason?: string;

  @ApiPropertyOptional({ maxLength: 36, description: 'Lead installer membership id, or "none" for jobs without one.' })
  @IsOptional()
  @Matches(/^(none|[0-9a-f-]{36})$/i)
  leadInstallerId?: string;
}
