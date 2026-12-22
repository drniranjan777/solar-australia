import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { PageQueryDto } from '../../common/http/pagination';
import { Idempotent } from '../../core/idempotency';
import {
  CreateFixtureDto,
  CreateReferenceSourceDto,
  CreateRuleVersionDto,
  ListRuleVersionsQueryDto,
  RetireRuleVersionDto,
  RuleApprovalDto,
  SubmitRuleVersionDto,
  UpdateReferenceSourceDto,
  UpdateRuleVersionDto,
} from './dto/stc-rules.dto';
import {
  StcFixtureItem,
  StcFixtureList,
  StcReferenceSourceItem,
  StcReferenceSourceList,
  StcRuleControls,
  StcRuleVersionDetail,
  StcRuleVersionPage,
  StcTestRunItem,
  StcTestRunPage,
} from './dto/stc-rules.response';
import { STC_RULE_PERMISSIONS as P, StcRulesService } from './stc-rules.service';

const versionId = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Rule version') });
const fixtureId = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Fixture') });
const sourceId = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Reference source') });

/**
 * S07 STC calculation rules (Super Admin). Platform sessions only; platform.rules.read to view,
 * platform.rules.manage to draft and test, platform.rules.publish to verify, approve and retire.
 */
@ApiTags('STC rules')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Missing platform permission, or WORKSPACE_DENIED for company and field sessions.' })
@Controller('platform/stc-rules')
export class StcRulesController {
  constructor(private readonly rules: StcRulesService) {}

  @Get('versions')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Rule library: versions with status and the technologies that have no verified rule' })
  @ApiOkResponse({ type: StcRuleVersionPage })
  list(@CurrentActor() actor: Actor, @Query() query: ListRuleVersionsQueryDto): Promise<StcRuleVersionPage> {
    return this.rules.list(actor, query);
  }

  @Post('versions')
  @RequirePermissions(P.manage)
  @Idempotent()
  @ApiOperation({ summary: 'New rule version (draft), blank or based on another version (copies parameters and fixtures)' })
  @ApiCreatedResponse({ type: StcRuleVersionDetail })
  create(@CurrentActor() actor: Actor, @Body() body: CreateRuleVersionDto): Promise<StcRuleVersionDetail> {
    return this.rules.create(actor, body);
  }

  @Get('versions/:id')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Rule version with parameters, validation issues, boundary tests, lock reasons, approvals and actions' })
  @ApiOkResponse({ type: StcRuleVersionDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('id', versionId) id: string): Promise<StcRuleVersionDetail> {
    return this.rules.detail(actor, id);
  }

  @Patch('versions/:id')
  @RequirePermissions(P.manage)
  @ApiOperation({ summary: 'Save draft (any change to parameters, valid inputs, rounding or dates resets fixture results to "Not run")' })
  @ApiOkResponse({ type: StcRuleVersionDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION, NOT_DRAFT or OVERLAP ("Overlaps PV v6 (from 01/07/2026)").' })
  update(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Body() body: UpdateRuleVersionDto): Promise<StcRuleVersionDetail> {
    return this.rules.update(actor, id, body);
  }

  @Delete('versions/:id')
  @RequirePermissions(P.manage)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a draft that was never submitted' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'NOT_DRAFT or REVIEW_HISTORY.' })
  async remove(@CurrentActor() actor: Actor, @Param('id', versionId) id: string): Promise<void> {
    await this.rules.remove(actor, id);
  }

  @Post('versions/:id/submit')
  @RequirePermissions(P.manage)
  @Idempotent()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit for review (notifies users who verify STC rules)' })
  @ApiOkResponse({ type: StcRuleVersionDetail })
  @ApiUnprocessableEntityResponse({ description: 'PUBLICATION_LOCKED with details.reasons.' })
  submit(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Body() body: SubmitRuleVersionDto): Promise<StcRuleVersionDetail> {
    return this.rules.submit(actor, id, body.rowVersion);
  }

  @Post('versions/:id/approvals')
  @RequirePermissions(P.publish)
  @Idempotent()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Approve or return (second person, never the author). Approval needs a recent step-up and a passing test run on the current parameters hash; the approval that reaches the required count publishes the version (or schedules it for a future effective date).',
  })
  @ApiOkResponse({ type: StcRuleVersionDetail })
  @ApiForbiddenResponse({ description: 'AUTHOR_CANNOT_APPROVE or STEP_UP_REQUIRED.' })
  @ApiConflictResponse({ description: 'INVALID_STATE, ALREADY_DECIDED or OVERLAP.' })
  @ApiUnprocessableEntityResponse({ description: 'PUBLICATION_LOCKED with details.reasons.' })
  decide(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Body() body: RuleApprovalDto): Promise<StcRuleVersionDetail> {
    return this.rules.decide(actor, id, body);
  }

  @Post('versions/:id/retire')
  @RequirePermissions(P.publish)
  @RequireStepUp()
  @Idempotent()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retire a version: it stops serving estimates (they show "Estimate unavailable" unless another version applies)' })
  @ApiOkResponse({ type: StcRuleVersionDetail })
  retire(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Body() body: RetireRuleVersionDto): Promise<StcRuleVersionDetail> {
    return this.rules.retire(actor, id, body.reason);
  }

  @Get('versions/:id/fixtures')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Calculator fixtures (reference results) of a version' })
  @ApiOkResponse({ type: StcFixtureList })
  fixtures(@Param('id', versionId) id: string): Promise<StcFixtureList> {
    return this.rules.listFixtures(id);
  }

  @Post('versions/:id/fixtures')
  @RequirePermissions(P.manage)
  @Idempotent()
  @ApiOperation({ summary: 'Add a calculator fixture to a draft' })
  @ApiCreatedResponse({ type: StcFixtureItem })
  addFixture(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Body() body: CreateFixtureDto): Promise<StcFixtureItem> {
    return this.rules.addFixture(actor, id, body);
  }

  @Delete('versions/:id/fixtures/:fixtureId')
  @RequirePermissions(P.manage)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a fixture from a draft' })
  @ApiNoContentResponse()
  async removeFixture(@CurrentActor() actor: Actor, @Param('id', versionId) id: string, @Param('fixtureId', fixtureId) fid: string): Promise<void> {
    await this.rules.removeFixture(actor, id, fid);
  }

  @Post('versions/:id/test-runs')
  @RequireAnyPermission(P.manage, P.publish)
  @ApiOperation({ summary: 'Run every fixture against the version’s parameters (drafts; reviewers may re-run while in review)' })
  @ApiCreatedResponse({ type: StcTestRunItem })
  @ApiUnprocessableEntityResponse({ description: 'NO_FIXTURES.' })
  runTests(@CurrentActor() actor: Actor, @Param('id', versionId) id: string): Promise<StcTestRunItem> {
    return this.rules.runTests(actor, id);
  }

  @Get('versions/:id/test-runs')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Test runs of a version, newest first' })
  @ApiOkResponse({ type: StcTestRunPage })
  testRuns(@Param('id', versionId) id: string, @Query() query: PageQueryDto): Promise<StcTestRunPage> {
    return this.rules.listTestRuns(id, query);
  }

  @Get('reference-sources')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Managed list of reference sources' })
  @ApiOkResponse({ type: StcReferenceSourceList })
  sources(): Promise<StcReferenceSourceList> {
    return this.rules.listSources();
  }

  @Post('reference-sources')
  @RequirePermissions(P.manage)
  @Idempotent()
  @ApiOperation({ summary: 'Add a reference source' })
  @ApiCreatedResponse({ type: StcReferenceSourceItem })
  @ApiConflictResponse({ description: 'DUPLICATE name.' })
  createSource(@CurrentActor() actor: Actor, @Body() body: CreateReferenceSourceDto): Promise<StcReferenceSourceItem> {
    return this.rules.createSource(actor, body);
  }

  @Patch('reference-sources/:id')
  @RequirePermissions(P.manage)
  @ApiOperation({ summary: 'Rename, link or deactivate a reference source' })
  @ApiOkResponse({ type: StcReferenceSourceItem })
  updateSource(@CurrentActor() actor: Actor, @Param('id', sourceId) id: string, @Body() body: UpdateReferenceSourceDto): Promise<StcReferenceSourceItem> {
    return this.rules.updateSource(actor, id, body);
  }

  @Get('controls')
  @RequirePermissions(P.read)
  @ApiOperation({ summary: 'Control checks (required reviewers, missing-rule behaviour) and the method schemas S07 renders' })
  @ApiOkResponse({ type: StcRuleControls })
  controls(): Promise<StcRuleControls> {
    return this.rules.controls();
  }
}
