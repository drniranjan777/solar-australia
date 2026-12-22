import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { QUARANTINE_STATUSES, SCAN_ENGINES, SCAN_VERDICTS, SCANNED_SOURCE_TYPES } from '../../../database/schema';

export class QuarantinedFileItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ enum: SCANNED_SOURCE_TYPES })
  sourceType!: string;
  @ApiProperty({ format: 'uuid' })
  sourceId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  jobId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;
  @ApiProperty({ example: 'COES-1048.pdf' })
  fileName!: string;
  @ApiProperty({ example: 482133 })
  byteSize!: number;
  @ApiProperty({ type: String, nullable: true, description: 'Signature the engine named.' })
  signatureName!: string | null;
  @ApiProperty({ enum: QUARANTINE_STATUSES })
  status!: string;
  @ApiProperty({ format: 'date-time' })
  quarantinedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resolvedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  resolutionNote!: string | null;
  @ApiProperty()
  rowVersion!: number;
}

export class QuarantinePage extends PagedResponse<QuarantinedFileItem> {
  @ApiProperty({ type: [QuarantinedFileItem] })
  items!: QuarantinedFileItem[];
  @ApiProperty({ description: 'False = no malware engine is configured; only the built-in content checks run.' })
  engineConfigured!: boolean;
}

export class RescanResult {
  @ApiProperty({ enum: SCAN_VERDICTS })
  verdict!: string;
  @ApiProperty({ enum: SCAN_ENGINES })
  engine!: string;
  @ApiProperty({ type: String, nullable: true })
  engineVersion!: string | null;
  @ApiProperty({ format: 'date-time' })
  checkedAt!: string;
  @ApiProperty({ example: 'The scan found nothing. The document can be opened again.' })
  message!: string;
}
