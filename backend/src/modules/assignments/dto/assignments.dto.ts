import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { OFFERED_JOB_ROLES } from '../assignment-rules';

export class TeamCandidatesQueryDto {
  @ApiPropertyOptional({ description: 'Name or email.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: OFFERED_JOB_ROLES })
  @IsOptional()
  @IsIn(OFFERED_JOB_ROLES)
  jobRole?: (typeof OFFERED_JOB_ROLES)[number];
}

export class PlanTeamMemberDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  memberId!: string;

  @ApiProperty({ enum: OFFERED_JOB_ROLES })
  @IsIn(OFFERED_JOB_ROLES)
  jobRole!: (typeof OFFERED_JOB_ROLES)[number];

  @ApiProperty({ description: 'Lead installer (one per job; installers only).' })
  @IsBoolean()
  isPrimary!: boolean;
}

export class PlanGroupDto {
  @ApiProperty({ example: 'stage_photos' })
  @IsString()
  @MaxLength(60)
  code!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assigneeMemberId!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueAt!: string | null;
}

export class PutAssignmentPlanDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ type: [PlanTeamMemberDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PlanTeamMemberDto)
  team!: PlanTeamMemberDto[];

  @ApiProperty({ type: [PlanGroupDto] })
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => PlanGroupDto)
  groups!: PlanGroupDto[];

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  scheduledStartAt!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  scheduledEndAt!: string | null;
}

export class CreateAssignmentDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ type: [String], format: 'uuid', description: 'Possible duplicates the user checked (C08 "I’ve checked this isn’t a duplicate").' })
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  acknowledgedDuplicateJobIds!: string[];
}

export class ReassignmentChangeDto {
  @ApiPropertyOptional({ description: 'Move a whole assignment group.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  groupCode?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Move one task.' })
  @IsOptional()
  @IsUUID()
  taskId?: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fromMemberId!: string | null;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toMemberId!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  dueAt?: string;
}

export class ReassignmentMemberDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  memberId!: string;

  @ApiProperty({ enum: OFFERED_JOB_ROLES })
  @IsIn(OFFERED_JOB_ROLES)
  jobRole!: (typeof OFFERED_JOB_ROLES)[number];
}

export class CreateReassignmentDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({ type: [ReassignmentChangeDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ReassignmentChangeDto)
  changes!: ReassignmentChangeDto[];

  @ApiPropertyOptional({ type: [ReassignmentMemberDto], description: 'People added to the crew with this change (credential check applies).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ReassignmentMemberDto)
  addMembers?: ReassignmentMemberDto[];

  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'People taken off the job (they must have no open tasks left).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  removeMemberIds?: string[];

  @ApiPropertyOptional({ format: 'uuid', description: 'New lead installer.' })
  @IsOptional()
  @IsUUID()
  leadMemberId?: string;

  @ApiProperty({ minLength: 1, maxLength: 500 })
  @IsString()
  @Matches(/\S/, { message: 'Enter a reason.' })
  @MaxLength(500)
  reason!: string;
}

export class RequirementsQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Task to focus.' })
  @IsOptional()
  @IsUUID()
  focus?: string;
}

export class FieldPreviewQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Member (membership id) or user id of an assigned field user.' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

