import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { AUDIT_MODULES, AUDIT_RESULTS, LOCATION_DATA_KINDS, LOCATION_SUBJECT_TYPES } from '../../../database/schema';
import { COMPANY_EVENT_TYPE_KEYS } from '../audit-classification';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'Use a date in the format YYYY-MM-DD.';

/** Who performed an action, as shown in S18-A "Actor type". */
export const ACTOR_KINDS = ['platform_user', 'company_user', 'support', 'system', 'provider', 'signer'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

/** Filters shared by the platform (S18) and company (C30) activity lists. */
abstract class ActivityFilterDto extends PageQueryDto {
  /** First day of the period (inclusive), in the reader's time zone. */
  @ApiPropertyOptional({ format: 'date', example: '2026-12-17' })
  @IsOptional()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  from?: string;

  /** Last day of the period (inclusive), in the reader's time zone. */
  @ApiPropertyOptional({ format: 'date', example: '2026-12-17' })
  @IsOptional()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  to?: string;

  /** Exact reference, e.g. TX-3519 (used after a submit: /activity?ref=CS-1834). */
  @ApiPropertyOptional({ maxLength: 80, example: 'CS-1799' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  ref?: string;

  /** Events of one request ("View related events"). */
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  correlationId?: string;

  @ApiPropertyOptional({ enum: AUDIT_RESULTS })
  @IsOptional()
  @IsIn(AUDIT_RESULTS)
  result?: string;

  /** Entity filter for deep links, e.g. entityType=credit_adjustment&entityId=… */
  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  entityId?: string;
}

/** GET /platform/audit-events (S18). */
export class AuditEventQueryDto extends ActivityFilterDto {
  @ApiPropertyOptional({ enum: AUDIT_MODULES })
  @IsOptional()
  @IsIn(AUDIT_MODULES)
  module?: string;

  @ApiPropertyOptional({ enum: ACTOR_KINDS })
  @IsOptional()
  @IsIn(ACTOR_KINDS)
  actorType?: ActorKind;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorUserId?: string;
}

/** GET /activity (C30): company-wide or one job's history. */
export class ActivityQueryDto extends ActivityFilterDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  /** C30 "Event type" group. */
  @ApiPropertyOptional({ enum: COMPANY_EVENT_TYPE_KEYS })
  @IsOptional()
  @IsIn(COMPANY_EVENT_TYPE_KEYS)
  eventType?: string;

  /** C30 "Team" filter: one person. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorId?: string;

  /** C30 deep links (record ids matched against the event's entity). */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assetId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  issueId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  attemptId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  taskId?: string;
}

/** GET /platform/location-access and GET /activity/location-access (BRD p14). */
export class LocationAccessQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  from?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: DATE_MESSAGE })
  to?: string;

  /** Platform only: one company. Ignored on the company endpoint (the session decides). */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  jobId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorUserId?: string;

  @ApiPropertyOptional({ enum: LOCATION_DATA_KINDS })
  @IsOptional()
  @IsIn(LOCATION_DATA_KINDS)
  dataKind?: string;

  @ApiPropertyOptional({ enum: LOCATION_SUBJECT_TYPES })
  @IsOptional()
  @IsIn(LOCATION_SUBJECT_TYPES)
  subjectType?: string;

  @ApiPropertyOptional({ enum: ['user', 'support', 'signer', 'system'] })
  @IsOptional()
  @IsIn(['user', 'support', 'signer', 'system'])
  actorType?: string;
}
