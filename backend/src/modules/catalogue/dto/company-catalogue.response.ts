import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { PRODUCT_SOURCES, SERIAL_UNITS } from '../../../database/schema/master';
import { COMPANY_LISTING_STATUSES } from './company-catalogue.dto';

export const SELECTABILITY_STATES = ['selectable', 'pending_verification', 'expiring', 'expired', 'not_yet_approved', 'retired', 'licence_required'] as const;

/** Whether a job can use the product on the evaluated date (C05 wizard). */
export class ProductSelectability {
  @ApiProperty()
  selectable!: boolean;

  @ApiProperty({ enum: SELECTABILITY_STATES })
  state!: (typeof SELECTABILITY_STATES)[number];

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Listing expires on 03 Jun 2028.' })
  reason!: string | null;
}

export class CompanyProductItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  category!: string;

  @ApiProperty()
  manufacturer!: string;

  @ApiProperty()
  brand!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  series!: string | null;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  variant!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  listingId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  panelW!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  nominalAcKw!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  nominalKwh!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  usableKwh!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  approvedOn!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  expiresOn!: string | null;

  /** Listing state on validOn (unverified is reported as pending_verification). */
  @ApiProperty({ enum: COMPANY_LISTING_STATUSES })
  status!: string;

  @ApiProperty({ example: 3 })
  revisionNo!: number;

  @ApiProperty({ format: 'uuid', description: 'Current revision id (snapshotted by job equipment lines).' })
  revisionId!: string;

  @ApiProperty({ type: ProductSelectability })
  selectability!: ProductSelectability;
}

export class CompanyProductPage extends PagedResponse<CompanyProductItem> {
  @ApiProperty({ type: [CompanyProductItem] })
  items!: CompanyProductItem[];

  @ApiProperty({ example: '2026-12-19' })
  validOn!: string;
}

export class CompanyProductDetail extends CompanyProductItem {
  @ApiPropertyOptional({ enum: PRODUCT_SOURCES, nullable: true })
  source!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  mpptCount!: number | null;

  /** Shown only when the listing is verified (UI-CA-05). */
  @ApiPropertyOptional({ type: String, nullable: true })
  permittedDcLoadingPct!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  moduleCount!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  supportedConfiguration!: string | null;

  @ApiPropertyOptional({ enum: SERIAL_UNITS, nullable: true })
  serialUnit!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  serialExample!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastVerifiedOn!: string | null;

  /** Distinct jobs of the caller's company using this product (never the platform-wide figure). */
  @ApiProperty({ example: 4 })
  usedOnCompanyJobs!: number;

  @ApiProperty({ example: '2026-12-19' })
  validOn!: string;
}

export class CompanyCatalogueCounts {
  @ApiProperty()
  all!: number;

  @ApiProperty()
  panel!: number;

  @ApiProperty()
  inverter!: number;

  @ApiProperty()
  battery!: number;

  /** This company's model requests ("Your requests"). */
  @ApiProperty()
  requests!: number;

  /** Real (non-demo) products can be selected: an active product data licence with usage rights exists (BRD-p17-12). */
  @ApiProperty()
  selectionEnabled!: boolean;
}
