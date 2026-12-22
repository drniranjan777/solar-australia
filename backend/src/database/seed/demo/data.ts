/**
 * Demo records from the specs' "Seed data worth reproducing" sections (super-admin-1/2, company-admin-1/2/3,
 * field-app-1/2). Every value here is ILLUSTRATIVE: names, emails (example.test), ABNs (synthetic,
 * checksum-valid), phone numbers (ACMA fictitious 0491 570 xxx and (03) 5550 xxxx ranges) and prices.
 * Development and staging only; never loaded into production (./guard).
 */
import type { AuState } from '../../../common/validation/au';
import type { CredentialScope, CredentialType } from '../../schema/identity';
import type { JobType } from '../../schema/_common';

// ---------------------------------------------------------------- people
export interface DemoPlatformUser {
  firstName: string;
  lastName: string;
  email: string;
  roleCode: 'platform_owner' | 'platform_admin' | 'platform_finance' | 'platform_compliance' | 'platform_support' | 'platform_viewer';
  title: string;
}

/** Super Admin users. Morgan Ellis is added so STC rules have an independent verifier (rules.publish). */
export const DEMO_PLATFORM_USERS: readonly DemoPlatformUser[] = [
  { firstName: 'Ava', lastName: 'Cooper', email: 'ava@example.test', roleCode: 'platform_owner', title: 'Administrator' },
  { firstName: 'Rory', lastName: 'Bell', email: 'rory@example.test', roleCode: 'platform_finance', title: 'Finance approver' },
  { firstName: 'Morgan', lastName: 'Ellis', email: 'morgan@example.test', roleCode: 'platform_compliance', title: 'Compliance lead' },
];

export interface DemoCredential {
  type: CredentialType;
  number: string;
  issuer?: string;
  state?: AuState;
  scope?: CredentialScope;
  expiresOn?: string;
  status: 'verified' | 'pending';
  /** Email of the verifying member (verified only). */
  verifiedBy?: string;
  verifiedOn?: string;
}

export interface DemoMember {
  firstName: string;
  lastName: string;
  email: string;
  /** E.164. */
  mobile?: string;
  roleCode: 'company_admin' | 'operations_coordinator' | 'reviewer' | 'finance' | 'installer' | 'technician' | 'designer' | 'electrician';
  jobTitle: string;
  webAccess: boolean;
  appAccess: boolean;
  credentials?: DemoCredential[];
}

export interface DemoPartner {
  kind: 'partner' | 'retailer';
  name: string;
  isDefault: boolean;
}

export interface DemoCompany {
  code: string;
  tradingName: string;
  legalName: string;
  /** Last three digits of the synthetic ABN (UI shows the ABN masked to its last 3 digits). */
  abnSuffix: string;
  state: AuState;
  timezone: string;
  status: 'invited' | 'active' | 'suspended';
  suspension?: { reason: 'payment_overdue'; at: string; note: string };
  addressLine?: string;
  suburb?: string;
  postcode?: string;
  contactEmail?: string;
  contactPhone?: string;
  billingEmail?: string;
  /** Subscription (none for an invited company). */
  plan?: { code: string; startsOn: string; endsOn: string };
  settings: Record<string, unknown>;
  /** First member is the primary admin and recovery contact. */
  members: DemoMember[];
  partners?: DemoPartner[];
}

const NINA = 'nina@example.test';

export const DEMO_COMPANIES: readonly DemoCompany[] = [
  {
    code: 'AU-042',
    tradingName: 'Bayline Solar',
    legalName: 'Bayline Solar Pty Ltd',
    abnSuffix: '042',
    state: 'VIC',
    timezone: 'Australia/Melbourne',
    status: 'active',
    addressLine: '30 Bay Road',
    suburb: 'Brighton',
    postcode: '3186',
    contactEmail: 'office@example.test',
    contactPhone: '+61355500100',
    billingEmail: 'accounts@example.test',
    plan: { code: 'growth', startsOn: '2026-01-01', endsOn: '2026-12-31' },
    settings: {
      defaultJobPrefix: 'SL',
      defaultJobType: 'PVB',
      businessHours: { start: '08:00', end: '16:00' },
      credentialExpiryWarningDays: 30,
      coesRequiredDefault: true,
    },
    partners: [
      { kind: 'partner', name: 'Southern Partners', isDefault: true },
      { kind: 'retailer', name: 'Bayline Solar', isDefault: true },
    ],
    members: [
      { firstName: 'Nina', lastName: 'Patel', email: NINA, roleCode: 'company_admin', jobTitle: 'Administrator', webAccess: true, appAccess: false },
      {
        firstName: 'Leo',
        lastName: 'Chen',
        email: 'leo@example.test',
        mobile: '+61491570007',
        roleCode: 'installer',
        jobTitle: 'Lead installer',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'cec_installer', number: 'DEMO-0192', issuer: 'Demo', scope: 'pv_battery', expiresOn: '2027-09-18', status: 'verified', verifiedBy: NINA, verifiedOn: '2026-12-15' }],
      },
      { firstName: 'Eli', lastName: 'Walsh', email: 'eli@example.test', roleCode: 'technician', jobTitle: 'Technician', webAccess: false, appAccess: true },
      {
        firstName: 'Zoe',
        lastName: 'Lin',
        email: 'zoe@example.test',
        roleCode: 'designer',
        jobTitle: 'System designer',
        webAccess: true,
        appAccess: true,
        credentials: [{ type: 'cec_designer', number: 'DEMO-0207', issuer: 'Demo', scope: 'pv_battery', expiresOn: '2027-07-10', status: 'verified', verifiedBy: NINA, verifiedOn: '2026-12-15' }],
      },
      {
        firstName: 'Jack',
        lastName: 'Smith',
        email: 'jack@example.test',
        roleCode: 'electrician',
        jobTitle: 'Electrician',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'electrical_licence', number: 'DEMO-EL-3186', issuer: 'Demo', state: 'VIC', expiresOn: '2027-01-05', status: 'verified', verifiedBy: NINA, verifiedOn: '2026-12-15' }],
      },
      {
        firstName: 'Maya',
        lastName: 'Ross',
        email: 'maya@example.test',
        roleCode: 'installer',
        jobTitle: 'Installer',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'cec_installer', number: 'DEMO-0218', issuer: 'Demo', scope: 'pv_battery', expiresOn: '2027-02-05', status: 'verified', verifiedBy: NINA, verifiedOn: '2026-12-15' }],
      },
      {
        firstName: 'Nora',
        lastName: 'Day',
        email: 'nora@example.test',
        roleCode: 'installer',
        jobTitle: 'Installer',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'cec_installer', number: 'DEMO-0225', issuer: 'Demo', scope: 'pv_battery', expiresOn: '2027-11-30', status: 'verified', verifiedBy: NINA, verifiedOn: '2026-12-15' }],
      },
      {
        firstName: 'Taylor',
        lastName: 'Green',
        email: 'taylor@example.test',
        roleCode: 'installer',
        jobTitle: 'Installer',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'cec_installer', number: 'DEMO-0231', issuer: 'Demo', scope: 'pv', expiresOn: '2028-03-31', status: 'pending' }],
      },
      {
        firstName: 'Robin',
        lastName: 'Lane',
        email: 'robin@example.test',
        roleCode: 'electrician',
        jobTitle: 'Electrician',
        webAccess: false,
        appAccess: true,
        credentials: [{ type: 'electrical_licence', number: 'DEMO-EL-3095', issuer: 'Demo', state: 'VIC', expiresOn: '2028-06-30', status: 'pending' }],
      },
      {
        firstName: 'Drew',
        lastName: 'Parker',
        email: 'drew@example.test',
        roleCode: 'designer',
        jobTitle: 'System designer',
        webAccess: true,
        appAccess: true,
        credentials: [{ type: 'cec_designer', number: 'DEMO-0244', issuer: 'Demo', scope: 'pv_battery', expiresOn: '2028-01-31', status: 'pending' }],
      },
    ],
  },
  {
    code: 'AU-041',
    tradingName: 'Westhaven Energy',
    legalName: 'Westhaven Energy Pty Ltd',
    abnSuffix: '041',
    state: 'WA',
    timezone: 'Australia/Perth',
    status: 'active',
    suburb: 'Fremantle',
    postcode: '6160',
    contactEmail: 'office.westhaven@example.test',
    billingEmail: 'accounts.westhaven@example.test',
    plan: { code: 'scale', startsOn: '2026-04-01', endsOn: '2027-03-31' },
    settings: { defaultJobPrefix: 'WH', defaultJobType: 'PV' },
    members: [{ firstName: 'Priya', lastName: 'Shah', email: 'priya@example.test', roleCode: 'company_admin', jobTitle: 'Operations manager', webAccess: true, appAccess: false }],
  },
  {
    code: 'AU-040',
    tradingName: 'Coastal Grid',
    legalName: 'Coastal Grid Pty Ltd',
    abnSuffix: '040',
    state: 'VIC',
    timezone: 'Australia/Melbourne',
    status: 'active',
    suburb: 'Geelong',
    postcode: '3220',
    contactEmail: 'office.coastal@example.test',
    billingEmail: 'accounts.coastal@example.test',
    plan: { code: 'starter', startsOn: '2025-12-22', endsOn: '2026-12-21' },
    settings: { defaultJobPrefix: 'CG', defaultJobType: 'PV' },
    members: [{ firstName: 'Sam', lastName: 'Doyle', email: 'sam@example.test', roleCode: 'company_admin', jobTitle: 'Director', webAccess: true, appAccess: false }],
  },
  {
    code: 'AU-039',
    tradingName: 'Pacific Rooftops',
    legalName: 'Pacific Rooftops Pty Ltd',
    abnSuffix: '039',
    state: 'NSW',
    timezone: 'Australia/Sydney',
    status: 'active',
    suburb: 'Parramatta',
    postcode: '2150',
    contactEmail: 'office.pacific@example.test',
    billingEmail: 'accounts.pacific@example.test',
    plan: { code: 'growth', startsOn: '2026-02-01', endsOn: '2027-01-31' },
    settings: { defaultJobPrefix: 'PR', defaultJobType: 'PVB' },
    members: [{ firstName: 'Hannah', lastName: 'Lee', email: 'hannah@example.test', roleCode: 'company_admin', jobTitle: 'Administrator', webAccess: true, appAccess: false }],
  },
  {
    code: 'AU-038',
    tradingName: 'Cedar Electric',
    legalName: 'Cedar Electric Pty Ltd',
    abnSuffix: '038',
    state: 'QLD',
    timezone: 'Australia/Brisbane',
    status: 'suspended',
    suspension: { reason: 'payment_overdue', at: '2026-12-01T09:00:00+10:00', note: 'Subscription lapsed on 30 Nov 2026 with an unpaid renewal.' },
    suburb: 'Toowoomba',
    postcode: '4350',
    contactEmail: 'office.cedar@example.test',
    billingEmail: 'accounts.cedar@example.test',
    plan: { code: 'growth', startsOn: '2025-12-01', endsOn: '2026-11-30' },
    settings: { defaultJobPrefix: 'CE', defaultJobType: 'PV' },
    members: [{ firstName: 'Marcus', lastName: 'Webb', email: 'marcus@example.test', roleCode: 'company_admin', jobTitle: 'Owner', webAccess: true, appAccess: false }],
  },
  {
    code: 'AU-037',
    tradingName: 'Grove Energy',
    legalName: 'Grove Energy Pty Ltd',
    abnSuffix: '037',
    state: 'VIC',
    timezone: 'Australia/Melbourne',
    status: 'active',
    suburb: 'Ballarat',
    postcode: '3350',
    contactEmail: 'office.grove@example.test',
    billingEmail: 'accounts.grove@example.test',
    plan: { code: 'scale', startsOn: '2026-06-01', endsOn: '2027-05-31' },
    settings: { defaultJobPrefix: 'GE', defaultJobType: 'PVB' },
    members: [{ firstName: 'Ella', lastName: 'Brooks', email: 'ella@example.test', roleCode: 'company_admin', jobTitle: 'Operations lead', webAccess: true, appAccess: false }],
  },
  {
    // UI-folder sample of a company still waiting for its primary admin to accept (S03 "Invited").
    code: 'AU-043',
    tradingName: 'Demo Renewables',
    legalName: 'Demo Renewables Pty Ltd',
    abnSuffix: '043',
    state: 'SA',
    timezone: 'Australia/Adelaide',
    status: 'invited',
    suburb: 'Adelaide',
    postcode: '5000',
    contactEmail: 'office.renewables@example.test',
    settings: { defaultJobPrefix: 'DR' },
    members: [],
  },
];

// ---------------------------------------------------------------- customers and sites (Bayline Solar)
export interface DemoCustomer {
  firstName: string;
  lastName: string;
  email?: string;
  mobile?: string;
  phone?: string;
  preferredChannel?: 'email' | 'sms' | 'phone';
  site: {
    streetNumber: string;
    streetName: string;
    streetType: string;
    suburb: string;
    state: AuState;
    postcode: string;
    accessNotes?: string;
    /** Confirmed pin (version 1). */
    pin?: { latitude: number; longitude: number };
  };
}

export const DEMO_CUSTOMERS: Readonly<Record<string, readonly DemoCustomer[]>> = {
  'AU-042': [
    {
      firstName: 'Amelia',
      lastName: 'Park',
      email: 'amelia@example.test',
      mobile: '+61491570006',
      phone: '+61355500110',
      preferredChannel: 'email',
      site: {
        streetNumber: '18',
        streetName: 'Linden',
        streetType: 'Road',
        suburb: 'Brighton',
        state: 'VIC',
        postcode: '3186',
        accessNotes: 'Access via the side gate. Keep driveway clear.',
        pin: { latitude: -37.90923, longitude: 144.992315 },
      },
    },
    { firstName: 'James', lastName: 'Reid', email: 'james@example.test', mobile: '+61491570008', site: { streetNumber: '8', streetName: 'Hill', streetType: 'Street', suburb: 'Preston', state: 'VIC', postcode: '3072' } },
    { firstName: 'Olivia', lastName: 'Ford', email: 'olivia@example.test', mobile: '+61491570009', site: { streetNumber: '7', streetName: 'Cypress', streetType: 'Road', suburb: 'Kew', state: 'VIC', postcode: '3101' } },
    { firstName: 'Harper', lastName: 'Tran', email: 'harper@example.test', mobile: '+61491570010', site: { streetNumber: '45', streetName: 'River', streetType: 'Street', suburb: 'Elwood', state: 'VIC', postcode: '3184' } },
    { firstName: 'Mason', lastName: 'Drew', email: 'mason@example.test', mobile: '+61491570011', site: { streetNumber: '2', streetName: 'Fleet', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186' } },
    { firstName: 'Mia', lastName: 'Chen', site: { streetNumber: '9', streetName: 'Oak', streetType: 'Street', suburb: 'Hawthorn', state: 'VIC', postcode: '3122' } },
  ],
};

// ---------------------------------------------------------------- plans and rate versions
export interface DemoPlanVersion {
  versionNo: number;
  status: 'draft' | 'scheduled' | 'active' | 'archived';
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  userLimit: number | null;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  creditUnitPriceCents: number | null;
  eligibleJobTypes: JobType[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  /** Email of the author / publisher. */
  author: string;
  changeNote: string | null;
}

export interface DemoPlan {
  code: string;
  name: string;
  description: string;
  sortOrder: number;
  versions: DemoPlanVersion[];
}

const AVA = 'ava@example.test';
const RORY = 'rory@example.test';

export const DEMO_PLANS: readonly DemoPlan[] = [
  {
    code: 'starter',
    name: 'Starter',
    description: 'Small installers: PV only, monthly.',
    sortOrder: 10,
    versions: [
      { versionNo: 1, status: 'active', billingCycle: 'monthly', userLimit: 5, pvRateCents: 50, batteryRateCents: 50, creditUnitPriceCents: 50, eligibleJobTypes: ['PV'], effectiveFrom: '2025-07-01', effectiveTo: null, author: AVA, changeNote: 'Pilot pricing.' },
    ],
  },
  {
    code: 'growth',
    name: 'Growth',
    description: 'Growing installers: PV and PV + battery, annual.',
    sortOrder: 20,
    versions: [
      { versionNo: 2, status: 'archived', billingCycle: 'annual', userLimit: 25, pvRateCents: 45, batteryRateCents: 45, creditUnitPriceCents: 45, eligibleJobTypes: ['PV', 'PVB'], effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30', author: RORY, changeNote: 'Pilot pricing for 2026.' },
      { versionNo: 3, status: 'active', billingCycle: 'annual', userLimit: 25, pvRateCents: 40, batteryRateCents: 40, creditUnitPriceCents: 40, eligibleJobTypes: ['PV', 'PVB'], effectiveFrom: '2026-07-01', effectiveTo: '2026-12-31', author: AVA, changeNote: 'Rate reduced to 40 cents per STC.' },
      { versionNo: 4, status: 'scheduled', billingCycle: 'annual', userLimit: 25, pvRateCents: 40, batteryRateCents: 40, creditUnitPriceCents: 40, eligibleJobTypes: ['PV', 'PVB'], effectiveFrom: '2027-01-01', effectiveTo: null, author: AVA, changeNote: 'Rates held for 2027.' },
    ],
  },
  {
    code: 'scale',
    name: 'Scale',
    description: 'High-volume installers: PV and PV + battery, annual.',
    sortOrder: 30,
    versions: [
      { versionNo: 1, status: 'active', billingCycle: 'annual', userLimit: 100, pvRateCents: 35, batteryRateCents: 35, creditUnitPriceCents: 35, eligibleJobTypes: ['PV', 'PVB'], effectiveFrom: '2025-07-01', effectiveTo: null, author: AVA, changeNote: 'Pilot pricing.' },
    ],
  },
  {
    code: 'trial',
    name: 'Trial',
    description: 'Evaluation plan; rate to be confirmed.',
    sortOrder: 40,
    versions: [
      { versionNo: 1, status: 'draft', billingCycle: 'monthly', userLimit: 5, pvRateCents: null, batteryRateCents: null, creditUnitPriceCents: null, eligibleJobTypes: ['PV', 'PVB'], effectiveFrom: null, effectiveTo: null, author: AVA, changeNote: null },
    ],
  },
];

// ---------------------------------------------------------------- credits
export interface DemoLedgerEntry {
  reference: string;
  companyCode: string;
  entryType: 'opening' | 'grant' | 'adjustment';
  units: number;
  description: string;
  reason?: string;
  createdAt: string;
  createdBy: string;
  approvedBy?: string;
  /** Credit adjustment this entry settles. */
  adjustmentReference?: string;
}

export interface DemoCreditAdjustment {
  reference: string;
  companyCode: string;
  units: number;
  reasonCode: string;
  reason: string;
  requestedBy: string;
  secondReviewer: string;
  requestedAt: string;
  decision?: { at: string; note: string };
}

export const DEMO_CREDIT_ADJUSTMENTS: readonly DemoCreditAdjustment[] = [
  {
    reference: 'CS-1799',
    companyCode: 'AU-042',
    units: 20,
    reasonCode: 'goodwill',
    reason: 'Pilot onboarding credits agreed with the company.',
    requestedBy: AVA,
    secondReviewer: RORY,
    requestedAt: '2026-12-17T10:40:00+11:00',
    decision: { at: '2026-12-17T11:52:00+11:00', note: 'Checked against the onboarding agreement.' },
  },
  {
    reference: 'CS-1834',
    companyCode: 'AU-042',
    units: 20,
    reasonCode: 'reconciliation',
    reason: 'Duplicate reservation released after reconciliation',
    requestedBy: AVA,
    secondReviewer: RORY,
    requestedAt: '2026-12-17T13:20:00+11:00',
  },
];

export const DEMO_LEDGER_ENTRIES: readonly DemoLedgerEntry[] = [
  { reference: 'CL-DEMO-0001', companyCode: 'AU-042', entryType: 'opening', units: 60, description: 'Opening credit balance', createdAt: '2026-01-01T09:00:00+11:00', createdBy: AVA },
  { reference: 'CL-DEMO-0002', companyCode: 'AU-042', entryType: 'adjustment', units: 20, description: 'Credit adjustment CS-1799', reason: 'Pilot onboarding credits agreed with the company.', createdAt: '2026-12-17T11:52:00+11:00', createdBy: AVA, approvedBy: RORY, adjustmentReference: 'CS-1799' },
  { reference: 'CL-DEMO-0003', companyCode: 'AU-041', entryType: 'grant', units: 500, description: 'Pilot onboarding grant', reason: 'Prepaid credits included in the pilot agreement.', createdAt: '2026-04-01T09:00:00+08:00', createdBy: AVA, approvedBy: RORY },
  { reference: 'CL-DEMO-0004', companyCode: 'AU-037', entryType: 'opening', units: 120, description: 'Opening credit balance', createdAt: '2026-06-01T09:00:00+10:00', createdBy: AVA },
];

/** ABN with the given 3-digit suffix and a valid checksum (ATO algorithm), deterministic. */
export function syntheticAbn(suffix: string): string {
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  for (let n = 0; n < 1_000_000; n++) {
    const candidate = `51${String(n).padStart(6, '0')}${suffix}`;
    const digits = candidate.split('').map(Number);
    digits[0] -= 1;
    if (digits.reduce((sum, d, i) => sum + d * weights[i], 0) % 89 === 0) return candidate;
  }
  throw new Error(`No checksum-valid ABN ends in ${suffix}`);
}
