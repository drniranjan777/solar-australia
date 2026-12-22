import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CheckInDto, FieldChecklistQueryDto, FieldJobsQueryDto, FieldPackageQueryDto, FieldSubmissionDto, SiteReviewRequestDto } from './dto/field.dto';
import {
  FieldCheckInResponse,
  FieldChecklistResponse,
  FieldContactsResponse,
  FieldEquipmentResponse,
  FieldHandoffResponse,
  FieldHomeResponse,
  FieldJobDetail,
  FieldJobList,
  FieldMeResponse,
  FieldPackage,
  FieldSiteReviewResponse,
  FieldSubmissionResponse,
  FieldTaskDetail,
  FieldTaskHistory,
  FieldTimeResponse,
} from './dto/field.response';
import { assertFieldSession } from './field-access';
import { FieldCheckInsService } from './field-checkins.service';
import { FieldJobsService } from './field-jobs.service';
import { FieldProfileService } from './field-profile.service';
import { FieldSubmissionsService } from './field-submissions.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const taskPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('task', 'Task not found.') });
const linePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('equipment', 'Equipment line not found.') });

/**
 * Field app job API (docs/contracts/field-api.md; field-app-1 §0.5–§0.9, M03–M06, M09, M22, M33–M36,
 * M42, M43, M50, M51, M55, M56). Field (app) sessions only — web sessions get 403 FIELD_SESSION_REQUIRED
 * even where the permission is shared — and assigned jobs only (404 otherwise).
 */
@ApiTags('Field jobs')
@Controller('field')
export class FieldController {
  constructor(
    private readonly jobs: FieldJobsService,
    private readonly checkIns: FieldCheckInsService,
    private readonly submissions: FieldSubmissionsService,
    private readonly profile: FieldProfileService,
  ) {}

  @Get('time')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Server time (UTC) for the clock-drift check before arrival and capture (§0.8).' })
  @ApiOkResponse({ type: FieldTimeResponse })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED' })
  time(@CurrentActor() actor: Actor): FieldTimeResponse {
    assertFieldSession(actor);
    return { serverTimeUtc: new Date().toISOString() };
  }

  @Get('me')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'M24 own credentials, plus the app settings set by the office: offline limits, local retention, minimum app version and location notice version.' })
  @ApiOkResponse({ type: FieldMeResponse })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED' })
  me(@CurrentActor() actor: Actor): Promise<FieldMeResponse> {
    return this.profile.me(actor);
  }

  @Get('home')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M03 Today: greeting, counts, priority job with next action, up next.' })
  @ApiOkResponse({ type: FieldHomeResponse })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED' })
  home(@CurrentActor() actor: Actor): Promise<FieldHomeResponse> {
    return this.jobs.home(actor);
  }

  @Get('jobs')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M22 / M42 / M43 assigned jobs: today, upcoming (field.upcomingDays) or completed (field.completedDays). Cursor paged.' })
  @ApiOkResponse({ type: FieldJobList })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED' })
  list(@CurrentActor() actor: Actor, @Query() q: FieldJobsQueryDto): Promise<FieldJobList> {
    return this.jobs.list(actor, q);
  }

  @Get('jobs/:jobId')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M04 job detail: site, pin, system, team, progress, next action and what the caller may do.' })
  @ApiOkResponse({ type: FieldJobDetail })
  @ApiNotFoundResponse({ description: 'Not on the job, or another company' })
  job(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldJobDetail> {
    return this.jobs.job(actor, jobId);
  }

  @Get('jobs/:jobId/package')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Offline job package (§0.6). Send If-None-Match with the cached ETag; 304 when unchanged. Downloads are recorded per device.' })
  @ApiHeader({ name: 'If-None-Match', required: false })
  @ApiOkResponse({ type: FieldPackage })
  @ApiResponse({ status: 304, description: 'Cached package is current' })
  async package(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Query() q: FieldPackageQueryDto,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FieldPackage | undefined> {
    const out = await this.jobs.package(actor, jobId, { ifNoneMatch, trigger: q.trigger });
    res.setHeader('ETag', out.etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (out.notModified) {
      res.status(304);
      return undefined;
    }
    return out.body!;
  }

  @Get('jobs/:jobId/checklist')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M05 / M34 / M36 checklist groups for the caller (view=mine) or the whole job (view=all).' })
  @ApiOkResponse({ type: FieldChecklistResponse })
  checklist(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() q: FieldChecklistQueryDto): Promise<FieldChecklistResponse> {
    return this.jobs.checklist(actor, jobId, q.view ?? 'mine');
  }

  @Get('jobs/:jobId/contacts')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M33 site contacts. Phone numbers only with customers.contact_details.' })
  @ApiOkResponse({ type: FieldContactsResponse })
  contacts(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldContactsResponse> {
    return this.jobs.contacts(actor, jobId);
  }

  @Get('jobs/:jobId/equipment/:lineId')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M50 / M55 equipment line with its capture rows (serials, labels, modules).' })
  @ApiOkResponse({ type: FieldEquipmentResponse })
  equipment(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('lineId', linePipe) lineId: string): Promise<FieldEquipmentResponse> {
    return this.jobs.equipmentLine(actor, jobId, lineId);
  }

  @Get('tasks/:taskId')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'One requirement with slots, policy, lock and capture eligibility (M07, M10, M12, M49 headers).' })
  @ApiOkResponse({ type: FieldTaskDetail })
  task(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string): Promise<FieldTaskDetail> {
    return this.jobs.task(actor, taskId);
  }

  @Get('tasks/:taskId/history')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Attempt history of a requirement ("01 / original", "02 / resubmission").' })
  @ApiOkResponse({ type: FieldTaskHistory })
  taskHistory(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string): Promise<FieldTaskHistory> {
    return this.jobs.taskHistory(actor, taskId);
  }

  @Post('jobs/:jobId/check-ins')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @ApiOperation({ summary: 'M06 arrival check-in. Server distance against the pin version the device held; idempotent on clientCheckInId. Non-accepted results are still recorded (201).' })
  @ApiCreatedResponse({ type: FieldCheckInResponse })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED, PERMISSION_DENIED' })
  @ApiConflictResponse({ description: 'CLIENT_ID_IN_USE' })
  @ApiUnprocessableEntityResponse({ description: 'SITE_PIN_NOT_CONFIRMED, JOB_NOT_ACTIVE' })
  checkIn(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: CheckInDto): Promise<FieldCheckInResponse> {
    return this.checkIns.checkIn(actor, jobId, dto);
  }

  @Post('jobs/:jobId/site-review-requests')
  @RequirePermissions('evidence.raise_issue')
  @Idempotent()
  @ApiOperation({ summary: 'M09 / M30 site review request (REQ- issue to the office). Idempotent on clientRequestId.' })
  @ApiCreatedResponse({ type: FieldSiteReviewResponse })
  @ApiConflictResponse({ description: 'CLIENT_ID_IN_USE' })
  @ApiUnprocessableEntityResponse({ description: 'SITE_PIN_NOT_CONFIRMED, JOB_NOT_ACTIVE' })
  siteReview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: SiteReviewRequestDto): Promise<FieldSiteReviewResponse> {
    return this.checkIns.siteReview(actor, jobId, dto);
  }

  @Get('jobs/:jobId/handoff')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'M51 hand-off summary: server-acknowledged rows, incomplete work, open corrections, holds and why submission is blocked.' })
  @ApiOkResponse({ type: FieldHandoffResponse })
  handoff(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldHandoffResponse> {
    return this.submissions.handoff(actor, jobId);
  }

  @Post('jobs/:jobId/field-submissions')
  @RequirePermissions('evidence.capture')
  @Idempotent()
  @ApiOperation({ summary: 'M51 → M56 send field work to the office (field lead). Idempotent on clientSubmissionId.' })
  @ApiCreatedResponse({ type: FieldSubmissionResponse })
  @ApiForbiddenResponse({ description: 'NOT_FIELD_LEAD, FIELD_SESSION_REQUIRED' })
  @ApiConflictResponse({ description: 'FIELD_WORK_INCOMPLETE, OPEN_CORRECTION, NOT_CHECKED_IN, ALREADY_SUBMITTED, CLIENT_ID_IN_USE, STALE_VERSION' })
  @ApiUnprocessableEntityResponse({ description: 'JOB_NOT_ACTIVE' })
  submit(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: FieldSubmissionDto): Promise<FieldSubmissionResponse> {
    return this.submissions.submit(actor, jobId, dto);
  }

  @Get('jobs/:jobId/field-submissions/latest')
  @RequirePermissions('jobs.read')
  @HttpCode(200)
  @ApiOperation({ summary: 'M56 latest active field submission.' })
  @ApiOkResponse({ type: FieldSubmissionResponse })
  @ApiNotFoundResponse({ description: 'Not submitted yet' })
  latest(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldSubmissionResponse> {
    return this.submissions.latestSubmission(actor, jobId);
  }
}
