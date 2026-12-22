import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ISSUE_REASON_CODES, REVIEW_QUEUE_ITEM_TYPES, type IssueReasonCode } from '../../../database/schema';
import { HOLD_REASON_CODES, type HoldReasonCode, type NotifyChannel } from '../review-rules';

const NOTIFY_CHANNELS = ['in_app', 'email', 'sms'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const ISSUE_CREATE_KINDS = ['correction', 'compliance_hold'] as const;
export type IssueCreateKind = (typeof ISSUE_CREATE_KINDS)[number];

/** C15 "Send request" / "Escalate to compliance" (send=false keeps an unsent draft correction). */
export class CreateIssueDto {
  @ApiPropertyOptional({ enum: ISSUE_CREATE_KINDS, default: 'correction' })
  @IsOptional()
  @IsIn(ISSUE_CREATE_KINDS)
  kind?: IssueCreateKind;

  @ApiProperty({ format: 'uuid', description: 'Checklist task (job_tasks.id) the issue targets.' })
  @IsUUID()
  taskId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Attempt being returned (defaults to the task’s latest submitted attempt).' })
  @IsOptional()
  @IsUUID()
  attemptId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Evidence item the issue was raised from (flagged on send).' })
  @IsOptional()
  @IsUUID()
  assetId?: string;

  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'Slots of the task that need action; empty = the whole task.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  slots?: string[];

  @ApiProperty({ enum: ISSUE_REASON_CODES })
  @IsIn(ISSUE_REASON_CODES)
  reasonCode!: IssueReasonCode;

  @ApiPropertyOptional({ minLength: 10, maxLength: 1000, description: 'Required for a correction that is sent.' })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(1000)
  instructions?: string;

  @ApiPropertyOptional({ minLength: 10, maxLength: 500, description: 'Required for a compliance hold and for reason "other".' })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  details?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'User who must act (an active member on the job). Required to send a correction.' })
  @IsOptional()
  @IsUUID()
  assigneeUserId?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'Must be in the future. Required to send a correction.' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueAt?: string;

  @ApiPropertyOptional({ enum: NOTIFY_CHANNELS, isArray: true, default: ['in_app', 'email'] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(NOTIFY_CHANNELS, { each: true })
  notifyChannels?: NotifyChannel[];

  @ApiPropertyOptional({ default: true, description: 'false saves an unsent draft (corrections only).' })
  @IsOptional()
  @IsBoolean()
  send?: boolean;
}

/** C15 autosave of a draft correction, or "Send request" on an existing draft (send=true). */
export class UpdateIssueDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  attemptId?: string | null;

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  slots?: string[];

  @ApiPropertyOptional({ enum: ISSUE_REASON_CODES })
  @IsOptional()
  @IsIn(ISSUE_REASON_CODES)
  reasonCode?: IssueReasonCode;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(1000)
  instructions?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  details?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assigneeUserId?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueAt?: string;

  @ApiPropertyOptional({ enum: NOTIFY_CHANNELS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(NOTIFY_CHANNELS, { each: true })
  notifyChannels?: NotifyChannel[];

  @ApiPropertyOptional({ description: 'true sends the draft.' })
  @IsOptional()
  @IsBoolean()
  send?: boolean;

  @ApiProperty({ description: 'rowVersion of the draft.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export const ISSUE_DECISION_ACTIONS = ['accept_resubmission', 'return', 'report_mismatch', 'cancel', 'accept_records', 'mark_eligibility_unresolved', 'resolve_site_review', 'resolve_field_request'] as const;
export type IssueDecisionAction = (typeof ISSUE_DECISION_ACTIONS)[number];

/**
 * C40/C44/C45 decisions on an issue; compliance holds take accept_records or mark_eligibility_unresolved;
 * a field site review (REQ-, M09/M30) takes resolve_site_review once the office confirmed or moved the pin;
 * a declaration correction or design mismatch reported from the app (REQ-, M18/M25/M44/M53) takes resolve_field_request.
 */
export class IssueDecisionDto {
  @ApiProperty({ enum: ISSUE_DECISION_ACTIONS })
  @IsIn(ISSUE_DECISION_ACTIONS)
  action!: IssueDecisionAction;

  @ApiPropertyOptional({ enum: ISSUE_REASON_CODES, description: 'return / report_mismatch: reason of the new round.' })
  @IsOptional()
  @IsIn(ISSUE_REASON_CODES)
  reasonCode?: IssueReasonCode;

  @ApiPropertyOptional({ maxLength: 1000, description: 'return / report_mismatch: required (10–1000 characters).' })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(1000)
  instructions?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assigneeUserId?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueAt?: string;

  @ApiPropertyOptional({ enum: NOTIFY_CHANNELS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(NOTIFY_CHANNELS, { each: true })
  notifyChannels?: NotifyChannel[];

  @ApiPropertyOptional({ maxLength: 1000, description: 'cancel, accept_records, mark_eligibility_unresolved, resolve_site_review, resolve_field_request: required (10–1000 characters).' })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(1000)
  reason?: string;

  @ApiProperty({ description: 'rowVersion of the issue.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

/** C19/C45 approval of the current job revision. */
export class ApproveJobDto {
  @ApiProperty({ enum: ['approve'] })
  @IsIn(['approve'])
  decision!: 'approve';

  @ApiPropertyOptional({ format: 'uuid', description: 'Resubmitted correction closed in the same transaction (C45).' })
  @IsOptional()
  @IsUUID()
  resolveIssueId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Serial verified against its label (C45).' })
  @IsOptional()
  @IsUUID()
  serialId?: string;

  @ApiPropertyOptional({ enum: ['label_matches_register'] })
  @IsOptional()
  @IsIn(['label_matches_register'])
  confirmation?: 'label_matches_register';

  @ApiProperty({ description: 'rowVersion of the job.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class IssueFormQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  taskId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Return-again mode: the issue being returned.' })
  @IsOptional()
  @IsUUID()
  returnIssueId?: string;
}

export class ReviewQueueQueryDto {
  @ApiPropertyOptional({ maxLength: 100, description: 'Job number, customer, suburb or reviewer.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Reviewer membership.' })
  @IsOptional()
  @IsUUID()
  reviewerId?: string;

  @ApiPropertyOptional({ enum: REVIEW_QUEUE_ITEM_TYPES })
  @IsOptional()
  @IsIn(REVIEW_QUEUE_ITEM_TYPES)
  state?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(DATE)
  installedFrom?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(DATE)
  installedTo?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export const ISSUE_TABS = ['open', 'resubmitted', 'compliance_hold', 'overdue', 'closed'] as const;
export type IssueTab = (typeof ISSUE_TABS)[number];

export class IssuesQueryDto {
  @ApiPropertyOptional({ enum: ISSUE_TABS, default: 'open' })
  @IsOptional()
  @IsIn(ISSUE_TABS)
  tab?: IssueTab;

  @ApiPropertyOptional({ maxLength: 100, description: 'Issue reference, job number, task or assignee.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ISSUE_REASON_CODES })
  @IsOptional()
  @IsIn(ISSUE_REASON_CODES)
  reasonCode?: IssueReasonCode;

  @ApiPropertyOptional({ format: 'uuid', description: 'Assignee membership.' })
  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(DATE)
  dueFrom?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(DATE)
  dueTo?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

// ================================================================== field

export class LocalSearchDto {
  @ApiProperty()
  @IsBoolean()
  originalFound!: boolean;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  queueCount!: number;
}

/** M30 stage evidence: compliance hold raised in the field. */
export class ComplianceHoldDto {
  @ApiProperty({ format: 'uuid', description: 'Also sent as Idempotency-Key.' })
  @IsUUID()
  clientRequestId!: string;

  @ApiProperty({ enum: HOLD_REASON_CODES })
  @IsIn(HOLD_REASON_CODES)
  reasonCode!: HoldReasonCode;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @Transform(trim)
  @MinLength(10, { message: 'Describe what happened (10–500 characters).' })
  @MaxLength(500)
  details!: string;

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  slotIds?: string[];

  @ApiPropertyOptional({ description: 'Device clock (ISO 8601 with offset); advisory only.' })
  @IsOptional()
  @IsDateString({ strict: true })
  deviceTime?: string;

  @ApiPropertyOptional({ type: LocalSearchDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalSearchDto)
  localSearch?: LocalSearchDto;
}

/** M15 "No original available" → M30 correction escalation. */
export class EscalationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  clientRequestId!: string;

  @ApiProperty({ enum: HOLD_REASON_CODES })
  @IsIn(HOLD_REASON_CODES)
  reasonCode!: HoldReasonCode;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @Transform(trim)
  @MinLength(10, { message: 'Describe what happened (10–500 characters).' })
  @MaxLength(500)
  details!: string;
}

export class ResubmissionItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  slotId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assetId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  serialId?: string;
}

/** M16 "Resubmit to {reviewer}". */
export class ResubmissionDto {
  @ApiProperty({ description: 'Client id of the resubmission (the attempt’s clientAttemptId when one was opened for new captures).', maxLength: 100 })
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  clientResubmissionId!: string;

  @ApiProperty({ type: [ResubmissionItemDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ResubmissionItemDto)
  items!: ResubmissionItemDto[];

  @ApiPropertyOptional({ maxLength: 500, description: 'Note for the reviewer (10–500 characters when given).' })
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(500)
  note?: string;
}

export class FieldIssuesQueryDto {
  @ApiPropertyOptional({ enum: ['open', 'closed', 'all'], default: 'open' })
  @IsOptional()
  @IsIn(['open', 'closed', 'all'])
  status?: 'open' | 'closed' | 'all';
}
