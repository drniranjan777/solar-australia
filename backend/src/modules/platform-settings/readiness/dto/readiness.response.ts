import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../../common/http/pagination';
import { READINESS_APPROVER_ROLES, READINESS_DECISIONS, READINESS_GATES, READINESS_ITEM_KINDS, READINESS_ITEM_STATUSES } from '../../../../database/schema';

export class ReadinessPersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

export class ReadinessOption {
  @ApiProperty({ example: 'live_payments' })
  value!: string;

  @ApiProperty({ example: 'Live payments' })
  label!: string;
}

export class ReadinessGateOption extends ReadinessOption {
  /** Listed in readiness.enforcedGates: the feature is refused until an approved item names the gate. */
  @ApiProperty()
  enforced!: boolean;
}

/** Vocabulary of the register (S21 readiness panel forms). */
export class ReadinessOptions {
  @ApiProperty({ type: [ReadinessOption] })
  kinds!: ReadinessOption[];

  @ApiProperty({ type: [ReadinessGateOption] })
  gates!: ReadinessGateOption[];

  @ApiProperty({ type: [ReadinessOption] })
  approverRoles!: ReadinessOption[];

  @ApiProperty({ type: [ReadinessOption] })
  subjectTypes!: ReadinessOption[];

  @ApiProperty({ type: [ReadinessOption] })
  decisions!: ReadinessOption[];
}

export class ReadinessDecisionView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 1 })
  submissionNo!: number;

  @ApiProperty({ enum: READINESS_DECISIONS })
  decision!: string;

  @ApiProperty({ example: 'Approved with changes' })
  decisionLabel!: string;

  @ApiProperty({ type: ReadinessPersonRef })
  requestedBy!: ReadinessPersonRef;

  @ApiProperty({ type: ReadinessPersonRef })
  decidedBy!: ReadinessPersonRef;

  @ApiProperty({ example: 'Jordan Hale' })
  approverName!: string;

  @ApiProperty({ enum: READINESS_APPROVER_ROLES })
  approverRole!: string;

  @ApiProperty({ example: 'Business owner' })
  approverRoleLabel!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  evidenceReference!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({ format: 'date-time' })
  decidedAt!: string;
}

/** One row of the register. */
export class ReadinessItemSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'RR-004' })
  reference!: string;

  @ApiProperty({ enum: READINESS_ITEM_KINDS })
  kind!: string;

  @ApiProperty({ example: 'Terms of use' })
  kindLabel!: string;

  @ApiProperty({ example: 'Terms of use v2 for the pilot' })
  title!: string;

  @ApiPropertyOptional({ enum: READINESS_GATES, nullable: true })
  gate!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Terms of use publication' })
  gateLabel!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  subjectType!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  subjectId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  subjectKey!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Terms of use v2' })
  subjectLabel!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Terms of use v2 (PDF, 12 Dec 2026)' })
  documentReference!: string | null;

  @ApiProperty({ enum: READINESS_APPROVER_ROLES })
  requiredApproverRole!: string;

  @ApiProperty({ example: 'Business owner' })
  requiredApproverRoleLabel!: string;

  @ApiProperty({ enum: READINESS_ITEM_STATUSES })
  status!: string;

  @ApiProperty({ example: 'Awaiting approval' })
  statusLabel!: string;

  @ApiProperty({ example: 1 })
  submissionNo!: number;

  @ApiProperty({ type: ReadinessPersonRef })
  createdBy!: ReadinessPersonRef;

  @ApiPropertyOptional({ type: ReadinessPersonRef, nullable: true })
  requestedBy!: ReadinessPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  requestedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  approvedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class ReadinessItemPage extends PagedResponse<ReadinessItemSummary> {
  @ApiProperty({ type: [ReadinessItemSummary] })
  items!: ReadinessItemSummary[];
}

/** What the signed-in user may do with the item. */
export class ReadinessItemActions {
  @ApiProperty()
  canEdit!: boolean;

  @ApiProperty()
  canSubmit!: boolean;

  @ApiProperty()
  canWithdraw!: boolean;

  /** Holds platform.readiness.approve and did not request the current round. */
  @ApiProperty()
  canDecide!: boolean;

  @ApiProperty()
  canRevoke!: boolean;
}

export class ReadinessItemDetail extends ReadinessItemSummary {
  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: ReadinessDecisionView, nullable: true })
  approvalDecision!: ReadinessDecisionView | null;

  @ApiProperty({ type: [ReadinessDecisionView] })
  decisions!: ReadinessDecisionView[];

  @ApiPropertyOptional({ type: ReadinessPersonRef, nullable: true })
  withdrawnBy!: ReadinessPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  withdrawnAt!: string | null;

  @ApiPropertyOptional({ type: ReadinessPersonRef, nullable: true })
  revokedBy!: ReadinessPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  revokedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  revokedReason!: string | null;

  @ApiProperty({ type: ReadinessItemActions })
  actions!: ReadinessItemActions;
}

export class ReadinessGateState {
  @ApiProperty({ enum: READINESS_GATES })
  gate!: string;

  @ApiProperty({ example: 'Live payments' })
  label!: string;

  @ApiProperty()
  enforced!: boolean;

  /** An approved item names this gate. */
  @ApiProperty()
  approved!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'RR-003' })
  approvedReference!: string | null;

  @ApiProperty({ example: 1 })
  pendingCount!: number;
}

/** S21 "Release readiness" panel. */
export class ReadinessSummary {
  @ApiProperty({ type: [ReadinessGateState] })
  gates!: ReadinessGateState[];

  @ApiProperty({ type: 'object', additionalProperties: { type: 'integer' }, example: { draft: 1, pending_approval: 2, approved: 3 } })
  countsByStatus!: Record<string, number>;
}
