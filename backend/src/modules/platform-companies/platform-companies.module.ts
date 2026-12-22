import { Module, type OnModuleInit } from '@nestjs/common';
import { OutboxService } from '../../core/outbox/outbox.service';
import { AuthModule } from '../auth/auth.module';
import { CompaniesController } from './companies.controller';
import { CompaniesService } from './companies.service';
import { COMPANY_REVIEW_DUE_TOPIC, CompanyLifecycleService } from './company-lifecycle.service';

/**
 * platform-companies feature module (docs/MODULES.md): the installer company register for the Super
 * Admin portal — list, export and quick-find (S03), detail, usage and status history (S04), create and
 * invite (S22), suspend (S23), reactivate, renew and archive. Restricted (suspended or expired)
 * companies keep sign-in; the global AuthGuard applies restricted mode.
 */
@Module({
  imports: [AuthModule],
  controllers: [CompaniesController],
  providers: [CompaniesService, CompanyLifecycleService],
  exports: [CompaniesService, CompanyLifecycleService],
})
export class PlatformCompaniesModule implements OnModuleInit {
  constructor(
    private readonly outbox: OutboxService,
    private readonly lifecycle: CompanyLifecycleService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<{ companyId: string; reviewOn: string; userId: string }>(COMPANY_REVIEW_DUE_TOPIC, (event) => this.lifecycle.reviewDue(event.payload));
  }
}
