import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { INVITATION_STATUSES } from '../../../database/schema';

/** One row of UI-03 (platform team or company administrators tab). */
export class UserAccessItem {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  fullName!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'ava@example.test' })
  email!: string | null;

  /** platform tab: platform role; company tab: the company roles held ("Company Admin"). */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  roleId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'platform_owner' })
  roleCode!: string | null;

  @ApiProperty({ example: 'Platform owner' })
  roleName!: string;

  /** platform tab: title ("Administrator"). */
  @ApiPropertyOptional({ type: String, nullable: true })
  title!: string | null;

  /** company tab */
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  membershipId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  companyId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'AU-042' })
  companyCode!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Bayline Solar' })
  companyName!: string | null;

  @ApiProperty({ description: 'Company tab: the company’s primary administrator.' })
  isPrimaryAdmin!: boolean;

  /** Who suspended a company administrator (company or platform); null otherwise. */
  @ApiPropertyOptional({ type: String, nullable: true, enum: ['company', 'platform'] })
  suspensionSource!: string | null;

  @ApiProperty()
  mfaEnrolled!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastSignInAt!: string | null;

  @ApiProperty({ enum: ['active', 'invited', 'suspended', 'disabled', 'locked'] })
  status!: string;

  /** The signed-in user's own row: role and status cannot be changed. */
  @ApiProperty()
  isSelf!: boolean;
}

export class UserAccessCounts {
  @ApiProperty({ example: 3 })
  platform!: number;

  @ApiProperty({ example: 3 })
  platformActive!: number;

  @ApiProperty({ example: 6 })
  companyAdmins!: number;
}

export class UserAccessPage extends PagedResponse<UserAccessItem> {
  @ApiProperty({ type: [UserAccessItem] })
  items!: UserAccessItem[];

  @ApiProperty({ type: UserAccessCounts })
  counts!: UserAccessCounts;
}

export class InvitationStateResponse {
  @ApiProperty({ enum: INVITATION_STATUSES })
  status!: string;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ example: 4 })
  resendsLeftToday!: number;
}

export class PersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ava Cooper' })
  name!: string;
}

export class MfaState {
  @ApiProperty()
  enrolled!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, enum: ['totp', 'sms', 'passkey'] })
  method!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  enrolledAt!: string | null;
}

export class PlatformAccess {
  @ApiProperty({ format: 'uuid' })
  membershipId!: string;

  @ApiProperty({ enum: ['active', 'invited', 'suspended'] })
  status!: string;

  @ApiProperty({ format: 'uuid' })
  roleId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  roleCode!: string | null;

  @ApiProperty()
  roleName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  title!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  invitedAt!: string | null;

  @ApiPropertyOptional({ type: PersonRef, nullable: true })
  invitedBy!: PersonRef | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  activatedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  suspendedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  suspendedReason!: string | null;

  @ApiPropertyOptional({ type: InvitationStateResponse, nullable: true })
  invitation!: InvitationStateResponse | null;

  /** Send back with PATCH (optimistic concurrency). */
  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class CompanyAdminAccess {
  @ApiProperty({ format: 'uuid' })
  membershipId!: string;

  @ApiProperty({ format: 'uuid' })
  companyId!: string;

  @ApiProperty({ example: 'AU-042' })
  companyCode!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  companyName!: string;

  @ApiProperty({ example: 'active' })
  companyStatus!: string;

  @ApiProperty()
  isPrimaryAdmin!: boolean;

  @ApiProperty({ enum: ['active', 'invited', 'suspended'] })
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true, enum: ['company', 'platform'] })
  suspensionSource!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  suspendedReason!: string | null;

  @ApiProperty({ example: 'Company Admin' })
  roleNames!: string;

  @ApiPropertyOptional({ type: InvitationStateResponse, nullable: true })
  invitation!: InvitationStateResponse | null;
}

/** GET /platform/users/:userId (UI-03 "Manage access" / "Company administrator"). */
export class UserAccessDetail {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  fullName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ enum: ['invited', 'active', 'disabled', 'locked'] })
  userStatus!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastSignInAt!: string | null;

  @ApiProperty({ type: MfaState })
  mfa!: MfaState;

  /** Open sessions on every surface. */
  @ApiProperty({ example: 1 })
  activeSessions!: number;

  @ApiProperty()
  isSelf!: boolean;

  @ApiPropertyOptional({ type: PlatformAccess, nullable: true })
  platform!: PlatformAccess | null;

  @ApiProperty({ type: [CompanyAdminAccess] })
  companyAdminships!: CompanyAdminAccess[];
}

/** 201 of POST /platform/users/invitations and 202 of resend. */
export class InvitationSentResponse {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: ['invited'] })
  status!: 'invited';

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ enum: ['email', 'sms', 'email_sms'] })
  channel!: string;

  /** Masked destination ("a•••@example.test"). */
  @ApiPropertyOptional({ type: String, nullable: true })
  sentToEmail!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  sentToMobile!: string | null;
}

export class MfaResetResponse {
  @ApiProperty({ example: 1 })
  factorsRetired!: number;

  @ApiProperty({ example: 2 })
  sessionsRevoked!: number;
}

export class SessionsRevokedResponse {
  @ApiProperty({ example: 2 })
  revoked!: number;
}

/** GET /platform/roles */
export class PlatformRoleResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'platform_finance' })
  code!: string | null;

  @ApiProperty({ example: 'Finance' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: [String], example: ['platform.ledger.read'] })
  permissions!: string[];

  /** Platform members (not removed) holding the role. */
  @ApiProperty({ example: 1 })
  memberCount!: number;
}

/** GET /platform/users/approvers */
export class ApproverResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Rory Bell' })
  fullName!: string;

  @ApiProperty({ example: 'Finance' })
  roleName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  title!: string | null;
}
