import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PagedResponse } from '../../../../common/http/pagination';
import {
  INTEGRATION_HEALTH_STATUSES,
  INTEGRATION_STATUSES,
  MESSAGE_CHANNELS,
  MESSAGE_RECIPIENT_TYPES,
  NOTIFICATION_AUDIENCES,
  NOTIFICATION_TIMINGS,
  PAYMENT_MODES,
} from '../../../../database/schema';
import { SMS_PROVIDER_OPTIONS, SMTP_SECURITY_OPTIONS } from './communications.dto';

/** S17/UI-11 delivery pill values: pending is the stored "queued". */
export const MESSAGE_DISPLAY_STATUSES = ['pending', 'sending', 'sent', 'delivered', 'retry', 'failed', 'cancelled'] as const;

/** S17 "Last delivery" pill: Sent · Retry · Failed · Not sent yet · Off. */
export const RULE_DELIVERY_STATES = ['sent', 'retry', 'failed', 'pending', 'not_sent', 'off'] as const;

export class CommunicationsOption {
  @ApiProperty({ example: 'sandbox' })
  value!: string;

  @ApiProperty({ example: 'Sandbox' })
  label!: string;
}

export class SecretStateView {
  /** A value is stored. */
  @ApiProperty()
  configured!: boolean;

  /** Last four characters for "•••••••• 4281". */
  @ApiPropertyOptional({ type: String, nullable: true, example: '4281' })
  last4!: string | null;
}

export class ChannelTestResultView {
  @ApiProperty()
  ok!: boolean;

  /** Redacted outcome. */
  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'MSG-922' })
  messageReference!: string | null;
}

/** Shared state of one channel row in integration_settings. */
export class ChannelStateView {
  /** Active environment (sandbox or live); null until saved. */
  @ApiPropertyOptional({ enum: PAYMENT_MODES, nullable: true })
  environment!: string | null;

  /** not_configured until saved; untested until a test message is sent; connected or error after it. */
  @ApiProperty({ enum: INTEGRATION_STATUSES })
  configStatus!: string;

  @ApiProperty({ enum: INTEGRATION_HEALTH_STATUSES })
  healthStatus!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastTestedAt!: string | null;

  @ApiPropertyOptional({ type: ChannelTestResultView, nullable: true })
  lastTestResult!: ChannelTestResultView | null;

  @ApiProperty({ type: SecretStateView })
  apiKey!: SecretStateView;

  /** 0 when nothing is stored yet. */
  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class EmailSettingsView extends ChannelStateView {
  @ApiPropertyOptional({ type: String, nullable: true, example: 'smtp.example.test' })
  smtpHost!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 587 })
  smtpPort!: number | null;

  @ApiPropertyOptional({ enum: SMTP_SECURITY_OPTIONS, nullable: true })
  smtpSecurity!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '{company} via Solara' })
  senderNamePattern!: string | null;

  /** Pattern rendered with a sample company ("Bayline via Solara"). */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Bayline Solar via Solara' })
  senderNameExample!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'jobs@example.test' })
  fromAddress!: string | null;

  /** SPF/DKIM state of the sending domain ("Domain verified" / "Domain verification pending"). */
  @ApiProperty({ enum: ['verified', 'pending', 'failed'] })
  domainStatus!: string;

  /** Host, port, security, sender and from address are stored (and the key when the environment is live). */
  @ApiProperty()
  configured!: boolean;
}

export class SmsSettingsView extends ChannelStateView {
  @ApiProperty({ enum: SMS_PROVIDER_OPTIONS })
  provider!: string;

  @ApiProperty({ example: 'Sandbox' })
  providerLabel!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Solara' })
  senderId!: string | null;

  @ApiProperty()
  configured!: boolean;
}

/** "Send a test message" recipient: the signed-in administrator's own contacts, masked. */
export class TestRecipientView {
  @ApiPropertyOptional({ type: String, nullable: true, example: 'a•••@example.test' })
  email!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '+61 4•• ••• 821' })
  mobile!: string | null;

  /** Registered devices with a push token. */
  @ApiProperty({ example: 0 })
  pushDevices!: number;
}

/** GET /platform/communications/settings */
export class CommunicationSettingsView {
  @ApiProperty({ type: EmailSettingsView })
  email!: EmailSettingsView;

  @ApiProperty({ type: SmsSettingsView })
  sms!: SmsSettingsView;

  @ApiProperty({ type: [CommunicationsOption] })
  smsProviders!: CommunicationsOption[];

  @ApiProperty({ type: [CommunicationsOption] })
  smtpSecurityOptions!: CommunicationsOption[];

  @ApiProperty({ type: TestRecipientView })
  testRecipient!: TestRecipientView;

  /** The caller holds platform.communications.manage (read-only page otherwise). */
  @ApiProperty()
  canManage!: boolean;
}

/** 202 of POST /platform/communications/test */
export class TestMessageQueued {
  @ApiProperty({ example: 'MSG-922' })
  messageReference!: string;

  @ApiProperty({ format: 'uuid' })
  messageId!: string;

  @ApiProperty({ enum: MESSAGE_CHANNELS })
  channel!: string;

  /** Masked recipient. */
  @ApiProperty({ example: 'a•••@example.test' })
  recipient!: string;
}

/** One S17 "Delivery rules" row. */
export class DeliveryRuleView {
  @ApiProperty({ example: 'correction_request' })
  triggerKey!: string;

  @ApiProperty({ example: 'Correction request' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: NOTIFICATION_AUDIENCES })
  audience!: string;

  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true })
  channels!: string[];

  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true })
  supportedChannels!: string[];

  /** "Push and email". */
  @ApiProperty({ example: 'Push and email' })
  channelsLabel!: string;

  @ApiProperty({ enum: NOTIFICATION_TIMINGS })
  timing!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  timingHours!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  remindEveryHours!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  maxReminders!: number | null;

  @ApiProperty({ type: [Number] })
  daysBefore!: number[];

  /** "Immediate", "1 hour before due", "Every 24 hours until signed (max 3)". */
  @ApiProperty({ example: 'Immediate' })
  timingLabel!: string;

  @ApiProperty()
  enabled!: boolean;

  /** Cannot be turned off (correction request, signature request, user invitation, payment receipt). */
  @ApiProperty()
  locked!: boolean;

  @ApiProperty()
  companyConfigurable!: boolean;

  @ApiProperty({ example: 'correction_request' })
  templateKey!: string;

  @ApiProperty({ example: 'Return for correction' })
  templateName!: string;

  /** Latest delivery state for the trigger. */
  @ApiProperty({ enum: RULE_DELIVERY_STATES })
  lastDelivery!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastDeliveryAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'MSG-921' })
  lastDeliveryReference!: string | null;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class DeliveryRuleList {
  @ApiProperty({ type: [DeliveryRuleView] })
  items!: DeliveryRuleView[];
}

/** Content of one template version (S17-A). */
export class TemplateVersionView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 3 })
  versionNo!: number;

  @ApiProperty({ enum: ['draft', 'published', 'archived'] })
  status!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  smsText!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  pushText!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  ctaLabel!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  changeNote!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  authorName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  publishedByName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  publishedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class TemplateVariableView {
  /** Name without braces ("recipient.first_name"). */
  @ApiProperty({ example: 'recipient.first_name' })
  name!: string;

  /** Text to insert ("{{recipient.first_name}}"). */
  @ApiProperty({ example: '{{recipient.first_name}}' })
  token!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Leo' })
  sample!: string | null;
}

/** GET /platform/communications/templates/:templateKey */
export class TemplateDetail {
  @ApiProperty({ example: 'correction_request' })
  key!: string;

  @ApiProperty({ example: 'Return for correction' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: NOTIFICATION_AUDIENCES })
  audience!: string;

  @ApiProperty({ type: [TemplateVariableView] })
  variables!: TemplateVariableView[];

  @ApiProperty()
  allowsSigningLink!: boolean;

  @ApiProperty()
  hasCta!: boolean;

  @ApiProperty()
  usesPersonalData!: boolean;

  /** Channels of the rules that use the template (SMS text shown only when a rule includes SMS). */
  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true })
  channels!: string[];

  /** Names of the delivery rules that use the template. */
  @ApiProperty({ type: [String] })
  usedBy!: string[];

  @ApiPropertyOptional({ type: TemplateVersionView, nullable: true })
  published!: TemplateVersionView | null;

  @ApiPropertyOptional({ type: TemplateVersionView, nullable: true })
  draft!: TemplateVersionView | null;

  @ApiProperty()
  canManage!: boolean;
}

export class TemplateProblem {
  /** Field the problem is in (title, body, smsText, pushText, ctaLabel). */
  @ApiProperty({ example: 'body' })
  field!: string;

  @ApiProperty({ example: 'Unknown variable {{customer.name}}' })
  message!: string;
}

/** Rendered preview (S17 "Template preview", S17-A). */
export class TemplatePreview {
  /** Template name shown as the eyebrow. */
  @ApiProperty({ example: 'Return for correction' })
  eyebrow!: string;

  @ApiProperty({ example: 'One battery serial is missing' })
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  smsText!: string | null;

  /** Characters and SMS parts of the rendered SMS text. */
  @ApiPropertyOptional({ type: Number, nullable: true })
  smsLength!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  smsParts!: number | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  pushText!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Review task' })
  ctaLabel!: string | null;

  /** "App notification and email". */
  @ApiProperty({ example: 'App notification and email' })
  channelsLabel!: string;

  /** The template uses personal variables (no "• no personal site data" suffix). */
  @ApiProperty()
  personalData!: boolean;

  /** Which version was rendered: draft, published or unsaved. */
  @ApiProperty({ enum: ['draft', 'published', 'unsaved'] })
  source!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  versionNo!: number | null;

  @ApiProperty({ type: [TemplateProblem] })
  problems!: TemplateProblem[];
}

/** One UI-11 message log row (redacted). */
export class MessageLogItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MSG-921' })
  reference!: string;

  @ApiProperty({ format: 'date-time' })
  queuedAt!: string;

  /** Redacted rendered subject (no personal data). */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Evidence review required' })
  subject!: string | null;

  @ApiProperty({ example: 'correction_request' })
  templateKey!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Correction request' })
  triggerName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  companyId!: string | null;

  /** Trading name, or null for platform messages. */
  @ApiPropertyOptional({ type: String, nullable: true, example: 'Grove Energy' })
  companyName!: string | null;

  @ApiProperty({ enum: MESSAGE_CHANNELS })
  channel!: string;

  @ApiProperty({ enum: MESSAGE_RECIPIENT_TYPES })
  recipientType!: string;

  @ApiProperty({ example: '+61 4•• ••• 821' })
  recipientMasked!: string;

  @ApiProperty({ example: 2 })
  attempts!: number;

  @ApiProperty({ example: 5 })
  maxAttempts!: number;

  @ApiProperty({ enum: MESSAGE_DISPLAY_STATUSES })
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastErrorCode!: string | null;

  /** Redacted provider error. */
  @ApiPropertyOptional({ type: String, nullable: true })
  lastError!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  nextAttemptAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  sentAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  failedAt!: string | null;

  @ApiProperty()
  isTest!: boolean;

  /** The message carries a customer signing link (never shown here). */
  @ApiProperty()
  carriesSigningLink!: boolean;

  @ApiProperty({ example: 0 })
  manualRetryCount!: number;

  /** Failed, bounced or cancelled messages may be retried by holders of platform.communications.manage. */
  @ApiProperty()
  canRetry!: boolean;
}

export class MessageLogPage extends PagedResponse<MessageLogItem> {
  @ApiProperty({ type: [MessageLogItem] })
  items!: MessageLogItem[];
}

export class MessageCompanyOption {
  @ApiProperty({ example: 'platform' })
  value!: string;

  @ApiProperty({ example: 'Platform messages' })
  label!: string;
}

/** Filter options for the message log. */
export class MessageLogOptions {
  @ApiProperty({ type: [MessageCompanyOption] })
  companies!: MessageCompanyOption[];
}

/** 202 of POST /platform/notification-messages/:messageId/retry */
export class MessageRetryQueued {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MSG-921' })
  reference!: string;

  @ApiProperty({ enum: MESSAGE_DISPLAY_STATUSES })
  status!: string;

  @ApiProperty({ example: 1 })
  manualRetryCount!: number;
}
