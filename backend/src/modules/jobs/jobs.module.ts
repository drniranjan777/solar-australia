import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module';
import { ChecklistsModule } from '../checklists/checklists.module';
import { CustomersModule } from '../customers/customers.module';
import { StcRulesModule } from '../stc-rules/stc-rules.module';
import { JobsController } from './controllers/jobs.controller';
import { JobEquipmentService } from './job-equipment.service';
import { JobListService } from './job-list.service';
import { JobOverviewService } from './job-overview.service';
import { JobsService } from './jobs.service';

/**
 * jobs feature module (docs/MODULES.md row 17): the job list model (C02, C33), the new-job wizard
 * C03–C06 and C38, the job read model and overview (C09), equipment lines (C05, C11), duplicates,
 * cancellation, material changes and status transitions. Exports JobsService (loadForAssignment,
 * canTransition, transition, readiness, validationFor, afterChange) and JobListService for the
 * assignments, dashboard and review modules.
 */
@Module({
  imports: [CustomersModule, CatalogueModule, StcRulesModule, ChecklistsModule],
  controllers: [JobsController],
  providers: [JobsService, JobListService, JobEquipmentService, JobOverviewService],
  exports: [JobsService, JobListService, JobEquipmentService],
})
export class JobsModule {}
