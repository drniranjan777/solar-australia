import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { IsAbn, IsAuMobile, IsAuPhone } from '../../../common/validation/au';
import {
  SIGNUP_BUSINESS_TYPES,
  SIGNUP_INSTALL_TYPES,
  SIGNUP_JOB_VOLUMES,
  SIGNUP_ROLES,
  WEBSITE_ENQUIRY_KINDS,
  WEBSITE_ENQUIRY_STATUSES,
  type SignupBusinessType,
  type SignupInstallType,
  type SignupJobVolume,
  type SignupRole,
  type WebsiteEnquiryKind,
  type WebsiteEnquiryStatus,
} from '../../../database/schema';
import { PASSWORD_INPUT_MAX_LENGTH } from '../../auth/password-policy';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const digits = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, '') : value);
const optional = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);

export class CreateSignupDto {
  @ApiProperty({ example: '51 824 753 556' })
  @Transform(digits)
  @IsAbn()
  abn!: string;

  @ApiProperty({ maxLength: 200 })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Enter the legal name.' })
  @MaxLength(200)
  legalName!: string;

  @ApiPropertyOptional({ maxLength: 120, description: 'Defaults to the legal name.' })
  @Transform(optional)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  tradingName?: string;

  @ApiProperty({ example: '12 Smith St, Richmond VIC 3121', maxLength: 300 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Enter the business address.' })
  @MaxLength(300)
  businessAddress!: string;

  @ApiProperty({ enum: SIGNUP_BUSINESS_TYPES }) @IsIn(SIGNUP_BUSINESS_TYPES, { message: 'Choose a business type.' }) businessType!: SignupBusinessType;
  @ApiProperty({ enum: SIGNUP_JOB_VOLUMES }) @IsIn(SIGNUP_JOB_VOLUMES, { message: 'Choose how many jobs you do.' }) jobsPerMonth!: SignupJobVolume;

  @ApiProperty({ enum: SIGNUP_INSTALL_TYPES, isArray: true })
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one.' })
  @ArrayMaxSize(SIGNUP_INSTALL_TYPES.length)
  @ArrayUnique()
  @IsIn(SIGNUP_INSTALL_TYPES, { each: true })
  installs!: SignupInstallType[];

  @ApiProperty({ maxLength: 80 }) @Transform(trim) @IsString() @IsNotEmpty({ message: 'Enter your first name.' }) @MaxLength(80) firstName!: string;
  @ApiProperty({ maxLength: 80 }) @Transform(trim) @IsString() @IsNotEmpty({ message: 'Enter your last name.' }) @MaxLength(80) lastName!: string;
  @ApiProperty({ maxLength: 254 }) @Transform(lower) @IsEmail({}, { message: 'Enter a valid work email.' }) @MaxLength(254) email!: string;
  @ApiProperty({ example: '0412 345 678' }) @IsAuMobile() mobile!: string;
  @ApiProperty({ enum: SIGNUP_ROLES }) @IsIn(SIGNUP_ROLES, { message: 'Choose your role.' }) role!: SignupRole;

  @ApiProperty({ maxLength: PASSWORD_INPUT_MAX_LENGTH }) @IsString() @IsNotEmpty({ message: 'Create a password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) password!: string;

  @ApiProperty({ description: 'Must be true.' }) @Equals(true, { message: 'Confirm that you can create this account.' }) authorised!: boolean;
  @ApiProperty({ description: 'Must be true.' }) @Equals(true, { message: 'Agree to the terms to continue.' }) acceptTerms!: boolean;
}

export class ConfirmSignupDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
  @ApiProperty({ description: 'The password chosen on the sign-up form.' }) @IsString() @IsNotEmpty({ message: 'Enter your password.' }) @MaxLength(PASSWORD_INPUT_MAX_LENGTH) password!: string;
}

export class CreateEnquiryDto {
  @ApiProperty({ enum: WEBSITE_ENQUIRY_KINDS }) @IsIn(WEBSITE_ENQUIRY_KINDS) kind!: WebsiteEnquiryKind;
  @ApiProperty({ maxLength: 160 }) @Transform(trim) @IsString() @MinLength(2, { message: 'Enter your name.' }) @MaxLength(160) fullName!: string;
  @ApiProperty({ maxLength: 254 }) @Transform(lower) @IsEmail({}, { message: 'Enter a valid email address.' }) @MaxLength(254) email!: string;
  @ApiPropertyOptional({ example: '0412 345 678' }) @Transform(optional) @IsOptional() @IsAuPhone() phone?: string;
  @ApiPropertyOptional({ maxLength: 2000, description: 'Required for kind contact.' }) @Transform(optional) @IsOptional() @IsString() @MaxLength(2000) message?: string;
}

export class ListEnquiriesQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: WEBSITE_ENQUIRY_STATUSES }) @IsOptional() @IsIn(WEBSITE_ENQUIRY_STATUSES) status?: WebsiteEnquiryStatus;
  @ApiPropertyOptional({ enum: WEBSITE_ENQUIRY_KINDS }) @IsOptional() @IsIn(WEBSITE_ENQUIRY_KINDS) kind?: WebsiteEnquiryKind;
}

export class UpdateEnquiryDto {
  @ApiProperty({ enum: WEBSITE_ENQUIRY_STATUSES }) @IsIn(WEBSITE_ENQUIRY_STATUSES) status!: WebsiteEnquiryStatus;
  @ApiPropertyOptional({ maxLength: 500 }) @Transform(optional) @IsOptional() @IsString() @MaxLength(500) note?: string;
  @ApiProperty() @IsInt() @Min(1) rowVersion!: number;
}
