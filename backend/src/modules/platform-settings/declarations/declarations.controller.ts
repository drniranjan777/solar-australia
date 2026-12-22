import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import { Idempotent } from '../../../core/idempotency';
import { DECLARATIONS_MANAGE, DECLARATIONS_PUBLISH, DeclarationsService } from './declarations.service';
import {
  ApproveDeclarationDto,
  CreateDeclarationDraftDto,
  DeclarationListQueryDto,
  DeclarationVersionDto,
  RetireDeclarationDto,
  ReturnDeclarationDto,
  UpdateDeclarationDraftDto,
} from './dto/declarations.dto';
import { DeclarationDetail, DeclarationList } from './dto/declarations.response';

/** Declaration and consent wording per signer role (S21 sub-page /settings/declarations; BRD p10, p17-20). */
@ApiTags('Platform settings')
@Controller('platform/declarations')
export class DeclarationsController {
  constructor(private readonly declarations: DeclarationsService) {}

  @Get()
  @RequireAnyPermission(DECLARATIONS_MANAGE, DECLARATIONS_PUBLISH)
  @ApiOkResponse({ type: DeclarationList })
  list(@Query() query: DeclarationListQueryDto): Promise<DeclarationList> {
    return this.declarations.list(query);
  }

  /** New draft copied from the published wording (409 DRAFT_EXISTS while a draft or review is open). */
  @Post()
  @RequirePermissions(DECLARATIONS_MANAGE)
  @Idempotent()
  @ApiCreatedResponse({ type: DeclarationDetail })
  @ApiConflictResponse({ description: 'DRAFT_EXISTS.' })
  create(@Body() dto: CreateDeclarationDraftDto): Promise<DeclarationDetail> {
    return this.declarations.createDraft(dto.role);
  }

  @Get(':declarationId')
  @RequireAnyPermission(DECLARATIONS_MANAGE, DECLARATIONS_PUBLISH)
  @ApiOkResponse({ type: DeclarationDetail })
  get(@Param('declarationId') id: string): Promise<DeclarationDetail> {
    return this.declarations.get(id);
  }

  @Patch(':declarationId')
  @RequirePermissions(DECLARATIONS_MANAGE)
  @ApiOkResponse({ type: DeclarationDetail })
  update(@Param('declarationId') id: string, @Body() dto: UpdateDeclarationDraftDto): Promise<DeclarationDetail> {
    return this.declarations.updateDraft(id, dto);
  }

  @Delete(':declarationId')
  @RequirePermissions(DECLARATIONS_MANAGE)
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('declarationId') id: string, @Query() dto: DeclarationVersionDto): Promise<void> {
    await this.declarations.deleteDraft(id, dto.rowVersion);
  }

  @Post(':declarationId/submit')
  @RequirePermissions(DECLARATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: DeclarationDetail })
  submit(@Param('declarationId') id: string, @Body() dto: DeclarationVersionDto): Promise<DeclarationDetail> {
    return this.declarations.submit(id, dto.rowVersion);
  }

  /** Second-person approval and publication (step-up; 403 SELF_APPROVAL_NOT_ALLOWED for the author). */
  @Post(':declarationId/approve')
  @RequirePermissions(DECLARATIONS_PUBLISH)
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: DeclarationDetail })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED or SELF_APPROVAL_NOT_ALLOWED.' })
  approve(@Param('declarationId') id: string, @Body() dto: ApproveDeclarationDto): Promise<DeclarationDetail> {
    return this.declarations.approve(id, dto);
  }

  @Post(':declarationId/return')
  @RequirePermissions(DECLARATIONS_PUBLISH)
  @HttpCode(200)
  @ApiOkResponse({ type: DeclarationDetail })
  returnForChanges(@Param('declarationId') id: string, @Body() dto: ReturnDeclarationDto): Promise<DeclarationDetail> {
    return this.declarations.returnForChanges(id, dto);
  }

  @Post(':declarationId/retire')
  @RequirePermissions(DECLARATIONS_MANAGE)
  @HttpCode(200)
  @ApiOkResponse({ type: DeclarationDetail })
  retire(@Param('declarationId') id: string, @Body() dto: RetireDeclarationDto): Promise<DeclarationDetail> {
    return this.declarations.retire(id, dto);
  }
}
