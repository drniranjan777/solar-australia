import { Module } from '@nestjs/common';
import { ChecklistsModule } from '../checklists/checklists.module';
import { JobsModule } from '../jobs/jobs.module';
import { AssignmentPlanService } from './assignment-plan.service';
import { AssignmentsController } from './assignments.controller';
import { DispatchService } from './dispatch.service';
import { JobWorkService } from './job-work.service';
import { ReassignmentsService } from './reassignments.service';

/**
 * assignments feature module (docs/MODULES.md row 18): C07 team and assignments plan, C08 dispatch,
 * reassignments, C10 installation team, C12 evidence requirements and the field view preview. Uses
 * JobsService (load, validate, transition) and TemplateService.materialise(); AuditService,
 * AccessLogService and NotifierService are global. Exports AssignmentPlanService for the schedule module.
 */
@Module({
  imports: [JobsModule, ChecklistsModule],
  controllers: [AssignmentsController],
  providers: [AssignmentPlanService, DispatchService, ReassignmentsService, JobWorkService],
  exports: [AssignmentPlanService],
})
export class AssignmentsModule {}
