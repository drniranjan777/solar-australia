import { Module } from '@nestjs/common';
import { ChecklistPublicationJob } from './checklist-publication.job';
import { ChecklistTemplatesController, TaskDefinitionsController } from './checklists.controller';
import { ChecklistsService } from './checklists.service';
import { TaskDefinitionsService } from './task-definitions.service';
import { TemplateService } from './template.service';

/**
 * checklists feature module (docs/MODULES.md row 7): the global task library and versioned checklist
 * templates (S11, S12, S13, UI-08, UI-08-A) under /platform/checklist-templates and
 * /platform/task-definitions, the scheduled publication job, and TemplateService.materialise() for the
 * assignments module. See README.md.
 */
@Module({
  controllers: [ChecklistTemplatesController, TaskDefinitionsController],
  providers: [ChecklistsService, TaskDefinitionsService, TemplateService, ChecklistPublicationJob],
  exports: [TemplateService],
})
export class ChecklistsModule {}
