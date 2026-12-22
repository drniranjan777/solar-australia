import { Module } from '@nestjs/common';
import { SignaturesReadinessGate } from './signatures-readiness';
import { ReviewModule } from '../review/review.module';
import { FieldSignatureRequestsService } from './field-signature-requests.service';
import { FieldSignaturesController } from './field-signatures.controller';
import { SignatureCaptureService } from './signature-capture.service';
import { SignatureStateService } from './signature-state.service';
import { SignaturesController } from './signatures.controller';
import { SignaturesJobs } from './signatures.jobs';
import { SignaturesListService } from './signatures-list.service';
import { SignaturesService } from './signatures.service';
import { SigningController } from './signing.controller';
import { SigningLinksService } from './signing-links.service';
import { SigningService } from './signing.service';

/**
 * signatures feature module (docs/MODULES.md row 25): job declarations and signature requests
 * (C16, C43, UI-CA-07), field professional signing and customer handover / links (M17, M18, M37),
 * and the public customer signing page API (`/signing/:token/*`, M19–M21, M39–M41, M54).
 * See README.md for the rules and the shared changes it relies on.
 */
@Module({
  imports: [ReviewModule],
  controllers: [SignaturesController, FieldSignaturesController, SigningController],
  providers: [FieldSignatureRequestsService, SignatureStateService, SigningLinksService, SignatureCaptureService, SignaturesService, SignaturesListService, SigningService, SignaturesJobs, SignaturesReadinessGate],
  exports: [SignatureStateService],
})
export class SignaturesModule {}
