import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import {
  AccessChangeDto,
  APPROVER_REQUEST_CODES,
  ApproversQueryDto,
  ChangePlatformRoleDto,
  InvitePlatformUserDto,
  ReasonDto,
  ResendInvitationDto,
  UserAccessQueryDto,
} from './dto/platform-users.dto';
import {
  ApproverResponse,
  InvitationSentResponse,
  MfaResetResponse,
  PlatformRoleResponse,
  SessionsRevokedResponse,
  UserAccessDetail,
  UserAccessPage,
} from './dto/platform-users.response';
import { PlatformUsersService } from './platform-users.service';

const userIdPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('User') });

/** UI-03 Users & access. Viewing and changing both need platform.users.manage (there is no read-only code). */
@ApiTags('Platform users')
@Controller('platform')
export class PlatformUsersController {
  constructor(private readonly users: PlatformUsersService) {}

  @Get('users')
  @RequirePermissions('platform.users.manage')
  @ApiOperation({ summary: 'UI-03 list: platform team (tab=platform) or company administrators across companies (tab=company-admins)' })
  @ApiOkResponse({ type: UserAccessPage })
  list(@CurrentActor() actor: Actor, @Query() query: UserAccessQueryDto): Promise<UserAccessPage> {
    return this.users.list(actor, query);
  }

  /** Declared before :userId so "approvers" is not read as an id. */
  @Get('users/approvers')
  @RequireAnyPermission(...APPROVER_REQUEST_CODES)
  @ApiOperation({ summary: 'Active platform users (not the caller) who hold an approval permission (two-person rule)' })
  @ApiOkResponse({ type: [ApproverResponse] })
  approvers(@CurrentActor() actor: Actor, @Query() query: ApproversQueryDto): Promise<ApproverResponse[]> {
    return this.users.approvers(actor, query.permission);
  }

  @Get('users/:userId')
  @RequirePermissions('platform.users.manage')
  @ApiOperation({ summary: 'UI-03 "Manage access": platform membership, company administrator roles, MFA and sessions' })
  @ApiOkResponse({ type: UserAccessDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string): Promise<UserAccessDetail> {
    return this.users.detail(actor, userId);
  }

  @Post('users/invitations')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'UI-03 "Invite administrator": invites a platform user with a role' })
  @ApiCreatedResponse({ type: InvitationSentResponse })
  @ApiConflictResponse({ description: 'EMAIL_IN_USE: the person already has platform access.' })
  invite(@CurrentActor() actor: Actor, @Body() dto: InvitePlatformUserDto): Promise<InvitationSentResponse> {
    return this.users.invite(actor, dto);
  }

  @Post('users/:userId/invitations/resend')
  @RequirePermissions('platform.users.manage')
  @HttpCode(202)
  @ApiOperation({ summary: 'Resends the platform invitation, or a company administrator’s invitation (membershipId)' })
  @ApiOkResponse({ type: InvitationSentResponse })
  @ApiConflictResponse({ description: 'ALREADY_ACTIVE' })
  @ApiTooManyRequestsResponse({ description: 'RESEND_LIMIT_REACHED' })
  resend(@Param('userId', userIdPipe) userId: string, @Body() dto: ResendInvitationDto): Promise<InvitationSentResponse> {
    return this.users.resend(userId, dto.membershipId);
  }

  @Patch('users/:userId')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @ApiOperation({ summary: 'UI-03 "Save role": changes a platform user’s role and title (reason required)' })
  @ApiOkResponse({ type: UserAccessDetail })
  @ApiForbiddenResponse({ description: 'SELF_CHANGE: you cannot change your own role.' })
  @ApiConflictResponse({ description: 'LAST_PLATFORM_ADMIN or STALE_VERSION.' })
  changeRole(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string, @Body() dto: ChangePlatformRoleDto): Promise<UserAccessDetail> {
    return this.users.changeRole(actor, userId, dto);
  }

  @Post('users/:userId/mfa/reset')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'UI-03 "Reset MFA": retires the person’s factors and signs them out; they enrol again at next sign-in' })
  @ApiOkResponse({ type: MfaResetResponse })
  @ApiForbiddenResponse({ description: 'MFA_RESET_SELF' })
  resetMfa(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string, @Body() dto: ReasonDto): Promise<MfaResetResponse> {
    return this.users.resetMfa(actor, userId, dto);
  }

  @Post('users/:userId/sessions/revoke')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'UI-03 "Revoke sessions": signs the person out on every device' })
  @ApiOkResponse({ type: SessionsRevokedResponse })
  revokeSessions(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string, @Body() dto: ReasonDto): Promise<SessionsRevokedResponse> {
    return this.users.revokeSessions(actor, userId, dto);
  }

  @Post('users/:userId/suspend')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'UI-03 "Suspend": platform access, or a company administrator membership (membershipId)' })
  @ApiOkResponse({ type: UserAccessDetail })
  @ApiConflictResponse({ description: 'ALREADY_SUSPENDED or LAST_PLATFORM_ADMIN.' })
  suspend(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string, @Body() dto: AccessChangeDto): Promise<UserAccessDetail> {
    return this.users.suspend(actor, userId, dto);
  }

  @Post('users/:userId/reactivate')
  @RequirePermissions('platform.users.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'UI-03 "Reactivate": restores platform access, or a company administrator suspended by Solara' })
  @ApiOkResponse({ type: UserAccessDetail })
  @ApiConflictResponse({ description: 'NOT_SUSPENDED' })
  reactivate(@CurrentActor() actor: Actor, @Param('userId', userIdPipe) userId: string, @Body() dto: AccessChangeDto): Promise<UserAccessDetail> {
    return this.users.reactivate(actor, userId, dto);
  }

  @Get('roles')
  @RequirePermissions('platform.users.manage')
  @ApiOperation({ summary: 'Platform roles with their permissions (UI-03 role picker and permission matrix)' })
  @ApiOkResponse({ type: [PlatformRoleResponse] })
  roles(): Promise<PlatformRoleResponse[]> {
    return this.users.roles();
  }
}
