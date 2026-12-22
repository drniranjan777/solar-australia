import { Module } from '@nestjs/common';
import { PlanActivationJob } from './plan-activation.job';
import { FeatureFlagsController, PlansController } from './plans.controller';
import { PlansService } from './plans.service';

/**
 * plans feature module (docs/MODULES.md row 4): /platform/plans (S05 cards and price history, S06 draft
 * versions, impact, fee preview, schedule and cancel), /platform/feature-flags, and the hourly
 * activation sweep. Exports PlansService for modules that read plan versions.
 */
@Module({
  controllers: [PlansController, FeatureFlagsController],
  providers: [PlansService, PlanActivationJob],
  exports: [PlansService],
})
export class PlansModule {}
