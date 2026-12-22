import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ALL_PERMISSIONS } from '../../../common/auth/permissions';
import { COMPANY_STATUSES, SESSION_SURFACES } from '../../../database/schema';
import { MeTermsResponse } from './terms.response';

/** Every permission code of the catalogue; exposed as the `PermissionCode` enum so generated clients get a union. */
export const PERMISSION_CODES = ALL_PERMISSIONS.map((p) => p.code);

export class MeUserResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'ava.cooper@bayline.com.au' }) email!: string | null;
  @ApiProperty({ example: 'Ava' }) firstName!: string;
  @ApiProperty({ example: 'Cooper' }) lastName!: string;
  @ApiProperty({ example: 'AC' }) initials!: string;
  @ApiProperty({ type: String, nullable: true, example: '+61412345678' }) mobile!: string | null;
  @ApiProperty() mfaEnabled!: boolean;
}

export class MeCompanyResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'AU-042' }) code!: string;
  @ApiProperty({ example: 'Bayline Solar' }) tradingName!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty({ enum: COMPANY_STATUSES, enumName: 'CompanyStatus' }) status!: string;
  @ApiProperty({ example: 'Australia/Melbourne' }) timezone!: string;
  @ApiProperty({ description: 'Suspended or expired: restricted mode banner (BRD p5).' }) restricted!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date',
    example: '2026-12-31',
    description: 'Expired companies: the last day of the latest subscription ("Your subscription ended on …"); null otherwise.',
  })
  subscriptionEndedOn!: string | null;
}

export class MeRoleResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'company_admin' }) code!: string | null;
  @ApiProperty({ example: 'Company Admin' }) name!: string;
}

export class MeMembershipResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Operations manager' }) jobTitle!: string | null;
  @ApiProperty({ type: [MeRoleResponse] }) roles!: MeRoleResponse[];
}

export class MePlatformRoleResponse {
  @ApiProperty({ example: 'platform_owner' }) code!: string;
  @ApiProperty({ example: 'Platform owner' }) name!: string;
}

export class MePermissionResponse {
  @ApiProperty({ enum: PERMISSION_CODES, enumName: 'PermissionCode' }) code!: string;
  @ApiProperty({ enum: ['company', 'assigned'] }) scope!: 'company' | 'assigned';
}

export class CompanyChoiceResponse {
  @ApiProperty({ format: 'uuid' }) companyId!: string;
  @ApiProperty({ example: 'AU-042' }) code!: string;
  @ApiProperty({ example: 'Bayline Solar' }) tradingName!: string;
  @ApiProperty({ enum: COMPANY_STATUSES, enumName: 'CompanyStatus' }) status!: string;
}

export class MeSessionResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) stepUpUntil!: string | null;
  @ApiProperty({ example: 30 }) idleMinutes!: number;
  @ApiProperty({ description: 'The web portals use authenticator codes. When false, step-up asks for the password.' }) webMfaEnabled!: boolean;
}

export class MeResponse {
  @ApiProperty({ type: MeUserResponse }) user!: MeUserResponse;
  @ApiProperty({ enum: SESSION_SURFACES, enumName: 'Surface' }) surface!: 'platform' | 'company' | 'field';
  @ApiProperty({ type: MeCompanyResponse, nullable: true }) company!: MeCompanyResponse | null;
  @ApiProperty({ type: MeMembershipResponse, nullable: true }) membership!: MeMembershipResponse | null;
  @ApiProperty({ type: MePlatformRoleResponse, nullable: true }) platformRole!: MePlatformRoleResponse | null;
  @ApiProperty({ type: [MePermissionResponse] }) permissions!: MePermissionResponse[];
  @ApiProperty({ type: [CompanyChoiceResponse], description: 'Companies the user can switch to on this surface.' }) companies!: CompanyChoiceResponse[];
  @ApiProperty({ type: MeSessionResponse }) session!: MeSessionResponse;
  @ApiProperty({ type: MeTermsResponse, description: 'BRD p2-52: while required, show the terms step; other requests answer 403 TERMS_ACCEPTANCE_REQUIRED.' })
  terms!: MeTermsResponse;
  @ApiProperty({ enum: ['development', 'staging', 'production'] }) environment!: 'development' | 'staging' | 'production';
  @ApiProperty({
    example: 'Australia/Melbourne',
    description: 'Time zone for displayed times: the company time zone, or the platform time zone setting for platform sessions.',
  })
  timezone!: string;
}

export class SelectCompanyChoiceResponse extends CompanyChoiceResponse {
  @ApiProperty({ type: [String], example: ['Company Admin'] }) roleNames!: string[];
}

export const AUTH_RESULT_STATUSES = ['authenticated', 'select_company', 'mfa_required', 'handoff'] as const;

/** AuthResult: one of four outcomes discriminated by `status` (docs/contracts/auth.md). */
export class AuthResultResponse {
  @ApiProperty({ enum: AUTH_RESULT_STATUSES, enumName: 'AuthResultStatus' }) status!: (typeof AUTH_RESULT_STATUSES)[number];
  @ApiPropertyOptional({ description: 'authenticated: access JWT (Authorization: Bearer).' }) accessToken?: string;
  @ApiPropertyOptional({ example: 900 }) expiresIn?: number;
  @ApiPropertyOptional({ description: 'authenticated, field surface only: refresh token for secure storage.' }) refreshToken?: string;
  @ApiPropertyOptional({ type: MeResponse }) me?: MeResponse;
  @ApiPropertyOptional({ description: 'field invitation acceptance: show the first-run permission screens (M02).' }) firstRun?: boolean;
  @ApiPropertyOptional({ type: [String], description: 'Recovery codes issued when MFA was enrolled while accepting an invitation (shown once).' })
  recoveryCodes?: string[];
  @ApiPropertyOptional({ description: 'select_company: single-use token, 5 minutes.' }) selectionToken?: string;
  @ApiPropertyOptional({ type: [SelectCompanyChoiceResponse] }) companies?: SelectCompanyChoiceResponse[];
  @ApiPropertyOptional({ description: 'mfa_required: single-use token for POST /auth/mfa/verify.' }) challengeToken?: string;
  @ApiPropertyOptional({ enum: ['totp', 'sms'], description: 'mfa_required: the factor to ask for.' }) method?: 'totp' | 'sms';
  @ApiPropertyOptional({ description: 'handoff: the browser navigates here (single-use code, 60 seconds).' }) redirectUrl?: string;
}

export class RefreshResponse {
  @ApiProperty() accessToken!: string;
  @ApiProperty({ example: 900 }) expiresIn!: number;
  @ApiPropertyOptional({ description: 'Field surface only: the rotated refresh token.' }) refreshToken?: string;
}

export class StepUpResponse {
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) stepUpUntil!: string | null;
  @ApiPropertyOptional({ description: 'SMS factor: a code was sent; call again with the code.' }) codeSent?: boolean;
  @ApiPropertyOptional({ example: '04•• ••• 678' }) maskedMobile?: string;
}
