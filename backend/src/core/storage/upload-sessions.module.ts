import { Module } from '@nestjs/common';
import { UploadSessionExpiryJob } from './upload-session-expiry.job';
import { UploadSessionsService } from './upload-sessions.service';

/**
 * Import into a feature module that accepts direct uploads (evidence, documents, signatures):
 * `imports: [UploadSessionsModule]`, then inject UploadSessionsService. StorageService and DbService come
 * from the global CoreModule. Also runs the hourly expiry sweep (UploadSessionExpiryJob).
 */
@Module({
  providers: [UploadSessionsService, UploadSessionExpiryJob],
  exports: [UploadSessionsService],
})
export class UploadSessionsModule {}
