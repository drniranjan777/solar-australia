import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsEmail, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { CLIENT_APPS, CONSENT_OUTCOMES, CONSENT_TYPES, DEVICE_PERMISSION_STATES, type ClientApp } from '../../../database/schema';
import { PASSWORD_INPUT_MAX_LENGTH } from '../password-policy';

export class ForgotPasswordDto {
  @ApiProperty({ description: 'Email address or Australian mobile number.', maxLength: 254 })
  @IsString()
  @IsNotEmpty({ message: 'Enter your email address or mobile number.' })
  @MaxLength(254)
  login!: string;

  @ApiProperty({ enum: ['link', 'code'] })
  @IsIn(['link', 'code'])
  delivery!: 'link' | 'code';

  @ApiPropertyOptional({ enum: CLIENT_APPS, description: 'Portal whose reset page the link opens (defaults from the account).' })
  @IsOptional()
  @IsIn(CLIENT_APPS)
  clientApp?: ClientApp;
}

export class ResetLinkDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
}

export class ResetPasswordDto {
  @ApiPropertyOptional({ description: 'Token from the reset link.' }) @IsOptional() @IsString() @MaxLength(200) token?: string;
  @ApiPropertyOptional({ description: 'Code mode: the email or mobile the code was sent for.' }) @IsOptional() @IsString() @MaxLength(254) login?: string;

  @ApiPropertyOptional({ description: 'Code mode: the 6-digit code.' })
  @IsOptional()
  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code.' })
  code?: string;

  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH, description: 'At most 128 characters (password policy).' }) @IsString() @IsNotEmpty({ message: 'Enter a new password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) newPassword!: string;
}

export class ChangePasswordDto {
  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH }) @IsString() @IsNotEmpty({ message: 'Enter your current password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) currentPassword!: string;
  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH, description: 'At most 128 characters (password policy).' }) @IsString() @IsNotEmpty({ message: 'Enter a new password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) newPassword!: string;
}

export class ConfirmPasswordDto {
  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH }) @IsString() @IsNotEmpty({ message: 'Enter your password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) password!: string;
}

export class RecoveryEmailDto {
  @ApiProperty({ maxLength: 254 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;
}

export class VerifyRecoveryEmailDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
}

export class StartEnrolmentDto {
  @ApiPropertyOptional({ enum: ['totp', 'sms'], default: 'totp' })
  @IsOptional()
  @IsIn(['totp', 'sms'])
  method?: 'totp' | 'sms';

  @ApiPropertyOptional({ description: 'Enrolment link token (MFA_ENROLMENT_REQUIRED or administrator reset) when not signed in.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  enrolmentToken?: string;
}

export class VerifyEnrolmentDto {
  @ApiProperty() @IsString() @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code.' }) code!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) enrolmentToken?: string;
}

export class DisableMfaDto {
  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH }) @IsString() @IsNotEmpty({ message: 'Enter your password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) password!: string;
  @ApiProperty() @IsString() @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code.' }) otp!: string;
}

export class DevicePermissionsDto {
  @ApiPropertyOptional({ enum: DEVICE_PERMISSION_STATES }) @IsOptional() @IsIn(DEVICE_PERMISSION_STATES) camera?: (typeof DEVICE_PERMISSION_STATES)[number];
  @ApiPropertyOptional({ enum: DEVICE_PERMISSION_STATES }) @IsOptional() @IsIn(DEVICE_PERMISSION_STATES) location?: (typeof DEVICE_PERMISSION_STATES)[number];
  @ApiPropertyOptional({ enum: DEVICE_PERMISSION_STATES })
  @IsOptional()
  @IsIn(DEVICE_PERMISSION_STATES)
  preciseLocation?: (typeof DEVICE_PERMISSION_STATES)[number];
  @ApiPropertyOptional({ enum: DEVICE_PERMISSION_STATES })
  @IsOptional()
  @IsIn(DEVICE_PERMISSION_STATES)
  notifications?: (typeof DEVICE_PERMISSION_STATES)[number];
}

export class UpdateDeviceDto {
  @ApiPropertyOptional({ maxLength: 4096 }) @IsOptional() @IsString() @MaxLength(4096) pushToken?: string;
  @ApiPropertyOptional({ maxLength: 40 }) @IsOptional() @IsString() @MaxLength(40) appVersion?: string;
  @ApiPropertyOptional({ maxLength: 40 }) @IsOptional() @IsString() @MaxLength(40) osVersion?: string;

  @ApiPropertyOptional({ type: DevicePermissionsDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DevicePermissionsDto)
  permissions?: DevicePermissionsDto;
}

export class ConsentDto {
  @ApiProperty({ enum: CONSENT_TYPES }) @IsIn(CONSENT_TYPES) type!: (typeof CONSENT_TYPES)[number];
  @ApiProperty({ example: '1', maxLength: 40 }) @IsString() @IsNotEmpty() @MaxLength(40) version!: string;
  @ApiProperty({ enum: CONSENT_OUTCOMES }) @IsIn(CONSENT_OUTCOMES) outcome!: (typeof CONSENT_OUTCOMES)[number];

  @ApiPropertyOptional({ description: 'Device time of the decision (offline capture).' })
  @IsOptional()
  @IsDateString()
  clientRecordedAt?: string;

  @ApiPropertyOptional({ description: 'Idempotency key for offline replay.', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clientRequestId?: string;
}
