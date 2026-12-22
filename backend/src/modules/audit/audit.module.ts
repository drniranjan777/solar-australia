import { Global, Module } from '@nestjs/common';
import { AccessLogService } from './access-log.service';
import { AuditEventsService } from './audit-events.service';
import { ActivityController } from './controllers/activity.controller';
import { PlatformAuditController } from './controllers/platform-audit.controller';

/**
 * audit feature module (docs/MODULES.md row 11): the read side of the append-only audit trail —
 * /platform/audit-events (S18, S18-A, UI-10) and /activity (C30) — plus the location access log
 * (BRD p14). Writing audit entries stays with the core AuditService.
 *
 * Global so that jobs, evidence, review and field can inject AccessLogService without importing it.
 */
@Global()
@Module({
  controllers: [PlatformAuditController, ActivityController],
  providers: [AuditEventsService, AccessLogService],
  exports: [AuditEventsService, AccessLogService],
})
export class AuditModule {}
