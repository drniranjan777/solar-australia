import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CaptureEventDto, CompleteUploadDto, DuplicateCheckQueryDto, OpenAttemptDto, RegisterAssetDto, RegisterSerialDto, StartUploadDto, SubmitAttemptDto, UploadStatusQueryDto } from './dto/evidence.dto';
import {
  AttemptResponse,
  CaptureEventResponse,
  DuplicateCheckResponse,
  FieldAssetResponse,
  RecoveryGrantList,
  RegisterAssetResponse,
  RegisterSerialResponse,
  UploadCompleteResponse,
  UploadPlanResponse,
  UploadStatusResponse,
} from './dto/evidence.response';
import { FieldEvidenceService } from './field-evidence.service';
import { RecoveryGrantsService } from './recovery-grants.service';

const taskPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('task', 'Task not found.') });
const uploadPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Upload') });
const attemptPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('attempt', 'Attempt not found.') });
const assetPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('evidence', 'Evidence not found.') });

/**
 * Field app evidence capture (field-app-1 §0.7–§0.9; M07–M14, M27–M29, M45–M47, M49, M50, M55).
 * evidence.capture is an app permission: only field sessions reach these routes, and only for tasks
 * the user is assigned to (403 NOT_ASSIGNED_TASK; 404 for jobs they are not on).
 */
@ApiTags('Field evidence')
@Controller('field')
export class FieldEvidenceController {
  constructor(
    private readonly field: FieldEvidenceService,
    private readonly grants: RecoveryGrantsService,
  ) {}

  @Post('tasks/:taskId/attempts')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Open or get the current attempt (idempotent on clientAttemptId). A returned task takes a resubmission naming the issue.' })
  @ApiOkResponse({ type: AttemptResponse })
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK' })
  @ApiUnprocessableEntityResponse({ description: 'RESUBMISSION_DETAILS_REQUIRED, JOB_NOT_ACTIVE, TASK_NOT_REQUIRED' })
  openAttempt(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string, @Body() dto: OpenAttemptDto): Promise<AttemptResponse> {
    return this.field.openAttempt(actor, taskId, dto);
  }

  @Post('tasks/:taskId/attempts/:attemptId/submit')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Submit the attempt for review (status submitted, or conflict when an item is held for restricted review). Idempotent.' })
  @ApiOkResponse({ type: AttemptResponse })
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK, NOT_ATTEMPT_OWNER' })
  @ApiUnprocessableEntityResponse({ description: 'NOTHING_TO_SUBMIT' })
  submitAttempt(
    @CurrentActor() actor: Actor,
    @Param('taskId', taskPipe) taskId: string,
    @Param('attemptId', attemptPipe) attemptId: string,
    @Body() dto: SubmitAttemptDto,
  ): Promise<AttemptResponse> {
    return this.field.submitAttempt(actor, taskId, attemptId, dto);
  }

  @Post('uploads')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Start (or resume) a resumable upload of an original; returns signed part URLs, or the asset if already registered.' })
  @ApiOkResponse({ type: UploadPlanResponse })
  @ApiUnprocessableEntityResponse({ description: 'CONTENT_TYPE_REJECTED, FILE_TOO_LARGE, CHECKSUM_REQUIRED' })
  @ApiForbiddenResponse({ description: 'RECOVERY_NOT_AUTHORISED' })
  startUpload(@CurrentActor() actor: Actor, @Body() dto: StartUploadDto): Promise<UploadPlanResponse> {
    return this.field.startUpload(actor, dto);
  }

  @Get('uploads/status')
  @RequirePermissions('evidence.capture')
  @ApiOperation({ summary: 'Reconcile acknowledgements after a crash or reinstall.' })
  @ApiOkResponse({ type: UploadStatusResponse })
  uploadStatus(@CurrentActor() actor: Actor, @Query() q: UploadStatusQueryDto): Promise<UploadStatusResponse> {
    return this.field.uploadStatus(actor, q.clientAssetIds);
  }

  @Get('uploads/:uploadId')
  @RequirePermissions('evidence.capture')
  @ApiOperation({ summary: 'Resume an upload: fresh URLs for the parts storage does not hold yet.' })
  @ApiOkResponse({ type: UploadPlanResponse })
  @ApiNotFoundResponse()
  resumeUpload(@CurrentActor() actor: Actor, @Param('uploadId', uploadPipe) uploadId: string): Promise<UploadPlanResponse> {
    return this.field.resumeUpload(actor, uploadId);
  }

  @Post('uploads/:uploadId/complete')
  @RequirePermissions('evidence.capture')
  @HttpCode(200)
  @ApiOperation({ summary: 'Assemble and verify: the server recomputes SHA-256 (422 CHECKSUM_MISMATCH).' })
  @ApiOkResponse({ type: UploadCompleteResponse })
  @ApiUnprocessableEntityResponse({ description: 'CHECKSUM_MISMATCH, SIZE_MISMATCH, UPLOAD_INCOMPLETE, CONTENT_TYPE_REJECTED' })
  completeUpload(@CurrentActor() actor: Actor, @Param('uploadId', uploadPipe) uploadId: string, @Body() dto: CompleteUploadDto): Promise<UploadCompleteResponse> {
    return this.field.completeUpload(actor, uploadId, dto);
  }

  @Post('uploads/:uploadId/abort')
  @RequirePermissions('evidence.capture')
  @HttpCode(200)
  @ApiOkResponse({ description: '{ uploadId, status }' })
  abortUpload(@CurrentActor() actor: Actor, @Param('uploadId', uploadPipe) uploadId: string): Promise<{ uploadId: string; status: string }> {
    return this.field.abortUpload(actor, uploadId);
  }

  @Post('tasks/:taskId/assets')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @ApiOperation({ summary: 'Register a verified original with its capture metadata. 201 counted normally, 202 held for restricted review.' })
  @ApiCreatedResponse({ type: RegisterAssetResponse })
  @ApiAcceptedResponse({ type: RegisterAssetResponse, description: 'reviewState "restricted_review" with restrictedReason.' })
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK, STAGE_CLOSED, RECOVERY_NOT_AUTHORISED' })
  @ApiUnprocessableEntityResponse({ description: 'CAMERA_ONLY, UPLOAD_NOT_VERIFIED, SLOT_NOT_REQUIRED, JOB_NOT_ACTIVE' })
  @ApiConflictResponse({ description: 'ASSET_ID_IN_USE, ATTEMPT_CLOSED, UPLOAD_ALREADY_USED' })
  async registerAsset(
    @CurrentActor() actor: Actor,
    @Param('taskId', taskPipe) taskId: string,
    @Body() dto: RegisterAssetDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegisterAssetResponse> {
    const result = await this.field.registerAsset(actor, taskId, dto);
    res.status(result.status);
    return result.body;
  }

  @Get('assets/:assetId')
  @RequirePermissions('evidence.capture')
  @ApiOperation({ summary: 'Asset detail with a short-lived preview link (access logged).' })
  @ApiOkResponse({ type: FieldAssetResponse })
  @ApiNotFoundResponse()
  getAsset(@CurrentActor() actor: Actor, @Param('assetId', assetPipe) assetId: string): Promise<FieldAssetResponse> {
    return this.field.getAsset(actor, assetId);
  }

  @Post('tasks/:taskId/capture-events')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @ApiOperation({ summary: 'Metadata-only record of a discarded capture (Retake / Rescan).' })
  @ApiCreatedResponse({ type: CaptureEventResponse })
  captureEvent(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string, @Body() dto: CaptureEventDto): Promise<CaptureEventResponse> {
    return this.field.captureEvent(actor, taskId, dto);
  }

  @Get('serials/duplicate-check')
  @RequirePermissions('evidence.capture')
  @ApiOperation({ summary: 'Pre-save duplicate check (job, company, platform). Platform scope carries no identifiers.' })
  @ApiOkResponse({ type: DuplicateCheckResponse })
  duplicateCheck(@CurrentActor() actor: Actor, @Query() q: DuplicateCheckQueryDto): Promise<DuplicateCheckResponse> {
    return this.field.duplicateCheck(actor, q);
  }

  @Post('tasks/:taskId/serials')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @ApiOperation({ summary: 'Register a scanned (or, with evidence.manual_serial, typed) serial against its scan frame.' })
  @ApiCreatedResponse({ type: RegisterSerialResponse })
  @ApiConflictResponse({ description: 'DUPLICATE_SERIAL (same job), SLOT_ALREADY_ACCEPTED' })
  @ApiUnprocessableEntityResponse({ description: 'DEPENDENCY_UNMET (send the scan frame first), NO_EQUIPMENT_LINE' })
  registerSerial(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string, @Body() dto: RegisterSerialDto): Promise<RegisterSerialResponse> {
    return this.field.registerSerial(actor, taskId, dto);
  }

  @Get('recovery-grants')
  @RequirePermissions('evidence.capture')
  @ApiOperation({ summary: 'The signed-in user’s active recovery authorisations.' })
  @ApiOkResponse({ type: RecoveryGrantList })
  recoveryGrants(@CurrentActor() actor: Actor): Promise<RecoveryGrantList> {
    return this.grants.mine(actor);
  }
}
