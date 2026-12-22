import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { ChecklistMigrationsService } from './checklist-migrations.service';
import { DecideChecklistMigrationDto, ProposeChecklistMigrationDto } from './dto/checklist-migrations.dto';
import { ChecklistMigrationItem, ChecklistMigrationPreview, ChecklistMigrationState } from './dto/checklist-migrations.response';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const versionPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('template_version', 'Checklist version not found.') });
const migrationPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job_template_migration', 'Checklist change not found.') });

/** Move an assigned job to a newer checklist version: preview, propose, second-person review, apply (BRD p6-30). */
@ApiTags('Checklist changes')
@Controller('jobs/:jobId/checklist-migrations')
export class ChecklistMigrationsController {
  constructor(private readonly migrations: ChecklistMigrationsService) {}

  @Get()
  @RequireAnyPermission('jobs.template_migrate', 'jobs.approve')
  @ApiOkResponse({ type: ChecklistMigrationState })
  @ApiNotFoundResponse()
  state(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<ChecklistMigrationState> {
    return this.migrations.state(actor, jobId);
  }

  @Get('preview/:templateVersionId')
  @RequirePermissions('jobs.template_migrate')
  @ApiOperation({ summary: 'Differences between the pinned version and a later published one, for this job' })
  @ApiOkResponse({ type: ChecklistMigrationPreview })
  @ApiNotFoundResponse()
  preview(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('templateVersionId', versionPipe) versionId: string,
  ): Promise<ChecklistMigrationPreview> {
    return this.migrations.preview(actor, jobId, versionId);
  }

  @Post()
  @RequirePermissions('jobs.template_migrate')
  @Idempotent()
  @ApiCreatedResponse({ type: ChecklistMigrationItem })
  @ApiConflictResponse({ description: 'STALE_VERSION, MIGRATION_OPEN (one open proposal per job).' })
  @ApiUnprocessableEntityResponse({ description: 'MIGRATION_NOT_ALLOWED (draft, approved or closed job, version not newer).' })
  propose(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Body() dto: ProposeChecklistMigrationDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<ChecklistMigrationItem> {
    return this.migrations.propose(actor, jobId, dto, key?.trim() || undefined);
  }

  @Post(':migrationId/approve')
  @RequireAnyPermission('jobs.template_migrate', 'jobs.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve and apply in one transaction; accepted evidence is kept' })
  @ApiOkResponse({ type: ChecklistMigrationItem })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED, OWN_REQUEST.' })
  @ApiConflictResponse({ description: 'STALE_VERSION, MIGRATION_STALE (the job changed after the proposal).' })
  approve(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('migrationId', migrationPipe) id: string,
    @Body() dto: DecideChecklistMigrationDto,
  ): Promise<ChecklistMigrationItem> {
    return this.migrations.approve(actor, jobId, id, dto);
  }

  @Post(':migrationId/reject')
  @RequireAnyPermission('jobs.template_migrate', 'jobs.approve')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: ChecklistMigrationItem })
  @ApiForbiddenResponse({ description: 'OWN_REQUEST.' })
  reject(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('migrationId', migrationPipe) id: string,
    @Body() dto: DecideChecklistMigrationDto,
  ): Promise<ChecklistMigrationItem> {
    return this.migrations.reject(actor, jobId, id, dto);
  }

  @Post(':migrationId/withdraw')
  @RequirePermissions('jobs.template_migrate')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: ChecklistMigrationItem })
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('migrationId', migrationPipe) id: string,
    @Body() dto: DecideChecklistMigrationDto,
  ): Promise<ChecklistMigrationItem> {
    return this.migrations.withdraw(actor, jobId, id, dto);
  }
}
