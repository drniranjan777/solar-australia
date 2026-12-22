import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConflictResponse, ApiConsumes, ApiCreatedResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import { RequireStepUp } from '../../../common/auth/step-up';
import type { Actor } from '../../../common/context/request-context';
import { ApiCsvResponse, exportCsv } from '../../../common/http/csv';
import { AuditService } from '../../../core/audit/audit.service';
import { EXPORT_COLUMNS } from '../catalogue.constants';
import { CreateProductDto, ProductImageUploadDto, ProductListQueryDto, RetireProductDto, ReviseProductDto, VerifyProductDto } from '../dto/product.dto';
import { ManufacturerList, ProductDetail, ProductPage, ProductRevisionList, ProductVerificationList, SignedLink } from '../dto/product.response';
import { exportValue } from '../product-values';
import { type ExportRow, ProductsService, type UploadedImage } from '../products.service';

const READ = 'platform.catalogue.read';
const MANAGE = 'platform.catalogue.manage';

/** S08 Equipment catalogue and S09 Product details (platform). */
@ApiTags('Platform catalogue')
@Controller('platform/catalogue')
export class PlatformProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly audit: AuditService,
  ) {}

  @Get('products')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S08 product listings with tab counts (search, manufacturer, listing status and expiry filters).' })
  @ApiOkResponse({ type: ProductPage })
  list(@Query() query: ProductListQueryDto): Promise<ProductPage> {
    return this.productsService.list(query);
  }

  @Get('products/export')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S08 "Export CSV": the import template columns plus extension columns, re-importable. Audited as catalogue.exported.' })
  @ApiCsvResponse()
  async export(@Query() query: ProductListQueryDto, @Res() res: Response): Promise<void> {
    await exportCsv<ExportRow>(res, this.audit, {
      entity: 'catalogue',
      entityType: 'product',
      filename: 'equipment-catalogue',
      filters: { ...query },
      companyId: null,
      columns: EXPORT_COLUMNS.map((column) => ({
        header: column,
        value: (r: ExportRow) => (column === 'version' ? String(r.revisionNo) : exportValue(column, r.values)),
      })),
      rows: (limit) => this.productsService.listForExport(query, limit),
    });
  }

  @Get('manufacturers')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S08 Manufacturer filter options.' })
  @ApiOkResponse({ type: ManufacturerList })
  manufacturers(@Query('category') category?: string): Promise<ManufacturerList> {
    return this.productsService.manufacturers(category === 'panel' || category === 'inverter' || category === 'battery' ? category : undefined);
  }

  @Post('products')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S09 create a product (revision 1). With modelRequestId the request is resolved and the company notified.' })
  @ApiCreatedResponse({ type: ProductDetail })
  @ApiConflictResponse({ description: 'CANDIDATE_KEY_EXISTS or LISTING_ID_IN_USE (details.productId, details.field).' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateProductDto): Promise<ProductDetail> {
    return this.productsService.create(actor, dto);
  }

  @Get('products/:productId')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S09 product record with its current revision.' })
  @ApiOkResponse({ type: ProductDetail })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('productId', ParseUUIDPipe) productId: string): Promise<ProductDetail> {
    return this.productsService.get(actor, productId);
  }

  @Get('products/:productId/revisions')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S09 "View revisions": every revision, newest first.' })
  @ApiOkResponse({ type: ProductRevisionList })
  revisions(@Param('productId', ParseUUIDPipe) productId: string): Promise<ProductRevisionList> {
    return this.productsService.revisions(productId);
  }

  @Get('products/:productId/verifications')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S09 listing verification history (append-only).' })
  @ApiOkResponse({ type: ProductVerificationList })
  verifications(@Param('productId', ParseUUIDPipe) productId: string): Promise<ProductVerificationList> {
    return this.productsService.verifications(productId);
  }

  @Post('products/:productId/revisions')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S09 "Save revision": a new immutable revision. Jobs keep their snapshots. 409 STALE_VERSION.' })
  @ApiCreatedResponse({ type: ProductDetail })
  @ApiConflictResponse({ description: 'STALE_VERSION, CANDIDATE_KEY_EXISTS or LISTING_ID_IN_USE.' })
  @ApiUnprocessableEntityResponse({ description: 'NO_CHANGES.' })
  revise(@CurrentActor() actor: Actor, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: ReviseProductDto): Promise<ProductDetail> {
    return this.productsService.revise(actor, productId, dto);
  }

  @Post('products/:productId/retire')
  @RequirePermissions(MANAGE)
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'S09 retire (reason required; never deleted). Step-up required.' })
  @ApiOkResponse({ type: ProductDetail })
  retire(@CurrentActor() actor: Actor, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: RetireProductDto): Promise<ProductDetail> {
    return this.productsService.retire(actor, productId, dto);
  }

  @Post('products/:productId/verify')
  @RequirePermissions(MANAGE)
  @HttpCode(200)
  @ApiOperation({ summary: 'S09 record a listing check: verified (second person only) or pending verification (source outage).' })
  @ApiOkResponse({ type: ProductDetail })
  verify(@CurrentActor() actor: Actor, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: VerifyProductDto): Promise<ProductDetail> {
    return this.productsService.verify(actor, productId, dto);
  }

  @Post('products/:productId/image')
  @RequirePermissions(MANAGE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ProductImageUploadDto })
  @ApiOperation({ summary: 'S09 "Replace image": PNG or JPEG up to 5 MB, saved as a new revision.' })
  @ApiCreatedResponse({ type: ProductDetail })
  replaceImage(
    @CurrentActor() actor: Actor,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ProductImageUploadDto,
    @UploadedFile() file: UploadedImage | undefined,
  ): Promise<ProductDetail> {
    return this.productsService.replaceImage(actor, productId, dto.rowVersion, file);
  }

  @Get('products/:productId/image')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Short-lived signed link to the product image (current revision, or ?revisionId=).' })
  @ApiOkResponse({ type: SignedLink })
  image(@Param('productId', ParseUUIDPipe) productId: string, @Query('revisionId') revisionId?: string): Promise<SignedLink> {
    return this.productsService.imageLink(productId, revisionId || undefined);
  }
}
