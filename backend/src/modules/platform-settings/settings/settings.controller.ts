import { Body, Controller, Get, Param, Patch, Put, Query } from '@nestjs/common';
import { ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { requirePlatformActor } from '../shared/platform-support';
import { JobTypeQueryDto, SettingsQueryDto, UpdateJobTypeDto, UpdateSettingsDto } from './dto/settings.dto';
import { JobTypeItem, JobTypeList, PlatformSettingItem, PlatformSettingsResponse } from './dto/settings.response';
import { PlatformSettingsService, SETTINGS_MANAGE } from './settings.service';

/**
 * S21 Platform settings and UI-13. Every platform user can read the registry (other pages show the
 * configured time zone, date format and policies); changing it needs platform.settings.manage.
 */
@ApiTags('Platform settings')
@Controller('platform')
export class PlatformSettingsController {
  constructor(private readonly settings: PlatformSettingsService) {}

  @Get('settings')
  @AuthenticatedOnly()
  @ApiOkResponse({ type: PlatformSettingsResponse })
  list(@Query() query: SettingsQueryDto, @CurrentActor() actor: Actor): Promise<PlatformSettingsResponse> {
    requirePlatformActor(actor);
    return this.settings.list(query.category, actor);
  }

  @Get('settings/:key')
  @AuthenticatedOnly()
  @ApiOkResponse({ type: PlatformSettingItem })
  @ApiNotFoundResponse()
  get(@Param('key') key: string, @CurrentActor() actor: Actor): Promise<PlatformSettingItem> {
    requirePlatformActor(actor);
    return this.settings.get(key);
  }

  /**
   * Saves one or more settings atomically (each with the rowVersion it was loaded with). Locked settings:
   * 422 SETTING_LOCKED. Settings that require step-up: 403 STEP_UP_REQUIRED without a recent MFA check.
   * A GST tax policy needs an approved "tax_policy" readiness item when that gate is enforced.
   */
  @Put('settings')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOkResponse({ type: PlatformSettingsResponse })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED.' })
  @ApiUnprocessableEntityResponse({ description: 'SETTING_LOCKED, READINESS_GATE_NOT_APPROVED or VALIDATION_FAILED.' })
  update(@Body() dto: UpdateSettingsDto, @CurrentActor() actor: Actor): Promise<PlatformSettingsResponse> {
    return this.settings.update(dto, actor);
  }

  @Get('job-types')
  @AuthenticatedOnly()
  @ApiOkResponse({ type: JobTypeList })
  jobTypes(@Query() query: JobTypeQueryDto, @CurrentActor() actor: Actor): Promise<JobTypeList> {
    requirePlatformActor(actor);
    return this.settings.listJobTypes(query);
  }

  /** Label, description and enablement; restricted types cannot be enabled (422 JOB_TYPE_RESTRICTED). */
  @Patch('job-types/:code')
  @RequirePermissions(SETTINGS_MANAGE)
  @ApiOkResponse({ type: JobTypeItem })
  @ApiUnprocessableEntityResponse({ description: 'JOB_TYPE_RESTRICTED or LAST_JOB_TYPE.' })
  updateJobType(@Param('code') code: string, @Body() dto: UpdateJobTypeDto, @CurrentActor() actor: Actor): Promise<JobTypeItem> {
    return this.settings.updateJobType(code, dto, actor);
  }
}
