import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES } from '../../../database/schema/_common';
import { PRODUCT_SOURCES, PRODUCT_STATUSES, PRODUCT_VERIFICATION_STATUSES, PRODUCT_VERSION_STATUSES, SERIAL_UNITS } from '../../../database/schema/master';
import { DISPLAY_STATUSES } from '../catalogue.constants';

export class PersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

/** One row of S08 "Product listings". Decimal values are strings exactly as stored ("500.00"). */
export class ProductListItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  category!: string;

  @ApiProperty({ example: 'Aurora Works' })
  manufacturer!: string;

  @ApiProperty({ example: 'Aurora Works' })
  brand!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'AX' })
  series!: string | null;

  @ApiProperty({ example: 'AX-500' })
  model!: string;

  @ApiProperty({ example: 'AX5', description: 'Empty string when the model has no variant.' })
  variant!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'DEMO-AX-500' })
  listingId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '500.00' })
  panelW!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '10.000' })
  nominalAcKw!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '5.200' })
  nominalKwh!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '5.000' })
  usableKwh!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2025-06-03' })
  approvedOn!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2028-06-03' })
  expiresOn!: string | null;

  @ApiProperty({ enum: PRODUCT_STATUSES })
  status!: string;

  @ApiProperty({ enum: PRODUCT_VERIFICATION_STATUSES })
  verificationStatus!: string;

  /** S08 status pill (precedence Retired → Draft → Expired → Unverified/Pending → Expiring → Active). */
  @ApiProperty({ enum: DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiProperty({ example: 3 })
  revisionNo!: number;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

/** Tab counts: products matching the search and filters, except the category. */
export class ProductCategoryCounts {
  @ApiProperty({ example: 643 })
  all!: number;

  @ApiProperty({ example: 316 })
  panel!: number;

  @ApiProperty({ example: 214 })
  inverter!: number;

  @ApiProperty({ example: 113 })
  battery!: number;
}

export class ProductPage extends PagedResponse<ProductListItem> {
  @ApiProperty({ type: [ProductListItem] })
  items!: ProductListItem[];

  @ApiProperty({ type: ProductCategoryCounts })
  counts!: ProductCategoryCounts;

  /** Open and in-review model requests (S08 "Model requests {n}"). */
  @ApiProperty({ example: 2 })
  openModelRequests!: number;
}

export class ManufacturerOption {
  @ApiProperty({ example: 'Aurora Works' })
  name!: string;

  @ApiProperty({ example: 2 })
  productCount!: number;
}

export class ManufacturerList {
  @ApiProperty({ type: [ManufacturerOption] })
  items!: ManufacturerOption[];
}

/** One immutable catalogue revision (S09; "View revisions"). */
export class ProductRevision {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 3 })
  revisionNo!: number;

  @ApiProperty({ enum: PRODUCT_VERSION_STATUSES })
  status!: string;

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

  @ApiPropertyOptional({ enum: PRODUCT_SOURCES, nullable: true })
  source!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  approvedOn!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  expiresOn!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  verifiedOn!: string | null;

  @ApiProperty({ enum: PRODUCT_VERIFICATION_STATUSES })
  verificationStatus!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '500.00' })
  panelW!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  nominalAcKw!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  mpptCount!: number | null;

  /** Permitted DC loading as a percentage ("133.3"), from the stored ratio. */
  @ApiPropertyOptional({ type: String, nullable: true, example: '133.3' })
  permittedDcLoadingPct!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  nominalKwh!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  usableKwh!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  moduleCount!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  supportedConfiguration!: string | null;

  @ApiPropertyOptional({ enum: SERIAL_UNITS, nullable: true })
  serialUnit!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  serialPattern!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  serialExample!: string | null;

  @ApiProperty({ description: 'The revision has a product image (GET …/image for a signed link).' })
  hasImage!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  changeNote!: string | null;

  /** Columns that differ from the previous revision (CSV column names, e.g. usable_kwh). */
  @ApiProperty({ type: [String], example: ['listing_id', 'verified_on'] })
  changedFields!: string[];

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  createdBy!: PersonRef | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  importId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'EQ-104' })
  importReference!: string | null;
}

export class ProductVerificationEntry {
  @ApiProperty({ enum: PRODUCT_VERIFICATION_STATUSES })
  outcome!: string;

  @ApiProperty({ example: '2026-12-15' })
  verifiedOn!: string;

  @ApiProperty()
  sourceReference!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty({ example: 3 })
  revisionNo!: number;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  recordedBy!: PersonRef | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

/** S09 product record. */
export class ProductDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: EQUIPMENT_CATEGORIES })
  category!: string;

  @ApiProperty()
  manufacturer!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: PRODUCT_STATUSES })
  status!: string;

  @ApiProperty({ enum: PRODUCT_VERIFICATION_STATUSES })
  verificationStatus!: string;

  @ApiProperty({ enum: DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-15' })
  lastVerifiedOn!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  retiredAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  retiredReason!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  retiredBy!: PersonRef | null;

  /** Distinct jobs (all companies, count only) whose equipment lines snapshot this product (S09 "Used on"). */
  @ApiProperty({ example: 81 })
  usedOnJobs!: number;

  @ApiProperty({ type: ProductRevision })
  currentRevision!: ProductRevision;

  @ApiPropertyOptional({ type: ProductVerificationEntry, nullable: true })
  lastVerification!: ProductVerificationEntry | null;

  /** Why the signed-in user cannot mark this revision verified (second-person rule), or null. */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'You saved this revision. Another administrator must verify it.' })
  verificationBlockedReason!: string | null;

  @ApiProperty({ example: 3 })
  rowVersion!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class ProductRevisionList {
  @ApiProperty({ type: [ProductRevision] })
  items!: ProductRevision[];
}

export class ProductVerificationList {
  @ApiProperty({ type: [ProductVerificationEntry] })
  items!: ProductVerificationEntry[];
}

/** Short-lived signed link ({ url, expiresAt }; CONVENTIONS §2.6). */
export class SignedLink {
  @ApiProperty({ example: 'https://…' })
  url!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}
