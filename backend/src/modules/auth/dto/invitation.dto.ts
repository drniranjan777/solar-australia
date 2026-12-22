import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { IsAuMobile } from '../../../common/validation/au';
import { CLIENT_APPS, SESSION_SURFACES } from '../../../database/schema';
import { PASSWORD_INPUT_MAX_LENGTH } from '../password-policy';
import { DeviceInfoDto } from './sign-in.dto';
import { AcceptTermsItemDto } from './terms.dto';

export class InvitationMfaDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Pending enrolment from POST /auth/invitations/:token/mfa (omit to confirm an existing factor).' })
  @IsOptional()
  @IsUUID()
  enrolmentId?: string;

  @ApiProperty() @IsString() @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code.' }) code!: string;
}

export class AcceptInvitationDto {
  @ApiPropertyOptional({ description: 'Link mode: token from the invitation link.' }) @IsOptional() @IsString() @MaxLength(200) token?: string;
  @ApiPropertyOptional({ description: 'Manual mode (field app): email or mobile the invitation was sent to.' })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  login?: string;

  @ApiProperty({ description: '6-digit invitation code.' })
  @IsString()
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from your invitation.' })
  code!: string;

  @ApiPropertyOptional({ enum: ['activate', 'accept'], default: 'activate' })
  @IsOptional()
  @IsIn(['activate', 'accept'])
  mode?: 'activate' | 'accept';

  @ApiPropertyOptional({ description: 'activate: the new password (at most 128 characters, password policy); accept: the current password.', maxLength: PASSWORD_INPUT_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(PASSWORD_INPUT_MAX_LENGTH)
  password?: string;

  @ApiPropertyOptional({ maxLength: 80 }) @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) firstName?: string;
  @ApiPropertyOptional({ maxLength: 80 }) @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) lastName?: string;
  @ApiPropertyOptional({ example: '0412 345 678' }) @IsOptional() @IsString() @IsAuMobile() mobile?: string;

  @ApiPropertyOptional({ type: InvitationMfaDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => InvitationMfaDto)
  mfa?: InvitationMfaDto;

  @ApiProperty({ enum: SESSION_SURFACES }) @IsIn(SESSION_SURFACES) surface!: 'platform' | 'company' | 'field';
  @ApiPropertyOptional({ enum: CLIENT_APPS }) @IsOptional() @IsIn(CLIENT_APPS) clientApp?: 'super-admin' | 'company-admin';

  @ApiPropertyOptional({ type: DeviceInfoDto, description: 'Required for the field surface.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => DeviceInfoDto)
  device?: DeviceInfoDto;

  @ApiPropertyOptional({
    type: [AcceptTermsItemDto],
    description: 'BRD p2-52: the summary\'s terms.documents the invitee accepted. Required on the web portals when the summary lists terms (422 TERMS_ACCEPTANCE_REQUIRED); optional for the field app.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AcceptTermsItemDto)
  acceptTerms?: AcceptTermsItemDto[];
}
