import { Global, Module } from '@nestjs/common';
import { DeclarationsController } from './declarations/declarations.controller';
import { DeclarationsService } from './declarations/declarations.service';
import { IntegrationsController } from './integrations/integrations.controller';
import { IntegrationsService } from './integrations/integrations.service';
import { LicencesService } from './integrations/licences.service';
import { ReadinessController } from './readiness/readiness.controller';
import { ReadinessService } from './readiness/readiness.service';
import { PlatformSettingsController } from './settings/settings.controller';
import { PlatformSettingsService } from './settings/settings.service';
import { TermsController } from './terms/terms.controller';
import { TermsService } from './terms/terms.service';

/**
 * platform-settings feature module (docs/MODULES.md row 12): typed platform settings and job types
 * (S21, UI-13), integrations and the product data licence (UI-12, UI-12-A), the release readiness
 * register (BRD p2-50, p18-03), terms of use versions (BRD p2-52) and declaration wording (BRD p17-20).
 * Global so other modules can call ReadinessService.assertGate() before enabling a gated feature.
 */
@Global()
@Module({
  controllers: [PlatformSettingsController, IntegrationsController, ReadinessController, TermsController, DeclarationsController],
  providers: [PlatformSettingsService, IntegrationsService, LicencesService, ReadinessService, TermsService, DeclarationsService],
  exports: [PlatformSettingsService, IntegrationsService, ReadinessService],
})
export class PlatformSettingsModule {}
