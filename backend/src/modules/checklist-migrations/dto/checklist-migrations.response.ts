import { ApiProperty } from '@nestjs/swagger';
import { JOB_TEMPLATE_MIGRATION_STATUSES } from '../../../database/schema';

export const CHECKLIST_DIFFERENCE_CHANGES = ['added', 'removed', 'changed'] as const;

export class ChecklistVersionRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 4 })
  versionNo!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  publishedAt!: string | null;
}

export class ChecklistDifference {
  @ApiProperty({ example: 'BAT-03' })
  taskCode!: string;
  @ApiProperty({ enum: CHECKLIST_DIFFERENCE_CHANGES })
  change!: string;
  @ApiProperty({ type: [String], example: ['requiredQuantity'] })
  fields!: string[];
  @ApiProperty({ example: 'Battery serials: 6 required instead of 4.' })
  summary!: string;
}

export class ChecklistMigrationItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: ChecklistVersionRef })
  from!: ChecklistVersionRef;
  @ApiProperty({ type: ChecklistVersionRef })
  to!: ChecklistVersionRef;
  @ApiProperty({ enum: JOB_TEMPLATE_MIGRATION_STATUSES })
  status!: string;
  @ApiProperty()
  reason!: string;
  @ApiProperty({ type: [ChecklistDifference] })
  differences!: ChecklistDifference[];
  @ApiProperty({ type: String, nullable: true, example: 'Liam Chen' })
  requestedBy!: string | null;
  @ApiProperty({ format: 'date-time' })
  requestedAt!: string;
  @ApiProperty({ type: String, nullable: true })
  reviewedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  reviewedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  reviewNote!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  appliedAt!: string | null;
  @ApiProperty({ description: 'The job changed after the proposal: withdraw it and propose again.' })
  stale!: boolean;
  @ApiProperty({ description: 'This user may approve or reject it (never their own proposal).' })
  canReview!: boolean;
  @ApiProperty()
  canWithdraw!: boolean;
  @ApiProperty()
  rowVersion!: number;
}

export class ChecklistMigrationState {
  @ApiProperty({ type: ChecklistVersionRef, nullable: true, description: 'Version pinned to the job; null for a draft.' })
  current!: ChecklistVersionRef | null;
  @ApiProperty({ type: [ChecklistVersionRef], description: 'Later published versions of the same checklist.' })
  available!: ChecklistVersionRef[];
  @ApiProperty({ example: 2 })
  materialVersion!: number;
  @ApiProperty()
  canPropose!: boolean;
  @ApiProperty({ type: String, nullable: true, description: 'Why a change cannot be proposed.' })
  blockedReason!: string | null;
  @ApiProperty({ type: [ChecklistMigrationItem], description: 'Newest first.' })
  items!: ChecklistMigrationItem[];
}

export class ChecklistMigrationPreview {
  @ApiProperty({ type: ChecklistVersionRef })
  from!: ChecklistVersionRef;
  @ApiProperty({ type: ChecklistVersionRef })
  to!: ChecklistVersionRef;
  @ApiProperty({ type: [ChecklistDifference] })
  differences!: ChecklistDifference[];
  @ApiProperty({ example: 12, description: 'Tasks that keep their accepted evidence.' })
  tasksKept!: number;
  @ApiProperty({ example: 1, description: 'Tasks that reopen because their requirement rose.' })
  tasksReopened!: number;
}
