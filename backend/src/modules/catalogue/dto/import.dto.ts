import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CATALOGUE_IMPORT_COLUMNS, CATALOGUE_IMPORT_STATUSES } from '../../../database/schema/master';

/** POST /platform/catalogue/imports (multipart): the CSV plus the batch it corrects. */
export class ImportUploadDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'UTF-8 CSV with a header row (template columns).' })
  @IsOptional()
  file?: unknown;

  /** S10 "Upload corrected CSV": the earlier batch this file replaces (it becomes superseded). */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  supersedesImportId?: string;
}

export class ImportListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: CATALOGUE_IMPORT_STATUSES })
  @IsOptional()
  @IsIn(CATALOGUE_IMPORT_STATUSES)
  status?: (typeof CATALOGUE_IMPORT_STATUSES)[number];
}

export class ImportIssueQueryDto extends PageQueryDto {
  /** errors = blocking problems only; warnings = non-blocking findings only. */
  @ApiPropertyOptional({ enum: ['all', 'errors', 'warnings'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'errors', 'warnings'])
  severity?: 'all' | 'errors' | 'warnings';
}

export class ImportVersionDto {
  @ApiProperty({ example: 2, description: 'rowVersion of the batch as last read (409 STALE_VERSION when it moved).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** PUT /platform/catalogue/imports/:id/mapping (S10 "Apply mapping"). */
export class ImportMappingDto extends ImportVersionDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string', enum: [...CATALOGUE_IMPORT_COLUMNS, 'ignore'] },
    example: { 'Model code': 'model', 'Rated W': 'panel_w', Notes: 'ignore' },
    description: 'File header → catalogue column or "ignore", for every header of the file.',
  })
  @IsObject()
  columns!: Record<string, string>;
}

/** DELETE /platform/catalogue/imports/:id (S10 "Cancel"). */
export class CancelImportQueryDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
