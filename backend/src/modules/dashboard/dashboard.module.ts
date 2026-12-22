import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { DashboardController, SearchController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { SearchService } from './search.service';

/**
 * dashboard feature module (docs/MODULES.md row 32): C01 / UI-CA-01 KPIs, jobs-created series and the
 * "Needs attention" list (/dashboard/*), plus the header command palette (/search). Read-only.
 * Reuses the jobs module's list filters and scope (JobListService) so counts match C02.
 */
@Module({
  imports: [JobsModule],
  controllers: [DashboardController, SearchController],
  providers: [DashboardService, SearchService],
})
export class DashboardModule {}
