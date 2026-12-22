import { Module } from '@nestjs/common';
import { CompanyReportsController } from './company-reports.controller';
import { CompanyReportsService } from './company-reports.service';

/**
 * company-reports feature module (docs/MODULES.md row 31): C27 Operations reports and the UI-12
 * installation list, /reports/operations and /reports/installations with audited CSV exports.
 * Read-only aggregates over jobs, review decisions, field submissions, tasks and uploads; uses the
 * jobs module's scope helper (static) and the dashboard's range helpers.
 */
@Module({
  controllers: [CompanyReportsController],
  providers: [CompanyReportsService],
})
export class CompanyReportsModule {}
