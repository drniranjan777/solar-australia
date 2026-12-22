import { Module } from '@nestjs/common';
import { AssignmentsModule } from '../assignments/assignments.module';
import { ChecklistsModule } from '../checklists/checklists.module';
import { JobsModule } from '../jobs/jobs.module';
import { ChecklistMigrationsController } from './checklist-migrations.controller';
import { ChecklistMigrationsService } from './checklist-migrations.service';

/** checklist-migrations feature module (BRD p6-30): reviewed move of a job to a newer checklist version. */
@Module({
  imports: [JobsModule, ChecklistsModule, AssignmentsModule],
  controllers: [ChecklistMigrationsController],
  providers: [ChecklistMigrationsService],
})
export class ChecklistMigrationsModule {}
