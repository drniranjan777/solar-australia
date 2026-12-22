import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { AssetDecisionDto, BulkDecisionDto, CreateExportDto, CreateRecoveryGrantDto, EvidenceListQueryDto, EvidenceReviewQueryDto, FileQueryDto, RevokeRecoveryGrantDto, SerialDecisionDto } from './dto/evidence.dto';
import {
  AssetDecisionResult,
  BulkDecisionResult,
  EvidenceReviewPage,
  EvidenceViewerResponse,
  ExportResponse,
  GalleryResponse,
  RecoveryGrantList,
  RecoveryGrantResponse,
  SerialDecisionResult,
  SerialRegisterResponse,
  SignedUrlResponse,
} from './dto/evidence.response';
import { EvidenceExportsService } from './evidence-exports.service';
import { EvidenceQueryService } from './evidence-query.service';
import { EvidenceService } from './evidence.service';
import { RecoveryGrantsService } from './recovery-grants.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const assetPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('evidence', 'Evidence not found.') });
const serialPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('serial', 'Serial record not found.') });
const exportPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('export', 'Export not found.') });
const grantPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('grant', 'Recovery authorisation not found.') });

/** Readers of a job's evidence: reviewers, returners and original viewers (job scope applies). */
const READERS = ['evidence.review', 'evidence.return', 'evidence.view_original'] as const;

/**
 * A job's photos and serials (company-admin-2 C13, viewer C14/C39/C41/C42, serial data of C11).
 * Reads respect jobs.read scope (404 outside it); originals need evidence.view_original and every
 * signed link is written to file_access_log; location data reads are written to the access log.
 */
@ApiTags('Evidence')
@Controller('jobs/:jobId/evidence')
export class EvidenceController {
  constructor(
    private readonly evidence: EvidenceService,
    private readonly query: EvidenceQueryService,
    private readonly exports: EvidenceExportsService,
  ) {}

  @Get()
  @RequireAnyPermission(...READERS)
  @ApiOperation({ summary: 'C13 gallery: evidence of a job (24 per page, newest first) with counts, missing slots, the serial register and filter options.' })
  @ApiOkResponse({ type: GalleryResponse })
  @ApiNotFoundResponse()
  list(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() q: EvidenceListQueryDto): Promise<GalleryResponse> {
    return this.query.gallery(actor, jobId, q);
  }

  @Get('serial-register')
  @RequireAnyPermission(...READERS, 'jobs.read')
  @ApiOperation({ summary: 'C11/C13 serial register: captured serials per equipment line with required, accepted and missing counts.' })
  @ApiOkResponse({ type: SerialRegisterResponse })
  @ApiNotFoundResponse()
  serialRegister(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<SerialRegisterResponse> {
    return this.query.serialRegister(actor, jobId);
  }

  @Post('bulk-decisions')
  @RequirePermissions('evidence.review')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'C13 "Accept selected": accepts items that need no note; reports the others with a reason.' })
  @ApiOkResponse({ type: BulkDecisionResult })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'JOB_LOCKED' })
  bulk(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: BulkDecisionDto, @Headers('idempotency-key') key?: string): Promise<BulkDecisionResult> {
    return this.evidence.bulkAccept(actor, jobId, dto, key);
  }

  @Post('serials/:serialId/decisions')
  @RequirePermissions('evidence.review')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Serial verification: accept, reject (with a note) or release from restricted review.' })
  @ApiOkResponse({ type: SerialDecisionResult })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'STALE_VERSION, NOT_PENDING' })
  @ApiForbiddenResponse({ description: 'OWN_CAPTURE' })
  @ApiUnprocessableEntityResponse({ description: 'DUPLICATE_SERIAL, RESTRICTED_REVIEW, INTEGRITY_MISMATCH, JOB_LOCKED' })
  decideSerial(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('serialId', serialPipe) serialId: string,
    @Body() dto: SerialDecisionDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<SerialDecisionResult> {
    return this.evidence.decideSerial(actor, jobId, serialId, dto, key);
  }

  @Get('exports')
  @RequirePermissions('evidence.view_original')
  @ApiOperation({ summary: 'Recent originals exports of the job.' })
  @ApiOkResponse({ description: '{ items: ExportResponse[] }' })
  listExports(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<{ items: ExportResponse[] }> {
    return this.exports.list(actor, jobId);
  }

  @Post('exports')
  @RequirePermissions('evidence.view_original')
  @Idempotent()
  @HttpCode(202)
  @ApiOperation({ summary: 'C13 "Export originals": queues a ZIP of the selected originals and metadata.csv.' })
  @ApiAcceptedResponse({ type: ExportResponse })
  @ApiNotFoundResponse()
  createExport(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: CreateExportDto, @Headers('idempotency-key') key?: string): Promise<ExportResponse> {
    return this.exports.create(actor, jobId, dto, key);
  }

  @Get('exports/:exportId')
  @RequirePermissions('evidence.view_original')
  @ApiOkResponse({ type: ExportResponse })
  @ApiNotFoundResponse()
  getExport(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exportId', exportPipe) exportId: string): Promise<ExportResponse> {
    return this.exports.get(actor, jobId, exportId);
  }

  @Get('exports/:exportId/file')
  @RequirePermissions('evidence.view_original')
  @ApiOperation({ summary: 'Signed download link of a ready export (logged).' })
  @ApiOkResponse({ type: SignedUrlResponse })
  @ApiUnprocessableEntityResponse({ description: 'EXPORT_NOT_READY, EXPORT_EXPIRED' })
  exportFile(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exportId', exportPipe) exportId: string): Promise<SignedUrlResponse> {
    return this.exports.file(actor, jobId, exportId);
  }

  @Get(':assetId')
  @RequireAnyPermission(...READERS)
  @ApiOperation({ summary: 'C14/C39/C41/C42 viewer: capture metadata, GPS and distance, timestamps, serial, attempts, decisions and allowed actions.' })
  @ApiOkResponse({ type: EvidenceViewerResponse })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('assetId', assetPipe) assetId: string): Promise<EvidenceViewerResponse> {
    return this.query.viewer(actor, jobId, assetId);
  }

  @Get(':assetId/file')
  @RequireAnyPermission(...READERS)
  @ApiOperation({ summary: 'Signed link to the metadata-free preview, or the original (evidence.view_original; logged).' })
  @ApiQuery({ name: 'variant', required: false, enum: ['preview', 'original'] })
  @ApiOkResponse({ type: SignedUrlResponse })
  @ApiForbiddenResponse({ description: 'No permission for originals, or PREVIEW_NOT_READY.' })
  file(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('assetId', assetPipe) assetId: string, @Query() q: FileQueryDto): Promise<SignedUrlResponse> {
    return this.query.file(actor, jobId, assetId, q.variant ?? 'preview');
  }

  @Post(':assetId/decisions')
  @RequirePermissions('evidence.review')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept, flag or release one capture. A location that is not green needs a 10–500 character note to accept.' })
  @ApiOkResponse({ type: AssetDecisionResult })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'STALE_VERSION, NOT_PENDING, NOT_RESTRICTED' })
  @ApiForbiddenResponse({ description: 'OWN_CAPTURE' })
  @ApiUnprocessableEntityResponse({ description: 'RESTRICTED_REVIEW, INTEGRITY_MISMATCH, OPEN_ISSUE, JOB_LOCKED' })
  decide(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('assetId', assetPipe) assetId: string,
    @Body() dto: AssetDecisionDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<AssetDecisionResult> {
    return this.evidence.decideAsset(actor, jobId, assetId, dto, key);
  }
}

/** UI-CA-06 Evidence review: jobs with evidence to review, flags, missing evidence or complete sets. */
@ApiTags('Evidence')
@Controller('evidence-review')
export class EvidenceReviewController {
  constructor(private readonly query: EvidenceQueryService) {}

  @Get()
  @RequireAnyPermission('evidence.review', 'evidence.return')
  @ApiOperation({ summary: 'UI-CA-06 list: tabs Needs review, Flagged, Missing evidence, Complete, All jobs.' })
  @ApiOkResponse({ type: EvidenceReviewPage })
  list(@CurrentActor() actor: Actor, @Query() q: EvidenceReviewQueryDto): Promise<EvidenceReviewPage> {
    return this.query.evidenceReview(actor, q);
  }
}

/** Authorised recovery of originals held on a device (BRD p8-39). */
@ApiTags('Evidence')
@Controller('evidence/recovery-grants')
export class RecoveryGrantsController {
  constructor(private readonly grants: RecoveryGrantsService) {}

  @Get()
  @RequirePermissions('evidence.recover')
  @ApiQuery({ name: 'status', required: false, enum: ['active'] })
  @ApiOkResponse({ type: RecoveryGrantList })
  list(@CurrentActor() actor: Actor, @Query('status') status?: string): Promise<RecoveryGrantList> {
    return this.grants.list(actor, status);
  }

  @Post()
  @RequirePermissions('evidence.recover')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'Issue a time-limited recovery grant for a named person and device; uploads go to restricted review.' })
  @ApiCreatedResponse({ type: RecoveryGrantResponse })
  @ApiForbiddenResponse({ description: 'SELF_GRANT, STEP_UP_REQUIRED' })
  @ApiConflictResponse({ description: 'GRANT_EXISTS' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateRecoveryGrantDto, @Headers('idempotency-key') key?: string): Promise<RecoveryGrantResponse> {
    return this.grants.create(actor, dto, key);
  }

  @Post(':grantId/revoke')
  @RequirePermissions('evidence.recover')
  @HttpCode(200)
  @ApiOkResponse({ type: RecoveryGrantResponse })
  @ApiNotFoundResponse()
  revoke(@CurrentActor() actor: Actor, @Param('grantId', grantPipe) grantId: string, @Body() dto: RevokeRecoveryGrantDto): Promise<RecoveryGrantResponse> {
    return this.grants.revoke(actor, grantId, dto);
  }
}
