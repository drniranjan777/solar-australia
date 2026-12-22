import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { MODEL_REQUEST_KINDS, MODEL_REQUEST_STATUSES } from '../../../database/schema/master';
import { PersonRef } from './product.response';

export class ModelRequestCompany {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;
}

/** A company's request for a missing or corrected model (S08 "Model requests", UI-CA-05). */
export class ModelRequestItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MR-0042' })
  reference!: string;

  @ApiProperty({ enum: MODEL_REQUEST_KINDS })
  kind!: string;

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  category!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  manufacturer!: string | null;

  @ApiProperty({ example: 'Baycell' })
  brand!: string;

  @ApiProperty({ example: 'BC-7' })
  model!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  variant!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  listingId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  jobId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  targetProductId!: string | null;

  @ApiProperty({ enum: MODEL_REQUEST_STATUSES })
  status!: string;

  /** Outcome shown to the company (decline reason or resolution note). */
  @ApiPropertyOptional({ type: String, nullable: true })
  resolutionNote!: string | null;

  /** Product created or corrected for the request ("View product"). */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  productId!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  requestedBy!: PersonRef | null;

  /** Requesting company (platform views only; null in company responses). */
  @ApiPropertyOptional({ type: ModelRequestCompany, nullable: true })
  company!: ModelRequestCompany | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  resolvedAt!: string | null;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class ModelRequestCounts {
  @ApiProperty({ example: 2 })
  open!: number;

  @ApiProperty({ example: 1 })
  in_review!: number;

  @ApiProperty({ example: 5 })
  added!: number;

  @ApiProperty({ example: 1 })
  rejected!: number;
}

export class ModelRequestPage extends PagedResponse<ModelRequestItem> {
  @ApiProperty({ type: [ModelRequestItem] })
  items!: ModelRequestItem[];

  @ApiProperty({ type: ModelRequestCounts })
  counts!: ModelRequestCounts;
}
