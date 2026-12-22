import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../../common/auth/decorators';
import { AuthFlowService } from '../auth-flow.service';
import { CredentialThrottle } from '../credential-throttle';
import { AcceptInvitationDto } from '../dto/invitation.dto';
import { InvitationsService } from '../invitations.service';
import { InvitationMfaResponse, InvitationSummaryResponse } from '../responses/account.response';
import { AuthResultResponse } from '../responses/me.response';
import { TermsExempt } from '../terms-acceptance.interceptor';

@ApiTags('Auth')
@TermsExempt()
@Controller('auth/invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly flow: AuthFlowService,
  ) {}

  @Public()
  @CredentialThrottle()
  @Post('accept')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Accept an invitation (activate a new account or accept with an existing one)' })
  @ApiCreatedResponse({ type: AuthResultResponse })
  async accept(@Body() dto: AcceptInvitationDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    const outcome = await this.invitations.accept({
      token: dto.token,
      login: dto.login,
      code: dto.code,
      mode: dto.mode,
      password: dto.password,
      firstName: dto.firstName,
      lastName: dto.lastName,
      mobile: dto.mobile,
      mfa: dto.mfa ? { enrolmentId: dto.mfa.enrolmentId, code: dto.mfa.code } : undefined,
      surface: dto.surface,
      clientApp: dto.clientApp,
      device: dto.device,
      acceptTerms: dto.acceptTerms?.map((a) => ({ documentId: a.documentId, bodySha256: a.bodySha256 })),
    });
    return this.flow.respond(outcome, res);
  }

  @Public()
  @CredentialThrottle()
  @Get(':token')
  @ApiOperation({ summary: 'Invitation summary (never the email or mobile)' })
  @ApiOkResponse({ type: InvitationSummaryResponse })
  summary(@Param('token') token: string): Promise<InvitationSummaryResponse> {
    return this.invitations.summary(token);
  }

  @Public()
  @CredentialThrottle()
  @Post(':token/mfa')
  @ApiOperation({ summary: 'Start the authenticator set-up required to accept a web invitation' })
  @ApiCreatedResponse({ type: InvitationMfaResponse })
  async startMfa(@Param('token') token: string): Promise<InvitationMfaResponse> {
    const started = await this.invitations.startMfa(token);
    return { enrolmentId: started.enrolmentId, secret: started.secret!, otpauthUri: started.otpauthUri! };
  }
}
