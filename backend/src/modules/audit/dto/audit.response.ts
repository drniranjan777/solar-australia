import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { AUDIT_MODULES, AUDIT_RESULTS, AUDIT_SOURCES, LOCATION_DATA_KINDS, LOCATION_SUBJECT_TYPES } from '../../../database/schema';
import { ACTOR_KINDS } from './audit-query.dto';

/** One row of the activity log (S18, C30). Module, result and source are derived when not recorded. */
export class AuditEventItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  /** Position in the tamper-evident chain. */
  @ApiProperty({ example: 1042 })
  seq!: number;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ enum: ACTOR_KINDS })
  actorKind!: string;

  /** Person or service name ("Ava Cooper", "Payment service"). */
  @ApiProperty({ example: 'Ava Cooper' })
  actorDisplay!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  actorUserId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  companyId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'AU-042' })
  companyCode!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Bayline Solar' })
  companyName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, enum: AUDIT_MODULES })
  module!: string | null;

  /** Dotted action key, e.g. "ledger.adjustment_approved". */
  @ApiProperty({ example: 'ledger.adjustment_approved' })
  action!: string;

  /** Human-readable action ("Approved credit request"). */
  @ApiProperty({ example: 'Approved credit request' })
  actionLabel!: string;

  @ApiProperty({ example: 'credit_adjustment' })
  entityType!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  entityId!: string | null;

  /** Reference shown in the Reference column ("TX-3519"). */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'CS-1799' })
  reference!: string | null;

  @ApiProperty({ enum: AUDIT_RESULTS })
  result!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  reason!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, enum: AUDIT_SOURCES })
  source!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  correlationId!: string | null;

  /** Before/after values were recorded (S18-A "Changes"). */
  @ApiProperty()
  hasChanges!: boolean;
}

/** A failed message delivery in the period (S18 "Delivery failed" alert). */
export class FailedDeliveryItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MSG-921' })
  reference!: string;

  @ApiProperty({ enum: ['email', 'sms', 'push'] })
  channel!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  failedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Bayline Solar' })
  companyName!: string | null;
}

export class AuditEventPage extends PagedResponse<AuditEventItem> {
  @ApiProperty({ type: [AuditEventItem] })
  items!: AuditEventItem[];

  /** Time zone the period and the Time column use (platform.timezone setting). */
  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;

  /** Up to two unresolved failed deliveries in the period. */
  @ApiProperty({ type: [FailedDeliveryItem] })
  failedDeliveries!: FailedDeliveryItem[];

  /** All unresolved failed deliveries in the period ("+{n} more failed deliveries"). */
  @ApiProperty({ example: 1 })
  failedDeliveriesTotal!: number;
}

/** One company activity row (C30). */
export class ActivityItem extends AuditEventItem {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  jobId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;
}

export class ActivityPage extends PagedResponse<ActivityItem> {
  @ApiProperty({ type: [ActivityItem] })
  items!: ActivityItem[];

  /** Company time zone used for the period and the Time column. */
  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

/** S18-A "Changes" row. Secret values are hidden. */
export class AuditChange {
  @ApiProperty({ example: 'status' })
  field!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'active' })
  previous!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'suspended' })
  new!: string | null;

  /** True for secrets ("Changed (hidden)"). */
  @ApiProperty()
  hidden!: boolean;
}

/** Tamper evidence of one entry (BRD p13). */
export class AuditIntegrity {
  /** verified: the stored hash and the link to the previous entry match; broken: either differs. */
  @ApiProperty({ enum: ['verified', 'broken'] })
  status!: 'verified' | 'broken';

  @ApiProperty()
  hashMatches!: boolean;

  @ApiProperty()
  linkMatches!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  hash!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  prevHash!: string | null;
}

/** S18-A "Provider event (redacted)". */
export class AuditProviderEvent {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'stripe' })
  provider!: string;

  @ApiProperty({ example: 'evt_9832' })
  providerEventId!: string;

  @ApiProperty({ example: 'payment.succeeded' })
  eventType!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 8760 })
  amountCents!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'AUD' })
  currency!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  merchantId!: string | null;

  @ApiProperty()
  signatureValid!: boolean;

  @ApiProperty({ example: 'processed' })
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  paymentId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'TX-3519' })
  paymentReference!: string | null;
}

/** S18-A delivery panel for message events. */
export class AuditMessage {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MSG-921' })
  reference!: string;

  @ApiProperty({ enum: ['email', 'sms', 'push'] })
  channel!: string;

  @ApiProperty({ example: 'failed' })
  status!: string;

  /** Masked recipient ("+61 4•• ••• 123"). */
  @ApiProperty()
  recipientMasked!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  failedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastErrorCode!: string | null;

  /** Failed or bounced deliveries can be retried (S18-A "Retry delivery"). */
  @ApiProperty()
  retryable!: boolean;
}

/** GET /platform/audit-events/:eventId (S18-A). */
export class AuditEventDetail extends AuditEventItem {
  @ApiProperty({ type: [AuditChange] })
  changes!: AuditChange[];

  /** Field values of company job records stay in the company's own log (BRD p4). */
  @ApiProperty()
  changesWithheld!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  summary!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  requestId!: string | null;

  /** Platform-user events only. */
  @ApiPropertyOptional({ type: String, nullable: true })
  ip!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  supportGrantId!: string | null;

  /** Events sharing the correlation id (including this one). */
  @ApiProperty({ example: 3 })
  relatedCount!: number;

  @ApiProperty({ type: AuditIntegrity })
  integrity!: AuditIntegrity;

  @ApiPropertyOptional({ type: AuditProviderEvent, nullable: true })
  providerEvent!: AuditProviderEvent | null;

  @ApiPropertyOptional({ type: AuditMessage, nullable: true })
  message!: AuditMessage | null;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

/** GET /platform/audit-events/integrity: whole-chain verification (BRD p13, T12). */
export class AuditChainIntegrity {
  @ApiProperty({ enum: ['verified', 'broken', 'empty'] })
  status!: 'verified' | 'broken' | 'empty';

  @ApiProperty({ example: 1042 })
  entries!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  lastSeq!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  firstBrokenSeq!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  firstBrokenEventId!: string | null;

  @ApiProperty({ format: 'date-time' })
  checkedAt!: string;
}

/** One read of location data (BRD p14). */
export class LocationAccessItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ format: 'uuid' })
  companyId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  companyCode!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  companyName!: string | null;

  @ApiProperty({ enum: ['user', 'support', 'signer', 'system'] })
  actorType!: string;

  @ApiProperty({ example: 'Nina Patel' })
  actorDisplay!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  actorUserId!: string | null;

  @ApiProperty({ enum: LOCATION_SUBJECT_TYPES })
  subjectType!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  subjectId!: string | null;

  @ApiProperty({ example: 1 })
  itemCount!: number;

  @ApiProperty({ enum: LOCATION_DATA_KINDS, isArray: true })
  dataKinds!: string[];

  @ApiProperty({ example: 'evidence_review' })
  purpose!: string;

  @ApiPropertyOptional({ type: String, nullable: true, enum: AUDIT_SOURCES })
  source!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'GET /jobs/:jobId/evidence/:assetId' })
  endpoint!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  jobId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'SL-1048' })
  jobNumber!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  supportGrantId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  correlationId!: string | null;
}

export class LocationAccessPage extends PagedResponse<LocationAccessItem> {
  @ApiProperty({ type: [LocationAccessItem] })
  items!: LocationAccessItem[];

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}
