import { Module } from '@nestjs/common';
import { CatalogueService } from './catalogue.service';
import { CompanyCatalogueService } from './company-catalogue.service';
import { CompanyCatalogueController } from './controllers/company-catalogue.controller';
import { ModelRequestsController, PlatformModelRequestsController } from './controllers/model-requests.controller';
import { PlatformImportsController } from './controllers/platform-imports.controller';
import { PlatformProductsController } from './controllers/platform-products.controller';
import { ImportsService } from './imports.service';
import { ModelRequestsService } from './model-requests.service';
import { ProductsService } from './products.service';

/**
 * catalogue feature module (docs/MODULES.md row 6): the platform equipment catalogue (S08, S09), CSV
 * imports (S10, S24), model requests (platform review and company requests) and the company read-only
 * catalogue (UI-CA-05, C05). Exports CatalogueService (getRevision / snapshot / selectability) for jobs.
 */
@Module({
  // Platform imports are declared before the products controller so "imports/template" is not read as an id.
  controllers: [PlatformImportsController, PlatformModelRequestsController, PlatformProductsController, ModelRequestsController, CompanyCatalogueController],
  providers: [ProductsService, ImportsService, ModelRequestsService, CompanyCatalogueService, CatalogueService],
  exports: [CatalogueService],
})
export class CatalogueModule {}
