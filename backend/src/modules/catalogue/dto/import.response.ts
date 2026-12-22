import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { CATALOGUE_IMPORT_CHANGE_KINDS, CATALOGUE_IMPORT_COLUMNS, CATALOGUE_IMPORT_ISSUE_CODES, CATALOGUE_IMPORT_STATUSES } from '../../../database/schema/master';
import { PersonRef } from './product.response';

export class ImportCounts {
  @ApiProperty({ example: 82, description: 'Rows that insert a new product.' })
  new!: number;

  @ApiProperty({ example: 16 })
  revisions!: number;

  @ApiProperty({ example: 4 })
  unchanged!: number;

  @ApiProperty({ example: 2 })
  blocked!: number;
}

/** One file column in the S10 mapping table. */
export class ImportMappingRow {
  @ApiProperty({ example: 'Model code' })
  header!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'AX-500' })
  sample!: string | null;

  /** Current target: a catalogue column, "ignore", or null when not yet matched. */
  @ApiPropertyOptional({ type: String, nullable: true, enum: [...CATALOGUE_IMPORT_COLUMNS, 'ignore'] })
  field!: string | null;

  @ApiProperty({ description: 'The header matched a template column automatically.' })
  recognised!: boolean;
}

export class ImportRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'EQ-103' })
  reference!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  committedAt!: string | null;
}

/** Licence gate of publication (BRD-p17-12): live imports need an active product data licence with update rights. */
export class ImportLicenceState {
  @ApiProperty({ description: 'The batch publishes rows from a non-illustrative source (anything but Demo only).' })
  required!: boolean;

  @ApiProperty({ description: 'An active licence with update rights covers today.' })
  active!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Clean Energy Regulator product register' })
  sourceName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-06-30' })
  expiresOn!: string | null;
}

/** S10 / S24 batch. */
export class ImportDetail {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'EQ-104' })
  reference!: string;

  @ApiProperty({ example: 'equipment-december.csv' })
  fileName!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 18234 })
  fileSizeBytes!: number | null;

  @ApiProperty({ example: 'a3f1…', description: 'SHA-256 of the uploaded bytes.' })
  sourceHash!: string;

  @ApiProperty({ enum: CATALOGUE_IMPORT_STATUSES })
  status!: string;

  @ApiProperty({ example: 104 })
  totalRows!: number;

  @ApiProperty({ example: 3 })
  productTypeCount!: number;

  @ApiProperty({ type: ImportCounts })
  counts!: ImportCounts;

  /** Every header is mapped (S10 "columns matched"). */
  @ApiProperty()
  columnsMatched!: boolean;

  @ApiProperty({ type: [ImportMappingRow] })
  mapping!: ImportMappingRow[];

  @ApiProperty({ type: [String], example: ['Rated W'] })
  unrecognisedColumns!: string[];

  /** Unreadable file or row-limit message (status failed). */
  @ApiPropertyOptional({ type: String, nullable: true })
  failureReason!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  validatedAt!: string | null;

  /** The catalogue changed after validation: publishing returns 409 IMPORT_STALE until revalidated. */
  @ApiProperty()
  stale!: boolean;

  /** Another batch with the same file was already published (T02 replay). */
  @ApiPropertyOptional({ type: ImportRef, nullable: true })
  duplicateOf!: ImportRef | null;

  @ApiPropertyOptional({ type: ImportRef, nullable: true, description: 'The batch this corrected upload replaces.' })
  supersedes!: ImportRef | null;

  @ApiPropertyOptional({ type: ImportRef, nullable: true, description: 'The corrected upload that replaced this batch.' })
  supersededBy!: ImportRef | null;

  @ApiProperty({ type: ImportLicenceState })
  licence!: ImportLicenceState;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  uploadedBy!: PersonRef | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  committedBy!: PersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  committedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  cancelledAt!: string | null;

  @ApiProperty({ example: 2 })
  rowVersion!: number;
}

export class ImportListItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'EQ-104' })
  reference!: string;

  @ApiProperty()
  fileName!: string;

  @ApiProperty({ enum: CATALOGUE_IMPORT_STATUSES })
  status!: string;

  @ApiProperty()
  totalRows!: number;

  @ApiProperty({ type: ImportCounts })
  counts!: ImportCounts;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  uploadedBy!: PersonRef | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  committedAt!: string | null;
}

export class ImportPage extends PagedResponse<ImportListItem> {
  @ApiProperty({ type: [ImportListItem] })
  items!: ImportListItem[];
}

/** S10 "Rows needing attention" (also errors export). */
export class ImportIssueItem {
  @ApiProperty({ example: 17, description: 'Spreadsheet row number (header = row 1).' })
  rowNo!: number;

  @ApiProperty({ example: 'AX-500' })
  model!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'listing_id' })
  column!: string | null;

  @ApiProperty({ enum: CATALOGUE_IMPORT_ISSUE_CODES })
  code!: string;

  @ApiProperty({ example: 'Duplicate entry' })
  problem!: string;

  @ApiProperty({ example: 'Keep one approved row' })
  correction!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  originalValue!: string | null;

  @ApiProperty({ enum: ['error', 'warning'] })
  severity!: 'error' | 'warning';
}

export class ImportIssuePage extends PagedResponse<ImportIssueItem> {
  @ApiProperty({ type: [ImportIssueItem] })
  items!: ImportIssueItem[];
}

/** S24 "Product | Column | Previous | New". */
export class ImportChangeItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: CATALOGUE_IMPORT_CHANGE_KINDS })
  changeKind!: string;

  @ApiProperty({ example: 'BC-5' })
  productLabel!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  productId!: string | null;

  @ApiProperty({ example: 'usable_kwh' })
  columnName!: string;

  /** Display name: the CSV column, or "Status" / "Listing ID" for field labels. */
  @ApiProperty({ example: 'usable_kwh' })
  columnLabel!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '5.5' })
  previousValue!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '5' })
  newValue!: string | null;
}

export class ImportChangePage extends PagedResponse<ImportChangeItem> {
  @ApiProperty({ type: [ImportChangeItem] })
  items!: ImportChangeItem[];
}

/** S24 "Publish batch" result. */
export class ImportCommitResult {
  @ApiProperty({ format: 'uuid' })
  importId!: string;

  @ApiProperty({ example: 'EQ-104' })
  reference!: string;

  @ApiProperty({ format: 'date-time' })
  publishedAt!: string;

  @ApiProperty({ example: 84 })
  newProducts!: number;

  @ApiProperty({ example: 16 })
  revisions!: number;
}
