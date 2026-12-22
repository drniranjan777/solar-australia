import { Global, Module } from '@nestjs/common';
import { DataExportsController, PlatformDataExportsController } from './data-exports.controller';
import { DataExportsService } from './data-exports.service';

/**
 * data-exports feature module: CSV exports too large to stream are built by a worker from the outbox,
 * stored privately, announced to the requester and deleted after exports.ttlHours. Global: the export
 * routes of other modules hand their rows and columns to DataExportsService.
 */
@Global()
@Module({
  controllers: [DataExportsController, PlatformDataExportsController],
  providers: [DataExportsService],
  exports: [DataExportsService],
})
export class DataExportsModule {}
