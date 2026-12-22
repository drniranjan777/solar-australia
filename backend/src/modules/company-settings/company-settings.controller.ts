import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, RequirePermissions } from '../../common/auth/decorators';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CompanyPartnersService } from './company-partners.service';
import { SETTINGS_MANAGE, SETTINGS_READ } from './company-settings.constants';
import { CompanySettingsService, type UploadedLogo } from './company-settings.service';
import {
  CreatePartnerDto,
  LogoRemoveQueryDto,
  LogoUploadDto,
  PartnerListQueryDto,
  UpdateCompanyDefaultsDto,
  UpdateCompanyProfileDto,
  UpdateNotificationPolicyDto,
  UpdatePartnerDto,
} from './dto/company-settings.dto';
import {
  CompanyPartnerItem,
  CompanyPartnerList,
  CompanySettingsResponse,
  IntegrationStatusList,
  NotificationPolicyItem,
  NotificationPolicyList,
  PlatformContactResponse,
} from './dto/company-settings.response';

/**
 * C28 Company settings + UI-14 (MODULES row 22). settings.read shows everything read-only;
 * settings.manage edits. Legal name, ABN, status and subscription stay platform-managed.
 */
@ApiTags('Company settings')
@ApiBearerAuth()
@Controller('company')
export class CompanySettingsController {
  constructor(
    private readonly settings: CompanySettingsService,
    private readonly partners: CompanyPartnersService,
  ) {}

  @Get('settings')
  @RequirePermissions(SETTINGS_READ)
  @ApiOperation({ summary: 'C28: profile, branding, job defaults, subscription summary, currency and select options.' })
  @ApiOkResponse({ type: CompanySettingsResponse })
  get(): Promise<CompanySettingsResponse> {
    return this.settings.settings();
  }

  @Get('platform-contact')
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'C29 "Model not listed?": the platform operator\'s support address for any company member (404 outside a company session).' })
  @ApiOkResponse({ type: PlatformContactResponse })
  platformContact(): Promise<PlatformContactResponse> {
    return this.settings.platformContact();
  }

  @Patch('profile')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOperation({ summary: 'C28 "Save profile": business details, office address, customer updates and default retailer/partner (409 STALE_VERSION, TRADING_NAME_IN_USE).' })
  @ApiOkResponse({ type: CompanySettingsResponse })
  updateProfile(@Body() dto: UpdateCompanyProfileDto): Promise<CompanySettingsResponse> {
    return this.settings.updateProfile(dto);
  }

  @Patch('defaults')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOperation({ summary: 'C28 "Job defaults": default job type, COES default, credential warning window, team phone sharing.' })
  @ApiOkResponse({ type: CompanySettingsResponse })
  updateDefaults(@Body() dto: UpdateCompanyDefaultsDto): Promise<CompanySettingsResponse> {
    return this.settings.updateDefaults(dto);
  }

  @Post('branding/logo')
  @RequirePermissions(SETTINGS_MANAGE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: LogoUploadDto })
  @ApiOperation({ summary: 'C28 branding: upload the company logo (PNG or JPEG, at most 2 MB) used on PDF packs and customer messages.' })
  @ApiCreatedResponse({ type: CompanySettingsResponse })
  uploadLogo(@Body() dto: LogoUploadDto, @UploadedFile() file: UploadedLogo | undefined): Promise<CompanySettingsResponse> {
    return this.settings.uploadLogo(dto.rowVersion, file);
  }

  @Delete('branding/logo')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOperation({ summary: 'C28 branding: remove the company logo (409 NO_LOGO when there is none).' })
  @ApiOkResponse({ type: CompanySettingsResponse })
  removeLogo(@Query() query: LogoRemoveQueryDto): Promise<CompanySettingsResponse> {
    return this.settings.removeLogo(query.rowVersion);
  }

  @Get('notification-policies')
  @RequirePermissions(SETTINGS_READ)
  @ApiOperation({ summary: 'C28 "Notifications": company-configurable triggers merged with the company choices; locked rules are listed read-only.' })
  @ApiOkResponse({ type: NotificationPolicyList })
  notificationPolicies(): Promise<NotificationPolicyList> {
    return this.settings.notificationPolicies();
  }

  @Put('notification-policies/:eventKey')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOperation({ summary: 'C28 notification modal Save: enabled, channels and lead time (409 POLICY_LOCKED / POLICY_DISABLED / STALE_VERSION).' })
  @ApiOkResponse({ type: NotificationPolicyItem })
  updateNotificationPolicy(@Param('eventKey') eventKey: string, @Body() dto: UpdateNotificationPolicyDto): Promise<NotificationPolicyItem> {
    return this.settings.updateNotificationPolicy(eventKey, dto);
  }

  @Get('integration-status')
  @RequirePermissions(SETTINGS_READ)
  @ApiOperation({ summary: 'UI-14 "Integration status": read-only health of the platform integrations (no configuration or secrets).' })
  @ApiOkResponse({ type: IntegrationStatusList })
  integrationStatus(): Promise<IntegrationStatusList> {
    return this.settings.integrationStatus();
  }

  @Get('partners')
  @RequirePermissions(SETTINGS_READ)
  @ApiOperation({ summary: 'BRD-p18-06: the company’s authorised partners and solar retailers.' })
  @ApiOkResponse({ type: CompanyPartnerList })
  listPartners(@Query() query: PartnerListQueryDto): Promise<CompanyPartnerList> {
    return this.partners.list(query);
  }

  @Post('partners')
  @RequirePermissions(SETTINGS_MANAGE)
  @Idempotent()
  @ApiOperation({ summary: 'BRD-p18-06: add a partner or retailer (409 NAME_IN_USE).' })
  @ApiCreatedResponse({ type: CompanyPartnerItem })
  createPartner(@Body() dto: CreatePartnerDto): Promise<CompanyPartnerItem> {
    return this.partners.create(dto);
  }

  @Patch('partners/:partnerId')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOperation({ summary: 'BRD-p18-06: rename, change contacts, make default, deactivate or reactivate (409 STALE_VERSION / NAME_IN_USE).' })
  @ApiOkResponse({ type: CompanyPartnerItem })
  updatePartner(@Param('partnerId', ParseUUIDPipe) partnerId: string, @Body() dto: UpdatePartnerDto): Promise<CompanyPartnerItem> {
    return this.partners.update(partnerId, dto);
  }
}
