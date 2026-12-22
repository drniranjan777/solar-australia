import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { SIGNER_ROLES, SIGNING_DECLINE_REASONS } from '../../../database/schema';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

export const CUSTOMER_LINK_CHANNELS = ['email_and_sms', 'email', 'sms'] as const;
export const LIST_TABS = ['awaiting', 'expiring', 'expired_declined', 'complete', 'all'] as const;
export const LIST_CHANNELS = ['in_app', 'in_person', 'email', 'sms', 'email_and_sms'] as const;

export class RecipientDto {
  @ApiProperty({ minLength: 2, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Australian mobile, e.g. 0412 345 678.' })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(20)
  mobile?: string | null;
}

/** C16 "Request signature" / "Send reminder" and C43 "Send now" / "Resend now". */
export class CreateSignatureRequestDto {
  @ApiProperty({ enum: SIGNER_ROLES })
  @IsIn(SIGNER_ROLES)
  role!: (typeof SIGNER_ROLES)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'One professional request; omitted = every open request of the role.' })
  @IsOptional()
  @IsUUID()
  requestId?: string;

  @ApiPropertyOptional({ enum: ['in_app', ...CUSTOMER_LINK_CHANNELS], description: 'Professionals: in_app. Customer: email, sms or email_and_sms.' })
  @IsOptional()
  @IsIn(['in_app', ...CUSTOMER_LINK_CHANNELS])
  channel?: string;

  @ApiPropertyOptional({ type: RecipientDto, description: 'Customer only.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => RecipientDto)
  recipient?: RecipientDto;

  @ApiPropertyOptional({ description: 'Customer only: link lifetime from the offered options.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  validForHours?: number;
}

/** C43 message preview (debounced) and "Preview signing page". */
export class SignatureRequestPreviewDto {
  @ApiPropertyOptional({ enum: CUSTOMER_LINK_CHANNELS })
  @IsOptional()
  @IsIn(CUSTOMER_LINK_CHANNELS)
  channel?: (typeof CUSTOMER_LINK_CHANNELS)[number];

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  recipientName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  validForHours?: number;

  @ApiPropertyOptional({ description: 'Also create a 30-minute preview link of the signing page.' })
  @IsOptional()
  @IsBoolean()
  includePageLink?: boolean;
}

export class RevokeLinkDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class SigningSessionDto {
  @ApiProperty({ enum: ['customer'] })
  @IsIn(['customer'])
  role!: 'customer';

  @ApiProperty({ enum: ['in_person'] })
  @IsIn(['in_person'])
  mode!: 'in_person';
}

export class CreateOrderExceptionDto {
  @ApiProperty({ description: 'One of the configured reason codes (setting signing.orderExceptionReasonCodes).' })
  @Matches(/^[a-z][a-z0-9_]{1,63}$/)
  reasonCode!: string;

  @ApiProperty({ minLength: 10, maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  note!: string;
}

export class DecideOrderExceptionDto {
  @ApiPropertyOptional({ maxLength: 1000, description: 'Required when rejecting or revoking.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class SignatureListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: LIST_TABS, default: 'awaiting' })
  @IsOptional()
  @IsIn(LIST_TABS)
  tab?: (typeof LIST_TABS)[number];

  @ApiPropertyOptional({ enum: SIGNER_ROLES })
  @IsOptional()
  @IsIn(SIGNER_ROLES)
  role?: (typeof SIGNER_ROLES)[number];

  @ApiPropertyOptional({ enum: LIST_CHANNELS })
  @IsOptional()
  @IsIn(LIST_CHANNELS)
  channel?: (typeof LIST_CHANNELS)[number];

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  installedFrom?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  installedTo?: string;
}

// ------------------------------------------------------------------ signatures (field + public)
export class StrokePointDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-10000)
  @Max(10000)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-10000)
  @Max(10000)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  t!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1)
  pressure?: number;
}

/** Common signature payload: vector strokes and the rendered PNG (base64, ≤ 90,000 characters). */
export class SignaturePayloadDto {
  @ApiProperty({ enum: [true] })
  @Equals(true, { message: 'Tick the consent box to sign.' })
  consent!: true;

  @ApiProperty({ description: 'Consent wording version shown to the signer.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  consentTextVersion!: number;

  @ApiProperty({ description: 'Document hash the signer reviewed; a mismatch is 409 DOCUMENT_CHANGED.' })
  @Matches(/^[0-9a-f]{64}$/)
  documentHash!: string;

  @ApiProperty({ type: 'array', items: { type: 'array', items: { type: 'object' } }, description: 'Strokes of {x, y, t, pressure?} points; at most 60 strokes and 3,000 points.' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Add your signature.' })
  @ArrayMaxSize(60)
  strokes!: unknown[];

  @ApiProperty({ description: 'Rendered signature, PNG as base64 (data URL accepted).' })
  @IsString()
  @MaxLength(90000)
  imagePng!: string;
}

export class FieldSignatureDto extends SignaturePayloadDto {
  @ApiProperty({ format: 'uuid', description: 'Idempotency key generated on the device.' })
  @IsUUID()
  clientSignatureId!: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  signedAtDevice?: string;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientTimezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyM?: number;
}

export class CustomerSignatureDto extends SignaturePayloadDto {
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  signedAtClient?: string;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  clientTimezone?: string;
}

export class FieldHandoverDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  signatureRequestId?: string;
}

export class FieldSendLinkDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Retry key from the device.' })
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  signatureRequestId?: string;

  @ApiProperty({ enum: CUSTOMER_LINK_CHANNELS })
  @IsIn(CUSTOMER_LINK_CHANNELS)
  channel!: (typeof CUSTOMER_LINK_CHANNELS)[number];

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  ttlHours!: number;
}

export class VerificationCodeDto {
  @ApiProperty({ enum: ['email', 'sms'] })
  @IsIn(['email', 'sms'])
  channel!: 'email' | 'sms';
}

export class VerifyCodeDto {
  @ApiProperty({ example: '123456' })
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code.' })
  code!: string;
}

export class DeclineDto {
  @ApiProperty({ enum: SIGNING_DECLINE_REASONS })
  @IsIn(SIGNING_DECLINE_REASONS)
  reasonCode!: (typeof SIGNING_DECLINE_REASONS)[number];

  @ApiPropertyOptional({ maxLength: 500, description: 'Required when the reason is "other".' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  comment?: string;
}

// ------------------------------------------------------------------ field requests (M18 / M44 / M53, M25 → M30)

export const SIGNATURE_ISSUE_TYPES = ['declaration_issue', 'design_mismatch'] as const;
export type SignatureIssueType = (typeof SIGNATURE_ISSUE_TYPES)[number];

/** M30 declaration_issue reasons by the role of the declaration (field-app-2 mode table). */
export const DECLARATION_ISSUE_REASONS = {
  installer: ['equipment_details', 'customer_details', 'evidence_attribution', 'other'],
  designer: ['equipment_details', 'design_revision', 'other'],
  electrician: ['electrical_details', 'equipment_details', 'other'],
} as const;
export const SIGNATURE_ISSUE_REASONS = ['equipment_details', 'customer_details', 'evidence_attribution', 'electrical_details', 'design_revision', 'design_mismatch', 'other'] as const;
export type SignatureIssueReason = (typeof SIGNATURE_ISSUE_REASONS)[number];

/** M25 "Report mismatch" fields (multi-select). */
export const DESIGN_MISMATCH_FIELDS = ['panels', 'inverter', 'battery', 'other'] as const;

export class FieldSignatureIssueDto {
  @ApiProperty({ format: 'uuid', description: 'Generated on the device; idempotency key of the queued request.' })
  @IsUUID()
  clientRequestId!: string;

  @ApiProperty({ enum: SIGNATURE_ISSUE_TYPES, description: 'declaration_issue (M18 / M44 / M53 "Request a correction") or design_mismatch (M25, designer).' })
  @IsIn(SIGNATURE_ISSUE_TYPES)
  type!: SignatureIssueType;

  @ApiPropertyOptional({
    enum: SIGNATURE_ISSUE_REASONS,
    description: 'declaration_issue: one of the reasons offered for the declaration role (installer, designer, electrician). design_mismatch: omitted or design_mismatch.',
  })
  @IsOptional()
  @IsIn(SIGNATURE_ISSUE_REASONS)
  reason?: SignatureIssueReason;

  @ApiPropertyOptional({ enum: DESIGN_MISMATCH_FIELDS, isArray: true, description: 'design_mismatch: the parts that do not match the design (at least one).' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(DESIGN_MISMATCH_FIELDS, { each: true })
  fields?: Array<(typeof DESIGN_MISMATCH_FIELDS)[number]>;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  note!: string;

  @ApiPropertyOptional({ description: 'Device clock when the request was raised (ISO 8601 with offset).' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  deviceTime?: string;
}
