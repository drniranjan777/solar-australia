import { Module } from '@nestjs/common';
import { PlatformSupportAccessController, SupportRequestsController } from './support-access.controller';
import { SupportAccessJobs } from './support-access.jobs';
import { SupportAccessService } from './support-access.service';
import { SupportRequestsService } from './support-requests.service';

/**
 * support-access feature module (docs/MODULES.md): temporary, company-approved support access.
 * Platform staff request (S20) and use (S20-A) a grant; the company grants, declines or revokes it
 * (C51, /support-requests). Every scoped read is logged in support_access_events and audited.
 */
@Module({
  controllers: [PlatformSupportAccessController, SupportRequestsController],
  providers: [SupportAccessService, SupportRequestsService, SupportAccessJobs],
  exports: [SupportAccessService],
})
export class SupportAccessModule {}
