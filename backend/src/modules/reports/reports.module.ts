import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { JobsModule } from '../jobs/jobs.module';
import { ReviewModule } from '../review/review.module';
import { PackGenerationService } from './pack-generation.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/**
 * Report and export (MODULES row 30; C19, C48, UI-JW-10): the job report view, watermarked draft
 * previews, the export billing event (through BillingGateService), versioned evidence packs rendered by
 * the outbox worker with PdfService, signed downloads and generation retries.
 */
@Module({
  imports: [JobsModule, ReviewModule, BillingModule, AuditModule],
  controllers: [ReportsController],
  providers: [ReportsService, PackGenerationService],
  exports: [PackGenerationService],
})
export class ReportsModule {}
