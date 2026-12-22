import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { MODEL_REQUEST_KINDS, MODEL_REQUEST_STATUSES } from '../../../database/schema/master';

const NOT_BLANK = /\S/;

/** POST /catalogue/model-requests (UI-CA-05, C05 "Request a missing model"). */
export class CreateModelRequestDto {
  @ApiPropertyOptional({ enum: MODEL_REQUEST_KINDS, default: 'missing' })
  @IsOptional()
  @IsIn(MODEL_REQUEST_KINDS)
  kind?: (typeof MODEL_REQUEST_KINDS)[number];

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  @IsIn(EQUIPMENT_CATEGORIES, { message: 'Choose a product type.' })
  category!: (typeof EQUIPMENT_CATEGORIES)[number];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  manufacturer?: string | null;

  @ApiProperty({ maxLength: 80, example: 'Baycell' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the brand.' })
  @MaxLength(80)
  brand!: string;

  @ApiProperty({ maxLength: 80, example: 'BC-7' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the model code.' })
  @MaxLength(80)
  model!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  variant?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  listingId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  /** Job of the caller's company that needs the model. */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  jobId?: string | null;

  /** Corrections: the catalogue record reported as wrong (required when kind = correction). */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  productId?: string | null;
}

export class ModelRequestListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: [...MODEL_REQUEST_STATUSES, 'pending'], description: '"pending" = open or in review.' })
  @IsOptional()
  @IsIn([...MODEL_REQUEST_STATUSES, 'pending'])
  status?: (typeof MODEL_REQUEST_STATUSES)[number] | 'pending';

  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  category?: (typeof EQUIPMENT_CATEGORIES)[number];
}

export class ModelRequestVersionDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST /platform/catalogue/model-requests/:id/decline (reason required, shown to the company). */
export class DeclineModelRequestDto extends ModelRequestVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500, example: 'This model is not on the approved product register.' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter a reason.' })
  @MinLength(3, { message: 'Enter a reason of at least 3 characters.' })
  @MaxLength(500)
  reason!: string;
}

/** POST /platform/catalogue/model-requests/:id/resolve: link the product that now covers the request. */
export class ResolveModelRequestDto extends ModelRequestVersionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
