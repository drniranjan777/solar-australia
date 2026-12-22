import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly } from '../../../common/auth/decorators';
import { AcceptTermsDto } from '../dto/terms.dto';
import { TermsExempt } from '../terms-acceptance.interceptor';
import { TermsAcceptanceService } from '../terms-acceptance.service';
import { TermsStatusResponse } from '../responses/terms.response';

/** Terms of use acceptance for the signed-in user (BRD p2-52; docs/contracts/auth.md "Terms of use"). */
@ApiTags('Auth')
@ApiBearerAuth()
@TermsExempt()
@Controller('auth/terms')
export class TermsController {
  constructor(private readonly terms: TermsAcceptanceService) {}

  @Get()
  @AuthenticatedOnly()
  @ApiOperation({ summary: 'Current published terms for this surface, whether each is accepted, and whether this session must accept before continuing.' })
  @ApiOkResponse({ type: TermsStatusResponse })
  status(): Promise<TermsStatusResponse> {
    return this.terms.status();
  }

  @Post('accept')
  @AuthenticatedOnly()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept the listed versions (idempotent). 409 TERMS_CHANGED when a newer version replaced the one shown; 404 when it does not apply to this surface.' })
  @ApiOkResponse({ type: TermsStatusResponse })
  accept(@Body() dto: AcceptTermsDto): Promise<TermsStatusResponse> {
    return this.terms.accept(dto.documents, { clientRecordedAt: dto.clientRecordedAt ?? null, clientRequestId: dto.clientRequestId ?? null });
  }
}
