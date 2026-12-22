import { Module } from '@nestjs/common';
import { UploadSessionsModule } from '../../core/storage/upload-sessions.module';
import { JobsModule } from '../jobs/jobs.module';
import { EvidenceController, EvidenceReviewController, RecoveryGrantsController } from './evidence.controller';
import { EvidenceExportsService } from './evidence-exports.service';
import { EvidenceQueryService } from './evidence-query.service';
import { EvidenceService } from './evidence.service';
import { FieldEvidenceController } from './field-evidence.controller';
import { FieldEvidenceService } from './field-evidence.service';
import { RecoveryGrantsService } from './recovery-grants.service';

/**
 * evidence feature module (docs/MODULES.md row 23): capture and storage of field evidence.
 *
 * - Company: /jobs/:jobId/evidence (C13 gallery, C14/C39/C41/C42 viewer, signed files, decisions,
 *   bulk decisions, serial verification, originals exports), /evidence-review (UI-CA-06) and
 *   /evidence/recovery-grants (BRD p8-39).
 * - Field: /field/tasks/:taskId/attempts|assets|capture-events|serials, /field/uploads/*,
 *   /field/assets/:assetId, /field/serials/duplicate-check, /field/recovery-grants.
 *
 * Exports EvidenceService (attempt lifecycle, slot status, decisions, event subscriptions) and
 * EvidenceQueryService (read models) for the review and field modules. AuditService, OutboxService,
 * StorageService, ReferenceService, NotifierService and AccessLogService are global.
 */
@Module({
  imports: [JobsModule, UploadSessionsModule],
  controllers: [EvidenceController, EvidenceReviewController, RecoveryGrantsController, FieldEvidenceController],
  providers: [EvidenceService, EvidenceQueryService, FieldEvidenceService, EvidenceExportsService, RecoveryGrantsService],
  exports: [EvidenceService, EvidenceQueryService],
})
export class EvidenceModule {}
