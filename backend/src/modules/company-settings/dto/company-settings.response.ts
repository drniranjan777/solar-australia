import { ApiProperty } from '@nestjs/swagger';
import { AU_STATES } from '../../../common/validation/au';
import { COMPANY_PARTNER_KINDS, CUSTOMER_UPDATE_CHANNELS, JOB_TYPE_CODES, MESSAGE_CHANNELS } from '../../../database/schema';
import { COMPANY_INTEGRATION_STATUSES } from '../company-settings.constants';

export class OptionItem {
  @ApiProperty({ example: 'VIC' })
  value!: string;

  @ApiProperty({ example: 'Victoria' })
  label!: string;
}

export class PartnerOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Southern Partners' })
  name!: string;

  @ApiProperty({ enum: ['active', 'inactive'] })
  status!: 'active' | 'inactive';

  @ApiProperty()
  isDefault!: boolean;
}

export class CompanyProfile {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'AU-042' })
  code!: string;

  @ApiProperty({ example: 'Bayline Solar' })
  tradingName!: string;

  @ApiProperty({ description: 'Platform-managed; shown read-only.', example: 'Bayline Solar Pty Ltd' })
  legalName!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Platform-managed; formatted "51 824 753 556".' })
  abn!: string | null;

  @ApiProperty({ enum: AU_STATES })
  state!: string;

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;

  @ApiProperty({ type: String, nullable: true })
  officeEmail!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'E.164, e.g. +61355500100.' })
  phoneE164!: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine!: string | null;

  @ApiProperty({ type: String, nullable: true })
  suburb!: string | null;

  @ApiProperty({ type: String, nullable: true })
  postcode!: string | null;

  @ApiProperty({ type: String, nullable: true, description: '"30 Bay Road, Brighton VIC 3186" or null.' })
  officeAddress!: string | null;

  @ApiProperty({ enum: CUSTOMER_UPDATE_CHANNELS })
  customerUpdateChannels!: string;

  @ApiProperty({ type: String, nullable: true })
  contactName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  billingName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  billingEmail!: string | null;

  @ApiProperty({ type: String, nullable: true })
  website!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Active default retailer.' })
  retailerId!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uuid', description: 'Active default authorised partner.' })
  defaultPartnerId!: string | null;

  @ApiProperty({ description: 'Company rowVersion (send back on every company PATCH).' })
  rowVersion!: number;
}

export class CompanyBranding {
  @ApiProperty()
  hasLogo!: boolean;

  @ApiProperty({ type: String, nullable: true, description: 'Short-lived signed link to the logo.' })
  logoUrl!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  logoUrlExpiresAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  logoSha256!: string | null;
}

export class CompanyDefaults {
  @ApiProperty({ enum: JOB_TYPE_CODES, nullable: true })
  defaultJobType!: string | null;

  @ApiProperty()
  coesRequiredDefault!: boolean;

  @ApiProperty({ type: Number, nullable: true, description: 'Company override; null = platform default.' })
  credentialExpiryWarningDays!: number | null;

  @ApiProperty({ description: 'Platform default (team.credentialExpiringSoonDays).' })
  platformCredentialExpiryWarningDays!: number;

  @ApiProperty()
  fieldShareTeamPhone!: boolean;

  @ApiProperty({ type: () => BusinessHoursView, nullable: true, description: 'Null until set: C31 shows "Business hours not set" and C07 asks for the arrival time.' })
  businessHours!: BusinessHoursView | null;
}

export class BusinessHoursView {
  @ApiProperty({ example: '08:00' }) start!: string;
  @ApiProperty({ example: '16:00' }) end!: string;
}

export class SubscriptionSummary {
  @ApiProperty({ example: 'Growth' })
  planName!: string;

  @ApiProperty({ enum: ['scheduled', 'active', 'expired'] })
  status!: string;

  @ApiProperty({ format: 'date', example: '2026-01-01' })
  startsOn!: string;

  @ApiProperty({ format: 'date', example: '2026-12-31' })
  endsOn!: string;

  @ApiProperty({ type: Number, nullable: true, description: 'PV service fee per STC in whole cents.' })
  pvRateCents!: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Battery service fee per STC in whole cents.' })
  batteryRateCents!: number | null;
}

export class JobTypeOption {
  @ApiProperty({ enum: JOB_TYPE_CODES })
  value!: string;

  @ApiProperty({ example: 'Solar PV' })
  label!: string;

  @ApiProperty({ description: 'Enabled by the platform; disabled types cannot be chosen.' })
  enabled!: boolean;
}

export class SettingsOptions {
  @ApiProperty({ type: [OptionItem] })
  states!: OptionItem[];

  @ApiProperty({ type: [String], example: ['Australia/Sydney'] })
  timezones!: string[];

  @ApiProperty({ type: Object, description: 'State → default IANA zone (pre-selected when the state changes).', example: { VIC: 'Australia/Melbourne' } })
  stateTimezones!: Record<string, string>;

  @ApiProperty({ type: [OptionItem] })
  customerUpdateChannels!: OptionItem[];

  @ApiProperty({ type: [PartnerOption] })
  retailers!: PartnerOption[];

  @ApiProperty({ type: [PartnerOption] })
  partners!: PartnerOption[];

  @ApiProperty({ type: [JobTypeOption] })
  jobTypes!: JobTypeOption[];
}

/** GET /company/settings */
export class CompanySettingsResponse {
  @ApiProperty({ type: CompanyProfile })
  profile!: CompanyProfile;

  @ApiProperty({ type: CompanyBranding })
  branding!: CompanyBranding;

  @ApiProperty({ type: CompanyDefaults })
  defaults!: CompanyDefaults;

  @ApiProperty({ type: SubscriptionSummary, nullable: true })
  subscription!: SubscriptionSummary | null;

  @ApiProperty({ example: 'AUD', description: 'Fixed to AUD (BRD p13).' })
  currency!: string;

  @ApiProperty({ type: String, nullable: true, description: 'platform.supportEmail for "Email the platform operator" (C29); null hides the link.' })
  platformSupportEmail!: string | null;

  @ApiProperty({ description: 'The caller holds settings.manage (fields editable).' })
  canManage!: boolean;

  @ApiProperty({ type: SettingsOptions })
  options!: SettingsOptions;
}

export class NotificationPolicyItem {
  @ApiProperty({ example: 'task_due' })
  eventKey!: string;

  @ApiProperty({ example: 'Due tasks' })
  label!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ example: 'job' })
  category!: string;

  @ApiProperty({ example: 'field_staff' })
  audience!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true })
  channels!: string[];

  @ApiProperty({ enum: MESSAGE_CHANNELS, isArray: true, description: 'Channels the platform template supports.' })
  availableChannels!: string[];

  @ApiProperty({ description: 'The rule takes a lead time ("When"), e.g. due-task reminders.' })
  supportsLeadTime!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  leadTimeMinutes!: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'One hour before' })
  leadTimeLabel!: string | null;

  @ApiProperty({ example: 'Push and email' })
  summary!: string;

  @ApiProperty({ description: 'Locked by the platform (cannot be turned off or changed).' })
  locked!: boolean;

  @ApiProperty({ description: 'The platform has turned the trigger off for everyone.' })
  platformDisabled!: boolean;

  @ApiProperty({ description: 'false = the platform defaults apply (no company row yet).' })
  customised!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  rowVersion!: number | null;
}

export class NotificationPolicyList {
  @ApiProperty({ type: [NotificationPolicyItem] })
  items!: NotificationPolicyItem[];

  @ApiProperty({ type: [OptionItem], description: 'Lead-time choices (value = minutes).' })
  leadTimes!: OptionItem[];
}

export class IntegrationStatusItem {
  @ApiProperty({ example: 'maps_geocoding' })
  key!: string;

  @ApiProperty({ example: 'Maps / geocoding' })
  label!: string;

  @ApiProperty({ example: 'map' })
  icon!: string;

  @ApiProperty({ enum: COMPANY_INTEGRATION_STATUSES })
  status!: string;

  @ApiProperty({ description: 'Sandbox (test) mode on at least one provider behind the row.' })
  sandbox!: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'Some features are running in a reduced mode.' })
  message!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  checkedAt!: string | null;
}

export class IntegrationStatusList {
  @ApiProperty({ type: [IntegrationStatusItem] })
  items!: IntegrationStatusItem[];

  @ApiProperty({ example: 'Australia/Melbourne' })
  timezone!: string;
}

export class CompanyPartnerItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: COMPANY_PARTNER_KINDS })
  kind!: string;

  @ApiProperty({ example: 'Solar retailer' })
  kindLabel!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  abn!: string | null;

  @ApiProperty({ type: String, nullable: true })
  contactEmail!: string | null;

  @ApiProperty({ type: String, nullable: true })
  contactPhone!: string | null;

  @ApiProperty({ enum: ['active', 'inactive'] })
  status!: string;

  @ApiProperty()
  isDefault!: boolean;

  @ApiProperty({ description: 'Jobs that name this partner or retailer.' })
  jobCount!: number;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  deactivatedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

export class CompanyPartnerList {
  @ApiProperty({ type: [CompanyPartnerItem] })
  items!: CompanyPartnerItem[];
}

/** GET /company/platform-contact: how members reach the platform operator (C29 "Model not listed?"). */
export class PlatformContactResponse {
  @ApiProperty({ type: String, nullable: true, example: 'support@example.test', description: 'platform.supportEmail; null hides the link.' })
  supportEmail!: string | null;

  @ApiProperty({ example: 'Solara' })
  platformName!: string;

  @ApiProperty({ example: 'Bayline Solar', description: 'Used in the email subject "Model request – {company}".' })
  companyName!: string;
}
