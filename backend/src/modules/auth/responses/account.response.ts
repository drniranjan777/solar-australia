import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InvitationTermsResponse } from './terms.response';
import { SESSION_CLIENTS, SESSION_SURFACES } from '../../../database/schema';

export class SessionResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: SESSION_SURFACES, enumName: 'Surface' }) surface!: string;
  @ApiProperty({ enum: SESSION_CLIENTS, enumName: 'SessionClient' }) client!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Chrome on Windows' }) deviceLabel!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Melbourne, VIC', description: 'City level only.' }) approxLocation!: string | null;
  @ApiProperty() current!: boolean;
  @ApiProperty({ enum: ['active', 'revoked', 'expired'] }) status!: 'active' | 'revoked' | 'expired';
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) lastSeenAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
}

export class RevokeOthersResponse {
  @ApiProperty({ example: 2 }) revoked!: number;
}

export class SecurityUserResponse {
  @ApiProperty({ example: 'Ava Cooper' }) fullName!: string;
  @ApiProperty({ example: 'AC' }) initials!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Company Admin' }) primaryRoleName!: string | null;
}

export class SecurityMfaResponse {
  @ApiProperty({ enum: ['totp', 'sms'], nullable: true }) method!: 'totp' | 'sms' | null;
  @ApiProperty({ description: 'Policy requires a second factor for this user.' }) required!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) enrolledAt!: string | null;
  @ApiProperty({ description: 'SMS codes can be chosen as the method (platform setting security.smsMfaEnabled).' })
  smsAvailable!: boolean;
}

export class SecuritySummaryResponse {
  @ApiProperty({ type: SecurityUserResponse }) user!: SecurityUserResponse;
  @ApiProperty({ type: SecurityMfaResponse }) mfa!: SecurityMfaResponse;
  @ApiProperty({ type: String, nullable: true, example: 'a•••@example.com.au' }) recoveryEmailMasked!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) passwordChangedAt!: string | null;
}

export class MfaEnrolmentResponse {
  @ApiProperty({ format: 'uuid' }) enrolmentId!: string;
  @ApiProperty({ enum: ['totp', 'sms'] }) method!: 'totp' | 'sms';
  @ApiPropertyOptional({ description: 'totp: base32 shared secret for manual entry.' }) secret?: string;
  @ApiPropertyOptional({ description: 'totp: otpauth:// URI for the QR code.' }) otpauthUri?: string;
  @ApiPropertyOptional({ example: '04•• ••• 678' }) maskedMobile?: string;
}

export class RecoveryCodesResponse {
  @ApiProperty({ type: [String], example: ['k7d2-mx9p'], description: 'Shown once; each code works once.' }) recoveryCodes!: string[];
}

export class InvitationSummaryResponse {
  @ApiProperty({ enum: ['company', 'platform'] }) kind!: 'company' | 'platform';
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty({ example: 'Bayline Solar' }) companyName!: string;
  @ApiProperty({ type: [String] }) roleNames!: string[];
  @ApiProperty({ type: String, nullable: true }) invitedByName!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ enum: ['web', 'mobile', 'web_and_mobile'] }) loginAccess!: 'web' | 'mobile' | 'web_and_mobile';
  @ApiProperty({ enum: ['email', 'sms'] }) codeChannel!: 'email' | 'sms';
  @ApiProperty() requiresMfa!: boolean;
  @ApiProperty({ description: 'Accepting on this surface confirms a second factor the invitee already has.' }) webMfaEnabled!: boolean;
  @ApiProperty({ description: 'The invitee already has a Solara password: accept with mode "accept".' }) existingAccount!: boolean;
  @ApiPropertyOptional({ type: InvitationTermsResponse, description: 'BRD p2-52: present while published terms apply to the invitee; accept them with acceptTerms.' })
  terms?: InvitationTermsResponse;
}

export class InvitationMfaResponse {
  @ApiProperty({ format: 'uuid' }) enrolmentId!: string;
  @ApiProperty() secret!: string;
  @ApiProperty() otpauthUri!: string;
}

export class ConsentResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['location_notice', 'electronic_signature'] }) type!: string;
  @ApiProperty() version!: string;
  @ApiProperty({ enum: ['accepted', 'declined'] }) outcome!: string;
  @ApiProperty({ type: String, format: 'date-time' }) recordedAt!: string;
}

export class AcceptedResponse {
  @ApiProperty({ example: true }) accepted!: boolean;
}

export class ResetLinkResponse {
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
}
