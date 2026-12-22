import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { SUPPORT_GRANT_STATUSES, SUPPORT_SCOPE_TYPES } from '../../../database/schema';

export class SupportCompanyRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'AU-042' }) code!: string;
  @ApiProperty() tradingName!: string;
}

export class SupportPersonRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class SupportJobRef {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SL-1048' }) number!: string;
}

export class SupportRequestSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SUP-081' }) reference!: string;
  @ApiProperty({ type: SupportCompanyRef }) company!: SupportCompanyRef;
  @ApiProperty({ enum: SUPPORT_SCOPE_TYPES }) scopeType!: string;
  @ApiProperty({ example: 'One upload event' }) scopeLabel!: string;
  @ApiProperty({ type: SupportJobRef, nullable: true }) job!: SupportJobRef | null;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty({ enum: SUPPORT_GRANT_STATUSES }) status!: string;
  @ApiProperty({ type: SupportPersonRef }) requestedBy!: SupportPersonRef;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) requestExpiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) startsAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) expiresAt!: string | null;
}

export class SupportRequestPage extends PagedResponse<SupportRequestSummary> {
  @ApiProperty({ type: [SupportRequestSummary] }) items!: SupportRequestSummary[];
}

export class SupportAccessEventView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, format: 'date-time' }) occurredAt!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty({ example: 'resource_viewed' }) action!: string;
  @ApiProperty({ example: 'upload_event' }) objectType!: string;
  @ApiProperty({ nullable: true, type: String }) objectId!: string | null;
  @ApiProperty({ enum: ['allowed', 'denied'] }) result!: string;
  @ApiProperty({ nullable: true, type: String }) denialCode!: string | null;
}

export class SupportRequestDetail extends SupportRequestSummary {
  @ApiProperty() purpose!: string;
  @ApiProperty({ nullable: true, type: String }) uploadRef!: string | null;
  @ApiProperty({ example: false }) downloadAllowed!: boolean;
  @ApiProperty({ example: 'Company Admin' }) approverLabel!: string;
  @ApiProperty({ type: SupportPersonRef, nullable: true }) decidedBy!: SupportPersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) decidedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) decisionNote!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) withdrawnAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) revokedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) revokedReason!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) endedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) endReason!: string | null;
  @ApiProperty({ description: 'The signed-in user requested this grant and it is active (Open scoped view).' }) canOpen!: boolean;
  @ApiProperty({ type: [SupportAccessEventView] }) accessLog!: SupportAccessEventView[];
  @ApiProperty() rowVersion!: number;
}

export class SupportOptionDuration {
  @ApiProperty() minutes!: number;
  @ApiProperty({ example: '30 minutes' }) label!: string;
}

export class SupportScopeOption {
  @ApiProperty({ enum: SUPPORT_SCOPE_TYPES }) value!: string;
  @ApiProperty() label!: string;
  @ApiProperty() requiresJob!: boolean;
}

export class SupportRequestOptions {
  @ApiProperty({ type: [SupportOptionDuration] }) durations!: SupportOptionDuration[];
  @ApiProperty() maxDurationMinutes!: number;
  @ApiProperty() requestLapseHours!: number;
  @ApiProperty({ type: [SupportScopeOption] }) scopes!: SupportScopeOption[];
  @ApiProperty({ type: [SupportCompanyRef], description: 'Active or suspended companies.' }) companies!: SupportCompanyRef[];
}

/** S20 "Access limits" for one company: who approves, the open request and the decision window. */
export class SupportCompanySummary {
  @ApiProperty({ format: 'uuid' }) companyId!: string;
  @ApiProperty({ type: [String], example: ['Company Admin'], description: 'Company roles that hold support.approve.' }) approverRoles!: string[];
  @ApiProperty({ example: 'Company Admin' }) approverLabel!: string;
  @ApiProperty({ description: 'Active web members who can approve.' }) approverCount!: number;
  @ApiProperty({ type: () => SupportRequestSummary, nullable: true, description: 'The pending or active request of the company, newest first.' })
  current!: SupportRequestSummary | null;
  @ApiProperty({ description: 'Hours before an unanswered request lapses (support.requestLapseHours).' }) requestLapseHours!: number;
}

export class ScopedField {
  @ApiProperty() label!: string;
  @ApiProperty({ nullable: true, type: String }) value!: string | null;
}

export class ScopedColumn {
  @ApiProperty() key!: string;
  @ApiProperty() label!: string;
}

export class ScopedTable {
  @ApiProperty({ type: [ScopedColumn] }) columns!: ScopedColumn[];
  @ApiProperty({ type: 'array', items: { type: 'object', additionalProperties: { type: 'string', nullable: true } } })
  rows!: Array<Record<string, string | null>>;
}

export class ScopedResource {
  @ApiProperty({ format: 'uuid' }) grantId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty({ enum: SUPPORT_SCOPE_TYPES }) scopeType!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: [ScopedField] }) fields!: ScopedField[];
  @ApiProperty({ type: ScopedTable, nullable: true }) table!: ScopedTable | null;
  @ApiProperty({ example: false, description: 'Downloads and images are never included.' }) downloadsAllowed!: boolean;
}

// ---------------------------------------------------------------- company side (C51)

export class CompanySupportRequestSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SUP-081' }) number!: string;
  @ApiProperty({ enum: ['pending', 'granted', 'declined', 'expired', 'revoked', 'ended', 'withdrawn'] }) status!: string;
  @ApiProperty({ description: 'The request lapsed before anyone decided.' }) expiredBeforeDecision!: boolean;
  @ApiProperty({ example: 'Platform support' }) requesterLabel!: string;
  @ApiProperty({ example: 'One upload event' }) scopeLabel!: string;
  @ApiProperty({ type: SupportJobRef, nullable: true }) job!: SupportJobRef | null;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) requestExpiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) grantedUntil!: string | null;
}

export class CompanySupportRequestPage extends PagedResponse<CompanySupportRequestSummary> {
  @ApiProperty({ type: [CompanySupportRequestSummary] }) items!: CompanySupportRequestSummary[];
}

export class PriorSupportRequest {
  @ApiProperty() number!: string;
  @ApiProperty() purpose!: string;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty() result!: string;
}

export class CompanySupportRequestDetail extends CompanySupportRequestSummary {
  @ApiProperty({ example: 'Upload error investigation' }) reasonLabel!: string;
  @ApiProperty() reasonDetail!: string;
  @ApiProperty() requesterName!: string;
  @ApiProperty({ example: false }) evidenceDownloadAllowed!: boolean;
  @ApiProperty({ type: SupportPersonRef, nullable: true }) decidedBy!: SupportPersonRef | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) decidedAt!: string | null;
  @ApiProperty({ type: PriorSupportRequest, nullable: true }) priorRequest!: PriorSupportRequest | null;
  @ApiProperty({ type: [SupportAccessEventView] }) accessLog!: SupportAccessEventView[];
}

export class SupportDecisionResult {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() number!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) grantedUntil!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) jobId!: string | null;
}
