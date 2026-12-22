import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { ChecklistsService } from './checklists.service';
import {
  ApproverQueryDto,
  ArchiveVersionDto,
  CreateDraftVersionDto,
  CreateTaskDefinitionDto,
  DiffQueryDto,
  PreviewSampleDto,
  PublishVersionDto,
  ReturnVersionDto,
  SubmitVersionDto,
  TaskDefinitionQueryDto,
  UpdateTaskDefinitionDto,
  VersionListQueryDto,
} from './dto/checklist.dto';
import {
  ApproverList,
  ChecklistPreview,
  ChecklistTemplateDetail,
  ChecklistTemplateList,
  TaskDefinitionDetail,
  TaskDefinitionList,
  TemplateVersionDetail,
  TemplateVersionDiff,
  TemplateVersionPage,
} from './dto/checklist.response';
import { TaskDefinitionsService } from './task-definitions.service';

const READ = ['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish'] as const;
const MANAGE = 'platform.templates.manage';
const PUBLISH = 'platform.templates.publish';

/**
 * Global checklist templates (S11, S13, UI-08, UI-08-A). Platform sessions only: a company session
 * calling any of these routes gets 403 (BRD p4 control test, T01).
 */
@ApiTags('Checklists')
@ApiForbiddenResponse({ description: 'Missing platform.templates.* permission, or not a platform session.' })
@Controller('platform/checklist-templates')
export class ChecklistTemplatesController {
  constructor(
    private readonly checklists: ChecklistsService,
    private readonly definitions: TaskDefinitionsService,
  ) {}

  /** Templates (one per job type) with their versions, newest first (S11 "Checklist templates", UI-08 "New draft version"). */
  @Get()
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: ChecklistTemplateList })
  listTemplates(): Promise<ChecklistTemplateList> {
    return this.checklists.listTemplates();
  }

  /** Version register with tab counts (UI-08: ?status=all|published|drafts|archived). */
  @Get('versions')
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: TemplateVersionPage })
  listVersions(@Query() query: VersionListQueryDto): Promise<TemplateVersionPage> {
    return this.checklists.listVersions(query);
  }

  /** Platform users who may approve a version (holders of platform.templates.publish, excluding the author and the caller). */
  @Get('approvers')
  @RequirePermissions(MANAGE)
  @ApiOkResponse({ type: ApproverList })
  approvers(@CurrentActor() actor: Actor, @Query() query: ApproverQueryDto): Promise<ApproverList> {
    return this.checklists.approvers(actor, query.versionId);
  }

  /** One version (S12 heading, S13, UI-08-A publication panel). */
  @Get('versions/:versionId')
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: TemplateVersionDetail })
  @ApiNotFoundResponse()
  getVersion(@Param('versionId') versionId: string): Promise<TemplateVersionDetail> {
    return this.checklists.getVersion(versionId);
  }

  /** Discards an undecided draft. */
  @Delete('versions/:versionId')
  @RequirePermissions(MANAGE)
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'NOT_DRAFT or DRAFT_HAS_HISTORY.' })
  async discard(@Param('versionId') versionId: string): Promise<void> {
    await this.checklists.discardDraft(versionId);
  }

  /** Generated requirements for a sample job and the publication checks (S13). */
  @Post('versions/:versionId/preview')
  @RequireAnyPermission(...READ)
  @HttpCode(200)
  @ApiOkResponse({ type: ChecklistPreview })
  preview(@Param('versionId') versionId: string, @Body() body: PreviewSampleDto): Promise<ChecklistPreview> {
    return this.checklists.preview(versionId, body ?? {});
  }

  /** Task-level differences against another version of the same template (UI-08-A, S13 publish summary). */
  @Get('versions/:versionId/diff')
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: TemplateVersionDiff })
  diff(@Param('versionId') versionId: string, @Query() query: DiffQueryDto): Promise<TemplateVersionDiff> {
    return this.checklists.diff(versionId, query.against);
  }

  /** draft → in_review with a change note and nominated approver (UI-08-A; S13 "Request approval"). */
  @Post('versions/:versionId/submit')
  @RequirePermissions(MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateVersionDetail })
  @ApiUnprocessableEntityResponse({ description: 'TEMPLATE_INVALID: validation problems in details.problems.' })
  submit(@CurrentActor() actor: Actor, @Param('versionId') versionId: string, @Body() body: SubmitVersionDto): Promise<TemplateVersionDetail> {
    return this.checklists.submit(actor, versionId, body);
  }

  /** in_review → draft by the author or submitter. */
  @Post('versions/:versionId/withdraw')
  @RequirePermissions(MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateVersionDetail })
  withdraw(@CurrentActor() actor: Actor, @Param('versionId') versionId: string): Promise<TemplateVersionDetail> {
    return this.checklists.withdraw(actor, versionId);
  }

  /** in_review → draft with a reason, by an approver who is not the author (UI-08-A "Return to draft"). */
  @Post('versions/:versionId/return')
  @RequirePermissions(PUBLISH)
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateVersionDetail })
  returnToDraft(@CurrentActor() actor: Actor, @Param('versionId') versionId: string, @Body() body: ReturnVersionDto): Promise<TemplateVersionDetail> {
    return this.checklists.returnToDraft(actor, versionId, body);
  }

  /**
   * Approves and publishes a version for all companies from a date (S13, UI-08-A). The publisher is the
   * recorded approver and never the author: 403 SELF_APPROVAL_NOT_ALLOWED. 409 ALREADY_SCHEDULED,
   * 422 TEMPLATE_INVALID / READINESS_APPROVAL_REQUIRED.
   */
  @Post('versions/:versionId/publish')
  @RequirePermissions(PUBLISH)
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateVersionDetail })
  @ApiConflictResponse({ description: 'ALREADY_SCHEDULED or NOT_PUBLISHABLE.' })
  @ApiUnprocessableEntityResponse({ description: 'TEMPLATE_INVALID or READINESS_APPROVAL_REQUIRED.' })
  publish(@CurrentActor() actor: Actor, @Param('versionId') versionId: string, @Body() body: PublishVersionDto): Promise<TemplateVersionDetail> {
    return this.checklists.publish(actor, versionId, body);
  }

  /** Scheduled or superseded → archived (never deleted; jobs keep referencing it). */
  @Post('versions/:versionId/archive')
  @RequirePermissions(PUBLISH)
  @RequireStepUp()
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateVersionDetail })
  archive(@CurrentActor() actor: Actor, @Param('versionId') versionId: string, @Body() body: ArchiveVersionDto): Promise<TemplateVersionDetail> {
    return this.checklists.archive(actor, versionId, body);
  }

  /** Adds a task definition to a draft (S12 create). */
  @Post('versions/:versionId/definitions')
  @RequirePermissions(MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: TaskDefinitionDetail })
  @ApiConflictResponse({ description: 'VERSION_LOCKED: the version is no longer a draft.' })
  createDefinition(@Param('versionId') versionId: string, @Body() body: CreateTaskDefinitionDto): Promise<TaskDefinitionDetail> {
    return this.definitions.create(versionId, body);
  }

  @Get('versions/:versionId/definitions/:definitionId')
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: TaskDefinitionDetail })
  @ApiNotFoundResponse()
  getDefinition(@Param('versionId') versionId: string, @Param('definitionId') definitionId: string): Promise<TaskDefinitionDetail> {
    return this.definitions.get(versionId, definitionId);
  }

  /** Edits a task definition of a draft (S12 "Preview task"); rowVersion required (409 STALE_VERSION). */
  @Patch('versions/:versionId/definitions/:definitionId')
  @RequirePermissions(MANAGE)
  @ApiOkResponse({ type: TaskDefinitionDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION or VERSION_LOCKED.' })
  updateDefinition(
    @Param('versionId') versionId: string,
    @Param('definitionId') definitionId: string,
    @Body() body: UpdateTaskDefinitionDto,
  ): Promise<TaskDefinitionDetail> {
    return this.definitions.update(versionId, definitionId, body);
  }

  @Delete('versions/:versionId/definitions/:definitionId')
  @RequirePermissions(MANAGE)
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'TASK_HAS_DEPENDANTS or VERSION_LOCKED.' })
  async removeDefinition(@Param('versionId') versionId: string, @Param('definitionId') definitionId: string): Promise<void> {
    await this.definitions.remove(versionId, definitionId);
  }

  /** One template with its versions (UI-08-A). */
  @Get(':templateId')
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: ChecklistTemplateDetail })
  @ApiNotFoundResponse()
  getTemplate(@Param('templateId') templateId: string): Promise<ChecklistTemplateDetail> {
    return this.checklists.getTemplate(templateId);
  }

  /** Starts a draft version copied from another version (S11 "Start a new draft", UI-08 "New draft version"); 409 DRAFT_EXISTS. */
  @Post(':templateId/versions')
  @RequirePermissions(MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: TemplateVersionDetail })
  @ApiConflictResponse({ description: 'DRAFT_EXISTS: the template already has an open draft (details.versionId).' })
  createDraft(@CurrentActor() actor: Actor, @Param('templateId') templateId: string, @Body() body: CreateDraftVersionDto): Promise<TemplateVersionDetail> {
    return this.checklists.createDraft(actor, templateId, body ?? {});
  }
}

/** The task library across checklist versions (S11 "Task definitions"). */
@ApiTags('Checklists')
@ApiForbiddenResponse({ description: 'Missing platform.templates.* permission, or not a platform session.' })
@Controller('platform/task-definitions')
export class TaskDefinitionsController {
  constructor(private readonly definitions: TaskDefinitionsService) {}

  @Get()
  @RequireAnyPermission(...READ)
  @ApiOkResponse({ type: TaskDefinitionList })
  list(@Query() query: TaskDefinitionQueryDto): Promise<TaskDefinitionList> {
    return this.definitions.list(query);
  }
}
