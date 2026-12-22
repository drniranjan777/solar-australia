import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { COMPANY_DISPLAY_STATUSES, type CompanyDisplayStatus } from '../company-status';

export class CompanyPlanRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Growth' }) name!: string;
}

export class CompanyAdminRef {
  @ApiProperty({ example: 'Marcus Lee' }) name!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
}

/** A named administrator with their user id (S23 recovery contact). */
export class CompanyContactRef extends CompanyAdminRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
}

export class CompanyListItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', description: 'Same as id (shell quick-find).' }) companyId!: string;
  @ApiProperty({ example: 'AU-042' }) code!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty() tradingName!: string;
  @ApiProperty({ nullable: true, type: String, example: '556', description: 'Last three ABN digits.' }) abnLast3!: string | null;
  @ApiProperty({ nullable: true, type: String, example: 'VIC' }) state!: string | null;
  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES }) status!: CompanyDisplayStatus;
  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES, description: 'Alias of status.' }) displayStatus!: CompanyDisplayStatus;
  @ApiProperty({ description: 'Stored lifecycle status.' }) lifecycleStatus!: string;
  @ApiProperty({ type: String, format: 'date-time' }) statusChangedAt!: string;
  @ApiProperty({ type: CompanyPlanRef, nullable: true }) plan!: CompanyPlanRef | null;
  @ApiProperty({ nullable: true, type: String, example: '2026-07-01' }) validFrom!: string | null;
  @ApiProperty({ nullable: true, type: String, example: '2027-06-30' }) validUntil!: string | null;
  @ApiProperty({ nullable: true, type: Number, description: 'Days from today to Valid until.' }) daysToExpiry!: number | null;
  @ApiProperty({ description: 'Paid STCs this month (platform time zone).' }) paidStcsMtd!: number;
  @ApiProperty({ description: 'Service fees this month, in cents.' }) serviceFeesMtdCents!: number;
  @ApiProperty({ type: CompanyAdminRef, nullable: true }) primaryAdmin!: CompanyAdminRef | null;
}

export class CompanyPage extends PagedResponse<CompanyListItem> {
  @ApiProperty({ type: [CompanyListItem] }) items!: CompanyListItem[];
  @ApiProperty({ description: 'Active and Expiring companies, ignoring filters (S03 pill).' }) activeCount!: number;
  @ApiProperty({ description: 'Companies excluding archived, ignoring filters.' }) companyCount!: number;
  @ApiProperty({ description: 'Renewal warning threshold in days (companies.renewalWarningDays).' }) renewalWarningDays!: number;
}

export class InvitationStateView {
  @ApiProperty({ example: 'pending' }) status!: string;
  @ApiProperty({ type: String, format: 'date-time' }) sentAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
  @ApiProperty() resendsLeftToday!: number;
}

export class CompanyPrimaryAdmin {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) membershipId!: string | null;
  @ApiProperty() fullName!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
  @ApiProperty({ description: 'The administrator has activated their account.' }) activated!: boolean;
  @ApiProperty({ type: InvitationStateView, nullable: true }) invitation!: InvitationStateView | null;
}

export class CompanySubscriptionView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) planId!: string;
  @ApiProperty() planName!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) planVersionId!: string | null;
  @ApiProperty() status!: string;
  @ApiProperty({ example: '2026-07-01' }) validFrom!: string;
  @ApiProperty({ example: '2027-06-30' }) validUntil!: string;
  @ApiProperty({ nullable: true, type: Number }) seatLimit!: number | null;
}

export class CompanySuspensionView {
  @ApiProperty({ example: 'payment_overdue' }) reason!: string;
  @ApiProperty({ example: 'Payment overdue' }) reasonLabel!: string;
  @ApiProperty({ type: String, format: 'date-time' }) since!: string;
  @ApiProperty({ nullable: true, type: String }) reviewOn!: string | null;
}

export class CompanyLifecycleView {
  @ApiProperty() openJobs!: number;
  @ApiProperty() pendingPayments!: number;
  @ApiProperty({ description: 'Archive is possible now (suspended or expired, nothing open).' }) canArchive!: boolean;
  @ApiProperty({ nullable: true, type: String, example: 'Close open jobs and pending payments first.' }) archiveBlockedReason!: string | null;
}

export class CompanyDetail {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty() tradingName!: string;
  @ApiProperty({ nullable: true, type: String, description: '11 digits.' }) abn!: string | null;
  @ApiProperty({ nullable: true, type: String }) state!: string | null;
  @ApiProperty() timezone!: string;
  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES }) status!: CompanyDisplayStatus;
  @ApiProperty() lifecycleStatus!: string;
  @ApiProperty({ type: String, format: 'date-time' }) statusChangedAt!: string;
  @ApiProperty({ nullable: true, type: String }) validFrom!: string | null;
  @ApiProperty({ nullable: true, type: String }) validUntil!: string | null;
  @ApiProperty({ nullable: true, type: Number }) daysToExpiry!: number | null;
  @ApiProperty() renewalWarningDays!: number;
  @ApiProperty({ type: CompanyPrimaryAdmin, nullable: true }) primaryAdmin!: CompanyPrimaryAdmin | null;
  @ApiProperty({ type: CompanySubscriptionView, nullable: true }) subscription!: CompanySubscriptionView | null;
  @ApiProperty({ type: CompanySuspensionView, nullable: true }) suspension!: CompanySuspensionView | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) archivedAt!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) activatedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: CompanyLifecycleView }) lifecycle!: CompanyLifecycleView;
  @ApiProperty() rowVersion!: number;
}

export class CreatedCompany {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'AU-044' }) code!: string;
  @ApiProperty({ example: 'invited' }) status!: string;
  @ApiProperty() tradingName!: string;
  @ApiProperty({ description: 'Where the invitation was sent.' }) invitationSentTo!: string;
  @ApiProperty({ type: String, format: 'date-time' }) invitationExpiresAt!: string;
}

export class UsageRateView {
  @ApiProperty({ nullable: true, type: Number }) pvCents!: number | null;
  @ApiProperty({ nullable: true, type: Number }) batteryCents!: number | null;
}

export class CompanyUsage {
  @ApiProperty({ example: '2026-12' }) month!: string;
  @ApiProperty() paidStcs!: number;
  @ApiProperty() serviceFeesCents!: number;
  @ApiProperty({ type: UsageRateView, nullable: true }) usageRate!: UsageRateView | null;
  @ApiProperty() activeSeats!: number;
  @ApiProperty({ nullable: true, type: Number }) userLimit!: number | null;
  @ApiProperty({ description: 'Estimated (not billed): STCs on current job estimates that are not exported or cancelled (BRD-p05-25).' })
  estimatedUnbilledStcs!: number;
  @ApiProperty({ description: 'Jobs contributing to the estimate.' }) estimatedJobs!: number;
}

export class StatusHistoryEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ nullable: true, type: String }) fromStatus!: string | null;
  @ApiProperty() toStatus!: string;
  @ApiProperty({ nullable: true, type: String }) reasonCode!: string | null;
  @ApiProperty() reason!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Platform-only note.' }) internalNote!: string | null;
  @ApiProperty({ nullable: true, type: String }) reviewOn!: string | null;
  @ApiProperty() sessionsRevoked!: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) effectiveAt!: string;
  @ApiProperty({ enum: ['user', 'system'] }) actorType!: 'user' | 'system';
  @ApiProperty({ nullable: true, type: String }) actorName!: string | null;
}

export class StatusHistoryList {
  @ApiProperty({ type: [StatusHistoryEntry] }) items!: StatusHistoryEntry[];
}

export class CompanyAdminEntry {
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ nullable: true, type: String }) email!: string | null;
  @ApiProperty({ example: 'active' }) status!: string;
  @ApiProperty() primary!: boolean;
  @ApiProperty({ description: 'Recovery contact of the company.' }) recoveryContact!: boolean;
}

export class CompanyAdminList {
  @ApiProperty({ type: [CompanyAdminEntry] }) items!: CompanyAdminEntry[];
}

export class ResentInvitation {
  @ApiProperty() sentTo!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) sentAt!: string;
}

export class SuspensionImpact {
  @ApiProperty() activeUsers!: number;
  @ApiProperty() openJobs!: number;
  @ApiProperty({ description: 'Devices with uploads still queued.' }) unsyncedDevices!: number;
  @ApiProperty({ type: CompanyContactRef, nullable: true, description: 'Recovery contact (falls back to the primary administrator).' })
  recoveryContact!: CompanyContactRef | null;
  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES }) currentStatus!: CompanyDisplayStatus;
  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' }) suspendedAt!: string | null;
  @ApiProperty() tradingName!: string;
  @ApiProperty() code!: string;
}

export class CompanyStatusChanged {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: COMPANY_DISPLAY_STATUSES }) status!: CompanyDisplayStatus;
  @ApiProperty() lifecycleStatus!: string;
  @ApiProperty() tradingName!: string;
  @ApiProperty() sessionsRevoked!: number;
}

export class PlanOption {
  @ApiProperty({ format: 'uuid' }) planId!: string;
  @ApiProperty() planCode!: string;
  @ApiProperty() planName!: string;
  @ApiProperty({ format: 'uuid' }) versionId!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty() validityMonths!: number;
  @ApiProperty({ nullable: true, type: Number }) userLimit!: number | null;
  @ApiProperty() billingCycle!: string;
  @ApiProperty() billingTrigger!: string;
  /** S22 plan preview "Billing", e.g. "First approved export". */
  @ApiProperty({ example: 'First approved export' }) billingTriggerLabel!: string;
  @ApiProperty() priceCents!: number;
  @ApiProperty({ nullable: true, type: Number }) pvRateCents!: number | null;
  @ApiProperty({ nullable: true, type: Number }) batteryRateCents!: number | null;
  @ApiProperty({ type: [String] }) eligibleJobTypes!: string[];
  @ApiProperty() includedUnits!: number;
}

export class PlanOptionList {
  @ApiProperty({ example: '2026-12-19' }) on!: string;
  @ApiProperty({ type: [PlanOption] }) items!: PlanOption[];
}
