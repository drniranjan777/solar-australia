/*
 * Wizard validation catalogue (company-admin-1 §0.9). Pure: the service gathers the context and this
 * module decides. Severities:
 *   required / conflict  block assignment (C08, C38) and make the step incomplete;
 *   format               a stored value with a format problem (normally rejected on save);
 *   warning              non-blocking;
 *   before_approval      stored, listed in C08 "Before approval" (blocks approval, not assignment).
 */
import { formatLongDate } from '../../common/utils/dates';
import type { CustomerRow } from '../customers/customer-fields';
import type { SiteRow } from '../customers/sites.service';
import type { JobSettings } from '../customers/settings';
import type { WizardStep } from '../../database/schema/work';
import type { IssueSeverity, ValidationCheck, ValidationIssue } from './dto/jobs.response';
import { ratedTotal } from './job-totals';
import type { EquipmentLineRow, JobRow } from './job-types';

export interface PartnerRef {
  id: string;
  kind: string;
  status: string;
}

export interface TeamMemberRef {
  jobRole: string;
  status: string;
}

export interface ValidationContext {
  job: JobRow;
  customer: CustomerRow | null;
  site: SiteRow | null;
  lines: EquipmentLineRow[];
  partners: PartnerRef[];
  team: TeamMemberRef[];
  settings: JobSettings;
  /** Today in the company time zone (YYYY-MM-DD). */
  today: string;
  /** Job types of the company's current plan version; null = no active plan found. */
  eligibleJobTypes: string[] | null;
  /** Company or subscription not active (restricted mode). */
  restricted: boolean;
  /** A published checklist exists for the job type. */
  templateAvailable: boolean;
  /** Offered deeming periods from the applicable rule (null = rule unavailable). */
  deemingYearsOffered: number[] | null;
  /** Eligible PV system classes of the applicable rule (null = rule unavailable; empty = the rule has no class list). */
  systemClassesOffered?: string[] | null;
  /** Panel-count minimum from the rule version or the platform setting. */
  minPanelCount: number | null;
  /** Open (unacknowledged) duplicate warnings, as messages. */
  openDuplicates: Array<{ jobNumber: string; message: string }>;
  /** Number of other jobs reusing the reference (warn). */
  referenceReusedOn: string[];
}

export interface ValidationOutcome {
  issues: ValidationIssue[];
  beforeApproval: ValidationIssue[];
  checks: ValidationCheck[];
  steps: Record<WizardStep, { complete: boolean; issueCount: number }>;
  canAssign: boolean;
  missingRequiredCount: number;
}

const BLOCKING: IssueSeverity[] = ['required', 'conflict', 'format'];

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const blank = (v: string | null | undefined) => !v || !v.trim();

export function validateJob(ctx: ValidationContext): ValidationOutcome {
  const { job, customer, site, lines, settings } = ctx;
  const issues: ValidationIssue[] = [];
  const add = (step: WizardStep, code: string, field: string | null, severity: IssueSeverity, message: string) => issues.push({ code, step, field, severity, message });

  // ---------------------------------------------------------------- C03 job and customer
  if (ctx.eligibleJobTypes && !ctx.eligibleJobTypes.includes(job.jobType)) {
    add('customer', 'job.job_type_not_in_plan', 'jobType', 'conflict', job.jobType === 'PVB' ? 'PV + battery isn’t included in your plan.' : 'PV jobs aren’t included in your plan.');
  }
  if (blank(job.name)) add('customer', 'job.name_required', 'name', 'required', 'Enter a job name.');
  if (blank(job.reference)) add('customer', 'job.reference_required', 'reference', 'required', 'Enter your reference number.');
  for (const other of ctx.referenceReusedOn) add('customer', 'job.reference_reused', 'reference', 'warning', `${job.reference} is already used on ${other}. Check this isn’t a duplicate.`);
  const partner = ctx.partners.find((p) => p.id === job.partnerId);
  if (!job.partnerId || !partner || partner.kind !== 'partner' || partner.status !== 'active') add('customer', 'job.partner_required', 'partnerId', 'required', 'Choose an authorised partner.');
  const retailer = ctx.partners.find((p) => p.id === job.retailerId);
  if (!job.retailerId || !retailer || retailer.kind !== 'retailer' || retailer.status !== 'active') add('customer', 'job.retailer_required', 'retailerId', 'required', 'Choose a solar retailer.');
  if (!job.installationDate) add('customer', 'job.installation_date_required', 'installationDate', 'required', 'Installation date is required.');
  else {
    const diff = daysBetween(ctx.today, job.installationDate);
    if (diff < -settings.installationDateWarnPastDays) add('customer', 'job.installation_date_past', 'installationDate', 'warning', `This date is more than ${settings.installationDateWarnPastDays} days ago. Check it’s the actual installation date.`);
    if (diff > settings.installationDateWarnFutureDays) add('customer', 'job.installation_date_future', 'installationDate', 'warning', settings.installationDateWarnFutureDays >= 365 ? 'This date is more than a year away.' : `This date is more than ${settings.installationDateWarnFutureDays} days away.`);
  }
  if (!job.clientType) add('customer', 'job.client_type_required', 'clientType', 'required', 'Choose a client type.');
  if (!customer) {
    add('customer', 'customer.required', 'customer', 'required', 'Add the customer.');
  } else {
    if (job.clientType && customer.type !== job.clientType) add('customer', 'customer.type_mismatch', 'clientType', 'conflict', 'The customer type doesn’t match the client type.');
    if (customer.type === 'individual') {
      if (blank(customer.firstName)) add('customer', 'customer.first_name_required', 'customer.firstName', 'required', 'Enter the customer’s first name.');
      if (blank(customer.lastName)) add('customer', 'customer.last_name_required', 'customer.lastName', 'required', 'Enter the customer’s last name.');
    } else {
      if (blank(customer.organisationName)) add('customer', 'customer.organisation_required', 'customer.organisationName', 'required', 'Enter the organisation name.');
      if (blank(customer.contactName)) add('customer', 'customer.contact_name_required', 'customer.contactName', 'required', 'Enter a contact name.');
    }
    const reasons = customer.missingChannelReasons ?? {};
    if (!customer.phone && !reasons.phone) add('customer', 'customer.phone_required', 'customer.phone', 'required', 'Enter a phone number or choose why there isn’t one.');
    if (!customer.mobile && !reasons.mobile) add('customer', 'customer.mobile_required', 'customer.mobile', 'required', 'Enter a mobile number or choose why there isn’t one.');
    if (customer.archivedAt) add('customer', 'customer.archived', 'customer', 'conflict', 'This customer is archived. Choose another customer.');
  }

  // ---------------------------------------------------------------- C04 site and grid
  if (!site) {
    add('site', 'site.required', 'site', 'required', 'Enter the installation address.');
  } else {
    if (blank(site.streetNumber)) add('site', 'site.street_number_required', 'site.streetNumber', 'required', 'Enter the street number.');
    if (site.unitType && blank(site.unitNumber)) add('site', 'site.unit_number_required', 'site.unitNumber', 'required', 'Enter the unit number.');
    if (blank(site.streetName)) add('site', 'site.street_name_required', 'site.streetName', 'required', 'Enter the street name.');
    if (blank(site.streetType)) add('site', 'site.street_type_required', 'site.streetType', 'required', 'Choose the street type.');
    if (blank(site.suburb)) add('site', 'site.suburb_required', 'site.suburb', 'required', 'Enter the suburb or town.');
    if (!site.state) add('site', 'site.state_required', 'site.state', 'required', 'Choose the state.');
    if (!site.postcode) add('site', 'site.postcode_required', 'site.postcode', 'required', 'Enter a 4-digit postcode.');
    if (site.geocodeStatus === 'unmatched') add('site', 'site.address_unmatched', 'site.suburb', 'warning', 'We couldn’t match this suburb, state and postcode. Check the address.');
    if (site.state && settings.serviceAreaStates.length && !settings.serviceAreaStates.includes(site.state)) {
      add('site', 'site.outside_service_area', 'site.state', 'warning', `This site is outside the pilot service area (${settings.serviceAreaStates.join(', ')}).`);
    }
    if (!site.postalSameAsSite && !site.postalAddress) add('site', 'site.postal_required', 'site.postalAddress', 'required', 'Enter the postal address or remove it.');
    if (site.pinStatus !== 'confirmed') {
      add('site', 'site.pin_unconfirmed', 'site.pin', 'required', site.pinStatus === 'address_changed' ? 'The address changed. Confirm the site pin again.' : 'Confirm the site pin.');
    } else if (site.addressLatitude !== null && site.latitude !== null) {
      const d = haversine(site.addressLatitude, site.addressLongitude!, site.latitude, site.longitude!);
      if (d > settings.pinAddressWarningMetres) add('site', 'site.pin_far_from_address', 'site.pin', 'warning', `The pin is ${Math.round(d)} m from the address point. Check it’s on the right property.`);
    }
  }
  if (!job.gridConnection) add('details', 'job.grid_connection_required', 'gridConnection', 'required', 'Choose the grid connection type.');
  else {
    if (job.gridConnection !== 'stand_alone' && blank(job.nmi)) add('details', 'job.nmi_required', 'nmi', 'required', 'Enter the NMI.');
    if (job.jobType === 'PV' && job.gridConnection === 'grid_with_storage') add('details', 'job.grid_conflict', 'gridConnection', 'conflict', 'Grid with battery storage needs a PV + battery job.');
    if (job.jobType === 'PVB' && job.gridConnection === 'grid_connected') add('details', 'job.grid_conflict', 'gridConnection', 'conflict', 'A PV + battery job can’t use Grid connected (no battery).');
  }

  // ---------------------------------------------------------------- C05 equipment
  const active = lines.filter((l) => !l.removedAt);
  const panels = active.filter((l) => l.category === 'panel');
  const inverters = active.filter((l) => l.category === 'inverter');
  const batteries = active.filter((l) => l.category === 'battery');
  if (!panels.length) add('equipment', 'equipment.panel_required', 'equipment.panel', 'required', 'Select at least one panel.');
  if (!inverters.length) add('equipment', 'equipment.inverter_required', 'equipment.inverter', 'required', 'Select at least one inverter.');
  if (job.jobType === 'PVB' && !batteries.length) add('equipment', 'equipment.battery_required', 'equipment.battery', 'required', 'Select at least one battery.');
  if (job.jobType === 'PV' && batteries.length) add('equipment', 'equipment.battery_on_pv', 'equipment.battery', 'conflict', 'Remove the battery or switch the job to PV + battery.');
  const checks: ValidationCheck[] = [];
  let listingFail = 0;
  for (const l of active) {
    const s = l.snapshot;
    const name = `${s.brand} ${s.model}`;
    if (job.installationDate) {
      if (s.expiresOn && s.expiresOn < job.installationDate) {
        listingFail++;
        add('equipment', 'equipment.listing_expired', `equipment.${l.id}`, 'conflict', `${name} is listed until ${formatLongDate(s.expiresOn)}, before the installation date.`);
      } else if (s.approvedOn && s.approvedOn > job.installationDate) {
        listingFail++;
        add('equipment', 'equipment.listing_not_started', `equipment.${l.id}`, 'conflict', `${name} is listed from ${formatLongDate(s.approvedOn)}, after the installation date.`);
      }
    }
    if (l.listingState === 'retired') {
      listingFail++;
      add('equipment', 'equipment.retired', `equipment.${l.id}`, 'conflict', `${name} is retired. Choose another model.`);
    }
    if (s.verificationStatus !== 'verified') add('equipment', 'equipment.pending_verification', `equipment.${l.id}`, 'warning', `${name} is waiting for listing verification. Approval is held until it’s verified.`);
    const rating = l.category === 'panel' ? s.panelW : l.category === 'inverter' ? s.nominalAcKw : s.usableKwh;
    if (!(Number(rating) > 0)) add('equipment', 'equipment.rating_missing', `equipment.${l.id}`, 'warning', `${name} has no capacity in the catalogue. The capacity total stays “Not entered” until it’s added.`);
    if (l.snapshotStatus === 'stale') add('equipment', 'equipment.newer_record', `equipment.${l.id}`, 'warning', `A newer catalogue record exists for ${name}. Review and update it.`);
  }
  // DC to AC loading: only against a verified inverter limit.
  const watts = ratedTotal(panels, (l) => l.snapshot.panelW);
  const ac = ratedTotal(inverters, (l) => l.snapshot.nominalAcKw);
  if (watts !== null && ac !== null) {
    const ratio = watts / 1000 / ac;
    for (const inv of inverters) {
      const limit = inv.snapshot.maxDcLoadingRatio ? Number(inv.snapshot.maxDcLoadingRatio) : null;
      if (limit && inv.snapshot.verificationStatus === 'verified' && ratio > limit) {
        add('equipment', 'equipment.dc_ac_ratio', `equipment.${inv.id}`, 'warning', `DC to AC ratio ${ratio.toFixed(2)} is above the manufacturer limit of ${limit.toFixed(2)} for ${inv.snapshot.brand} ${inv.snapshot.model}.`);
      }
    }
  }
  const panelCount = panels.reduce((n, l) => n + l.quantity, 0);
  if (ctx.minPanelCount !== null && panels.length && panelCount < ctx.minPanelCount) {
    add('equipment', 'equipment.panel_count_below_minimum', 'equipment.panel', 'warning', `This system has ${panelCount} panels, below the minimum of ${ctx.minPanelCount}. Check the quantity.`);
  }
  if (job.jobType === 'PVB' && batteries.length) {
    const b = batteries[0]!;
    if (b.batteryAggregatedControl === null) add('equipment', 'equipment.battery_control_required', 'battery.aggregatedControl', 'required', 'Answer the battery control question.');
    if (b.batteryDefaultsChanged === null) add('equipment', 'equipment.battery_defaults_required', 'battery.defaultsChanged', 'required', 'Answer whether manufacturer defaults changed.');
    if (b.batteryDefaultsChanged === true && blank(b.batterySettings?.description)) add('equipment', 'equipment.battery_settings_required', 'battery.changedSettings', 'required', 'Describe the changed settings.');
  }
  checks.push({
    code: 'equipment_listing',
    label: 'Equipment listed on the installation date',
    result: !active.length || !job.installationDate ? 'not_checked' : listingFail ? 'fail' : 'pass',
    detail: listingFail ? `${listingFail} line${listingFail === 1 ? '' : 's'} not listed on the installation date` : null,
  });

  // ---------------------------------------------------------------- C06 details
  const beforeApproval: ValidationIssue[] = [];
  const approve = (code: string, field: string, message: string) => beforeApproval.push({ code, step: 'details', field, severity: 'before_approval', message });
  if (!job.classification) add('details', 'job.classification_required', 'classification', 'required', 'Choose the system classification.');
  if (job.classification && job.classification !== 'new') {
    const p = job.previousSystem;
    if (!p || (blank(p.description) && p.installedYear === undefined && p.capacityKw === undefined)) approve('job.previous_system_required', 'previousSystem', 'Add the previous system details.');
  }
  if (!job.propertyUse) approve('job.property_use_required', 'propertyUse', 'Choose the property type.');
  if (!job.buildingStatus) approve('job.building_status_required', 'buildingStatus', 'Choose the building status.');
  if (!job.storeys) approve('job.storeys_required', 'storeys', 'Choose the number of storeys.');
  if (!job.mounting) approve('job.mounting_required', 'mounting', 'Choose the mounting type.');
  if (!job.deemingPeriodMode || !job.deemingPeriodYears) approve('job.deeming_required', 'deemingPeriodYears', 'Choose a deeming period.');
  else if (ctx.deemingYearsOffered && !ctx.deemingYearsOffered.includes(job.deemingPeriodYears)) approve('job.deeming_not_offered', 'deemingPeriodYears', 'The chosen deeming period isn’t offered by the rule for this installation date. Choose again.');
  const classes = ctx.systemClassesOffered ?? [];
  if (classes.length) {
    const chosen = job.pvSystemClass?.trim().toLowerCase();
    if (!chosen) approve('job.system_class_required', 'pvSystemClass', 'Choose the PV system class.');
    else if (!classes.some((c) => c.trim().toLowerCase() === chosen)) approve('job.system_class_not_offered', 'pvSystemClass', 'The chosen system class isn’t eligible under the rule for this installation date. Choose again.');
  }
  if (job.previousFailedClaim === null) approve('job.previous_claim_required', 'previousFailedClaim', 'Answer the previous claim question.');
  if (job.previousFailedClaim === true && blank(job.previousFailedClaimNotes)) approve('job.previous_claim_notes_required', 'previousFailedClaimNotes', 'Describe the previous claim.');
  if (job.multipleSystemsAtAddress === null) approve('job.multiple_units_required', 'multipleSystemsAtAddress', 'Answer the multiple units question.');

  // ---------------------------------------------------------------- C07 team (minimum; the assignments module adds credential rules)
  const activeTeam = ctx.team.filter((t) => t.status !== 'removed');
  if (!activeTeam.some((t) => t.jobRole === 'installer')) add('team', 'team.installer_required', 'team', 'required', 'Add at least one installer.');

  // ---------------------------------------------------------------- C08 review
  for (const d of ctx.openDuplicates) add('review', 'review.possible_duplicate', 'duplicates', 'required', d.message);
  if (ctx.restricted) add('review', 'review.restricted_mode', null, 'conflict', 'Your company is in restricted mode. Renew the subscription to assign new jobs.');
  if (!ctx.templateAvailable) add('review', 'review.no_template', null, 'conflict', `No published checklist for ${job.jobType === 'PVB' ? 'PV + battery' : 'PV'}.`);
  if (ctx.eligibleJobTypes === null) add('review', 'review.no_plan', null, 'conflict', 'Your company has no active plan. Choose a plan to assign jobs.');

  const steps = {} as Record<WizardStep, { complete: boolean; issueCount: number }>;
  for (const step of ['customer', 'site', 'equipment', 'details', 'team', 'review'] as WizardStep[]) {
    const blocking = issues.filter((i) => i.step === step && BLOCKING.includes(i.severity)).length;
    steps[step] = { complete: blocking === 0, issueCount: blocking };
  }
  const missingRequiredCount = issues.filter((i) => BLOCKING.includes(i.severity)).length;
  return { issues, beforeApproval, checks, steps, canAssign: missingRequiredCount === 0, missingRequiredCount };
}

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
