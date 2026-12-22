import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { DocumentsQueryService } from './documents-query.service';
import { DocumentsService } from './documents.service';
import {
  CompanyDocumentsQueryDto,
  FieldDocumentsQueryDto,
  JobDocumentsQueryDto,
  MissingDocumentsQueryDto,
  OpenDocumentUploadDto,
  OpenFieldDocumentUploadDto,
  RegisterDocumentDto,
  RegisterFieldDocumentDto,
  ReviewDocumentDto,
} from './dto/documents.dto';
import {
  CompanyDocumentsResponse,
  DocumentUploadPlan,
  FieldDocumentItem,
  FieldDocumentRegistered,
  JobDocumentDetailResponse,
  JobDocumentListResponse,
  MissingDocumentsResponse,
  SignedFileLink,
} from './dto/documents.response';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const documentPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('document', 'Document not found.') });
const uploadPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Upload') });
const KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

/** Upload session key: the Idempotency-Key of the user intent (a retry resumes the same upload). */
function uploadKey(actor: Actor, header?: string): string {
  const key = header?.trim();
  return `doc-web:${actor.userId}:${key && KEY.test(key) ? key : randomUUID()}`;
}

/**
 * Job documents in the Company Admin portal (company-admin-2 C17, C34, UI-CA-08). Reads need
 * documents.read (assigned scope = jobs the member is on), uploads documents.upload, the C34 review
 * documents.review. Another company's job or document is 404.
 */
@ApiTags('Documents')
@Controller()
export class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly query: DocumentsQueryService,
  ) {}

  @Get('jobs/:jobId/documents')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'C17 files and versions of a job, group counts, DOC-01/DOC-02 requirement state and upload limits.' })
  @ApiOkResponse({ type: JobDocumentListResponse })
  @ApiNotFoundResponse()
  list(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() q: JobDocumentsQueryDto): Promise<JobDocumentListResponse> {
    return this.query.listForJob(actor, jobId, q.group ?? 'all');
  }

  @Post('jobs/:jobId/documents/uploads')
  @RequirePermissions('documents.upload')
  @HttpCode(201)
  @ApiOperation({ summary: 'C17 step 1: open a direct upload (single signed PUT or resumable parts). The same Idempotency-Key resumes the same upload.' })
  @ApiCreatedResponse({ type: DocumentUploadPlan })
  @ApiConflictResponse({ description: 'DUPLICATE_FILE (details.fileName, details.versionLabel), IDEMPOTENCY_KEY_REUSED.' })
  @ApiUnprocessableEntityResponse({ description: 'CONTENT_TYPE_REJECTED, FILE_TOO_LARGE, CHECKSUM_REQUIRED, DOCUMENTS_LOCKED.' })
  @ApiForbiddenResponse({ description: 'COMPANY_SESSION_REQUIRED: field (app) sessions upload through /field/jobs/:jobId/documents.' })
  @ApiNotFoundResponse()
  openUpload(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: OpenDocumentUploadDto, @Headers('idempotency-key') key?: string): Promise<DocumentUploadPlan> {
    return this.documents.openUpload(actor, jobId, dto, uploadKey(actor, key));
  }

  @Post('jobs/:jobId/documents/uploads/:uploadId/resume')
  @RequirePermissions('documents.upload')
  @HttpCode(200)
  @ApiOperation({ summary: 'Fresh signed URLs for the parts still missing ("Upload interrupted. Try again.").' })
  @ApiOkResponse({ type: DocumentUploadPlan })
  @ApiConflictResponse({ description: 'UPLOAD_EXPIRED.' })
  @ApiNotFoundResponse()
  resume(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('uploadId', uploadPipe) uploadId: string): Promise<DocumentUploadPlan> {
    return this.documents.resumeUpload(actor, jobId, uploadId);
  }

  @Post('jobs/:jobId/documents')
  @RequirePermissions('documents.upload')
  @Idempotent()
  @ApiOperation({ summary: 'C17 step 3 / C34 upload mode: verify the uploaded file and register it as a new version (file safety check queued).' })
  @ApiCreatedResponse({ type: JobDocumentDetailResponse })
  @ApiConflictResponse({ description: 'DUPLICATE_FILE, UPLOAD_ALREADY_USED, UPLOAD_EXPIRED, PART_CHANGED.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED (certificateReference, issueDate), UPLOAD_INCOMPLETE, SIZE_MISMATCH, CHECKSUM_MISMATCH, CONTENT_TYPE_REJECTED, DOCUMENTS_LOCKED.' })
  @ApiNotFoundResponse()
  register(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: RegisterDocumentDto): Promise<JobDocumentDetailResponse> {
    return this.documents.register(actor, jobId, dto);
  }

  @Get('jobs/:jobId/documents/:documentId')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'C34 document record with version history, submitter options and allowed actions.' })
  @ApiOkResponse({ type: JobDocumentDetailResponse })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('documentId', documentPipe) documentId: string): Promise<JobDocumentDetailResponse> {
    return this.query.detail(actor, jobId, documentId);
  }

  @Get('jobs/:jobId/documents/:documentId/file')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'Short-lived signed link to the file (documents.downloadUrlMinutes); every link is logged. Blocked until the file safety check passes.' })
  @ApiOkResponse({ type: SignedFileLink })
  @ApiUnprocessableEntityResponse({ description: 'SCAN_PENDING, FILE_BLOCKED.' })
  @ApiNotFoundResponse()
  file(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('documentId', documentPipe) documentId: string): Promise<SignedFileLink> {
    return this.documents.fileLink(actor, jobId, documentId);
  }

  @Patch('jobs/:jobId/documents/:documentId/review')
  @RequirePermissions('documents.review')
  @ApiOperation({ summary: 'C34 "Save review": group, certificate reference, issue date, submitter, default version and outcome (returned needs a reason and opens a correction).' })
  @ApiOkResponse({ type: JobDocumentDetailResponse })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED, SCAN_PENDING, FILE_BLOCKED, DOCUMENT_LOCKED, DOCUMENT_SUPERSEDED.' })
  @ApiForbiddenResponse({ description: 'PERMISSION_DENIED, COMPANY_SESSION_REQUIRED (field sessions), OWN_UPLOAD (accepting a version you uploaded or submitted under independent review).' })
  @ApiNotFoundResponse()
  review(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('documentId', documentPipe) documentId: string, @Body() dto: ReviewDocumentDto): Promise<JobDocumentDetailResponse> {
    return this.documents.review(actor, jobId, documentId, dto);
  }

  @Get('documents')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'UI-CA-08 documents across jobs (current versions unless reviewStatus=all or superseded), tab counts and uploader options.' })
  @ApiOkResponse({ type: CompanyDocumentsResponse })
  companyList(@CurrentActor() actor: Actor, @Query() q: CompanyDocumentsQueryDto): Promise<CompanyDocumentsResponse> {
    return this.query.companyList(actor, q);
  }

  @Get('documents/missing')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'UI-CA-08 "Missing": required DOC-01/DOC-02 documents without an accepted default version.' })
  @ApiOkResponse({ type: MissingDocumentsResponse })
  missing(@CurrentActor() actor: Actor, @Query() q: MissingDocumentsQueryDto): Promise<MissingDocumentsResponse> {
    return this.query.missing(actor, q);
  }
}

/**
 * Field app documents (field-app-2 M36 DocumentStatusSheet, M52 Upload COES). Field sessions only;
 * the caller must be on the job team. CES forms and other files may be uploaded; STC forms come from the office.
 */
@ApiTags('Field documents')
@Controller('field')
export class FieldDocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly query: DocumentsQueryService,
  ) {}

  @Get('jobs/:jobId/documents')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'M36 document sheet: current versions of the job (optionally one group).' })
  @ApiOkResponse({ type: [FieldDocumentItem] })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED.' })
  @ApiNotFoundResponse()
  list(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() q: FieldDocumentsQueryDto): Promise<FieldDocumentItem[]> {
    return this.query.listForField(actor, jobId, q.group);
  }

  @Post('jobs/:jobId/documents/uploads')
  @RequirePermissions('documents.upload')
  @HttpCode(201)
  @ApiOperation({ summary: 'M52 step 1: open (or resume, same clientDocumentId) a direct upload.' })
  @ApiCreatedResponse({ type: DocumentUploadPlan })
  @ApiConflictResponse({ description: 'DUPLICATE_FILE, IDEMPOTENCY_KEY_REUSED.' })
  @ApiUnprocessableEntityResponse({ description: 'CONTENT_TYPE_REJECTED, FILE_TOO_LARGE, DOCUMENTS_LOCKED.' })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED, GROUP_NOT_ALLOWED.' })
  @ApiNotFoundResponse()
  openUpload(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: OpenFieldDocumentUploadDto): Promise<DocumentUploadPlan> {
    return this.documents.openUpload(actor, jobId, dto, `doc-app:${dto.clientDocumentId}`, { field: true });
  }

  @Post('jobs/:jobId/documents/uploads/:uploadId/resume')
  @RequirePermissions('documents.upload')
  @HttpCode(200)
  @ApiOperation({ summary: 'Fresh signed URLs for the parts still missing.' })
  @ApiOkResponse({ type: DocumentUploadPlan })
  @ApiNotFoundResponse()
  resume(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('uploadId', uploadPipe) uploadId: string): Promise<DocumentUploadPlan> {
    return this.documents.resumeUpload(actor, jobId, uploadId, { field: true });
  }

  @Post('jobs/:jobId/documents')
  @RequirePermissions('documents.upload')
  @HttpCode(201)
  @ApiOperation({ summary: 'M52 step 3: register the uploaded file for office review. A replay with the same clientDocumentId returns the same document.' })
  @ApiCreatedResponse({ type: FieldDocumentRegistered })
  @ApiConflictResponse({ description: 'DUPLICATE_FILE, IDEMPOTENCY_KEY_REUSED.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED, UPLOAD_INCOMPLETE, CHECKSUM_MISMATCH, SIZE_MISMATCH, CONTENT_TYPE_REJECTED.' })
  @ApiNotFoundResponse()
  register(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: RegisterFieldDocumentDto): Promise<FieldDocumentRegistered> {
    return this.documents.registerField(actor, jobId, dto);
  }

  @Get('documents/:documentId/download-url')
  @RequirePermissions('documents.read')
  @ApiOperation({ summary: 'Signed document URL for the in-app viewer (documents.downloadUrlMinutes); access logged with the device.' })
  @ApiOkResponse({ type: SignedFileLink })
  @ApiUnprocessableEntityResponse({ description: 'SCAN_PENDING, FILE_BLOCKED.' })
  @ApiNotFoundResponse()
  downloadUrl(@CurrentActor() actor: Actor, @Param('documentId', documentPipe) documentId: string): Promise<SignedFileLink> {
    return this.documents.fieldFileLink(actor, documentId);
  }
}
