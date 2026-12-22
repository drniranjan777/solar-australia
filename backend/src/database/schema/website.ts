import { sql } from 'drizzle-orm';
import { boolean, check, index, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, rowVersion, table, tstz, updatedAt } from './_common';
import { companies, users } from './identity';

/*
 * Public website (website/): company sign-ups waiting for email confirmation, and demo and contact requests.
 * Both tables are platform-only (RLS): the public endpoints write in system scope, Super Admin reads them.
 */

export const SIGNUP_BUSINESS_TYPES = ['installer', 'retailer', 'electrical_contractor', 'builder', 'stc_agent', 'other'] as const;
export type SignupBusinessType = (typeof SIGNUP_BUSINESS_TYPES)[number];

export const SIGNUP_JOB_VOLUMES = ['under_20', '20_50', '51_100', 'over_100'] as const;
export type SignupJobVolume = (typeof SIGNUP_JOB_VOLUMES)[number];

export const SIGNUP_INSTALL_TYPES = ['solar_pv', 'batteries', 'water_heaters'] as const;
export type SignupInstallType = (typeof SIGNUP_INSTALL_TYPES)[number];

export const SIGNUP_ROLES = ['owner', 'operations_manager', 'office_administrator', 'compliance_manager', 'other'] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

/** Terms the person agreed to on the form; recorded as terms_acceptances when the company is created. */
export interface SignupTerms {
  documentId: string;
  bodySha256: string;
}

/** A company account requested on the website. The company is created only when the emailed link is confirmed. */
export const companySignups = table(
  'company_signups',
  {
    id: pk(),
    /** sha256 of the emailed confirmation token (single use). */
    tokenHash: text().notNull(),
    expiresAt: tstz().notNull(),
    confirmedAt: tstz(),
    /** Set when confirmed. */
    createdCompanyId: uuid().references(() => companies.id),
    legalName: text().notNull(),
    tradingName: text().notNull(),
    abn: text().notNull(),
    /** True when the ABN Lookup service answered "active" at sign-up. */
    abnVerified: boolean().notNull().default(false),
    addressLine: text().notNull(),
    suburb: text().notNull(),
    state: text().notNull(),
    postcode: text().notNull(),
    businessType: text({ enum: SIGNUP_BUSINESS_TYPES }).notNull(),
    jobsPerMonth: text({ enum: SIGNUP_JOB_VOLUMES }).notNull(),
    installs: jsonb().$type<SignupInstallType[]>().notNull(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    /** Lower case. */
    email: text().notNull(),
    /** Contact number (E.164). Never becomes a sign-in identifier: it is not verified. */
    mobile: text().notNull(),
    role: text({ enum: SIGNUP_ROLES }).notNull(),
    /** Cleared once the company is created. */
    passwordHash: text(),
    acceptedTerms: jsonb().$type<SignupTerms[]>().notNull().default([]),
    ip: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('company_signups_token_uq').on(t.tokenHash),
    index('company_signups_created_idx').on(t.createdAt),
    index('company_signups_email_idx').on(t.email),
    check('company_signups_confirmed_ck', sql`(${t.confirmedAt} is null) = (${t.createdCompanyId} is null)`),
    check('company_signups_abn_ck', sql`${t.abn} ~ '^[0-9]{11}$'`),
  ],
);

export const WEBSITE_ENQUIRY_KINDS = ['demo', 'contact'] as const;
export type WebsiteEnquiryKind = (typeof WEBSITE_ENQUIRY_KINDS)[number];
export const WEBSITE_ENQUIRY_STATUSES = ['new', 'handled'] as const;
export type WebsiteEnquiryStatus = (typeof WEBSITE_ENQUIRY_STATUSES)[number];

/** "Book a demo" and "Contact us" requests. */
export const websiteEnquiries = table(
  'website_enquiries',
  {
    id: pk(),
    kind: text({ enum: WEBSITE_ENQUIRY_KINDS }).notNull(),
    fullName: text().notNull(),
    email: text().notNull(),
    /** E.164. */
    phone: text(),
    message: text(),
    status: text({ enum: WEBSITE_ENQUIRY_STATUSES }).notNull().default('new'),
    handledBy: uuid().references(() => users.id),
    handledAt: tstz(),
    note: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('website_enquiries_status_idx').on(t.status, t.createdAt),
    check('website_enquiries_handled_ck', sql`(${t.status} = 'handled') = (${t.handledAt} is not null)`),
  ],
);
