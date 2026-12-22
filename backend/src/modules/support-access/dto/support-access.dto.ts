import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { SUPPORT_GRANT_STATUSES, SUPPORT_SCOPE_TYPES } from '../../../database/schema';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);

export class ListSupportRequestsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: SUPPORT_GRANT_STATUSES })
  @IsOptional()
  @IsIn(SUPPORT_GRANT_STATUSES)
  status?: (typeof SUPPORT_GRANT_STATUSES)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  companyId?: string;
}

export class CreateSupportRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'Choose a company.' })
  companyId!: string;

  @ApiProperty({ example: 'SUP-081', description: 'Support case reference typed by staff: 2–5 capital letters, a hyphen and up to 8 digits.' })
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z]{2,5}-\d{1,8}$/, { message: 'Use a case reference like SUP-081.' })
  ticket!: string;

  @ApiProperty({ enum: SUPPORT_SCOPE_TYPES })
  @IsIn(SUPPORT_SCOPE_TYPES, { message: 'Choose a scope.' })
  scopeType!: (typeof SUPPORT_SCOPE_TYPES)[number];

  @ApiPropertyOptional({ example: 'SL-1048', description: 'Job number; required for One upload event and Job record.' })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(40)
  jobRef?: string;

  @ApiPropertyOptional({ description: 'Upload id or client asset id (One upload event only); default the job’s latest failed upload.' })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(120)
  uploadRef?: string;

  @ApiProperty({ example: 30, description: 'One of support.durationOptionsMinutes, at most support.maxDurationMinutes.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationMinutes!: number;

  @ApiProperty({ minLength: 10, maxLength: 500, example: 'Investigate a stalled upload for SL-1048' })
  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Describe the reason in at least 10 characters.' })
  @MaxLength(500)
  reason!: string;
}

export class EndSupportAccessDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CompanyListSupportRequestsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['pending', 'granted', 'declined', 'expired', 'revoked', 'ended', 'withdrawn'] })
  @IsOptional()
  @IsIn(['pending', 'granted', 'declined', 'expired', 'revoked', 'ended', 'withdrawn'])
  status?: string;
}

export class DecideSupportRequestDto {
  @ApiPropertyOptional({ maxLength: 500, description: 'Optional reason shown to platform support.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}
