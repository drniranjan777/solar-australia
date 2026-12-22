import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { Idempotent } from '../../../core/idempotency/idempotent.decorator';
import { CreateModelRequestDto, DeclineModelRequestDto, ModelRequestListQueryDto, ModelRequestVersionDto, ResolveModelRequestDto } from '../dto/model-request.dto';
import { ModelRequestItem, ModelRequestPage } from '../dto/model-request.response';
import { ModelRequestsService } from '../model-requests.service';

/** S08 "Model requests" (platform review). */
@ApiTags('Platform catalogue')
@Controller('platform/catalogue/model-requests')
export class PlatformModelRequestsController {
  constructor(private readonly requests: ModelRequestsService) {}

  @Get()
  @RequirePermissions('platform.catalogue.read')
  @ApiOperation({ summary: 'Model requests from every company (status=pending for open and in review), with counts by status.' })
  @ApiOkResponse({ type: ModelRequestPage })
  list(@Query() query: ModelRequestListQueryDto): Promise<ModelRequestPage> {
    return this.requests.listForPlatform(query);
  }

  @Get(':requestId')
  @RequirePermissions('platform.catalogue.read')
  @ApiOkResponse({ type: ModelRequestItem })
  get(@Param('requestId', ParseUUIDPipe) id: string): Promise<ModelRequestItem> {
    return this.requests.getForPlatform(id);
  }

  @Post(':requestId/start-review')
  @RequirePermissions('platform.catalogue.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take an open request into review.' })
  @ApiOkResponse({ type: ModelRequestItem })
  startReview(@CurrentActor() actor: Actor, @Param('requestId', ParseUUIDPipe) id: string, @Body() dto: ModelRequestVersionDto): Promise<ModelRequestItem> {
    return this.requests.startReview(actor, id, dto);
  }

  @Post(':requestId/decline')
  @RequirePermissions('platform.catalogue.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'S08 "Decline" (reason required). The requester is notified.' })
  @ApiOkResponse({ type: ModelRequestItem })
  decline(@CurrentActor() actor: Actor, @Param('requestId', ParseUUIDPipe) id: string, @Body() dto: DeclineModelRequestDto): Promise<ModelRequestItem> {
    return this.requests.decline(actor, id, dto);
  }

  @Post(':requestId/resolve')
  @RequirePermissions('platform.catalogue.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Link the published product that covers the request ("added"). The requester is notified.' })
  @ApiOkResponse({ type: ModelRequestItem })
  resolve(@CurrentActor() actor: Actor, @Param('requestId', ParseUUIDPipe) id: string, @Body() dto: ResolveModelRequestDto): Promise<ModelRequestItem> {
    return this.requests.resolve(actor, id, dto);
  }
}

/** UI-CA-05 / C05 "Request a missing model" (company; own requests only). */
@ApiTags('Catalogue')
@Controller('catalogue/model-requests')
export class ModelRequestsController {
  constructor(private readonly requests: ModelRequestsService) {}

  @Get()
  @RequirePermissions('catalogue.read')
  @ApiOperation({ summary: 'This company’s model requests.' })
  @ApiOkResponse({ type: ModelRequestPage })
  list(@CurrentActor() actor: Actor, @Query() query: ModelRequestListQueryDto): Promise<ModelRequestPage> {
    return this.requests.listForCompany(actor, query);
  }

  @Get(':requestId')
  @RequirePermissions('catalogue.read')
  @ApiOkResponse({ type: ModelRequestItem })
  get(@CurrentActor() actor: Actor, @Param('requestId', ParseUUIDPipe) id: string): Promise<ModelRequestItem> {
    return this.requests.getForCompany(actor, id);
  }

  @Post()
  @RequirePermissions('catalogue.request')
  @Idempotent()
  @ApiOperation({ summary: 'Request a missing model or a correction. 409 PRODUCT_EXISTS / REQUEST_EXISTS.' })
  @ApiCreatedResponse({ type: ModelRequestItem })
  @ApiConflictResponse({ description: 'PRODUCT_EXISTS (details.productId) or REQUEST_EXISTS (details.reference).' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateModelRequestDto, @Headers('idempotency-key') key?: string): Promise<ModelRequestItem> {
    return this.requests.create(actor, dto, key?.trim().toLowerCase() || undefined);
  }
}
