import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export const USER_ACCESS_TABS = ['platform', 'company-admins'] as const;
export type UserAccessTab = (typeof USER_ACCESS_TABS)[number];
export const USER_ACCESS_STATUSES = ['active', 'invited', 'suspended', 'disabled'] as const;
export const MFA_FILTERS = ['enrolled', 'not_enrolled'] as const;

/** GET /platform/users?tab=platform|company-admins&q=&roleId=&companyId=&status=&mfa=&page=&pageSize=&sort= (UI-03). */
export class UserAccessQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: USER_ACCESS_TABS, default: 'platform' })
  @IsOptional()
  @IsIn(USER_ACCESS_TABS)
  tab?: UserAccessTab = 'platform';

  /** Platform tab: one platform role. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roleId?: string;

  /** Company administrators tab: one company. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ enum: USER_ACCESS_STATUSES })
  @IsOptional()
  @IsIn(USER_ACCESS_STATUSES)
  status?: string;

  @ApiPropertyOptional({ enum: MFA_FILTERS })
  @IsOptional()
  @IsIn(MFA_FILTERS)
  mfa?: string;
}

/** POST /platform/users/invitations (UI-03 "Invite administrator"). */
export class InvitePlatformUserDto {
  @ApiProperty({ minLength: 1, maxLength: 60, example: 'Jordan' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a first name.' })
  @MaxLength(60)
  firstName!: string;

  @ApiProperty({ minLength: 1, maxLength: 60, example: 'Hale' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a last name.' })
  @MaxLength(60)
  lastName!: string;

  @ApiProperty({ maxLength: 254, example: 'jordan@example.test' })
  @Transform(lower)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'Choose a platform role.' })
  platformRoleId!: string;

  /** Title shown under the name (S21, UI-03), e.g. "Finance approver". */
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  title?: string;

  /** Optional personal message in the invitation email. */
  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  message?: string;
}

/** A required reason (BRD p5: sensitive actions record why). */
export class ReasonDto {
  @ApiProperty({ minLength: 3, maxLength: 500, example: 'Lost authenticator, identity confirmed by phone.' })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Enter a reason of at least 3 characters.' })
  @MaxLength(500)
  reason!: string;
}

/** PATCH /platform/users/:userId (UI-03 "Save role"). */
export class ChangePlatformRoleDto extends ReasonDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'Choose a platform role.' })
  platformRoleId!: string;

  @ApiPropertyOptional({ maxLength: 80, nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  title?: string;

  /** rowVersion of the platform membership from the detail response (409 STALE_VERSION when changed). */
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/**
 * Suspend / reactivate (UI-03). Without membershipId the platform access changes; with the id of a
 * company administrator membership, that company access changes (security use only).
 */
export class AccessChangeDto extends ReasonDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  membershipId?: string;
}

/** POST /platform/users/:userId/invitations/resend: platform invitation, or a company administrator's. */
export class ResendInvitationDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  membershipId?: string;
}

/** Approver permissions and the request permission a caller must hold to list them. */
export const APPROVER_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  'platform.ledger.approve': ['platform.ledger.adjust'],
  'platform.rules.publish': ['platform.rules.manage'],
  'platform.templates.publish': ['platform.templates.manage'],
  'platform.declarations.publish': ['platform.declarations.manage'],
  'platform.payments.refund': ['platform.payments.refund'],
  'platform.readiness.approve': ['platform.readiness.manage'],
};
export const APPROVER_PERMISSION_CODES = Object.keys(APPROVER_PERMISSIONS);
export const APPROVER_REQUEST_CODES = [...new Set(Object.values(APPROVER_PERMISSIONS).flat())];

/** GET /platform/users/approvers?permission= */
export class ApproversQueryDto {
  @ApiProperty({ enum: APPROVER_PERMISSION_CODES })
  @IsIn(APPROVER_PERMISSION_CODES, { message: 'Choose a supported approval permission.' })
  @Matches(/^platform\./)
  permission!: string;
}
