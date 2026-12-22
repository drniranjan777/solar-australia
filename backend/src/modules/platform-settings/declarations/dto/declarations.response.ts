import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DECLARATION_TEMPLATE_STATUSES, SIGNER_ROLES } from '../../../../database/schema';

export class DeclarationPersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

export class DeclarationSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'installer-declaration' })
  code!: string;

  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty({ example: 'Installer' })
  roleLabel!: string;

  @ApiProperty({ example: 2 })
  versionNo!: number;

  @ApiProperty({ example: 'Installer declaration' })
  title!: string;

  @ApiProperty({ enum: DECLARATION_TEMPLATE_STATUSES })
  status!: string;

  @ApiProperty({ example: 1 })
  consentVersion!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  changeNote!: string | null;

  /** The published text still carries the sample-wording notice (DEVELOPMENT_PROGRESS D5). */
  @ApiProperty()
  isSampleWording!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  publishedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

export class DeclarationRoleGroup {
  @ApiProperty({ enum: SIGNER_ROLES })
  role!: string;

  @ApiProperty({ example: 'Installer' })
  roleLabel!: string;

  @ApiPropertyOptional({ type: DeclarationSummary, nullable: true })
  published!: DeclarationSummary | null;

  /** Draft or version in review. */
  @ApiPropertyOptional({ type: DeclarationSummary, nullable: true })
  open!: DeclarationSummary | null;

  @ApiProperty({ type: [DeclarationSummary] })
  history!: DeclarationSummary[];
}

export class DeclarationList {
  @ApiProperty({ type: [DeclarationRoleGroup] })
  roles!: DeclarationRoleGroup[];
}

export class DeclarationReview {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  submissionNo!: number;

  @ApiProperty({ enum: ['approved', 'returned'] })
  decision!: string;

  @ApiProperty({ type: DeclarationPersonRef })
  reviewer!: DeclarationPersonRef;

  @ApiPropertyOptional({ type: String, nullable: true })
  comment!: string | null;

  @ApiProperty({ format: 'date-time' })
  decidedAt!: string;
}

export class DeclarationActions {
  @ApiProperty()
  canEdit!: boolean;

  @ApiProperty()
  canDelete!: boolean;

  @ApiProperty()
  canSubmit!: boolean;

  /** Holds platform.declarations.publish and is not the author. */
  @ApiProperty()
  canApprove!: boolean;

  @ApiProperty()
  canReturn!: boolean;

  @ApiProperty()
  canRetire!: boolean;
}

export class DeclarationDetail extends DeclarationSummary {
  @ApiProperty()
  body!: string;

  @ApiProperty()
  consentText!: string;

  @ApiProperty({ type: [String], example: ['SIG-01'] })
  prerequisiteTaskCodes!: string[];

  @ApiPropertyOptional({ type: String, nullable: true })
  bodyHash!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  consentTextHash!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  basedOnVersionId!: string | null;

  @ApiPropertyOptional({ type: DeclarationPersonRef, nullable: true })
  createdBy!: DeclarationPersonRef | null;

  @ApiProperty()
  submissionNo!: number;

  @ApiPropertyOptional({ type: DeclarationPersonRef, nullable: true })
  submittedBy!: DeclarationPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  submittedAt!: string | null;

  @ApiPropertyOptional({ type: DeclarationPersonRef, nullable: true })
  approvedBy!: DeclarationPersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  approvedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  supersededAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  retiredAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  retiredReason!: string | null;

  @ApiProperty({ type: [DeclarationReview] })
  reviews!: DeclarationReview[];

  @ApiProperty({ type: DeclarationActions })
  actions!: DeclarationActions;
}
