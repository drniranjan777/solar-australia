import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { AU_STATES } from '../../../common/validation/au';
import { AUTH_TOKEN_CHANNELS, CREDENTIAL_SCOPES, CREDENTIAL_STATUSES, CREDENTIAL_TYPES, INVITATION_STATUSES, MEMBERSHIP_STATUSES } from '../../../database/schema';
import { CREDENTIAL_FILTERS, LOGIN_ACCESS } from './team.dto';

/** C24 status pill, by precedence (suspended, invited, credential expired, expiring, active). */
export const MEMBER_DISPLAY_STATUSES = ['suspended', 'invited', 'invitation_failed', 'invitation_expired', 'credential_expired', 'credential_expiring', 'active'] as const;
/** Credential status shown to people: stored status plus derived expiring / expired. */
export const CREDENTIAL_DISPLAY_STATUSES = ['verified', 'expiring', 'expired', 'pending', 'rejected', 'revoked'] as const;

export class PersonRefResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class MemberRoleRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Installer' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: 'installer' })
  code!: string | null;

  @ApiProperty({ enum: ['system', 'custom'] })
  kind!: string;
}

export class MemberInvitationResponse {
  @ApiProperty({ format: 'uuid', description: 'Invitation id for resend and revoke.' })
  id!: string;

  @ApiProperty({ enum: INVITATION_STATUSES })
  status!: string;

  @ApiProperty({ type: String, nullable: true, enum: AUTH_TOKEN_CHANNELS })
  channel!: string | null;

  @ApiProperty({ format: 'date-time' })
  sentAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ description: 'Resends still allowed in the last 24 hours.' })
  resendsLeftToday!: number;
}

/** One C24 row. */
export class TeamMemberItem {
  @ApiProperty({ format: 'uuid', description: 'Membership id (route /team/:memberId).' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty({ example: 'Leo Chen' })
  fullName!: string;

  @ApiProperty({ example: 'LC' })
  initials!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'E.164.' })
  mobile!: string | null;

  @ApiProperty({ type: String, nullable: true })
  jobTitle!: string | null;

  @ApiProperty({ type: [MemberRoleRef] })
  roles!: MemberRoleRef[];

  @ApiProperty({ enum: LOGIN_ACCESS })
  loginAccess!: string;

  @ApiProperty({ enum: MEMBERSHIP_STATUSES })
  status!: string;

  @ApiProperty({ enum: MEMBER_DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  invitedAt!: string | null;

  @ApiProperty({ enum: CREDENTIAL_FILTERS })
  credentialStatus!: string;

  @ApiProperty({ type: String, nullable: true, example: '2027-09-18', description: 'Earliest expiry among the member’s required credentials.' })
  credentialExpiresOn!: string | null;

  @ApiProperty({ description: 'Distinct open jobs with an active assignment for the member.' })
  openJobs!: number;

  @ApiProperty({ description: 'The signed-in member’s own row.' })
  isSelf!: boolean;
}

export class SeatUsage {
  @ApiProperty({ description: 'Active and invited members.' })
  used!: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Plan or negotiated user limit; null = no limit set.' })
  limit!: number | null;
}

export class CredentialAlert {
  @ApiProperty({ format: 'uuid' })
  memberId!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty({ enum: ['expiring', 'expired'] })
  kind!: string;

  @ApiProperty({ example: '2027-01-05' })
  expiresOn!: string;
}

export class TeamMembersMeta {
  @ApiProperty({ type: SeatUsage })
  seats!: SeatUsage;

  @ApiProperty({ type: [CredentialAlert], description: 'At most 3; see credentialAlertsMore.' })
  credentialAlerts!: CredentialAlert[];

  @ApiProperty()
  credentialAlertsMore!: number;

  @ApiProperty({ description: 'Days before expiry a credential shows as Expiring.' })
  credentialExpiringSoonDays!: number;
}

export class TeamMemberPage extends PagedResponse<TeamMemberItem> {
  @ApiProperty({ type: [TeamMemberItem] })
  items!: TeamMemberItem[];

  @ApiProperty({ type: TeamMembersMeta })
  meta!: TeamMembersMeta;
}

export class CredentialDocumentResponse {
  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  contentType!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty({ type: String, nullable: true, enum: ['pending', 'clean', 'infected', 'failed'] })
  scanStatus!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  uploadedAt!: string | null;
}

export class CredentialResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: CREDENTIAL_TYPES })
  type!: string;

  @ApiProperty()
  number!: string;

  @ApiProperty({ type: String, nullable: true, enum: CREDENTIAL_SCOPES })
  scope!: string | null;

  @ApiProperty({ type: String, nullable: true, enum: AU_STATES })
  state!: string | null;

  @ApiProperty({ type: String, nullable: true })
  licenceClass!: string | null;

  @ApiProperty({ type: String, nullable: true })
  issuer!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2027-09-18' })
  expiresOn!: string | null;

  @ApiProperty({ enum: CREDENTIAL_STATUSES })
  status!: string;

  @ApiProperty({ enum: CREDENTIAL_DISPLAY_STATUSES })
  displayStatus!: string;

  @ApiProperty({ description: 'Required by one of the member’s roles.' })
  required!: boolean;

  @ApiProperty({ type: CredentialDocumentResponse, nullable: true })
  document!: CredentialDocumentResponse | null;

  @ApiProperty({ type: PersonRefResponse, nullable: true })
  verifiedBy!: PersonRefResponse | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  verifiedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  rejectedReason!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

/** C25 edit mode (GET /team/members/:memberId). */
export class TeamMemberDetail extends TeamMemberItem {
  @ApiProperty({ type: PersonRefResponse, nullable: true })
  invitedBy!: PersonRefResponse | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  activatedAt!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  suspendedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  suspendedReason!: string | null;

  @ApiProperty({ type: String, nullable: true, enum: ['company', 'platform'] })
  suspensionSource!: string | null;

  @ApiProperty({ type: MemberInvitationResponse, nullable: true })
  invitation!: MemberInvitationResponse | null;

  @ApiProperty({ type: [CredentialResponse], description: 'Current credentials (renewed ones are history).' })
  credentials!: CredentialResponse[];

  @ApiProperty({ enum: CREDENTIAL_TYPES, isArray: true })
  requiredCredentialTypes!: string[];

  @ApiProperty({ description: 'Open assignments (jobs, tasks, draft plans) the member holds.' })
  openAssignments!: number;

  @ApiProperty({ description: 'The company may reset this person’s two-step verification (they belong to it alone).' })
  canResetMfa!: boolean;

  @ApiProperty({ description: 'This member is a Company Admin.' })
  isCompanyAdmin!: boolean;

  @ApiProperty()
  rowVersion!: number;
}

export class InviteRoleOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  code!: string | null;

  @ApiProperty({ enum: ['system', 'custom'] })
  kind!: string;

  @ApiProperty()
  webAccess!: boolean;

  @ApiProperty()
  appAccess!: boolean;

  @ApiProperty({ enum: CREDENTIAL_TYPES, isArray: true })
  requiredCredentialTypes!: string[];

  @ApiProperty({ description: 'The caller holds every permission of this role and may assign it.' })
  grantableByMe!: boolean;
}

export class InviteBlocker {
  @ApiProperty({ enum: ['SEAT_LIMIT', 'COMPANY_RESTRICTED'] })
  code!: string;

  @ApiProperty()
  message!: string;
}

/** GET /team/invite-options (C25 form data). */
export class InviteOptionsResponse {
  @ApiProperty({ type: [InviteRoleOption] })
  roles!: InviteRoleOption[];

  @ApiProperty({ type: SeatUsage })
  seats!: SeatUsage;

  @ApiProperty()
  canVerifyCredentials!: boolean;

  @ApiProperty()
  maxRolesPerMember!: number;

  @ApiProperty({ type: [InviteBlocker] })
  blockers!: InviteBlocker[];

  @ApiProperty({ example: '2026-12-19', description: 'Today in the company time zone (verified credentials must expire later).' })
  today!: string;
}

export class TeamInvitationSentResponse {
  @ApiProperty({ format: 'uuid' })
  memberId!: string;

  @ApiProperty({ format: 'uuid' })
  invitationId!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ enum: AUTH_TOKEN_CHANNELS })
  channel!: string;

  @ApiProperty({ type: String, nullable: true, example: 'l••@example.test' })
  sentToEmail!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '04•• ••• 007' })
  sentToMobile!: string | null;
}

export class OpenAssignmentItem {
  @ApiProperty({ format: 'uuid' })
  assignmentId!: string;

  @ApiProperty({ enum: ['job_team', 'task', 'assignment_group'] })
  kind!: string;

  @ApiProperty({ format: 'uuid' })
  jobId!: string;

  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;

  @ApiProperty()
  jobStatus!: string;

  @ApiProperty({ description: 'Job role, task label or assignment group code.' })
  label!: string;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  dueAt!: string | null;
}

export class OpenAssignmentsResponse {
  @ApiProperty({ type: [OpenAssignmentItem] })
  items!: OpenAssignmentItem[];

  @ApiProperty()
  jobs!: number;
}

export class MemberAccessChangeResponse {
  @ApiProperty({ type: TeamMemberDetail })
  member!: TeamMemberDetail;

  @ApiProperty({ description: 'Sessions signed out by this change.' })
  sessionsRevoked!: number;

  @ApiProperty({ description: 'Open assignments flagged for reassignment.' })
  openAssignments!: number;
}

export class MfaResetResult {
  @ApiProperty()
  factorsRetired!: number;

  @ApiProperty()
  sessionsRevoked!: number;
}

export class SignedLinkResponse {
  @ApiProperty()
  url!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

/** POST /files/uploads */
export class UploadSessionResponse {
  @ApiProperty({ format: 'uuid' })
  fileId!: string;

  @ApiProperty({ example: '/files/uploads/0b7…/content', description: 'Path under the API base for PUT (multipart field "file").' })
  uploadPath!: string;

  @ApiProperty({ enum: ['PUT'] })
  method!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty()
  maxBytes!: number;
}

/** PUT /files/uploads/:fileId/content and POST /files/uploads/:fileId/complete */
export class UploadStateResponse {
  @ApiProperty({ format: 'uuid' })
  fileId!: string;

  @ApiProperty({ enum: ['open', 'completed', 'verified', 'failed', 'aborted', 'expired'] })
  status!: string;

  @ApiProperty({ enum: ['pending', 'scanning', 'clean', 'rejected'] })
  scanStatus!: string;

  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  contentType!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty({ type: String, nullable: true, description: 'Why the file was rejected.' })
  failureReason!: string | null;
}
