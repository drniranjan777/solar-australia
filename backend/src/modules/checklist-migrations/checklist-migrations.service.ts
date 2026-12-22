import { Injectable } from '@nestjs/common';
import type { Actor } from '../../common/context/request-context';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { DecideChecklistMigrationDto, ProposeChecklistMigrationDto } from './dto/checklist-migrations.dto';
import type { ChecklistMigrationItem, ChecklistMigrationPreview, ChecklistMigrationState } from './dto/checklist-migrations.response';

/** Reviewed move of a job to a newer checklist version (BRD p6-30, T01; table job_template_migrations). */
@Injectable()
export class ChecklistMigrationsService {
  async state(_actor: Actor, _jobId: string): Promise<ChecklistMigrationState> {
    return pendingSlice('jobsField');
  }

  async preview(_actor: Actor, _jobId: string, _toVersionId: string): Promise<ChecklistMigrationPreview> {
    return pendingSlice('jobsField');
  }

  async propose(_actor: Actor, _jobId: string, _dto: ProposeChecklistMigrationDto, _key?: string): Promise<ChecklistMigrationItem> {
    return pendingSlice('jobsField');
  }

  async approve(_actor: Actor, _jobId: string, _id: string, _dto: DecideChecklistMigrationDto): Promise<ChecklistMigrationItem> {
    return pendingSlice('jobsField');
  }

  async reject(_actor: Actor, _jobId: string, _id: string, _dto: DecideChecklistMigrationDto): Promise<ChecklistMigrationItem> {
    return pendingSlice('jobsField');
  }

  async withdraw(_actor: Actor, _jobId: string, _id: string, _dto: DecideChecklistMigrationDto): Promise<ChecklistMigrationItem> {
    return pendingSlice('jobsField');
  }
}
