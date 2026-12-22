import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import { Idempotent } from '../../../core/idempotency';
import {
  IntegrationEventsQueryDto,
  LicenceVersionDto,
  ProductDataLicenceDto,
  RevokeLicenceDto,
  UpdateIntegrationDto,
  UpdateProductDataLicenceDto,
} from './dto/integrations.dto';
import { IntegrationDetail, IntegrationEventList, IntegrationList, IntegrationTestResponse, ProductDataLicenceList, ProductDataLicenceView } from './dto/integrations.response';
import { INTEGRATIONS_MANAGE, INTEGRATIONS_VIEW, IntegrationsService } from './integrations.service';
import { LicencesService } from './licences.service';

/** UI-12 Integrations and UI-12-A Integration detail (BRD p13), plus the product data licence (BRD p17-12). */
@ApiTags('Integrations')
@Controller('platform/integrations')
export class IntegrationsController {
  constructor(
    private readonly integrations: IntegrationsService,
    private readonly licences: LicencesService,
  ) {}

  /** Status of every external service derived from configuration, tests and health checks. */
  @Get()
  @RequireAnyPermission(...INTEGRATIONS_VIEW)
  @ApiOkResponse({ type: IntegrationList })
  list(): Promise<IntegrationList> {
    return this.integrations.list();
  }

  /** UI-12 "Recent service events" (all services). */
  @Get('events')
  @RequireAnyPermission(...INTEGRATIONS_VIEW)
  @ApiOkResponse({ type: IntegrationEventList })
  allEvents(@Query() query: IntegrationEventsQueryDto): Promise<IntegrationEventList> {
    return this.integrations.events(undefined, query);
  }

  @Get('equipment-data/licences')
  @RequireAnyPermission(...INTEGRATIONS_VIEW)
  @ApiOkResponse({ type: ProductDataLicenceList })
  licenceList(): Promise<ProductDataLicenceList> {
    return this.licences.list();
  }

  @Post('equipment-data/licences')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: ProductDataLicenceView })
  @ApiConflictResponse({ description: 'DUPLICATE licence reference.' })
  createLicence(@Body() dto: ProductDataLicenceDto): Promise<ProductDataLicenceView> {
    return this.licences.create(dto);
  }

  @Patch('equipment-data/licences/:licenceId')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @ApiOkResponse({ type: ProductDataLicenceView })
  updateLicence(@Param('licenceId') id: string, @Body() dto: UpdateProductDataLicenceDto): Promise<ProductDataLicenceView> {
    return this.licences.update(id, dto);
  }

  /** Fixes the licence terms (step-up). */
  @Post('equipment-data/licences/:licenceId/activate')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: ProductDataLicenceView })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED.' })
  activateLicence(@Param('licenceId') id: string, @Body() dto: LicenceVersionDto): Promise<ProductDataLicenceView> {
    return this.licences.activate(id, dto);
  }

  @Post('equipment-data/licences/:licenceId/revoke')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: ProductDataLicenceView })
  revokeLicence(@Param('licenceId') id: string, @Body() dto: RevokeLicenceDto): Promise<ProductDataLicenceView> {
    return this.licences.revoke(id, dto);
  }

  @Delete('equipment-data/licences/:licenceId')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @HttpCode(204)
  @ApiNoContentResponse()
  async deleteLicence(@Param('licenceId') id: string, @Query() dto: LicenceVersionDto): Promise<void> {
    await this.licences.remove(id, dto.rowVersion);
  }

  /** UI-12-A (keys maps, push, file-storage, equipment-data). Secrets are never returned. */
  @Get(':integrationKey')
  @RequireAnyPermission(...INTEGRATIONS_VIEW)
  @ApiOkResponse({ type: IntegrationDetail })
  @ApiNotFoundResponse()
  get(@Param('integrationKey') key: string): Promise<IntegrationDetail> {
    return this.integrations.get(key);
  }

  /** Saves one environment and makes it active (step-up when a secret changes; 409 STALE_VERSION). */
  @Put(':integrationKey')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @ApiOkResponse({ type: IntegrationDetail })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED when a secret changes.' })
  update(@Param('integrationKey') key: string, @Body() dto: UpdateIntegrationDto): Promise<IntegrationDetail> {
    return this.integrations.update(key, dto);
  }

  @Post(':integrationKey/test')
  @RequirePermissions(INTEGRATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: IntegrationTestResponse })
  @ApiConflictResponse({ description: 'INTEGRATION_NOT_CONFIGURED.' })
  test(@Param('integrationKey') key: string): Promise<IntegrationTestResponse> {
    return this.integrations.test(key);
  }

  @Get(':integrationKey/events')
  @RequireAnyPermission(...INTEGRATIONS_VIEW)
  @ApiOkResponse({ type: IntegrationEventList })
  events(@Param('integrationKey') key: string, @Query() query: IntegrationEventsQueryDto): Promise<IntegrationEventList> {
    return this.integrations.events(key, query);
  }
}
