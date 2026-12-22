import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { EXPIRY_FILTERS } from '../catalogue.constants';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const toArray = ({ value }: { value: unknown }) => (value === undefined || value === null || value === '' ? undefined : Array.isArray(value) ? value : [value]);

/** Listing states a company can filter on (UI-CA-05). Unverified records are shown as pending verification. */
export const COMPANY_LISTING_STATUSES = ['active', 'expiring', 'pending_verification', 'expired', 'retired'] as const;
export type CompanyListingStatus = (typeof COMPANY_LISTING_STATUSES)[number];
export const DEFAULT_COMPANY_STATUSES: CompanyListingStatus[] = ['active', 'expiring', 'pending_verification'];

/** GET /catalogue/products and /catalogue/counts (company, read-only). */
export class CompanyProductQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  category?: (typeof EQUIPMENT_CATEGORIES)[number];

  @ApiPropertyOptional({ type: [String], description: 'Manufacturer names (repeat the parameter).' })
  @IsOptional()
  @Transform(toArray)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  manufacturer?: string[];

  @ApiPropertyOptional({ enum: COMPANY_LISTING_STATUSES, isArray: true, description: 'Default: active, expiring, pending_verification.' })
  @IsOptional()
  @Transform(toArray)
  @IsIn(COMPANY_LISTING_STATUSES, { each: true })
  listingStatus?: CompanyListingStatus[];

  @ApiPropertyOptional({ enum: EXPIRY_FILTERS, default: 'any', description: 'custom = expiryTo ("Before a date") and/or expiryFrom.' })
  @IsOptional()
  @IsIn(EXPIRY_FILTERS)
  expiry?: (typeof EXPIRY_FILTERS)[number];

  @ApiPropertyOptional({ example: '2027-01-01' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  expiryFrom?: string;

  @ApiPropertyOptional({ example: '2027-03-31' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  expiryTo?: string;

  /** Statuses and selectability are evaluated on this date (the installation date in the job wizard). Default today. */
  @ApiPropertyOptional({ example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  validOn?: string;
}

export class CompanyProductDetailQueryDto {
  @ApiProperty({ required: false, example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Use a date as YYYY-MM-DD.' })
  validOn?: string;
}
