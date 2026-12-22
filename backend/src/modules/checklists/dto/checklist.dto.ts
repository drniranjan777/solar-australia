import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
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
import { PageQueryDto } from '../../../common/http/pagination';
import { EQUIPMENT_CATEGORIES, JOB_TYPES } from '../../../database/schema/_common';
import {
  CAMERA_DEFAULTS,
  CORRECTION_POLICIES,
  EVIDENCE_TYPES,
  QUANTITY_RULES,
  TASK_APPLICABILITIES,
  TASK_CHECK_CODES,
  TASK_EVIDENCE_SECTIONS,
  TASK_HANDOFF_GROUPS,
  TASK_REQUIRED_BEFORE,
  TASK_ROLE_TYPES,
  TASK_STAGES,
} from '../../../database/schema/master';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toInt = ({ value }: { value: unknown }) => (typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value);

/** Version list tabs (UI-08): Drafts include In review; Published includes Scheduled; Archived includes Superseded. */
export const VERSION_STATUS_FILTERS = ['all', 'published', 'drafts', 'archived'] as const;
export type VersionStatusFilter = (typeof VERSION_STATUS_FILTERS)[number];

/** GET /platform/checklist-templates/versions?status=&templateId=&page=&pageSize= */
export class VersionListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: VERSION_STATUS_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(VERSION_STATUS_FILTERS)
  status?: VersionStatusFilter;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  templateId?: string;
}

/** POST /platform/checklist-templates/:templateId/versions (S11 "Start a new draft", UI-08 "New draft version"). */
export class CreateDraftVersionDto {
  /** Version to copy; default the current published version (else the latest version). */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fromVersionId?: string;

  @ApiPropertyOptional({ maxLength: 500, example: 'Battery evidence wording confirmed by the business owner.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  changeNote?: string;
}

/** POST …/versions/:versionId/submit (UI-08-A "Submit for approval"; S13 "Request approval"). */
export class SubmitVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Enter a change note.' })
  @MaxLength(500)
  changeNote!: string;

  /** Nominated approver: a holder of platform.templates.publish who is not the author. Omit to notify every approver. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  approverId?: string;
}

/** POST …/versions/:versionId/return { reason } (UI-08-A "Return to draft"). */
export class ReturnVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Enter a reason.' })
  @MaxLength(500)
  reason!: string;
}

/** POST …/versions/:versionId/publish (S13 "Publish version {n}", UI-08-A "Approve and publish"). */
export class PublishVersionDto {
  /** Calendar date (platform time zone) from which new assignments use this version; today or later. */
  @ApiProperty({ example: '2027-01-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a date.' })
  effectiveFrom!: string;

  /** Required unless the version already has one (submitted versions do). */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  changeNote?: string;
}

/** POST …/versions/:versionId/archive { reason } (UI-08-A "Archive version"). */
export class ArchiveVersionDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Enter a reason.' })
  @MaxLength(500)
  reason!: string;
}

/** POST …/versions/:versionId/preview (S13 sample; defaults from the version's preview sample). */
export class PreviewSampleDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 200 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  panels?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 10 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  inverters?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  batteryModules?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  installers?: number;
}

/** GET …/versions/:versionId/diff?against= */
export class DiffQueryDto {
  /** Version to compare with; default the version this draft was copied from, else the current published version. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  against?: string;
}

/** GET /platform/task-definitions?stage=&templateVersionId= (S11 "Task definitions"). */
export class TaskDefinitionQueryDto {
  @ApiPropertyOptional({ enum: TASK_STAGES })
  @IsOptional()
  @IsIn(TASK_STAGES)
  stage?: (typeof TASK_STAGES)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  templateVersionId?: string;
}

/** GET /platform/checklist-templates/approvers?versionId= */
export class ApproverQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  versionId?: string;
}

// ------------------------------------------------------------------ task definition (S12)

export class LocationPolicyDto {
  /** Capture needs a GPS fix compared with the site pin. */
  @ApiProperty()
  @IsBoolean()
  required!: boolean;

  /** Block the capture instead of holding it for review when outside the limits. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  strict?: boolean;

  /** Site radius in metres (10–1,000); default the platform setting field.siteRadiusM. */
  @ApiPropertyOptional({ minimum: 10, maximum: 1000 })
  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(10)
  @Max(1000)
  radiusMetres?: number;

  /** GPS accuracy limit in metres (1–200, not above the radius); default field.accuracyLimitM. */
  @ApiPropertyOptional({ minimum: 1, maximum: 200 })
  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(200)
  maxAccuracyMetres?: number;

  /** Oldest acceptable fix in seconds (1–600); default field.maxFixAgeSeconds. */
  @ApiPropertyOptional({ minimum: 1, maximum: 600 })
  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(600)
  maxFixAgeSeconds?: number;
}

export class CheckDependencyDto {
  @ApiProperty({ enum: TASK_CHECK_CODES })
  @IsIn(TASK_CHECK_CODES)
  code!: (typeof TASK_CHECK_CODES)[number];

  @ApiProperty()
  @IsBoolean()
  required!: boolean;
}

export class TaskDependencyDto {
  /** Definition of the same checklist version this task waits for. */
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  dependsOnId!: string;

  @ApiProperty()
  @IsBoolean()
  required!: boolean;
}

/** Fields shared by create and update; on create the required ones are enforced by CreateTaskDefinitionDto. */
class TaskDefinitionFieldsDto {
  @ApiPropertyOptional({ example: 'BAT-03', description: 'Unique across the library; cannot change after first publication.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z]{2,4}-\d{2}$/, { message: 'Use two to four capital letters, a hyphen and two digits, for example BAT-03.' })
  code?: string;

  @ApiPropertyOptional({ maxLength: 60, example: 'Battery serials' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a task name.' })
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional({ maxLength: 280 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter the on-screen instruction.' })
  @MaxLength(280)
  instructions?: string;

  /** Position in the checklist (≥ 1); other tasks move down to make room. Default: last. */
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  displayOrder?: number;

  @ApiPropertyOptional({ enum: TASK_STAGES })
  @IsOptional()
  @IsIn(TASK_STAGES)
  stage?: (typeof TASK_STAGES)[number];

  @ApiPropertyOptional({ maxLength: 60, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  stageLabel?: string | null;

  @ApiPropertyOptional({ enum: JOB_TYPES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one job type.' })
  @ArrayUnique()
  @IsIn(JOB_TYPES, { each: true })
  jobTypes?: Array<(typeof JOB_TYPES)[number]>;

  @ApiPropertyOptional({ enum: TASK_APPLICABILITIES })
  @IsOptional()
  @IsIn(TASK_APPLICABILITIES)
  applicability?: (typeof TASK_APPLICABILITIES)[number];

  /** Named job condition for conditional tasks, e.g. meter_box_separate. */
  @ApiPropertyOptional({ nullable: true, type: String, example: 'meter_box_separate' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,59}$/, { message: 'Use lower-case letters, digits and underscores, for example meter_box_separate.' })
  conditionKey?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  notRequiredReason?: string | null;

  @ApiPropertyOptional({ enum: EVIDENCE_TYPES })
  @IsOptional()
  @IsIn(EVIDENCE_TYPES)
  evidenceType?: (typeof EVIDENCE_TYPES)[number];

  @ApiPropertyOptional({ enum: CAMERA_DEFAULTS, nullable: true })
  @IsOptional()
  @IsIn(CAMERA_DEFAULTS)
  cameraDefault?: (typeof CAMERA_DEFAULTS)[number] | null;

  @ApiPropertyOptional({ enum: TASK_ROLE_TYPES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one allowed role.' })
  @ArrayUnique()
  @IsIn(TASK_ROLE_TYPES, { each: true })
  eligibleRoles?: Array<(typeof TASK_ROLE_TYPES)[number]>;

  /** "Requires an authorised person": assignment checks the person's recorded accreditation. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresAccreditation?: boolean;

  @ApiPropertyOptional({ enum: QUANTITY_RULES })
  @IsOptional()
  @IsIn(QUANTITY_RULES)
  quantityRule?: (typeof QUANTITY_RULES)[number];

  @ApiPropertyOptional({ enum: EQUIPMENT_CATEGORIES, nullable: true })
  @IsOptional()
  @IsIn(EQUIPMENT_CATEGORIES)
  quantityCategory?: (typeof EQUIPMENT_CATEGORIES)[number] | null;

  /** The count for "Fixed count"; the minimum for other rules. */
  @ApiPropertyOptional({ minimum: 0, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  minCount?: number;

  /** Slot label pattern, e.g. "Module {n}". */
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 40 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  slotLabel?: string | null;

  @ApiPropertyOptional({ enum: TASK_REQUIRED_BEFORE })
  @IsOptional()
  @IsIn(TASK_REQUIRED_BEFORE)
  requiredBefore?: (typeof TASK_REQUIRED_BEFORE)[number];

  @ApiPropertyOptional({ type: LocationPolicyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocationPolicyDto)
  locationPolicy?: LocationPolicyDto;

  @ApiPropertyOptional({ enum: CORRECTION_POLICIES })
  @IsOptional()
  @IsIn(CORRECTION_POLICIES)
  correctionPolicy?: (typeof CORRECTION_POLICIES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  timeSensitive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowSharedEnclosure?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  acceptsBarcode?: boolean;

  /** Automated checks (S12 "Check" dependencies); replaces the current list. */
  @ApiPropertyOptional({ type: [CheckDependencyDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => CheckDependencyDto)
  checks?: CheckDependencyDto[];

  /** Task prerequisites in the same version (S12 "Dependencies"); replaces the current list. */
  @ApiPropertyOptional({ type: [TaskDependencyDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TaskDependencyDto)
  dependencies?: TaskDependencyDto[];

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 40 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,39}$/, { message: 'Use lower-case letters, digits and underscores.' })
  checklistGroupCode?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  checklistGroupLabel?: string | null;

  /** C07 assignment group of the same version. */
  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  assignmentGroupCode?: string | null;

  @ApiPropertyOptional({ enum: TASK_HANDOFF_GROUPS })
  @IsOptional()
  @IsIn(TASK_HANDOFF_GROUPS)
  handoffGroup?: (typeof TASK_HANDOFF_GROUPS)[number];

  @ApiPropertyOptional({ enum: TASK_EVIDENCE_SECTIONS })
  @IsOptional()
  @IsIn(TASK_EVIDENCE_SECTIONS)
  evidenceSection?: (typeof TASK_EVIDENCE_SECTIONS)[number];

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  viewerTitle?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  galleryCaption?: string | null;

  /** Lucide icon key of the S13 line, e.g. "camera", "scan", "battery". */
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 40 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^[a-z0-9-]{2,40}$/, { message: 'Use a lower-case icon name, for example camera.' })
  previewIcon?: string | null;

  /** Merge label of the S13 line, e.g. "Declarations". */
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  previewGroup?: string | null;
}

/**
 * POST …/versions/:versionId/definitions (S12 create). The fields listed in REQUIRED_CREATE_FIELDS are
 * required; the service reports every missing one at once as field errors.
 */
export class CreateTaskDefinitionDto extends TaskDefinitionFieldsDto {}

/** PATCH …/versions/:versionId/definitions/:definitionId (S12 save; only sent fields change). */
export class UpdateTaskDefinitionDto extends TaskDefinitionFieldsDto {
  /** rowVersion from the detail response (409 STALE_VERSION when someone else saved first). */
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** Required create fields, checked in the service so the field errors name every missing field at once. */
export const REQUIRED_CREATE_FIELDS = [
  'code',
  'label',
  'instructions',
  'stage',
  'jobTypes',
  'evidenceType',
  'eligibleRoles',
  'quantityRule',
  'requiredBefore',
  'correctionPolicy',
] as const satisfies ReadonlyArray<keyof CreateTaskDefinitionDto>;
