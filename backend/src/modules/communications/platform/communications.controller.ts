import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { ApiCsvResponse } from '../../../common/http/csv';
import { Idempotent } from '../../../core/idempotency/idempotent.decorator';
import { AUDIT_READ, COMMUNICATIONS_MANAGE, CommunicationSettingsService } from './communication-settings.service';
import {
  MessageLogQueryDto,
  PreviewTemplateDto,
  PublishTemplateDto,
  RetryMessageDto,
  SaveTemplateDraftDto,
  SendTestMessageDto,
  TemplateDraftVersionQuery,
  TemplatePreviewQueryDto,
  UpdateCommunicationSettingsDto,
  UpdateDeliveryRuleDto,
} from './dto/communications.dto';
import {
  CommunicationSettingsView,
  DeliveryRuleList,
  DeliveryRuleView,
  MessageLogOptions,
  MessageLogPage,
  MessageRetryQueued,
  TemplateDetail,
  TemplatePreview,
  TestMessageQueued,
} from './dto/communications.response';
import { MessageLogService } from './message-log.service';
import { TemplatesService } from './templates.service';

/**
 * S17 Email & SMS and S17-A Edit notification template (BRD p5 communication). Holders of
 * platform.communications.manage edit; holders of platform.audit.read see the page read-only.
 */
@ApiTags('Communications')
@Controller('platform/communications')
export class CommunicationsController {
  constructor(
    private readonly settings: CommunicationSettingsService,
    private readonly templates: TemplatesService,
  ) {}

  /** Masked provider settings (keys are never returned, only their last four characters). */
  @Get('settings')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: CommunicationSettingsView })
  getSettings(@CurrentActor() actor: Actor): Promise<CommunicationSettingsView> {
    return this.settings.get(actor);
  }

  /** Saves the email and SMS settings (step-up when a provider key changes; 409 STALE_VERSION). */
  @Put('settings')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @ApiOkResponse({ type: CommunicationSettingsView })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED when a provider key changes.' })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  updateSettings(@Body() dto: UpdateCommunicationSettingsDto, @CurrentActor() actor: Actor): Promise<CommunicationSettingsView> {
    return this.settings.update(dto, actor);
  }

  /** Queues a test message to the caller's own verified contact (202 with the MSG reference). */
  @Post('test')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @Idempotent()
  @HttpCode(202)
  @ApiAcceptedResponse({ type: TestMessageQueued })
  @ApiUnprocessableEntityResponse({ description: 'CHANNEL_NOT_CONFIGURED, NO_RECIPIENT_ADDRESS, CHANNEL_NOT_SUPPORTED, TEMPLATE_NOT_PUBLISHED or TEST_NOT_ALLOWED.' })
  sendTest(@Body() dto: SendTestMessageDto, @CurrentActor() actor: Actor): Promise<TestMessageQueued> {
    return this.settings.sendTest(dto, actor);
  }

  /** S17 "Delivery rules" with the latest delivery state per trigger. */
  @Get('rules')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: DeliveryRuleList })
  rules(): Promise<DeliveryRuleList> {
    return this.templates.rules();
  }

  /** Channels, timing and enablement (422 RULE_LOCKED, TEMPLATE_CHANNEL_MISSING). */
  @Put('rules/:triggerKey')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @ApiOkResponse({ type: DeliveryRuleView })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'RULE_LOCKED or TEMPLATE_CHANNEL_MISSING.' })
  updateRule(@Param('triggerKey') triggerKey: string, @Body() dto: UpdateDeliveryRuleDto, @CurrentActor() actor: Actor): Promise<DeliveryRuleView> {
    return this.templates.updateRule(triggerKey, dto, actor);
  }

  /** Published and draft versions, allowed variables and sample values. */
  @Get('templates/:templateKey')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: TemplateDetail })
  @ApiNotFoundResponse()
  template(@Param('templateKey') key: string, @CurrentActor() actor: Actor): Promise<TemplateDetail> {
    return this.templates.get(key, actor);
  }

  /** Rendered preview with the sample values (draft when one exists unless ?version=published). */
  @Get('templates/:templateKey/preview')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: TemplatePreview })
  @ApiNotFoundResponse()
  preview(@Param('templateKey') key: string, @Query() query: TemplatePreviewQueryDto): Promise<TemplatePreview> {
    return this.templates.preview(key, query.version);
  }

  /** Renders unsaved content; variable problems are listed in `problems` (nothing is stored). */
  @Post('templates/:templateKey/preview')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: TemplatePreview })
  previewDraft(@Param('templateKey') key: string, @Body() dto: PreviewTemplateDto): Promise<TemplatePreview> {
    return this.templates.previewDraft(key, dto);
  }

  /** Creates (rowVersion 0) or updates the draft (400 for unknown or disallowed variables). */
  @Put('templates/:templateKey/draft')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @ApiOkResponse({ type: TemplateDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  saveDraft(@Param('templateKey') key: string, @Body() dto: SaveTemplateDraftDto, @CurrentActor() actor: Actor): Promise<TemplateDetail> {
    return this.templates.saveDraft(key, dto, actor);
  }

  @Delete('templates/:templateKey/draft')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @ApiOkResponse({ type: TemplateDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  discardDraft(@Param('templateKey') key: string, @Query() query: TemplateDraftVersionQuery, @CurrentActor() actor: Actor): Promise<TemplateDetail> {
    return this.templates.discardDraft(key, query.rowVersion, actor);
  }

  /** Publishes the draft; published wording is frozen and queued messages keep their version. */
  @Post('templates/:templateKey/publish')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: TemplateDetail })
  @ApiUnprocessableEntityResponse({ description: 'NO_DRAFT.' })
  publish(@Param('templateKey') key: string, @Body() dto: PublishTemplateDto, @CurrentActor() actor: Actor): Promise<TemplateDetail> {
    return this.templates.publish(key, dto, actor);
  }
}

/** UI-11 "Message log": redacted delivery records, export and safe retry. */
@ApiTags('Communications')
@Controller('platform/notification-messages')
export class NotificationMessagesController {
  constructor(private readonly log: MessageLogService) {}

  @Get()
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: MessageLogPage })
  list(@Query() query: MessageLogQueryDto, @CurrentActor() actor: Actor): Promise<MessageLogPage> {
    return this.log.list(query, actor);
  }

  @Get('options')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiOkResponse({ type: MessageLogOptions })
  options(): Promise<MessageLogOptions> {
    return this.log.options();
  }

  /** Redacted columns only; audited as notification_messages.exported. */
  @Get('export')
  @RequireAnyPermission(COMMUNICATIONS_MANAGE, AUDIT_READ)
  @ApiCsvResponse()
  async export(@Query() query: MessageLogQueryDto, @Res() res: Response, @CurrentActor() actor: Actor): Promise<void> {
    await this.log.export(query, res, actor);
  }

  /** Requires { channelConfirmed: true } (422 SIGNING_LINK_EXPIRED, MESSAGE_ALREADY_DELIVERED, SECRET_EXPIRED). */
  @Post(':messageId/retry')
  @RequirePermissions(COMMUNICATIONS_MANAGE)
  @HttpCode(202)
  @ApiAcceptedResponse({ type: MessageRetryQueued })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'MESSAGE_IN_PROGRESS.' })
  @ApiUnprocessableEntityResponse({ description: 'SIGNING_LINK_EXPIRED, MESSAGE_ALREADY_DELIVERED, SECRET_EXPIRED or MESSAGE_NOT_RETRYABLE.' })
  retry(@Param('messageId') messageId: string, @Body() _dto: RetryMessageDto, @CurrentActor() actor: Actor): Promise<MessageRetryQueued> {
    return this.log.retry(messageId, actor);
  }
}
