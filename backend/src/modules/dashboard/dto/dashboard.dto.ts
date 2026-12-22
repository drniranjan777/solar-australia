import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { JobFiltersDto } from '../../jobs/dto/jobs.dto';

/**
 * C01 range and C33 filters in dashboard mode (company-admin-1 §0.7): the same filters as the job list,
 * without the free-text search (never in the address bar) and the status list (the KPIs are status
 * buckets). `from`/`to` bound the installation date (BRD p5); the jobs-created chart applies them to the
 * creation date instead. Default range: month to date in the company time zone.
 */
export class DashboardQueryDto extends OmitType(JobFiltersDto, ['q', 'status'] as const) {}

export class AttentionQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 20, default: 4, description: 'C01 shows four items.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

export class SearchQueryDto {
  @ApiProperty({ minLength: 2, maxLength: 100, description: 'Search text (at least two characters). Never logged or kept as history.' })
  @IsString()
  @MinLength(2, { message: 'Type at least two characters to search.' })
  @MaxLength(100)
  q!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 10, default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  limit?: number;
}
