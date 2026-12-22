import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { PRODUCT_SOURCES, PRODUCT_VERIFICATION_STATUSES, SERIAL_UNITS } from '../../../database/schema/master';
import { DISPLAY_STATUSES, EXPIRY_FILTERS } from '../catalogue.constants';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_BLANK = /\S/;
const toArray = ({ value }: { value: unknown }) => (value === undefined || value === null || value === '' ? undefined : Array.isArray(value) ? value : [value]);

/** S08 filters, shared by the list and the CSV export. */
export class ProductListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES, description: 'Tab: panel, inverter or battery (omit for all products).' })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  category?: (typeof EQUIPMENT_CATEGORIES)[number];

  @ApiPropertyOptional({ type: [String], description: 'Manufacturer names (repeat the parameter); exact match, case-insensitive.' })
  @IsOptional()
  @Transform(toArray)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  manufacturer?: string[];

  @ApiPropertyOptional({ enum: DISPLAY_STATUSES, isArray: true, description: 'S08 "Listing status" (repeat the parameter).' })
  @IsOptional()
  @Transform(toArray)
  @IsIn(DISPLAY_STATUSES, { each: true })
  listingStatus?: Array<(typeof DISPLAY_STATUSES)[number]>;

  @ApiPropertyOptional({ enum: EXPIRY_FILTERS, default: 'any' })
  @IsOptional()
  @IsIn(EXPIRY_FILTERS)
  expiry?: (typeof EXPIRY_FILTERS)[number];

  @ApiPropertyOptional({ example: '2027-01-01', description: 'With expiry=custom: first expiry date (inclusive).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  expiryFrom?: string;

  @ApiPropertyOptional({ example: '2027-03-31', description: 'With expiry=custom: last expiry date (inclusive).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  expiryTo?: string;
}

/** S09 "Identity and rating" fields. Type-specific fields that do not apply to the category are ignored. */
export class ProductFieldsDto {
  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  @IsIn(EQUIPMENT_CATEGORIES, { message: 'Choose a product type.' })
  category!: (typeof EQUIPMENT_CATEGORIES)[number];

  @ApiProperty({ maxLength: 80, example: 'Aurora Works', description: 'Stored exactly as typed.' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the manufacturer.' })
  @MaxLength(80)
  manufacturer!: string;

  @ApiProperty({ maxLength: 80, example: 'Aurora Works' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the brand.' })
  @MaxLength(80)
  brand!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 40, example: 'AX' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  series?: string | null;

  @ApiProperty({ maxLength: 60, example: 'AX-500', description: 'Exact model code: leading zeros, hyphens and case are kept.' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the model code.' })
  @MaxLength(60)
  model!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 40, example: 'AX5' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  variant?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60, example: 'DEMO-AX-500', description: 'Required for an active listing; unique across products.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  listingId?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 500, description: 'Panel output (W): above 0, at most 1,000, one decimal place.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 }, { message: 'Use at most one decimal place.' })
  @Min(0.1, { message: 'Enter an output above 0 W.' })
  @Max(1000, { message: 'Enter at most 1,000 W.' })
  panelW?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 10, description: 'Nominal AC output (kW): above 0, at most 200, three decimal places.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'Use at most three decimal places.' })
  @Min(0.001, { message: 'Enter an output above 0 kW.' })
  @Max(200, { message: 'Enter at most 200 kW.' })
  nominalAcKw?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 2 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number.' })
  @Min(1)
  @Max(12)
  mpptCount?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 133.3, description: 'Permitted DC loading (%), 100–200, only from a verified source.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 }, { message: 'Use at most one decimal place.' })
  @Min(100, { message: 'Enter a value from 100 to 200 %.' })
  @Max(200, { message: 'Enter a value from 100 to 200 %.' })
  permittedDcLoadingPct?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 5.2 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Use at most two decimal places.' })
  @Min(0.01, { message: 'Enter a capacity above 0 kWh.' })
  @Max(1000, { message: 'Enter at most 1,000 kWh.' })
  nominalKwh?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 5 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Use at most two decimal places.' })
  @Min(0.01, { message: 'Enter a capacity above 0 kWh.' })
  @Max(1000, { message: 'Enter at most 1,000 kWh.' })
  usableKwh?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 6 })
  @IsOptional()
  @IsInt({ message: 'Enter a whole number.' })
  @Min(1)
  @Max(1000)
  moduleCount?: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  supportedConfiguration?: string | null;

  @ApiPropertyOptional({ enum: SERIAL_UNITS, nullable: true })
  @IsOptional()
  @IsIn(SERIAL_UNITS)
  serialUnit?: (typeof SERIAL_UNITS)[number] | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 200, example: '^AX5[0-9]{9}$', description: 'Advisory serial format (regular expression).' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  serialPattern?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 60, example: 'AX5250384001' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  serialExample?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2025-06-03' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  approvedOn?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2028-06-03' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  expiresOn?: string | null;

  @ApiProperty({ enum: PRODUCT_SOURCES })
  @IsIn(PRODUCT_SOURCES, { message: 'Choose a data source.' })
  source!: (typeof PRODUCT_SOURCES)[number];

  /** S09 "Publication": Draft or Active. Retiring uses POST …/retire (reason required). */
  @ApiProperty({ enum: ['draft', 'active'] })
  @IsIn(['draft', 'active'], { message: 'Choose Draft or Active. Use Retire to retire a record.' })
  publication!: 'draft' | 'active';

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeNote?: string | null;
}

/** POST /platform/catalogue/products */
export class CreateProductDto extends ProductFieldsDto {
  /** Model request this product resolves (S08 "Create product"); the company is notified. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  modelRequestId?: string;
}

/** POST /platform/catalogue/products/:productId/revisions */
export class ReviseProductDto extends ProductFieldsDto {
  /** rowVersion of the product as loaded (409 STALE_VERSION when someone saved first). */
  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST /platform/catalogue/products/:productId/retire */
export class RetireProductDto {
  @ApiProperty({ minLength: 3, maxLength: 500, example: 'Listing expired on 10 May 2026.' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter a reason.' })
  @MinLength(3, { message: 'Enter a reason of at least 3 characters.' })
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** POST /platform/catalogue/products/:productId/verify (S09 "Mark verified"; a second person). */
export class VerifyProductDto {
  @ApiPropertyOptional({ enum: PRODUCT_VERIFICATION_STATUSES.filter((s) => s !== 'unverified'), default: 'verified', description: 'pending_verification records a source outage (BRD p6).' })
  @IsOptional()
  @IsIn(['verified', 'pending_verification'])
  outcome?: 'verified' | 'pending_verification';

  @ApiProperty({ example: '2026-12-15' })
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  verifiedOn!: string;

  @ApiProperty({ minLength: 3, maxLength: 200, example: 'Product register entry DEMO-AX-500, checked 15 Dec 2026' })
  @IsString()
  @Matches(NOT_BLANK, { message: 'Enter the source reference.' })
  @MinLength(3, { message: 'Enter the source reference.' })
  @MaxLength(200)
  sourceReference!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** Multipart fields of POST …/image (the file part is "file"). */
export class ProductImageUploadDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'PNG or JPEG, at most 5 MB.' })
  @IsOptional()
  file?: unknown;

  @ApiProperty({ example: '3' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
