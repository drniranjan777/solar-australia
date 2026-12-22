import { ApiProperty } from '@nestjs/swagger';
import { DOCUMENT_REVIEW_STATUSES, DOCUMENT_SCAN_STATUSES, DOCUMENT_SOURCES, DOCUMENT_TYPES, JOB_STATUSES } from '../../../database/schema';
import { DOCUMENT_DISPLAY_STATES, DOCUMENT_GROUPS } from '../document-rules';

export class DocumentPerson {
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  userId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
}

/** One version in C17, UI-CA-08 and the C34 header. */
export class JobDocumentRow {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty({ format: 'uuid', description: 'Versions of one document share a series.' }) seriesId!: string;
  @ApiProperty({ enum: DOCUMENT_GROUPS }) group!: string;
  @ApiProperty({ example: 'CES form' }) groupLabel!: string;
  @ApiProperty({ enum: DOCUMENT_TYPES }) docType!: string;
  @ApiProperty() title!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty() contentType!: string;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ example: 'v2' }) versionLabel!: string;
  @ApiProperty() isDefault!: boolean;
  @ApiProperty({ format: 'date-time' }) uploadedAt!: string;
  @ApiProperty({ type: DocumentPerson }) uploadedBy!: DocumentPerson;
  @ApiProperty({ enum: DOCUMENT_SOURCES }) source!: string;
  @ApiProperty({ enum: DOCUMENT_SCAN_STATUSES }) scanStatus!: string;
  @ApiProperty({ enum: DOCUMENT_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty({ enum: DOCUMENT_DISPLAY_STATES, description: 'C17 "Review" column.' }) displayState!: string;
  @ApiProperty({ type: String, nullable: true }) certificateReference!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) issueDate!: string | null;
  @ApiProperty({ type: String, nullable: true }) returnReason!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) supersededAt!: string | null;
  @ApiProperty() rowVersion!: number;
}

export class DocumentJobSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ enum: JOB_STATUSES }) status!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'VIC' }) siteState!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Australia/Melbourne' }) siteTimezone!: string | null;
}

export class DocumentGroupCounts {
  @ApiProperty() all!: number;
  @ApiProperty() coes!: number;
  @ApiProperty() stc_form!: number;
  @ApiProperty() other!: number;
}

export class DocumentRequirement {
  @ApiProperty({ enum: DOCUMENT_GROUPS }) group!: string;
  @ApiProperty() required!: boolean;
  @ApiProperty({ type: String, nullable: true }) notRequiredReason!: string | null;
  @ApiProperty({ enum: ['reviewed', 'pending', 'returned', 'missing', 'not_required'] }) state!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Current default version of the group.' }) defaultDocumentId!: string | null;
}

export class UploadAvailability {
  @ApiProperty() allowed!: boolean;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ description: 'documents.maxSizeMb in bytes.' }) maxBytes!: number;
  @ApiProperty({ type: [String] }) allowedMimeTypes!: string[];
}

export class JobDocumentListResponse {
  @ApiProperty({ type: DocumentJobSummary }) job!: DocumentJobSummary;
  @ApiProperty({ type: [JobDocumentRow], description: 'Current versions by created date (newest first), superseded versions last.' }) items!: JobDocumentRow[];
  @ApiProperty({ type: DocumentGroupCounts, description: 'Versions per group (superseded included).' }) counts!: DocumentGroupCounts;
  @ApiProperty({ type: [DocumentRequirement] }) requirements!: DocumentRequirement[];
  @ApiProperty({ type: UploadAvailability }) upload!: UploadAvailability;
  @ApiProperty() canReview!: boolean;
}

export class UploadTarget {
  @ApiProperty() partNo!: number;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty() url!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) headers!: Record<string, string>;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class UploadedPartView {
  @ApiProperty() partNo!: number;
  @ApiProperty() size!: number;
}

/** POST …/documents/uploads: where to send the bytes (single PUT or resumable parts). */
export class DocumentUploadPlan {
  @ApiProperty({ format: 'uuid' }) uploadId!: string;
  @ApiProperty({ enum: ['open', 'completed', 'verified', 'failed', 'aborted', 'expired'] }) status!: string;
  @ApiProperty({ enum: ['single', 'multipart'] }) mode!: string;
  @ApiProperty() partSize!: number;
  @ApiProperty() partCount!: number;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ description: 'True when the key matched an existing upload.' }) resumed!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Single PUT target (mode single, status open).' }) putUrl!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, description: 'Headers to send exactly with the single PUT.' }) headers!: Record<string, string>;
  @ApiProperty({ type: [UploadTarget], description: 'Part targets still to send (mode multipart).' }) parts!: UploadTarget[];
  @ApiProperty({ type: [UploadedPartView] }) uploadedParts!: UploadedPartView[];
}

export class DocumentVersionItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty() versionLabel!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty({ format: 'date-time' }) uploadedAt!: string;
  @ApiProperty({ type: String, nullable: true }) uploadedByName!: string | null;
  @ApiProperty({ enum: DOCUMENT_DISPLAY_STATES }) displayState!: string;
  @ApiProperty() isDefault!: boolean;
  @ApiProperty() current!: boolean;
}

export class DocumentSubmittedBy {
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) userId!: string | null;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: String, nullable: true }) externalName!: string | null;
}

export class SubmitterOption {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Electrician' }) roleLabel!: string | null;
}

export class DocumentActions {
  @ApiProperty() canReview!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Why Save review is unavailable (scan pending, locked, superseded, no permission).' })
  reviewBlockedReason!: string | null;
  @ApiProperty() canOpenFile!: boolean;
  @ApiProperty({ type: String, nullable: true }) fileBlockedReason!: string | null;
  @ApiProperty() canUploadNewVersion!: boolean;
}

export class JobDocumentDetailResponse {
  @ApiProperty({ type: DocumentJobSummary }) job!: DocumentJobSummary;
  @ApiProperty({ type: JobDocumentRow }) document!: JobDocumentRow;
  @ApiProperty({ type: String, nullable: true, description: 'Redacted file safety check verdict.' }) scanDetail!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) scanCheckedAt!: string | null;
  @ApiProperty({ type: DocumentPerson, nullable: true }) reviewedBy!: DocumentPerson | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) reviewedAt!: string | null;
  @ApiProperty({ type: DocumentSubmittedBy }) submittedBy!: DocumentSubmittedBy;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) lockedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Read-only reason ("Version v2 is approved and locked.").' }) lockedReason!: string | null;
  @ApiProperty({ type: [DocumentVersionItem], description: 'Every version of the series, newest first.' }) versions!: DocumentVersionItem[];
  @ApiProperty({ type: [SubmitterOption], description: 'Job team members for "Submitted by".' }) submitters!: SubmitterOption[];
  @ApiProperty({ type: DocumentActions }) actions!: DocumentActions;
}

export class SignedFileLink {
  @ApiProperty() url!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class CompanyDocumentJob {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
}

export class CompanyDocumentRow extends JobDocumentRow {
  @ApiProperty({ type: CompanyDocumentJob }) job!: CompanyDocumentJob;
}

export class CompanyDocumentCounts extends DocumentGroupCounts {
  @ApiProperty({ description: 'Missing tab: required documents without a reviewed default.' }) missing!: number;
}

export class CompanyDocumentsResponse {
  @ApiProperty({ type: [CompanyDocumentRow] }) items!: CompanyDocumentRow[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
  @ApiProperty({ type: CompanyDocumentCounts, description: 'Tab counts (current versions) for the other filters.' }) counts!: CompanyDocumentCounts;
  @ApiProperty({ type: [DocumentPerson], description: '"Uploaded by" filter options.' }) uploaders!: DocumentPerson[];
}

export class MissingDocumentRow {
  @ApiProperty({ format: 'uuid' }) jobId!: string;
  @ApiProperty() jobNumber!: string;
  @ApiProperty({ type: String, nullable: true }) jobName!: string | null;
  @ApiProperty({ type: String, nullable: true }) customerName!: string | null;
  @ApiProperty({ type: String, nullable: true }) suburb!: string | null;
  @ApiProperty({ enum: DOCUMENT_GROUPS }) group!: string;
  @ApiProperty({ example: 'CES form' }) groupLabel!: string;
  @ApiProperty({ example: 'Approval' }) requiredFor!: string;
  @ApiProperty({ enum: ['missing', 'pending_review', 'returned'] }) state!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Default version awaiting review, when there is one.' }) documentId!: string | null;
}

export class MissingDocumentsResponse {
  @ApiProperty({ type: [MissingDocumentRow] }) items!: MissingDocumentRow[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
  @ApiProperty({ type: CompanyDocumentCounts }) counts!: CompanyDocumentCounts;
}

/** M36 DocumentStatusSheet row. */
export class FieldDocumentItem {
  @ApiProperty({ format: 'uuid' }) documentId!: string;
  @ApiProperty({ enum: DOCUMENT_GROUPS }) group!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty() versionLabel!: string;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty({ format: 'date-time' }) uploadedAt!: string;
  @ApiProperty({ type: String, nullable: true }) uploadedByName!: string | null;
  @ApiProperty({ enum: DOCUMENT_SCAN_STATUSES }) scanStatus!: string;
  @ApiProperty({ enum: DOCUMENT_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty({ enum: DOCUMENT_DISPLAY_STATES }) displayState!: string;
  @ApiProperty({ type: String, nullable: true }) returnReason!: string | null;
  @ApiProperty() isDefault!: boolean;
}

export class FieldReviewerRef {
  @ApiProperty() name!: string;
}

/** M52 step 3 result (→ M56 document variant). */
export class FieldDocumentRegistered {
  @ApiProperty({ format: 'uuid' }) documentId!: string;
  @ApiProperty() fileName!: string;
  @ApiProperty() versionLabel!: string;
  @ApiProperty({ enum: DOCUMENT_SCAN_STATUSES }) scanStatus!: string;
  @ApiProperty({ enum: DOCUMENT_REVIEW_STATUSES }) reviewStatus!: string;
  @ApiProperty({ type: FieldReviewerRef, nullable: true }) reviewer!: FieldReviewerRef | null;
  @ApiProperty({ format: 'date-time' }) uploadedAt!: string;
}
