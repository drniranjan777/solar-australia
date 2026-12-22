import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import { Idempotent } from '../../core/idempotency';
import {
  CancelPlanVersionDto,
  CreatePlanDto,
  CreatePlanVersionDto,
  DiscardPlanVersionQueryDto,
  FeePreviewDto,
  PlanListQueryDto,
  SchedulePlanVersionDto,
  UpdatePlanVersionDto,
} from './dto/plan.dto';
import {
  CreatedPlan,
  FeatureFlagList,
  FeePreview,
  PlanDetail,
  PlanFormOptions,
  PlanList,
  PlanVersionDetail,
  PlanVersionHistory,
  PlanVersionImpact,
} from './dto/plan.response';
import { PlansService } from './plans.service';

/** Reading plans is needed by the plans pages and by company screens that show or choose a plan (S03, S04, S22). */
const PLAN_READERS = ['platform.plans.manage', 'platform.companies.read'] as const;

/** Plans & pricing (S05) and Set the STC fee (S06). */
@ApiTags('Plans')
@Controller('platform/plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  /** S05 plan cards (non-archived plans unless ?status= is given), with company counts and version summaries. */
  @Get()
  @RequireAnyPermission(...PLAN_READERS)
  @ApiOkResponse({ type: PlanList })
  async list(@Query() query: PlanListQueryDto): Promise<PlanList> {
    return { items: await this.plans.list(query.status) };
  }

  /** S06 form options: validity, renewal, billing events (with the Finance decision gate), job types, feature flags, fee preview sample. */
  @Get('options')
  @RequirePermissions('platform.plans.manage')
  @ApiOkResponse({ type: PlanFormOptions })
  options(): Promise<PlanFormOptions> {
    return this.plans.options();
  }

  /** S06 /plans/new: creates the plan (status draft) and its Draft v1. */
  @Post()
  @RequirePermissions('platform.plans.manage')
  @Idempotent()
  @ApiCreatedResponse({ type: CreatedPlan })
  create(@Body() dto: CreatePlanDto): Promise<CreatedPlan> {
    return this.plans.createPlan(dto);
  }

  @Get(':planId')
  @RequireAnyPermission(...PLAN_READERS)
  @ApiOkResponse({ type: PlanDetail })
  @ApiNotFoundResponse()
  get(@Param('planId') planId: string): Promise<PlanDetail> {
    return this.plans.get(planId);
  }

  /** S05 "Price history" (newest version first). */
  @Get(':planId/versions')
  @RequireAnyPermission(...PLAN_READERS)
  @ApiOkResponse({ type: PlanVersionHistory })
  history(@Param('planId') planId: string): Promise<PlanVersionHistory> {
    return this.plans.history(planId);
  }

  /** New Draft v{next} copied from basedOnVersionId (default: the active version). */
  @Post(':planId/versions')
  @RequirePermissions('platform.plans.manage')
  @Idempotent()
  @ApiCreatedResponse({ type: PlanVersionDetail })
  @ApiConflictResponse({ description: 'DRAFT_EXISTS: the plan already has an open draft (details.versionId).' })
  createVersion(@Param('planId') planId: string, @Body() dto: CreatePlanVersionDto): Promise<PlanVersionDetail> {
    return this.plans.createVersion(planId, dto.basedOnVersionId);
  }

  @Get(':planId/versions/:versionId')
  @RequireAnyPermission(...PLAN_READERS)
  @ApiOkResponse({ type: PlanVersionDetail })
  @ApiNotFoundResponse()
  getVersion(@Param('planId') planId: string, @Param('versionId') versionId: string): Promise<PlanVersionDetail> {
    return this.plans.getVersion(planId, versionId);
  }

  /** Draft autosave (rowVersion in the body; 409 STALE_VERSION, 409 VERSION_NOT_DRAFT). */
  @Patch(':planId/versions/:versionId')
  @RequirePermissions('platform.plans.manage')
  @ApiOkResponse({ type: PlanVersionDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION or VERSION_NOT_DRAFT.' })
  update(@Param('planId') planId: string, @Param('versionId') versionId: string, @Body() dto: UpdatePlanVersionDto): Promise<PlanVersionDetail> {
    return this.plans.updateVersion(planId, versionId, dto);
  }

  /** Discard a draft (a never-published plan without versions is removed with it). */
  @Delete(':planId/versions/:versionId')
  @RequirePermissions('platform.plans.manage')
  @HttpCode(200)
  @ApiOkResponse({ schema: { type: 'object', properties: { planDeleted: { type: 'boolean' } } } })
  @ApiConflictResponse({ description: 'VERSION_NOT_DRAFT or STALE_VERSION.' })
  discard(@Param('planId') planId: string, @Param('versionId') versionId: string, @Query() query: DiscardPlanVersionQueryDto): Promise<{ planDeleted: boolean }> {
    return this.plans.discardVersion(planId, versionId, query.rowVersion);
  }

  /** S06 "Publication impact" and the schedule modal: affected companies, seat warnings, overlaps, blocking issues. */
  @Get(':planId/versions/:versionId/impact')
  @RequirePermissions('platform.plans.manage')
  @ApiOkResponse({ type: PlanVersionImpact })
  impact(@Param('planId') planId: string, @Param('versionId') versionId: string): Promise<PlanVersionImpact> {
    return this.plans.impact(planId, versionId);
  }

  /** S06 dark panel: fee for the sample quantities (billing.feePreviewSample) in integer cents. */
  @Post(':planId/versions/:versionId/fee-preview')
  @RequirePermissions('platform.plans.manage')
  @HttpCode(200)
  @ApiOkResponse({ type: FeePreview })
  @ApiUnprocessableEntityResponse({ description: 'RATES_REQUIRED: the version has no PV or battery rate yet.' })
  feePreview(@Param('planId') planId: string, @Param('versionId') versionId: string, @Body() dto: FeePreviewDto): Promise<FeePreview> {
    return this.plans.feePreview(planId, versionId, dto);
  }

  /** "Schedule rate": publishes the draft (read-only from now on) and notifies affected companies. */
  @Post(':planId/versions/:versionId/schedule')
  @RequirePermissions('platform.plans.manage')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PlanVersionDetail })
  @ApiConflictResponse({ description: 'OVERLAP (another version starts on or after the effective date), VERSION_NOT_DRAFT, STALE_VERSION.' })
  schedule(@Param('planId') planId: string, @Param('versionId') versionId: string, @Body() dto: SchedulePlanVersionDto): Promise<PlanVersionDetail> {
    return this.plans.schedule(planId, versionId, dto);
  }

  /** "Cancel schedule" (reason required); the previous version runs on. */
  @Post(':planId/versions/:versionId/cancel')
  @RequirePermissions('platform.plans.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOkResponse({ type: PlanVersionDetail })
  @ApiConflictResponse({ description: 'VERSION_NOT_SCHEDULED or STALE_VERSION.' })
  cancel(@Param('planId') planId: string, @Param('versionId') versionId: string, @Body() dto: CancelPlanVersionDto): Promise<PlanVersionDetail> {
    return this.plans.cancel(planId, versionId, dto);
  }
}

/** S06 "Feature flags" options (data-driven). */
@ApiTags('Plans')
@Controller('platform/feature-flags')
export class FeatureFlagsController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @RequireAnyPermission(...PLAN_READERS)
  @ApiOkResponse({ type: FeatureFlagList })
  async list(): Promise<FeatureFlagList> {
    return { items: await this.plans.featureFlags() };
  }
}

