import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import type { JobRole } from '../../../database/schema';

const SCHEDULE_ROLES = ['installer', 'technician', 'designer', 'electrician'] as const;

const toList = ({ value }: { value: unknown }) =>
  value === undefined || value === null || value === ''
    ? undefined
    : (Array.isArray(value) ? value : String(value).split(','))
        .map((v) => String(v).trim())
        .filter(Boolean);

/** C31 query: `?view=day|week&date=YYYY-MM-DD&roles=installer,electrician&memberIds=...`. */
export class ScheduleQueryDto {
  @ApiPropertyOptional({ enum: ['day', 'week'], default: 'day' })
  @IsOptional()
  @IsIn(['day', 'week'], { message: 'Choose day or week.' })
  view?: 'day' | 'week';

  @ApiPropertyOptional({ example: '2026-12-17', description: 'Default: today in the company time zone.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a date as YYYY-MM-DD.' })
  date?: string;

  @ApiPropertyOptional({ type: [String], enum: SCHEDULE_ROLES, description: 'Comma-separated job roles.' })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(SCHEDULE_ROLES, { each: true, message: 'Choose installer, technician, designer or electrician.' })
  roles?: JobRole[];

  @ApiPropertyOptional({ type: [String], description: 'Comma-separated membership ids.' })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true, message: 'Choose team members from the list.' })
  memberIds?: string[];
}
