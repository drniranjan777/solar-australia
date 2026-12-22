import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TERMS_AUDIENCES, TERMS_DOCUMENT_KINDS, TERMS_DOCUMENT_STATUSES } from '../../../../database/schema';

export class TermsPersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

export class TermsSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: TERMS_DOCUMENT_KINDS })
  kind!: string;

  @ApiProperty({ example: 'Terms of use' })
  kindLabel!: string;

  @ApiProperty({ enum: TERMS_AUDIENCES })
  audience!: string;

  @ApiProperty({ example: 'Everyone' })
  audienceLabel!: string;

  @ApiProperty({ example: 2 })
  versionNo!: number;

  @ApiProperty({ enum: TERMS_DOCUMENT_STATUSES })
  status!: string;

  @ApiProperty({ example: 'Solara terms of use' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  changeNote!: string | null;

  @ApiProperty()
  requiresReacceptance!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  effectiveFrom!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  publishedAt!: string | null;

  @ApiPropertyOptional({ type: TermsPersonRef, nullable: true })
  publishedBy!: TermsPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  retiredAt!: string | null;

  /** Users who accepted this version. */
  @ApiProperty({ example: 14 })
  acceptanceCount!: number;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

export class TermsList {
  @ApiProperty({ type: [TermsSummary] })
  items!: TermsSummary[];

  /** Terms publication is gated by the readiness register (readiness.enforcedGates). */
  @ApiProperty()
  publicationGateEnforced!: boolean;
}

/** Readiness item approving the exact draft text. */
export class TermsApprovalRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'RR-002' })
  reference!: string;

  @ApiProperty({ example: 'pending_approval' })
  status!: string;

  /** The item covers the current draft text (its fingerprint matches). */
  @ApiProperty()
  matchesText!: boolean;
}

export class TermsActions {
  @ApiProperty()
  canEdit!: boolean;

  @ApiProperty()
  canDelete!: boolean;

  /** Draft with an approval in place (or the gate not enforced). */
  @ApiProperty()
  canPublish!: boolean;

  @ApiProperty()
  canRetire!: boolean;
}

export class TermsDetail extends TermsSummary {
  @ApiProperty()
  body!: string;

  /** sha256 of the body; fixed at publication, recorded with each acceptance. */
  @ApiPropertyOptional({ type: String, nullable: true })
  bodySha256!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  basedOnVersionId!: string | null;

  @ApiProperty({ type: TermsPersonRef })
  createdBy!: TermsPersonRef;

  @ApiPropertyOptional({ type: TermsPersonRef, nullable: true })
  retiredBy!: TermsPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  retiredReason!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  supersededAt!: string | null;

  @ApiProperty({ type: [TermsApprovalRef] })
  approvals!: TermsApprovalRef[];

  @ApiProperty()
  publicationGateEnforced!: boolean;

  @ApiProperty({ type: TermsActions })
  actions!: TermsActions;
}
