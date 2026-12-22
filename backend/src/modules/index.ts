import type { Type } from '@nestjs/common';
import { AssignmentsModule } from './assignments/assignments.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { CatalogueModule } from './catalogue/catalogue.module';
import { ChecklistMigrationsModule } from './checklist-migrations/checklist-migrations.module';
import { ChecklistsModule } from './checklists/checklists.module';
import { CommunicationsModule } from './communications/communications.module';
import { CompanyReportsModule } from './company-reports/company-reports.module';
import { CompanySettingsModule } from './company-settings/company-settings.module';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DataExportsModule } from './data-exports/data-exports.module';
import { DocumentsModule } from './documents/documents.module';
import { EstimatesModule } from './estimates/estimates.module';
import { EvidenceModule } from './evidence/evidence.module';
import { FieldModule } from './field/field.module';
import { FileSafetyModule } from './file-safety/file-safety.module';
import { JobsModule } from './jobs/jobs.module';
import { LedgerModule } from './ledger/ledger.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentsModule } from './payments/payments.module';
import { PlansModule } from './plans/plans.module';
import { PlatformCompaniesModule } from './platform-companies/platform-companies.module';
import { PlatformReportsModule } from './platform-reports/platform-reports.module';
import { PlatformSettingsModule } from './platform-settings/platform-settings.module';
import { PlatformUsersModule } from './platform-users/platform-users.module';
import { PrivacyModule } from './privacy/privacy.module';
import { RemindersModule } from './reminders/reminders.module';
import { ReportsModule } from './reports/reports.module';
import { ReviewModule } from './review/review.module';
import { RolesModule } from './roles/roles.module';
import { ScheduleModule } from './schedule/schedule.module';
import { SignaturesModule } from './signatures/signatures.module';
import { StcRulesModule } from './stc-rules/stc-rules.module';
import { SupportAccessModule } from './support-access/support-access.module';
import { TeamModule } from './team/team.module';
import { WebsiteModule } from './website/website.module';

/**
 * Feature modules (vertical slices). Each lives in src/modules/<name>/ and owns
 * its controllers, services, DTOs and tests. Keep this list alphabetical.
 */
export const FEATURE_MODULES: Type<unknown>[] = [
  AssignmentsModule,
  AuditModule,
  AuthModule,
  BillingModule,
  CatalogueModule,
  ChecklistMigrationsModule,
  ChecklistsModule,
  CommunicationsModule,
  CompanyReportsModule,
  CompanySettingsModule,
  CustomersModule,
  DashboardModule,
  DataExportsModule,
  DocumentsModule,
  EstimatesModule,
  EvidenceModule,
  FieldModule,
  FileSafetyModule,
  JobsModule,
  LedgerModule,
  NotificationsModule,
  PaymentsModule,
  PlansModule,
  PlatformCompaniesModule,
  PlatformReportsModule,
  PlatformSettingsModule,
  PlatformUsersModule,
  PrivacyModule,
  RemindersModule,
  ReportsModule,
  ReviewModule,
  RolesModule,
  ScheduleModule,
  SignaturesModule,
  StcRulesModule,
  SupportAccessModule,
  TeamModule,
  WebsiteModule,
];
