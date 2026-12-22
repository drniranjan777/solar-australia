import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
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
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CreateRoleDto, DeleteRoleQueryDto, EffectivePermissionsQueryDto, RoleEffectiveQueryDto, UpdateRoleDto, UpdateRoleQueryDto } from './dto/roles.dto';
import { EffectivePermissionsResponse, PermissionCatalogueItem, RoleDetail, RoleSummary } from './dto/roles.response';
import { RolesService } from './roles.service';

const roleIdPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Role') });

/** Readers of the role list: the roles pages, and the team pages (role filter, invite form). */
const ROLE_READERS = ['roles.read', 'roles.manage', 'team.read', 'team.invite', 'team.manage'] as const;

/** C26 Roles & permissions and C50 Create a custom role (company sessions; RLS-scoped). */
@ApiTags('Roles')
@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('roles')
  @RequireAnyPermission(...ROLE_READERS)
  @ApiOperation({ summary: 'C26 company roles: system roles first, then custom roles by name, with member counts.' })
  @ApiOkResponse({ type: [RoleSummary] })
  list(@CurrentActor() actor: Actor): Promise<RoleSummary[]> {
    return this.roles.list(actor);
  }

  /** Declared before roles/:roleId so "effective-permissions" is not read as an id. */
  @Get('roles/effective-permissions')
  @RequireAnyPermission('team.invite', 'team.manage', 'roles.read', 'roles.manage')
  @ApiOperation({ summary: 'C25 effective permissions of the chosen roles on the chosen login channels, credential needs and combination check.' })
  @ApiOkResponse({ type: EffectivePermissionsResponse })
  @ApiNotFoundResponse()
  effective(@CurrentActor() actor: Actor, @Query() query: EffectivePermissionsQueryDto): Promise<EffectivePermissionsResponse> {
    return this.roles.effective(actor, query);
  }

  @Get('roles/:roleId')
  @RequireAnyPermission('roles.read', 'roles.manage')
  @ApiOperation({ summary: 'C26 role detail with grants (permission, scope, web, app) and rowVersion.' })
  @ApiOkResponse({ type: RoleDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('roleId', roleIdPipe) roleId: string): Promise<RoleDetail> {
    return this.roles.detail(actor, roleId);
  }

  @Get('roles/:roleId/effective-permissions')
  @RequireAnyPermission('team.invite', 'team.manage', 'roles.read', 'roles.manage')
  @ApiOperation({ summary: 'Effective permissions of one role, grouped by module.' })
  @ApiOkResponse({ type: EffectivePermissionsResponse })
  @ApiNotFoundResponse()
  roleEffective(@CurrentActor() actor: Actor, @Param('roleId', roleIdPipe) roleId: string, @Query() query: RoleEffectiveQueryDto): Promise<EffectivePermissionsResponse> {
    return this.roles.effective(actor, { roleIds: [roleId], web: query.web, app: query.app });
  }

  @Get('permissions')
  @RequireAnyPermission('roles.read', 'roles.manage')
  @ApiOperation({ summary: 'Company-grantable permission catalogue with grantableByMe (platform permissions are never listed).' })
  @ApiOkResponse({ type: [PermissionCatalogueItem] })
  permissions(@CurrentActor() actor: Actor): Promise<PermissionCatalogueItem[]> {
    return this.roles.permissions(actor);
  }

  @Post('roles')
  @RequirePermissions('roles.manage')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'C50 create a custom role (deny by default; only permissions the caller holds).' })
  @ApiCreatedResponse({ type: RoleDetail })
  @ApiForbiddenResponse({ description: 'GRANT_EXCEEDS_OWN (details.permissions).' })
  @ApiConflictResponse({ description: 'DUPLICATE_ROLE_NAME.' })
  @ApiUnprocessableEntityResponse({ description: 'PLATFORM_PERMISSION, UNKNOWN_PERMISSION, UNSUPPORTED_CHANNEL, CHANNEL_DISABLED (details.problems).' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateRoleDto): Promise<RoleDetail> {
    return this.roles.create(actor, dto);
  }

  @Put('roles/:roleId')
  @RequirePermissions('roles.manage')
  @RequireStepUp()
  @ApiOperation({ summary: 'C26 save a custom role. Members holding it must still satisfy the role-combination settings.' })
  @ApiOkResponse({ type: RoleDetail })
  @ApiForbiddenResponse({ description: 'GRANT_EXCEEDS_OWN.' })
  @ApiConflictResponse({ description: 'SYSTEM_ROLE, STALE_VERSION, DUPLICATE_ROLE_NAME, IMPACT_CONFIRMATION_REQUIRED (retry with ?confirmImpact=true).' })
  @ApiUnprocessableEntityResponse({ description: 'ROLE_COMBINATION_NOT_ALLOWED or a grant problem.' })
  update(
    @CurrentActor() actor: Actor,
    @Param('roleId', roleIdPipe) roleId: string,
    @Query() query: UpdateRoleQueryDto,
    @Body() dto: UpdateRoleDto,
  ): Promise<RoleDetail> {
    return this.roles.update(actor, roleId, dto, query.confirmImpact ?? false);
  }

  @Delete('roles/:roleId')
  @RequirePermissions('roles.manage')
  @RequireStepUp()
  @HttpCode(204)
  @ApiOperation({ summary: 'C26 delete a custom role nobody holds (archived).' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'SYSTEM_ROLE, ROLE_IN_USE or STALE_VERSION.' })
  async remove(@CurrentActor() actor: Actor, @Param('roleId', roleIdPipe) roleId: string, @Query() query: DeleteRoleQueryDto): Promise<void> {
    await this.roles.remove(actor, roleId, query.rowVersion);
  }
}
