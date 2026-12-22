import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { AU_STATES, IsAuMobile, normaliseAuMobile } from '../../../common/validation/au';
import { CREDENTIAL_SCOPES, CREDENTIAL_TYPES } from '../../../database/schema';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

/** Empty → null; a valid AU mobile → E.164; anything else is left for @IsAuMobile to reject. */
const mobileE164 = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  if (value.trim() === '') return null;
  return normaliseAuMobile(value) ?? value.trim();
};

const NAME = /^[\p{L}][\p{L} '’-]*$/u;
const NAME_MESSAGE = 'Use letters, spaces, apostrophes and hyphens only.';

/** C25 "Login access": web portal, field app or both. */
export const LOGIN_ACCESS = ['web', 'mobile', 'web_mobile'] as const;
export type LoginAccess = (typeof LOGIN_ACCESS)[number];

/** C24 "Credential status" filter values. */
export const CREDENTIAL_FILTERS = ['verified', 'expiring', 'expired', 'pending', 'missing', 'not_applicable'] as const;
export type CredentialSummaryStatus = (typeof CREDENTIAL_FILTERS)[number];

export const MEMBER_STATUS_FILTERS = ['active', 'invited', 'suspended'] as const;

/** Statuses an administrator may set on a credential. */
export const CREDENTIAL_SET_STATUSES = ['pending', 'verified', 'rejected', 'revoked'] as const;

/** GET /team/members?q=&roleId=&access=&credential=&status=&sort=&page=&pageSize= (C24). */
export class TeamMembersQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @ApiPropertyOptional({ enum: LOGIN_ACCESS })
  @IsOptional()
  @IsIn(LOGIN_ACCESS)
  access?: LoginAccess;

  @ApiPropertyOptional({ enum: CREDENTIAL_FILTERS })
  @IsOptional()
  @IsIn(CREDENTIAL_FILTERS)
  credential?: CredentialSummaryStatus;

  @ApiPropertyOptional({ enum: MEMBER_STATUS_FILTERS })
  @IsOptional()
  @IsIn(MEMBER_STATUS_FILTERS)
  status?: string;
}

/** One credential entered on C25 (licence or accreditation, BRD p4). */
export class CredentialInputDto {
  @ApiProperty({ enum: CREDENTIAL_TYPES })
  @IsIn(CREDENTIAL_TYPES)
  type!: string;

  @ApiProperty({ minLength: 2, maxLength: 40, example: 'DEMO-0192', description: 'Accreditation or licence number; case and leading zeros are kept.' })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter the accreditation or licence number.' })
  @MaxLength(40, { message: 'Use 40 characters or fewer.' })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/, { message: 'Use letters, numbers, spaces, dots, slashes and hyphens only.' })
  number!: string;

  @ApiPropertyOptional({ enum: CREDENTIAL_SCOPES, nullable: true })
  @IsOptional()
  @IsIn([...CREDENTIAL_SCOPES, null])
  scope?: string | null;

  @ApiPropertyOptional({ enum: AU_STATES, nullable: true, description: 'Issuing state (electrical licences).' })
  @IsOptional()
  @IsIn([...AU_STATES, null])
  state?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 80, nullable: true, example: 'Unrestricted electrical licence' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  licenceClass?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 80, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  issuer?: string | null;

  @ApiProperty({ example: '2027-09-18', description: 'Expiry date (YYYY-MM-DD).' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter the expiry date.' })
  expiresOn!: string;

  @ApiProperty({ enum: ['pending', 'verified'], description: '"Verified" needs team.verify_credentials and a clean document.' })
  @IsIn(['pending', 'verified'])
  status!: 'pending' | 'verified';

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Completed upload (POST /files/uploads) of the credential document.' })
  @IsOptional()
  @IsUUID()
  fileId?: string | null;
}

/** POST /team/invitations (C25 "Send invitation"). */
export class InviteMemberDto {
  @ApiProperty({ minLength: 1, maxLength: 60, example: 'Leo' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a first name.' })
  @MaxLength(60, { message: 'Use 60 characters or fewer.' })
  @Matches(NAME, { message: NAME_MESSAGE })
  firstName!: string;

  @ApiProperty({ minLength: 1, maxLength: 60, example: 'Chen' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a last name.' })
  @MaxLength(60, { message: 'Use 60 characters or fewer.' })
  @Matches(NAME, { message: NAME_MESSAGE })
  lastName!: string;

  @ApiPropertyOptional({ type: String, maxLength: 254, nullable: true, example: 'leo@example.test', description: 'Required for web access; email or mobile is always required.' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? null : lower({ value })))
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '0491 570 007' })
  @IsOptional()
  @Transform(mobileE164)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsAuMobile()
  mobile?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 80, nullable: true, example: 'Lead installer' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  jobTitle?: string | null;

  @ApiProperty({ type: [String], description: 'Company roles (system or custom). The first is the primary role.' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose a role.' })
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  roleIds!: string[];

  @ApiProperty({ enum: LOGIN_ACCESS })
  @IsIn(LOGIN_ACCESS, { message: 'Choose the login access.' })
  loginAccess!: LoginAccess;

  @ApiPropertyOptional({ type: [CredentialInputDto], description: 'Required credentials when the roles grant a regulated signing permission.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => CredentialInputDto)
  credentials?: CredentialInputDto[];
}

/** PATCH /team/members/:memberId (C25 edit mode "Save changes"). */
export class UpdateMemberDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;

  @ApiPropertyOptional({ minLength: 1, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a first name.' })
  @MaxLength(60)
  @Matches(NAME, { message: NAME_MESSAGE })
  firstName?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter a last name.' })
  @MaxLength(60)
  @Matches(NAME, { message: NAME_MESSAGE })
  lastName?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Only while the invitation is pending.' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? null : lower({ value })))
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Only while the invitation is pending.' })
  @IsOptional()
  @Transform(mobileE164)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsAuMobile()
  mobile?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 80, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  jobTitle?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose a role.' })
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  roleIds?: string[];

  @ApiPropertyOptional({ enum: LOGIN_ACCESS })
  @IsOptional()
  @IsIn(LOGIN_ACCESS)
  loginAccess?: LoginAccess;
}

/** Suspend, remove and MFA reset need a reason (BRD p5, p13). */
export class MemberReasonDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Enter a reason of at least 3 characters.' })
  @MaxLength(500, { message: 'Use 500 characters or fewer.' })
  reason!: string;
}

export class OptionalReasonDto {
  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

/** POST /team/members/:memberId/credentials (add or renew a credential). */
export class AddCredentialDto extends CredentialInputDto {}

/** PATCH /team/members/:memberId/credentials/:credentialId (update, verify, reject or revoke). */
export class UpdateCredentialDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;

  @ApiPropertyOptional({ minLength: 2, maxLength: 40 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 ./-]*$/, { message: 'Use letters, numbers, spaces, dots, slashes and hyphens only.' })
  number?: string;

  @ApiPropertyOptional({ enum: CREDENTIAL_SCOPES, nullable: true })
  @IsOptional()
  @IsIn([...CREDENTIAL_SCOPES, null])
  scope?: string | null;

  @ApiPropertyOptional({ enum: AU_STATES, nullable: true })
  @IsOptional()
  @IsIn([...AU_STATES, null])
  state?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 80 })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  licenceClass?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 80 })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(80)
  issuer?: string | null;

  @ApiPropertyOptional({ example: '2027-09-18' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter the expiry date.' })
  expiresOn?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  fileId?: string | null;

  @ApiPropertyOptional({ enum: CREDENTIAL_SET_STATUSES })
  @IsOptional()
  @IsIn(CREDENTIAL_SET_STATUSES)
  status?: (typeof CREDENTIAL_SET_STATUSES)[number];

  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true, description: 'Required to reject or revoke.' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

/** POST /files/uploads (signed upload of a credential document before the credential exists). */
export const UPLOAD_PURPOSE_INPUTS = ['credential_document'] as const;

export class CreateUploadDto {
  @ApiProperty({ enum: UPLOAD_PURPOSE_INPUTS })
  @IsIn(UPLOAD_PURPOSE_INPUTS, { message: 'This upload purpose is not supported.' })
  purpose!: (typeof UPLOAD_PURPOSE_INPUTS)[number];

  @ApiProperty({ maxLength: 200, example: 'accreditation.pdf' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  fileName!: string;

  @ApiProperty({ example: 'application/pdf' })
  @IsString()
  @MaxLength(100)
  contentType!: string;

  @ApiProperty({ minimum: 1, example: 482133 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiProperty({ description: 'SHA-256 of the file (lower-case hex), computed by the browser.' })
  @Transform(lower)
  @Matches(/^[0-9a-f]{64}$/, { message: 'sha256 must be 64 lower-case hex characters.' })
  sha256!: string;
}

export class UploadContentDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file!: unknown;
}
