import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { DATA_EXPORT_KINDS, DATA_EXPORT_STATUSES } from '../../../database/schema';

/** Body of the 202 answer of an export route when the export runs in the background. */
export class DataExportQueued {
  @ApiProperty({ format: 'uuid' })
  dataExportId!: string;
  @ApiProperty({ example: 'STC jobs' })
  name!: string;
  @ApiProperty({ example: 'Your export is being prepared. We’ll notify you when it’s ready.' })
  message!: string;
}

export class DataExportItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ enum: DATA_EXPORT_KINDS })
  kind!: string;
  @ApiProperty({ example: 'STC jobs' })
  name!: string;
  @ApiProperty({ enum: DATA_EXPORT_STATUSES })
  status!: string;
  @ApiProperty({ type: Number, nullable: true, example: 12480 })
  rowCount!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 1843200 })
  byteSize!: number | null;
  @ApiProperty({ type: String, nullable: true, example: 'stc-jobs-2026-12-21.csv' })
  fileName!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Plain reason of a failed export.' })
  failureMessage!: string | null;
  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;
  @ApiProperty({ description: 'The file can be downloaded now by this user.' })
  canDownload!: boolean;
}

export class DataExportPage extends PagedResponse<DataExportItem> {
  @ApiProperty({ type: [DataExportItem] })
  items!: DataExportItem[];
}

export class DataExportDownload {
  @ApiProperty({ description: 'Short-lived signed link (storage.signedUrlMinutes).' })
  url!: string;
  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}
