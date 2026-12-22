import { Module } from '@nestjs/common';
import { DocumentsReadinessGate } from './documents-readiness';
import { ReviewModule } from '../review/review.module';
import { UploadSessionsModule } from '../../core/storage/upload-sessions.module';
import { DocumentsController, FieldDocumentsController } from './documents.controller';
import { DocumentsQueryService } from './documents-query.service';
import { DocumentsService } from './documents.service';

/**
 * documents feature module (docs/MODULES.md row 26): job documents with versions, file safety check and
 * review (C17, C34, UI-CA-08) and the field app's document sheet and COES upload (M36, M52).
 * See README.md in this folder.
 */
@Module({
  imports: [ReviewModule, UploadSessionsModule],
  controllers: [DocumentsController, FieldDocumentsController],
  providers: [DocumentsService, DocumentsQueryService, DocumentsReadinessGate],
  exports: [DocumentsQueryService],
})
export class DocumentsModule {}
