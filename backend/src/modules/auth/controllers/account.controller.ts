import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthenticatedOnly, CurrentActor, Public } from '../../../common/auth/decorators';
import { RequireStepUp } from '../../../common/auth/step-up';
import { Actor } from '../../../common/context/request-context';
import { NotFoundError } from '../../../common/errors/app-errors';
import { AccountService } from '../account.service';
import { CredentialThrottle } from '../credential-throttle';
import {
  ChangePasswordDto,
  ConfirmPasswordDto,
  ConsentDto,
  DisableMfaDto,
  ForgotPasswordDto,
  RecoveryEmailDto,
  ResetLinkDto, ResetPasswordDto,
  StartEnrolmentDto,
  UpdateDeviceDto,
  VerifyEnrolmentDto,
  VerifyRecoveryEmailDto,
} from '../dto/account.dto';
import { OptionalActorService } from '../optional-actor.service';
import {
  ConsentResponse,
  MfaEnrolmentResponse,
  RecoveryCodesResponse,
  ResetLinkResponse,
  RevokeOthersResponse,
  SecuritySummaryResponse,
  SessionResponse,
} from '../responses/account.response';
import { TermsExempt } from '../terms-acceptance.interceptor';

const sessionIdPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Session') });
const enrolmentIdPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Enrolment') });

@ApiTags('Auth')
@TermsExempt()
@Controller('auth')
export class AccountController {
  constructor(
    private readonly account: AccountService,
    private readonly optionalActor: OptionalActorService,
  ) {}

  // ------------------------------------------------------------------ sessions
  @AuthenticatedOnly()
  @Get('sessions')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My sessions of the last 30 days, most recent activity first (C37, M24)' })
  @ApiOkResponse({ type: [SessionResponse] })
  listSessions(@CurrentActor() actor: Actor): Promise<SessionResponse[]> {
    return this.account.listSessions(actor);
  }

  @AuthenticatedOnly()
  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out of every other session' })
  @ApiOkResponse({ type: RevokeOthersResponse })
  async revokeOthers(@CurrentActor() actor: Actor): Promise<RevokeOthersResponse> {
    return { revoked: await this.account.revokeOtherSessions(actor) };
  }

  @AuthenticatedOnly()
  @Post('sessions/:id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out of one of my sessions' })
  @ApiNoContentResponse()
  revokeSession(@CurrentActor() actor: Actor, @Param('id', sessionIdPipe) id: string): Promise<void> {
    return this.account.revokeSession(actor, id);
  }

  // ------------------------------------------------------------------ passwords
  @Public()
  @CredentialThrottle()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Send a reset link or code (always 202)' })
  @ApiAcceptedResponse()
  forgot(@Body() dto: ForgotPasswordDto): Promise<void> {
    return this.account.forgotPassword(dto);
  }

  @Public()
  @CredentialThrottle()
  @Post('password/reset/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Whether a reset link still works, and the account it belongs to' })
  @ApiOkResponse({ type: ResetLinkResponse })
  checkReset(@Body() dto: ResetLinkDto): Promise<ResetLinkResponse> {
    return this.account.checkResetToken(dto.token);
  }

  @Public()
  @CredentialThrottle()
  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Set a new password with a reset link token or login + code; signs out every session' })
  @ApiNoContentResponse()
  reset(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.account.resetPassword(dto);
  }

  @AuthenticatedOnly()
  @Post('password/change')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change my password; signs out my other sessions' })
  @ApiNoContentResponse()
  change(@CurrentActor() actor: Actor, @Body() dto: ChangePasswordDto): Promise<void> {
    return this.account.changePassword(actor, dto);
  }

  @AuthenticatedOnly()
  @Post('password/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Confirm my password (leaving Customer mode on the phone); changes nothing and grants no step-up' })
  @ApiNoContentResponse()
  confirm(@CurrentActor() actor: Actor, @Body() dto: ConfirmPasswordDto): Promise<void> {
    return this.account.confirmPassword(actor, dto.password);
  }

  // ------------------------------------------------------------------ security (C37)
  @AuthenticatedOnly()
  @Get('security')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Account security summary (C37)' })
  @ApiOkResponse({ type: SecuritySummaryResponse })
  security(@CurrentActor() actor: Actor): Promise<SecuritySummaryResponse> {
    return this.account.securitySummary(actor);
  }

  @AuthenticatedOnly()
  @RequireStepUp()
  @Put('security/recovery-email')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change the recovery email (a verification link goes to the new address)' })
  @ApiAcceptedResponse()
  recoveryEmail(@CurrentActor() actor: Actor, @Body() dto: RecoveryEmailDto): Promise<void> {
    return this.account.requestRecoveryEmail(actor, dto.email);
  }

  @Public()
  @CredentialThrottle()
  @Post('security/recovery-email/verify')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Verify a new recovery email' })
  @ApiNoContentResponse()
  verifyRecoveryEmail(@Body() dto: VerifyRecoveryEmailDto): Promise<void> {
    return this.account.verifyRecoveryEmail(dto.token);
  }

  @AuthenticatedOnly()
  @Post('security/recovery-link')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Email a one-time recovery link (30 minutes)' })
  @ApiAcceptedResponse()
  recoveryLink(@CurrentActor() actor: Actor): Promise<void> {
    return this.account.sendRecoveryLink(actor);
  }

  // ------------------------------------------------------------------ MFA
  @Public()
  @CredentialThrottle()
  @Post('mfa/enrolments')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Start an MFA enrolment (signed in, or with an enrolment link token)' })
  @ApiCreatedResponse({ type: MfaEnrolmentResponse })
  async startEnrolment(@Req() req: Request, @Body() dto: StartEnrolmentDto): Promise<MfaEnrolmentResponse> {
    const actor = dto.enrolmentToken ? null : await this.optionalActor.fromRequest(req);
    return this.account.startEnrolment(actor, dto);
  }

  @Public()
  @CredentialThrottle()
  @Post('mfa/enrolments/:id/verify')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Verify a pending enrolment; returns new recovery codes' })
  @ApiOkResponse({ type: RecoveryCodesResponse })
  async verifyEnrolment(@Req() req: Request, @Param('id', enrolmentIdPipe) id: string, @Body() dto: VerifyEnrolmentDto): Promise<RecoveryCodesResponse> {
    const actor = dto.enrolmentToken ? null : await this.optionalActor.fromRequest(req);
    return { recoveryCodes: await this.account.verifyEnrolment(actor, id, dto) };
  }

  @AuthenticatedOnly()
  @RequireStepUp()
  @Post('mfa/recovery-codes')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Regenerate recovery codes (step-up)' })
  @ApiOkResponse({ type: RecoveryCodesResponse })
  async recoveryCodes(@CurrentActor() actor: Actor): Promise<RecoveryCodesResponse> {
    return { recoveryCodes: await this.account.regenerateRecoveryCodes(actor) };
  }

  @AuthenticatedOnly()
  @Post('mfa/disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Turn off MFA (field-only users; refused while policy requires it)' })
  @ApiNoContentResponse()
  disableMfa(@CurrentActor() actor: Actor, @Body() dto: DisableMfaDto): Promise<void> {
    return this.account.disableMfa(actor, dto);
  }

  // ------------------------------------------------------------------ field device and consent (M02)
  @AuthenticatedOnly()
  @Put('device')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update the field device (push token, versions, OS permission states)' })
  @ApiNoContentResponse()
  updateDevice(@CurrentActor() actor: Actor, @Body() dto: UpdateDeviceDto): Promise<void> {
    return this.account.updateDevice(actor, dto);
  }

  @AuthenticatedOnly()
  @Post('consents')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record a consent decision (location notice)' })
  @ApiCreatedResponse({ type: ConsentResponse })
  recordConsent(@CurrentActor() actor: Actor, @Body() dto: ConsentDto): Promise<ConsentResponse> {
    return this.account.recordConsent(actor, dto);
  }
}
