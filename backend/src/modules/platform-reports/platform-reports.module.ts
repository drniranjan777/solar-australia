import { Module } from '@nestjs/common';
import { PilotMeasuresService } from './pilot-measures.service';
import { DashboardController, PlatformReportsController } from './platform-reports.controller';
import { PlatformReportsService } from './platform-reports.service';

/**
 * platform-reports feature module (docs/MODULES.md row 15): S02 platform overview and S19 platform
 * reports (summary, paid units, company breakdown, rate versions, CSV export) plus pilot measure
 * baselines (BRD p2). Read-only aggregates over billing events, payments, refunds and estimates.
 */
@Module({
  controllers: [DashboardController, PlatformReportsController],
  providers: [PlatformReportsService, PilotMeasuresService],
})
export class PlatformReportsModule {}
