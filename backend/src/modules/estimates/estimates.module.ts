import { Module } from '@nestjs/common';
import { StcRulesModule } from '../stc-rules/stc-rules.module';
import { CalculatorService } from './calculator.service';
import { CalculatorController, EstimatesController } from './estimates.controller';
import { EstimatesService } from './estimates.service';

/**
 * estimates feature module (docs/MODULES.md row 27): C20 job estimate snapshots and UI-CA-10 STC
 * calculator. Quantities come only from StcEngineService (published rule versions) or from
 * externally verified figures with an accountable person. See README.md in this folder.
 */
@Module({
  imports: [StcRulesModule],
  controllers: [EstimatesController, CalculatorController],
  providers: [EstimatesService, CalculatorService],
  exports: [EstimatesService],
})
export class EstimatesModule {}
