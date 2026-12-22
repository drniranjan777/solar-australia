import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATA_EXPORT_STATUSES, type DataExportStatus } from '../../../database/schema';

export class DataExportsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: DATA_EXPORT_STATUSES })
  @IsOptional()
  @IsIn(DATA_EXPORT_STATUSES)
  status?: DataExportStatus;
}
