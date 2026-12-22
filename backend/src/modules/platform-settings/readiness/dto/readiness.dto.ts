import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../../common/http/pagination';
import { READINESS_APPROVER_ROLES, READINESS_DECISIONS, READINESS_GATES, READINESS_ITEM_KINDS, READINESS_ITEM_STATUSES } from '../../../../database/schema';

/** Linked record types the register can point at (release_readiness_items.subject_type). */
export const READINESS_SUBJECT_TYPES = [
  'template_version',
  'stc_rule_version',
  'stc_rule_test_run',
  'terms_document',
  'declaration_template',
  'plan_version',
  'product_data_licence',
  'pilot_measure_baseline',
  'platform_setting',
  'payment',
  'report_export',
  'document',
] as const;
export type ReadinessSubjectType = (typeof READINESS_SUBJECT_TYPES)[number];

/** GET /platform/readiness/items?status=&gate=&kind=&q=&page=&pageSize= */
export class ReadinessListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: READINESS_ITEM_STATUSES })
  @IsOptional()
  @IsIn(READINESS_ITEM_STATUSES)
  status?: string;

  @ApiPropertyOptional({ enum: READINESS_GATES })
  @IsOptional()
  @IsIn(READINESS_GATES)
  gate?: string;

  @ApiPropertyOptional({ enum: READINESS_ITEM_KINDS })
  @IsOptional()
  @IsIn(READINESS_ITEM_KINDS)
  kind?: string;

  /** Items linked to one record (e.g. ?subjectType=terms_document&subjectId=…). */
  @ApiPropertyOptional({ enum: READINESS_SUBJECT_TYPES })
  @IsOptional()
  @IsIn(READINESS_SUBJECT_TYPES)
  subjectType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;
}

/** Editable content of an item (draft or returned). */
export class ReadinessContentDto {
  @IsIn(READINESS_ITEM_KINDS)
  kind!: string;

  /** 3–160 characters, e.g. "PVB checklist v5 battery evidence". */
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  /** Production feature the approval unlocks; null for evidence-only items. */
  @IsOptional()
  @IsIn(READINESS_GATES)
  gate?: string | null;

  @IsOptional()
  @IsIn(READINESS_SUBJECT_TYPES)
  subjectType?: string | null;

  @IsOptional()
  @IsUUID()
  subjectId?: string | null;

  /** Natural key of a linked record without an id, e.g. the setting key "billing.taxPolicy". */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subjectKey?: string | null;

  /** Version shown with the item, e.g. "PVB v5" (≤ 120). */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  subjectLabel?: string | null;

  /** Named document and design version the approval refers to (BRD p18-02), e.g. "Task_matrix.csv v1.2". */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  documentReference?: string | null;

  @IsIn(READINESS_APPROVER_ROLES)
  requiredApproverRole!: string;
}

export class CreateReadinessItemDto extends ReadinessContentDto {
  /** Submit for approval straight away. */
  @IsOptional()
  @IsBoolean()
  submit?: boolean;
}

export class UpdateReadinessItemDto extends ReadinessContentDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class ReadinessVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class WithdrawReadinessItemDto extends ReadinessVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RevokeReadinessItemDto extends ReadinessVersionDto {
  /** Why the approval no longer stands, e.g. the approved version was replaced (≤ 500). */
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

/** BRD p18-46: decision, the approver's name and role, the evidence and comments. */
export class ReadinessDecisionDto extends ReadinessVersionDto {
  @IsIn(READINESS_DECISIONS)
  decision!: string;

  /** Person whose agreement is recorded (2–120), e.g. the business owner. */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  approverName!: string;

  @IsIn(READINESS_APPROVER_ROLES)
  approverRole!: string;

  /** Signed minutes, email or document version (3–500); required unless "review again". */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  evidenceReference?: string;

  /** Required for "approved with changes" and "review again" (≤ 2,000). */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
