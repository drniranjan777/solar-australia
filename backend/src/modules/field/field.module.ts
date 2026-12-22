import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { ReviewModule } from '../review/review.module';
import { FieldCheckInsService } from './field-checkins.service';
import { FieldController } from './field.controller';
import { FieldJobsService } from './field-jobs.service';
import { FieldProfileService } from './field-profile.service';
import { FieldSubmissionsService } from './field-submissions.service';

/**
 * Field app job API (MODULES row 28): home, job lists, job detail, offline package, checklist, contacts,
 * equipment lines, task reads, arrival check-ins, site review requests and the field hand-off.
 * AccessLogService (AuditModule), AuditService, NotifierService and ReferenceService are global.
 */
@Module({
  imports: [JobsModule, ReviewModule],
  controllers: [FieldController],
  providers: [FieldJobsService, FieldCheckInsService, FieldProfileService, FieldSubmissionsService],
  exports: [FieldJobsService],
})
export class FieldModule {}
