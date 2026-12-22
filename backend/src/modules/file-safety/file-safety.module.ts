import { Global, Module } from '@nestjs/common';
import { FileSafetyController } from './file-safety.controller';
import { FileSafetyService } from './file-safety.service';

/** file-safety feature module: scan records, quarantine, rescan. Global: documents and team record their scans here. */
@Global()
@Module({ controllers: [FileSafetyController], providers: [FileSafetyService], exports: [FileSafetyService] })
export class FileSafetyModule {}
