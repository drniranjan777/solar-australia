import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import { Idempotent } from '../../../core/idempotency';
import {
  CreateReadinessItemDto,
  ReadinessDecisionDto,
  ReadinessListQueryDto,
  ReadinessVersionDto,
  RevokeReadinessItemDto,
  UpdateReadinessItemDto,
  WithdrawReadinessItemDto,
} from './dto/readiness.dto';
import { ReadinessItemDetail, ReadinessItemPage, ReadinessOptions, ReadinessSummary } from './dto/readiness.response';
import { READINESS_APPROVE, READINESS_MANAGE, ReadinessService } from './readiness.service';

/**
 * Release readiness register (S21 sub-page /settings/readiness; BRD p2-50, p18-03, p18-46). Read by
 * holders of platform.readiness.manage or .approve; drafted and submitted with .manage; decided and
 * revoked with .approve (step-up, never by the requester of the round).
 */
@ApiTags('Platform settings')
@Controller('platform/readiness')
export class ReadinessController {
  constructor(private readonly readiness: ReadinessService) {}

  @Get('options')
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: ReadinessOptions })
  options(): Promise<ReadinessOptions> {
    return this.readiness.options();
  }

  /** S21 panel: state of every production gate and counts by status. */
  @Get('summary')
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: ReadinessSummary })
  summary(): Promise<ReadinessSummary> {
    return this.readiness.summary();
  }

  @Get('items')
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: ReadinessItemPage })
  list(@Query() query: ReadinessListQueryDto): Promise<ReadinessItemPage> {
    return this.readiness.list(query);
  }

  @Post('items')
  @RequirePermissions(READINESS_MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: ReadinessItemDetail })
  create(@Body() dto: CreateReadinessItemDto): Promise<ReadinessItemDetail> {
    return this.readiness.create(dto);
  }

  @Get('items/:itemId')
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: ReadinessItemDetail })
  @ApiNotFoundResponse()
  get(@Param('itemId') itemId: string): Promise<ReadinessItemDetail> {
    return this.readiness.get(itemId);
  }

  /** Draft and "review again" items only (409 ITEM_NOT_EDITABLE, 409 STALE_VERSION). */
  @Patch('items/:itemId')
  @RequirePermissions(READINESS_MANAGE)
  @ApiOkResponse({ type: ReadinessItemDetail })
  @ApiConflictResponse({ description: 'ITEM_NOT_EDITABLE or STALE_VERSION.' })
  update(@Param('itemId') itemId: string, @Body() dto: UpdateReadinessItemDto): Promise<ReadinessItemDetail> {
    return this.readiness.update(itemId, dto);
  }

  /** Starts a new approval round; content is frozen until the decision. */
  @Post('items/:itemId/submit')
  @RequirePermissions(READINESS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: ReadinessItemDetail })
  submit(@Param('itemId') itemId: string, @Body() dto: ReadinessVersionDto): Promise<ReadinessItemDetail> {
    return this.readiness.submit(itemId, dto.rowVersion);
  }

  @Post('items/:itemId/withdraw')
  @RequirePermissions(READINESS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: ReadinessItemDetail })
  withdraw(@Param('itemId') itemId: string, @Body() dto: WithdrawReadinessItemDto): Promise<ReadinessItemDetail> {
    return this.readiness.withdraw(itemId, dto);
  }

  /** Approve, approve with changes or review again (step-up; 403 SELF_APPROVAL_NOT_ALLOWED for the requester). */
  @Post('items/:itemId/decisions')
  @RequirePermissions(READINESS_APPROVE)
  @HttpCode(200)
  @ApiOkResponse({ type: ReadinessItemDetail })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED or SELF_APPROVAL_NOT_ALLOWED.' })
  decide(@Param('itemId') itemId: string, @Body() dto: ReadinessDecisionDto): Promise<ReadinessItemDetail> {
    return this.readiness.decide(itemId, dto);
  }

  /** An approval that no longer stands (e.g. the approved version was replaced); step-up and a reason. */
  @Post('items/:itemId/revoke')
  @RequirePermissions(READINESS_APPROVE)
  @HttpCode(200)
  @ApiOkResponse({ type: ReadinessItemDetail })
  revoke(@Param('itemId') itemId: string, @Body() dto: RevokeReadinessItemDto): Promise<ReadinessItemDetail> {
    return this.readiness.revoke(itemId, dto);
  }
}
