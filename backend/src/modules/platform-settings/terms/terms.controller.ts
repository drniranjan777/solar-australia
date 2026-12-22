import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import { Idempotent } from '../../../core/idempotency';
import { READINESS_APPROVE, READINESS_MANAGE } from '../readiness/readiness.service';
import { CreateTermsDraftDto, PublishTermsDto, RetireTermsDto, TermsListQueryDto, TermsVersionDto, UpdateTermsDraftDto } from './dto/terms.dto';
import { TermsDetail, TermsList } from './dto/terms.response';
import { TermsService } from './terms.service';

/** Terms of use and privacy notice versions (S21 sub-page /settings/terms; BRD p2-52). */
@ApiTags('Platform settings')
@Controller('platform/terms')
export class TermsController {
  constructor(private readonly terms: TermsService) {}

  @Get()
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: TermsList })
  list(@Query() query: TermsListQueryDto): Promise<TermsList> {
    return this.terms.list(query);
  }

  /** New draft copied from the published version (409 DRAFT_EXISTS when one is open). */
  @Post()
  @RequirePermissions(READINESS_MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: TermsDetail })
  @ApiConflictResponse({ description: 'DRAFT_EXISTS.' })
  create(@Body() dto: CreateTermsDraftDto): Promise<TermsDetail> {
    return this.terms.createDraft(dto);
  }

  @Get(':termsId')
  @RequireAnyPermission(READINESS_MANAGE, READINESS_APPROVE)
  @ApiOkResponse({ type: TermsDetail })
  get(@Param('termsId') termsId: string): Promise<TermsDetail> {
    return this.terms.get(termsId);
  }

  @Patch(':termsId')
  @RequirePermissions(READINESS_MANAGE)
  @ApiOkResponse({ type: TermsDetail })
  update(@Param('termsId') termsId: string, @Body() dto: UpdateTermsDraftDto): Promise<TermsDetail> {
    return this.terms.updateDraft(termsId, dto);
  }

  @Delete(':termsId')
  @RequirePermissions(READINESS_MANAGE)
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('termsId') termsId: string, @Query() dto: TermsVersionDto): Promise<void> {
    await this.terms.deleteDraft(termsId, dto.rowVersion);
  }

  /**
   * Fixes the text and its sha256, supersedes the previous version (step-up). While "terms_publication"
   * is an enforced gate an approved readiness item must cover exactly this text (422 READINESS_GATE_NOT_APPROVED).
   */
  @Post(':termsId/publish')
  @RequirePermissions(READINESS_MANAGE)
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: TermsDetail })
  @ApiUnprocessableEntityResponse({ description: 'READINESS_GATE_NOT_APPROVED or READINESS_ITEM_MISMATCH.' })
  publish(@Param('termsId') termsId: string, @Body() dto: PublishTermsDto): Promise<TermsDetail> {
    return this.terms.publish(termsId, dto);
  }

  @Post(':termsId/retire')
  @RequirePermissions(READINESS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: TermsDetail })
  retire(@Param('termsId') termsId: string, @Body() dto: RetireTermsDto): Promise<TermsDetail> {
    return this.terms.retire(termsId, dto);
  }
}
