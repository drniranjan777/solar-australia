import { ApiProperty } from '@nestjs/swagger';
import { SIGNUP_BUSINESS_TYPES, SIGNUP_INSTALL_TYPES, SIGNUP_JOB_VOLUMES, SIGNUP_ROLES, TERMS_DOCUMENT_KINDS, WEBSITE_ENQUIRY_KINDS, WEBSITE_ENQUIRY_STATUSES } from '../../../database/schema';

export const ABN_LOOKUP_STATUSES = ['active', 'cancelled', 'not_found', 'unavailable'] as const;

export class AbnLookupResponse {
  @ApiProperty() abn!: string;
  @ApiProperty({ enum: ABN_LOOKUP_STATUSES, description: 'unavailable: the register is not connected or did not answer; nothing was verified.' }) status!: (typeof ABN_LOOKUP_STATUSES)[number];
  @ApiProperty({ type: String, nullable: true }) legalName!: string | null;
  @ApiProperty({ type: [String] }) businessNames!: string[];
  @ApiProperty({ type: Boolean, nullable: true }) gstRegistered!: boolean | null;
  @ApiProperty({ type: String, nullable: true }) state!: string | null;
  @ApiProperty({ type: String, nullable: true }) postcode!: string | null;
}

export class WebsitePlan {
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['monthly', 'annual'] }) billingCycle!: string;
  @ApiProperty({ description: 'Price per billing cycle in cents (AUD).' }) priceCents!: number;
  @ApiProperty({ type: Number, nullable: true }) userLimit!: number | null;
  @ApiProperty() includedUnits!: number;
  @ApiProperty({ type: Number, nullable: true }) pvRateCents!: number | null;
  @ApiProperty({ type: Number, nullable: true }) batteryRateCents!: number | null;
}

export class WebsiteConfigResponse {
  @ApiProperty() signupEnabled!: boolean;
  @ApiProperty({ description: 'The Australian Business Register is connected, so "Find company" can fill in details.' }) abnLookup!: boolean;
  @ApiProperty({ type: String, nullable: true }) supportEmail!: string | null;
  @ApiProperty({ description: 'Company Admin portal: company sign-in, sign-up and password reset live here.' }) companyAppUrl!: string;
  @ApiProperty({ description: 'Public website, for links from the account pages.' }) websiteUrl!: string;
  @ApiProperty() passwordMinLength!: number;
  @ApiProperty() passwordResetLinkMinutes!: number;
  @ApiProperty() signInLinkMinutes!: number;
  @ApiProperty() signupLinkHours!: number;
  @ApiProperty({ type: [WebsitePlan], nullable: true, description: 'null while website.showPlans is off.' }) plans!: WebsitePlan[] | null;
}

export class LegalDocumentResponse {
  @ApiProperty({ enum: TERMS_DOCUMENT_KINDS }) kind!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'Markdown.' }) body!: string;
  @ApiProperty() versionNo!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) effectiveFrom!: string | null;
}

export class SignupReceivedResponse {
  @ApiProperty() email!: string;
  @ApiProperty() linkHours!: number;
}

export class SignupConfirmedResponse {
  @ApiProperty() email!: string;
  @ApiProperty() tradingName!: string;
}

export class WebsiteEnquiryResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: WEBSITE_ENQUIRY_KINDS }) kind!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ enum: WEBSITE_ENQUIRY_STATUSES }) status!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) handledAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) handledByName!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty() rowVersion!: number;
}

export class WebsiteEnquiryPage {
  @ApiProperty({ type: [WebsiteEnquiryResponse] }) items!: WebsiteEnquiryResponse[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class CompanySignupResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['waiting', 'expired', 'confirmed'] }) status!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty() tradingName!: string;
  @ApiProperty() abn!: string;
  @ApiProperty() abnVerified!: boolean;
  @ApiProperty() address!: string;
  @ApiProperty({ enum: SIGNUP_BUSINESS_TYPES }) businessType!: string;
  @ApiProperty({ enum: SIGNUP_JOB_VOLUMES }) jobsPerMonth!: string;
  @ApiProperty({ enum: SIGNUP_INSTALL_TYPES, isArray: true }) installs!: string[];
  @ApiProperty() contactName!: string;
  @ApiProperty() email!: string;
  @ApiProperty() mobile!: string;
  @ApiProperty({ enum: SIGNUP_ROLES }) role!: string;
  @ApiProperty({ type: String, nullable: true }) companyId!: string | null;
  @ApiProperty({ description: 'The company exists and still has no plan.' }) needsPlan!: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
}

export class CompanySignupPage {
  @ApiProperty({ type: [CompanySignupResponse] }) items!: CompanySignupResponse[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
