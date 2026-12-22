import { Module } from '@nestjs/common';
import { StcEngineService } from './stc-engine.service';
import { StcRuleActivationJob } from './stc-rule-activation.job';
import { StcRulesController } from './stc-rules.controller';
import { StcRulesService } from './stc-rules.service';

/**
 * stc-rules feature module (docs/MODULES.md row 5): S07 rule versions, fixtures, test runs, second-person
 * approval and publication, reference sources and control checks under /platform/stc-rules, plus the
 * exported StcEngineService used by estimates, reports, billing and the plan fee preview.
 * See README.md in this folder.
 */
@Module({
  controllers: [StcRulesController],
  providers: [StcRulesService, StcEngineService, StcRuleActivationJob],
  exports: [StcEngineService],
})
export class StcRulesModule {}
