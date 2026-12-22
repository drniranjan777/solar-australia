import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import {
  LAWFUL_DISCLOSURE_CATEGORIES,
  PRIVACY_EVENT_TYPES,
  PRIVACY_REQUEST_CHANNELS,
  PRIVACY_REQUEST_KINDS,
  PRIVACY_REQUEST_SOURCES,
  PRIVACY_REQUEST_STATUSES,
} from '../../../database/schema';

export const PRIVACY_OUTCOME_ACTIONS = ['exported', 'corrected', 'deleted', 'deidentified', 'retained'] as const;

export class PrivacySubject {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Amelia Park' })
  name!: string | null;
}

export class PrivacyRequestItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'PRV-012' })
  reference!: string;
  @ApiProperty({ enum: PRIVACY_REQUEST_KINDS })
  kind!: string;
  @ApiProperty({ enum: PRIVACY_REQUEST_SOURCES })
  source!: string;
  @ApiProperty({ enum: PRIVACY_REQUEST_STATUSES })
  status!: string;
  @ApiProperty({ type: PrivacySubject })
  customer!: PrivacySubject;
  @ApiProperty({ format: 'date-time' })
  receivedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Null while privacy.responseDays is not configured.' })
  dueAt!: string | null;
  @ApiProperty()
  overdue!: boolean;
  @ApiProperty({ description: 'An active legal hold covers the customer or one of their jobs.' })
  onHold!: boolean;
  @ApiProperty()
  rowVersion!: number;
}

export class PrivacyRequestPage extends PagedResponse<PrivacyRequestItem> {
  @ApiProperty({ type: [PrivacyRequestItem] })
  items!: PrivacyRequestItem[];
}

export class PrivacyOutcomeItem {
  @ApiProperty({ example: 'Signed declarations' })
  recordClass!: string;
  @ApiProperty({ enum: PRIVACY_OUTCOME_ACTIONS })
  action!: string;
  @ApiProperty({ example: 2 })
  count!: number;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}

export class PrivacyEventItem {
  @ApiProperty({ enum: PRIVACY_EVENT_TYPES })
  type!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Null = the system.' })
  actor!: string | null;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;
}

export class PrivacyPackage {
  @ApiProperty()
  available!: boolean;
  @ApiProperty({ type: Number, nullable: true })
  byteSize!: number | null;
  @ApiProperty({ type: String, nullable: true })
  sha256!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;
}

export class PrivacyActions {
  @ApiProperty()
  verifyIdentity!: boolean;
  @ApiProperty()
  submit!: boolean;
  @ApiProperty()
  approve!: boolean;
  @ApiProperty()
  reject!: boolean;
  @ApiProperty()
  withdraw!: boolean;
  @ApiProperty()
  complete!: boolean;
  @ApiProperty()
  download!: boolean;
}

export class PrivacyRequestDetail extends PrivacyRequestItem {
  @ApiProperty({ enum: PRIVACY_REQUEST_CHANNELS })
  receivedChannel!: string;
  @ApiProperty({ type: String, nullable: true })
  details!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true, description: 'Requested correction by field.' })
  correction!: Record<string, string | null> | null;
  @ApiProperty({ type: String, nullable: true })
  identityCheck!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  identityVerifiedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  recordedBy!: string | null;
  @ApiProperty({ type: String, nullable: true })
  approvedBy!: string | null;
  @ApiProperty({ type: String, nullable: true })
  decisionNote!: string | null;
  @ApiProperty({ type: [PrivacyOutcomeItem], description: 'Before completion: what would happen, per record class. After: what happened.' })
  outcome!: PrivacyOutcomeItem[];
  @ApiProperty({ type: PrivacyPackage })
  package!: PrivacyPackage;
  @ApiProperty({ type: [PrivacyEventItem] })
  events!: PrivacyEventItem[];
  @ApiProperty({ type: PrivacyActions })
  actions!: PrivacyActions;
}

export class PrivacyDownload {
  @ApiProperty()
  url!: string;
  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

export class LegalHoldItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'HLD-003' })
  reference!: string;
  @ApiProperty({ type: PrivacySubject, nullable: true })
  customer!: PrivacySubject | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  jobId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  jobNumber!: string | null;
  @ApiProperty()
  reason!: string;
  @ApiProperty({ type: String, nullable: true })
  externalReference!: string | null;
  @ApiProperty({ type: String, nullable: true })
  placedBy!: string | null;
  @ApiProperty({ format: 'date-time' })
  placedAt!: string;
  @ApiProperty({ type: String, nullable: true })
  releasedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  releasedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  releaseReason!: string | null;
  @ApiProperty()
  rowVersion!: number;
}

export class LegalHoldPage extends PagedResponse<LegalHoldItem> {
  @ApiProperty({ type: [LegalHoldItem] })
  items!: LegalHoldItem[];
}

export class DisclosureItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'LAW-002' })
  reference!: string;
  @ApiProperty({ type: PrivacySubject, nullable: true })
  customer!: PrivacySubject | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  jobId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  jobNumber!: string | null;
  @ApiProperty()
  recipientOrganisation!: string;
  @ApiProperty()
  statedAuthority!: string;
  @ApiProperty({ enum: LAWFUL_DISCLOSURE_CATEGORIES, isArray: true })
  categories!: string[];
  @ApiProperty()
  purpose!: string;
  @ApiProperty({ format: 'date' })
  disclosedOn!: string;
  @ApiProperty({ type: String, nullable: true })
  recordedBy!: string | null;
  @ApiProperty({ type: String, nullable: true })
  authorisedBy!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Reference of the entry this one corrects.' })
  correctsReference!: string | null;
  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;
}

export class DisclosurePage extends PagedResponse<DisclosureItem> {
  @ApiProperty({ type: [DisclosureItem] })
  items!: DisclosureItem[];
}

export class PrivacyApprover {
  @ApiProperty({ format: 'uuid' })
  userId!: string;
  @ApiProperty()
  name!: string;
}

export class PrivacyApproverList {
  @ApiProperty({ type: [PrivacyApprover], description: 'Active members holding privacy.approve, except the caller.' })
  items!: PrivacyApprover[];
}

export const RETENTION_CLASSES = ['customer_records', 'evidence', 'signed_records', 'financial_records', 'audit_records'] as const;

export class RetentionClassItem {
  @ApiProperty({ enum: RETENTION_CLASSES })
  recordClass!: string;
  @ApiProperty({ example: 'Customer records' })
  label!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'Null = not configured by the platform operator.' })
  months!: number | null;
  @ApiProperty({ example: 0, description: 'Records past the period; 0 while it is not configured.' })
  dueCount!: number;
  @ApiProperty({ example: 0, description: 'Of those, records under a legal hold.' })
  heldCount!: number;
  @ApiProperty({ example: 'A person approves each proposal before anything changes.' })
  handling!: string;
}

export class RetentionSchedule {
  @ApiProperty({ type: [RetentionClassItem] })
  items!: RetentionClassItem[];
  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Last run of the daily retention check.' })
  lastCheckAt!: string | null;
}
