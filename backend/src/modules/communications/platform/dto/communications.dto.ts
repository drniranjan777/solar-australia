import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../../common/http/pagination';
import { MESSAGE_CHANNELS, NOTIFICATION_TIMINGS } from '../../../../database/schema';

/** S17 "Mail security": no unencrypted option. */
export const SMTP_SECURITY_OPTIONS = ['starttls', 'tls'] as const;

/** S17 "SMS provider": adapters implemented server-side (drivers/sms.drivers.ts). */
export const SMS_PROVIDER_OPTIONS = ['sandbox', 'twilio'] as const;

/** UI-11 message log status filter (the spec's "Pending" is the stored "queued"). */
export const MESSAGE_LOG_STATUS_FILTERS = ['pending', 'sending', 'sent', 'delivered', 'retry', 'failed', 'cancelled'] as const;

/** UI-11 period chip. */
export const MESSAGE_LOG_PERIODS = ['today', '7d', '30d', 'all'] as const;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const toBoolean = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

/** S17 "Provider settings" email half. */
export class EmailSettingsDto {
  /** Hostname (≤ 253). */
  @ApiProperty({ example: 'smtp.example.test' })
  @Transform(lower)
  @IsString()
  @MinLength(1)
  @MaxLength(253)
  @Matches(/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/, { message: 'Enter a host name such as smtp.example.com.' })
  smtpHost!: string;

  @ApiProperty({ example: 587, minimum: 1, maximum: 65535 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  smtpPort!: number;

  @ApiProperty({ enum: SMTP_SECURITY_OPTIONS })
  @IsIn(SMTP_SECURITY_OPTIONS)
  smtpSecurity!: (typeof SMTP_SECURITY_OPTIONS)[number];

  /** 1–60 characters; the optional {company} token is replaced with the company trading name. */
  @ApiProperty({ example: '{company} via Solara' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  senderNamePattern!: string;

  @ApiProperty({ example: 'jobs@example.test' })
  @Transform(lower)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  fromAddress!: string;

  /** Write-only provider key; blank or omitted keeps the stored key. */
  @ApiPropertyOptional({ writeOnly: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  apiKey?: string;

  /** rowVersion of the email row as loaded (0 when none is stored yet). */
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** S17 "Provider settings" SMS half. */
export class SmsSettingsDto {
  @ApiProperty({ enum: SMS_PROVIDER_OPTIONS })
  @IsIn(SMS_PROVIDER_OPTIONS)
  provider!: (typeof SMS_PROVIDER_OPTIONS)[number];

  /** 3–11 letters, digits or spaces (alphanumeric sender ID) or an E.164 number. May be blank with Sandbox only. */
  @ApiPropertyOptional({ example: 'Solara' })
  @Transform(trim)
  @ValidateIf((dto: SmsSettingsDto) => dto.provider !== 'sandbox' || !!dto.senderId)
  @IsString()
  @Matches(/^(?=.*[A-Za-z0-9])[A-Za-z0-9 ]{3,11}$|^\+[1-9]\d{7,14}$/, { message: 'Use 3–11 letters, digits or spaces, or a number in international format such as +61412345678.' })
  senderId?: string;

  /** Write-only provider key (required when the provider is not Sandbox and none is stored). */
  @ApiPropertyOptional({ writeOnly: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  apiKey?: string;

  @ApiProperty({ example: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** PUT /platform/communications/settings */
export class UpdateCommunicationSettingsDto {
  @ApiProperty({ type: EmailSettingsDto })
  @ValidateNested()
  @Type(() => EmailSettingsDto)
  email!: EmailSettingsDto;

  @ApiProperty({ type: SmsSettingsDto })
  @ValidateNested()
  @Type(() => SmsSettingsDto)
  sms!: SmsSettingsDto;
}

/** POST /platform/communications/test */
export class SendTestMessageDto {
  @ApiProperty({ enum: MESSAGE_CHANNELS })
  @IsIn(MESSAGE_CHANNELS)
  channel!: (typeof MESSAGE_CHANNELS)[number];

  /** Template rendered with its sample values (default: the template of the first delivery rule). */
  @ApiPropertyOptional({ example: 'correction_request' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_.]*$/)
  @MaxLength(120)
  templateKey?: string;
}

/** PUT /platform/communications/rules/:triggerKey */
export class UpdateDeliveryRuleDto {
  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true })
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one channel.' })
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsIn(MESSAGE_CHANNELS, { each: true })
  channels!: Array<(typeof MESSAGE_CHANNELS)[number]>;

  @ApiProperty({ enum: NOTIFICATION_TIMINGS })
  @IsIn(NOTIFICATION_TIMINGS)
  timing!: (typeof NOTIFICATION_TIMINGS)[number];

  /** before_due: hours before (1–48). */
  @ApiPropertyOptional({ minimum: 1, maximum: 48, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(48)
  timingHours?: number | null;

  /** reminder_until_done: interval in hours (1–72). */
  @ApiPropertyOptional({ minimum: 1, maximum: 72, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(72)
  remindEveryHours?: number | null;

  /** reminder_until_done: maximum reminders (0–5). */
  @ApiPropertyOptional({ minimum: 0, maximum: 5, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  maxReminders?: number | null;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** Template content (S17-A "Message content"). */
export class TemplateContentDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MinLength(1, { message: 'Enter a title.' })
  @MaxLength(120)
  title!: string;

  @ApiProperty({ maxLength: 1000 })
  @IsString()
  @MinLength(1, { message: 'Enter the message body.' })
  @MaxLength(1000)
  body!: string;

  @ApiPropertyOptional({ maxLength: 320, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  smsText?: string | null;

  @ApiPropertyOptional({ maxLength: 178, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(178)
  pushText?: string | null;

  @ApiPropertyOptional({ maxLength: 24, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  ctaLabel?: string | null;
}

/** POST /platform/communications/templates/:templateKey/preview */
export class PreviewTemplateDto {
  @ApiProperty({ type: TemplateContentDto })
  @IsObject()
  @ValidateNested()
  @Type(() => TemplateContentDto)
  draft!: TemplateContentDto;
}

/** GET /platform/communications/templates/:templateKey/preview?version=draft|published */
export class TemplatePreviewQueryDto {
  /** Which version to render (default: the draft when one exists, else the published version). */
  @ApiPropertyOptional({ enum: ['draft', 'published'] })
  @IsOptional()
  @IsIn(['draft', 'published'])
  version?: 'draft' | 'published';

  /** Sample set (only "default" exists). */
  @ApiPropertyOptional({ enum: ['default'] })
  @IsOptional()
  @IsIn(['default'])
  sample?: 'default';
}

/** PUT /platform/communications/templates/:templateKey/draft */
export class SaveTemplateDraftDto extends TemplateContentDto {
  /** Optional change note kept with the draft (required to publish, ≤ 500). */
  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeNote?: string | null;

  /** rowVersion of the open draft; 0 creates a draft from the published version. */
  @ApiProperty({ example: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** POST /platform/communications/templates/:templateKey/publish */
export class PublishTemplateDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Describe what changed (at least 3 characters).' })
  @MaxLength(500)
  changeNote!: string;

  /** rowVersion of the draft being published. */
  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** GET /platform/notification-messages (UI-11 message log). */
export class MessageLogQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: MESSAGE_LOG_STATUS_FILTERS })
  @IsOptional()
  @IsIn(MESSAGE_LOG_STATUS_FILTERS)
  status?: (typeof MESSAGE_LOG_STATUS_FILTERS)[number];

  @ApiPropertyOptional({ enum: MESSAGE_CHANNELS })
  @IsOptional()
  @IsIn(MESSAGE_CHANNELS)
  channel?: (typeof MESSAGE_CHANNELS)[number];

  /** "platform" for platform-wide messages, or a company id. */
  @ApiPropertyOptional({ example: 'platform' })
  @IsOptional()
  @Matches(/^(platform|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i, { message: 'companyId must be "platform" or a company id.' })
  companyId?: string;

  @ApiPropertyOptional({ enum: MESSAGE_LOG_PERIODS, default: 'all' })
  @IsOptional()
  @IsIn(MESSAGE_LOG_PERIODS)
  period?: (typeof MESSAGE_LOG_PERIODS)[number];

  /** Exact message reference (MSG-921). */
  @ApiPropertyOptional({ example: 'MSG-921' })
  @IsOptional()
  @Matches(/^MSG-\d{1,9}$/i)
  ref?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeTests?: boolean;
}

/** POST /platform/notification-messages/:messageId/retry */
export class RetryMessageDto {
  /** UI-11 "I have confirmed the recipient channel with the company" (must be true). */
  @ApiProperty({ example: true })
  @Equals(true, { message: 'Confirm the recipient channel before retrying.' })
  channelConfirmed!: true;
}

/** DELETE /platform/communications/templates/:templateKey/draft?rowVersion= */
export class TemplateDraftVersionQuery {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
