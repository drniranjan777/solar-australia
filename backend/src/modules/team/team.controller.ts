import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CredentialsService } from './credentials.service';
import { AddCredentialDto, InviteMemberDto, MemberReasonDto, OptionalReasonDto, TeamMembersQueryDto, UpdateCredentialDto, UpdateMemberDto } from './dto/team.dto';
import {
  CredentialResponse,
  TeamInvitationSentResponse,
  InviteOptionsResponse,
  MemberAccessChangeResponse,
  MfaResetResult,
  OpenAssignmentsResponse,
  SignedLinkResponse,
  TeamMemberDetail,
  TeamMemberPage,
} from './dto/team.response';
import { TeamService } from './team.service';

const memberPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Member') });
const credentialPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Credential') });
const invitationPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Invitation') });

/** C24 Team members and C25 Invite / edit a member (company sessions; RLS-scoped). */
@ApiTags('Team')
@Controller('team')
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly credentials: CredentialsService,
  ) {}

  @Get('members')
  @RequirePermissions('team.read')
  @ApiOperation({ summary: 'C24 members with roles, login access, credential status and open jobs; meta has seats and credential alerts.' })
  @ApiOkResponse({ type: TeamMemberPage })
  list(@CurrentActor() actor: Actor, @Query() query: TeamMembersQueryDto): Promise<TeamMemberPage> {
    return this.team.list(actor, query);
  }

  @Get('invite-options')
  @RequireAnyPermission('team.invite', 'team.manage')
  @ApiOperation({ summary: 'C25 form data: roles (channels, required credentials, grantable by me), seats, blockers.' })
  @ApiOkResponse({ type: InviteOptionsResponse })
  inviteOptions(@CurrentActor() actor: Actor): Promise<InviteOptionsResponse> {
    return this.team.inviteOptions(actor);
  }

  @Get('members/:memberId')
  @RequirePermissions('team.read')
  @ApiOperation({ summary: 'C25 edit mode: member detail with credentials, invitation state and rowVersion.' })
  @ApiOkResponse({ type: TeamMemberDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string): Promise<TeamMemberDetail> {
    return this.team.detail(actor, memberId);
  }

  @Patch('members/:memberId')
  @RequirePermissions('team.manage')
  @ApiOperation({ summary: 'C25 save: profile, roles and login access (role or access changes need step-up).' })
  @ApiOkResponse({ type: TeamMemberDetail })
  @ApiForbiddenResponse({ description: 'SELF_CHANGE, GRANT_EXCEEDS_OWN, MEMBER_OUTRANKS, STEP_UP_REQUIRED.' })
  @ApiConflictResponse({ description: 'STALE_VERSION, LAST_COMPANY_ADMIN, IDENTITY_CONFLICT, IDENTITY_SHARED.' })
  @ApiUnprocessableEntityResponse({ description: 'ROLE_COMBINATION_NOT_ALLOWED, ACCESS_NOT_ALLOWED_BY_ROLES, IDENTITY_LOCKED, ROLE_NOT_FOUND.' })
  update(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: UpdateMemberDto): Promise<TeamMemberDetail> {
    return this.team.update(actor, memberId, dto);
  }

  @Post('members/:memberId/suspend')
  @RequirePermissions('team.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Suspend a member: signs them out of web and app; open assignments stay for reassignment.' })
  @ApiOkResponse({ type: MemberAccessChangeResponse })
  @ApiConflictResponse({ description: 'ALREADY_SUSPENDED, NOT_ACTIVE, LAST_COMPANY_ADMIN.' })
  suspend(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: MemberReasonDto): Promise<MemberAccessChangeResponse> {
    return this.team.suspend(actor, memberId, dto.reason);
  }

  @Post('members/:memberId/reactivate')
  @RequirePermissions('team.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Reactivate a member the company suspended (a platform suspension is lifted only by the platform).' })
  @ApiOkResponse({ type: MemberAccessChangeResponse })
  @ApiConflictResponse({ description: 'NOT_SUSPENDED, SEAT_LIMIT.' })
  @ApiUnprocessableEntityResponse({ description: 'PLATFORM_SUSPENSION.' })
  reactivate(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: OptionalReasonDto): Promise<MemberAccessChangeResponse> {
    return this.team.reactivate(actor, memberId, dto.reason ?? null);
  }

  @Get('members/:memberId/open-assignments')
  @RequirePermissions('team.read')
  @ApiOperation({ summary: 'Open jobs, tasks and draft assignment plans held by the member (removal warning).' })
  @ApiOkResponse({ type: OpenAssignmentsResponse })
  openAssignments(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string): Promise<OpenAssignmentsResponse> {
    return this.team.openAssignments(actor, memberId);
  }

  @Post('members/:memberId/remove')
  @RequirePermissions('team.manage')
  @RequireStepUp()
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a member from the company (history kept). Blocked while they hold open assignments.' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'OPEN_ASSIGNMENTS, LAST_COMPANY_ADMIN.' })
  async remove(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: MemberReasonDto): Promise<void> {
    await this.team.remove(actor, memberId, dto.reason);
  }

  @Post('members/:memberId/mfa/reset')
  @RequirePermissions('team.manage')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'C25 "Reset authenticator": retires the member’s factors and signs them out.' })
  @ApiOkResponse({ type: MfaResetResult })
  @ApiForbiddenResponse({ description: 'MFA_RESET_SELF, MFA_RESET_NOT_ALLOWED, MEMBER_OUTRANKS.' })
  resetMfa(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: MemberReasonDto): Promise<MfaResetResult> {
    return this.team.resetMfa(actor, memberId, dto.reason);
  }

  // ------------------------------------------------------------------ invitations

  @Post('invitations')
  @RequirePermissions('team.invite')
  @Idempotent()
  @ApiOperation({ summary: 'C25 "Send invitation": creates or links the identity, the invited membership, roles and credentials, then sends the link.' })
  @ApiCreatedResponse({ type: TeamInvitationSentResponse })
  @ApiForbiddenResponse({ description: 'GRANT_EXCEEDS_OWN, PERMISSION_DENIED (verifying without team.verify_credentials).' })
  @ApiConflictResponse({ description: 'ALREADY_MEMBER, SEAT_LIMIT, IDENTITY_CONFLICT, CANNOT_INVITE.' })
  @ApiUnprocessableEntityResponse({ description: 'ROLE_COMBINATION_NOT_ALLOWED, ACCESS_NOT_ALLOWED_BY_ROLES, CREDENTIAL_REQUIRED, DOCUMENT_REQUIRED, UPLOAD_NOT_READY.' })
  invite(@CurrentActor() actor: Actor, @Body() dto: InviteMemberDto): Promise<TeamInvitationSentResponse> {
    return this.team.invite(actor, dto);
  }

  @Post('invitations/:invitationId/resend')
  @RequirePermissions('team.invite')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resend an invitation: the previous link and code stop working.' })
  @ApiOkResponse({ type: TeamInvitationSentResponse })
  @ApiConflictResponse({ description: 'ALREADY_ACTIVE.' })
  @ApiTooManyRequestsResponse({ description: 'RESEND_LIMIT_REACHED.' })
  resend(@CurrentActor() actor: Actor, @Param('invitationId', invitationPipe) invitationId: string): Promise<TeamInvitationSentResponse> {
    return this.team.resendInvitation(actor, invitationId);
  }

  @Delete('invitations/:invitationId')
  @RequirePermissions('team.invite')
  @HttpCode(204)
  @ApiOperation({ summary: 'Withdraw an open invitation.' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'INVITATION_CLOSED, ALREADY_ACTIVE.' })
  async revoke(@CurrentActor() actor: Actor, @Param('invitationId', invitationPipe) invitationId: string): Promise<void> {
    await this.team.revokeInvitation(actor, invitationId);
  }

  // ------------------------------------------------------------------ credentials (T04)

  @Post('members/:memberId/credentials')
  @RequirePermissions('team.manage')
  @Idempotent()
  @ApiOperation({ summary: 'Add or renew a credential (a new number supersedes the previous one of the type).' })
  @ApiCreatedResponse({ type: CredentialResponse })
  @ApiUnprocessableEntityResponse({ description: 'DOCUMENT_REQUIRED, CREDENTIAL_EXPIRED, UPLOAD_NOT_READY.' })
  addCredential(@CurrentActor() actor: Actor, @Param('memberId', memberPipe) memberId: string, @Body() dto: AddCredentialDto): Promise<CredentialResponse> {
    return this.credentials.add(actor, memberId, dto);
  }

  @Patch('members/:memberId/credentials/:credentialId')
  @RequireAnyPermission('team.manage', 'team.verify_credentials')
  @ApiOperation({ summary: 'Edit, verify, reject or revoke a credential (verify and reject need team.verify_credentials and step-up).' })
  @ApiOkResponse({ type: CredentialResponse })
  @ApiForbiddenResponse({ description: 'PERMISSION_DENIED, SELF_VERIFICATION, STEP_UP_REQUIRED.' })
  @ApiConflictResponse({ description: 'STALE_VERSION, CREDENTIAL_REVOKED.' })
  updateCredential(
    @CurrentActor() actor: Actor,
    @Param('memberId', memberPipe) memberId: string,
    @Param('credentialId', credentialPipe) credentialId: string,
    @Body() dto: UpdateCredentialDto,
  ): Promise<CredentialResponse> {
    return this.credentials.update(actor, memberId, credentialId, dto);
  }

  @Get('members/:memberId/credentials/:credentialId/document')
  @RequirePermissions('team.read')
  @ApiOperation({ summary: 'Short-lived signed link to the credential document (logged in file_access_log).' })
  @ApiOkResponse({ type: SignedLinkResponse })
  @ApiNotFoundResponse()
  document(
    @CurrentActor() actor: Actor,
    @Param('memberId', memberPipe) memberId: string,
    @Param('credentialId', credentialPipe) credentialId: string,
  ): Promise<SignedLinkResponse> {
    return this.credentials.documentLink(actor, memberId, credentialId);
  }
}
