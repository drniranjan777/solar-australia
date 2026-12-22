import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { QUARANTINE_STATUSES, type QuarantineStatus } from '../../../database/schema';

export class QuarantineQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: QUARANTINE_STATUSES, default: 'quarantined' })
  @IsOptional()
  @IsIn(QUARANTINE_STATUSES)
  status?: QuarantineStatus;
}

export class DeleteQuarantinedFileDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why the file is deleted (kept in the audit history).' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
