import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { DOCUMENT_GROUPS, type DocumentGroup } from '../document-rules';

const SHA256 = /^[0-9a-f]{64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLIENT_ID = /^[A-Za-z0-9_.:-]{8,100}$/;

export const REVIEW_OUTCOMES = ['pending', 'accepted', 'returned'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export const DOCUMENT_LIST_GROUPS = ['all', ...DOCUMENT_GROUPS] as const;
export const DOCUMENT_REVIEW_FILTERS = ['reviewed', 'pending', 'returned', 'superseded', 'scanning', 'blocked', 'current', 'all'] as const;

/** C17 / M52 step 1: open a direct upload for a new document version. */
export class OpenDocumentUploadDto {
  @ApiProperty({ maxLength: 200, example: 'COES-1048.pdf' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  fileName!: string;

  @ApiProperty({ example: 'application/pdf', description: 'Must be one of documents.allowedMimeTypes.' })
  @IsString()
  @MaxLength(100)
  mimeType!: string;

  @ApiProperty({ minimum: 1, description: 'Bytes; at most documents.maxSizeMb.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiProperty({ description: 'SHA-256 of the file, 64 lower-case hex characters, computed before sending.' })
  @Matches(SHA256, { message: 'sha256 must be 64 lower-case hex characters' })
  sha256!: string;

  @ApiProperty({ enum: DOCUMENT_GROUPS })
  @IsIn(DOCUMENT_GROUPS)
  group!: DocumentGroup;
}

/** M52 step 1: the field app also sends its offline document id. */
export class OpenFieldDocumentUploadDto extends OpenDocumentUploadDto {
  @ApiProperty({ description: 'Offline id of the queued document (8–100 characters); a replay resumes the same upload.' })
  @Matches(CLIENT_ID, { message: 'clientDocumentId must be 8–100 letters, digits or _ . : -' })
  clientDocumentId!: string;
}

export class UploadedPartDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  partNo!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  etag!: string;
}

class DocumentMetadataDto {
  @ApiProperty({ format: 'uuid', description: 'Upload session from POST …/documents/uploads.' })
  @IsUUID()
  uploadId!: string;

  @ApiProperty({ enum: DOCUMENT_GROUPS })
  @IsIn(DOCUMENT_GROUPS)
  group!: DocumentGroup;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Required for a CES form: 3–60 letters, digits, spaces, hyphens or slashes.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  certificateReference?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date', description: 'Required for a CES form; YYYY-MM-DD, not in the future.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string | null;

  @ApiPropertyOptional({ type: [UploadedPartDto], description: 'Multipart uploads: parts as the client saw them.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => UploadedPartDto)
  parts?: UploadedPartDto[];

  @ApiPropertyOptional({ minimum: 0, description: 'Upload attempts the client made (support measure).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  clientAttemptCount?: number;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientLastErrorCode?: string | null;
}

/** C17 / C34 upload mode: register the uploaded file as a new version (scan queued). */
export class RegisterDocumentDto extends DocumentMetadataDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120, description: 'Shown name; defaults to the file name.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid', description: 'Version this upload replaces (another group "Other" file). CES and STC forms continue their group series automatically.' })
  @IsOptional()
  @IsUUID()
  replacesDocumentId?: string | null;
}

/** M52 step 3. */
export class RegisterFieldDocumentDto extends DocumentMetadataDto {
  @ApiProperty({ description: 'Same offline id as the upload; a replay returns the same document.' })
  @Matches(CLIENT_ID, { message: 'clientDocumentId must be 8–100 letters, digits or _ . : -' })
  clientDocumentId!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid', description: 'Checklist task the upload satisfies (DOC-01).' })
  @IsOptional()
  @IsUUID()
  taskId?: string | null;
}

export class SubmittedByDto {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid', description: 'A team member (user id).' })
  @IsOptional()
  @IsUUID()
  userId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120, description: 'External issuer by name.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalName?: string | null;
}

/** C34 "Save review". */
export class ReviewDocumentDto {
  @ApiProperty({ description: 'rowVersion of the document version being reviewed.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ enum: DOCUMENT_GROUPS })
  @IsIn(DOCUMENT_GROUPS)
  group!: DocumentGroup;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  certificateReference?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string | null;

  @ApiPropertyOptional({ type: SubmittedByDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SubmittedByDto)
  submittedBy?: SubmittedByDto;

  @ApiProperty({ description: 'Yes makes this version the group default and supersedes the previous default.' })
  @IsBoolean()
  isDefault!: boolean;

  @ApiProperty({ enum: REVIEW_OUTCOMES })
  @IsIn(REVIEW_OUTCOMES)
  reviewOutcome!: ReviewOutcome;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Required when returned: 10–500 characters.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  returnReason?: string | null;

  @ApiPropertyOptional({ default: true, description: 'Returned: notify the uploader.' })
  @IsOptional()
  @IsBoolean()
  notify?: boolean;
}

export class JobDocumentsQueryDto {
  @ApiPropertyOptional({ enum: DOCUMENT_LIST_GROUPS, default: 'all' })
  @IsOptional()
  @IsIn(DOCUMENT_LIST_GROUPS)
  group?: (typeof DOCUMENT_LIST_GROUPS)[number];
}

export class FieldDocumentsQueryDto {
  @ApiPropertyOptional({ enum: DOCUMENT_GROUPS })
  @IsOptional()
  @IsIn(DOCUMENT_GROUPS)
  group?: DocumentGroup;
}

/** UI-CA-08 file tabs. */
export class CompanyDocumentsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pageSize?: number = 25;

  @ApiPropertyOptional({ maxLength: 200, description: 'File name, job number or certificate reference.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ enum: DOCUMENT_LIST_GROUPS, default: 'all' })
  @IsOptional()
  @IsIn(DOCUMENT_LIST_GROUPS)
  group?: (typeof DOCUMENT_LIST_GROUPS)[number];

  @ApiPropertyOptional({ enum: DOCUMENT_REVIEW_FILTERS, default: 'current', description: 'current = every version that is not superseded; all includes superseded versions.' })
  @IsOptional()
  @IsIn(DOCUMENT_REVIEW_FILTERS)
  reviewStatus?: (typeof DOCUMENT_REVIEW_FILTERS)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'Uploader (user id).' })
  @IsOptional()
  @IsUUID()
  uploadedBy?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Created on or after (company time zone).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Created on or before (company time zone).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

/** UI-CA-08 "Missing" tab. */
export class MissingDocumentsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pageSize?: number = 25;

  @ApiPropertyOptional({ maxLength: 200, description: 'Job number, job name, customer or suburb.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;
}
