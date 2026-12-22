import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { CompanyCatalogueService } from '../company-catalogue.service';
import { CompanyProductDetailQueryDto, CompanyProductQueryDto } from '../dto/company-catalogue.dto';
import { CompanyCatalogueCounts, CompanyProductDetail, CompanyProductPage } from '../dto/company-catalogue.response';
import { ManufacturerList } from '../dto/product.response';

/** UI-CA-05 read-only catalogue and the C05 wizard search (company). Drafts are never visible. */
@ApiTags('Catalogue')
@Controller('catalogue')
export class CompanyCatalogueController {
  constructor(private readonly catalogue: CompanyCatalogueService) {}

  @Get('products')
  @RequirePermissions('catalogue.read')
  @ApiOperation({ summary: 'Published products with listing state and selectability on validOn (default today).' })
  @ApiOkResponse({ type: CompanyProductPage })
  list(@Query() query: CompanyProductQueryDto): Promise<CompanyProductPage> {
    return this.catalogue.list(query);
  }

  @Get('counts')
  @RequirePermissions('catalogue.read')
  @ApiOperation({ summary: 'Tab counts for the same filters, plus this company’s requests.' })
  @ApiOkResponse({ type: CompanyCatalogueCounts })
  counts(@CurrentActor() actor: Actor, @Query() query: CompanyProductQueryDto): Promise<CompanyCatalogueCounts> {
    return this.catalogue.counts(actor, query);
  }

  @Get('manufacturers')
  @RequirePermissions('catalogue.read')
  @ApiOkResponse({ type: ManufacturerList })
  manufacturers(): Promise<ManufacturerList> {
    return this.catalogue.manufacturers();
  }

  @Get('products/:productId')
  @RequirePermissions('catalogue.read')
  @ApiOperation({ summary: 'Product detail (current revision) with this company’s job count.' })
  @ApiOkResponse({ type: CompanyProductDetail })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('productId', ParseUUIDPipe) productId: string, @Query() query: CompanyProductDetailQueryDto): Promise<CompanyProductDetail> {
    return this.catalogue.detail(actor, productId, query.validOn);
  }
}
