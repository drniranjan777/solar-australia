import { Module } from '@nestjs/common';
import { CompanyPartnersService } from './company-partners.service';
import { CompanySettingsController } from './company-settings.controller';
import { CompanySettingsService } from './company-settings.service';

/**
 * company-settings feature module (docs/MODULES.md row 22): C28 company profile, branding, job
 * defaults, notification policies, read-only integration health (UI-14) and the company's partners
 * and retailers (BRD-p18-06). Routes live under /api/v1/company.
 */
@Module({
  controllers: [CompanySettingsController],
  providers: [CompanySettingsService, CompanyPartnersService],
  exports: [CompanySettingsService],
})
export class CompanySettingsModule {}
