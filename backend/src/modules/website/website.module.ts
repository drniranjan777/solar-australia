import { Module } from '@nestjs/common';
import { PlatformCompaniesModule } from '../platform-companies/platform-companies.module';
import { AbnLookupService } from './abn-lookup.service';
import { PlatformWebsiteController } from './platform-website.controller';
import { WebsiteController } from './website.controller';
import { WebsiteHousekeepingJob } from './website-housekeeping.job';
import { WebsiteService } from './website.service';

/** Public website: company sign-up, ABN lookup, demo and contact requests, and their Super Admin lists. */
@Module({
  imports: [PlatformCompaniesModule],
  controllers: [WebsiteController, PlatformWebsiteController],
  providers: [WebsiteService, AbnLookupService, WebsiteHousekeepingJob],
})
export class WebsiteModule {}
