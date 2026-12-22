/** Vocabulary of the company screens (S03, S04, S22, S23). Values match the API enums. */

export const STATE_NAMES: Record<string, string> = {
  NSW: 'New South Wales',
  VIC: 'Victoria',
  QLD: 'Queensland',
  SA: 'South Australia',
  WA: 'Western Australia',
  TAS: 'Tasmania',
  NT: 'Northern Territory',
  ACT: 'Australian Capital Territory',
};

export const STATE_OPTIONS = Object.entries(STATE_NAMES).map(([value, label]) => ({ value, label }));

/** S22: the time zone follows the state until the user picks one. */
export const STATE_TIMEZONES: Record<string, string> = {
  VIC: 'Australia/Melbourne',
  NSW: 'Australia/Sydney',
  ACT: 'Australia/Sydney',
  QLD: 'Australia/Brisbane',
  SA: 'Australia/Adelaide',
  WA: 'Australia/Perth',
  TAS: 'Australia/Hobart',
  NT: 'Australia/Darwin',
};

export const TIMEZONE_OPTIONS = [
  'Australia/Melbourne',
  'Australia/Sydney',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Hobart',
  'Australia/Broken_Hill',
  'Australia/Lord_Howe',
  'Australia/Eucla',
].map((value) => ({ value, label: value }));

export const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring' },
  { value: 'invited', label: 'Invited' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
  { value: 'archived', label: 'Archived' },
];

export const CREATE_REASONS = [
  { value: 'new_company', label: 'New company' },
  { value: 'customer_request', label: 'Customer request' },
  { value: 'correction', label: 'Correction' },
  { value: 'other', label: 'Other' },
];

export const CHANGE_REASONS = [
  { value: 'renewal', label: 'Renewal' },
  { value: 'plan_change', label: 'Plan change' },
  { value: 'correction', label: 'Correction' },
  { value: 'customer_request', label: 'Customer request' },
  { value: 'security', label: 'Security' },
  { value: 'other', label: 'Other' },
];

export const SUSPENSION_REASONS = [
  { value: 'subscription_review', label: 'Subscription review' },
  { value: 'payment_overdue', label: 'Payment overdue' },
  { value: 'security_incident', label: 'Security incident' },
  { value: 'company_request', label: 'Company request' },
  { value: 'compliance_review', label: 'Compliance review' },
  { value: 'contract_ended', label: 'Contract ended' },
  { value: 'other', label: 'Other' },
];

const STATUS_WORDS: Record<string, string> = {
  invited: 'Invited',
  active: 'Active',
  suspended: 'Suspended',
  expired: 'Expired',
  archived: 'Archived',
  expiring: 'Expiring',
};

export function statusWord(status: string | null | undefined): string {
  return status ? (STATUS_WORDS[status] ?? status) : '—';
}

export function stateName(code: string | null | undefined): string {
  return code ? (STATE_NAMES[code] ?? code) : '—';
}

/** "70¢ per STC" or "PV 70¢ • Battery 50¢". */
export function serviceFeeLabel(pv: number | null, battery: number | null): string {
  if (pv === null && battery === null) return '—';
  if (battery === null || pv === battery) return `${pv ?? battery}¢ per STC`;
  return `PV ${pv ?? 0}¢ • Battery ${battery}¢`;
}

/** Today in a time zone as YYYY-MM-DD. */
export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** S22 default: Valid from + validity months − 1 day. */
export function defaultValidUntil(validFrom: string, validityMonths: number): string {
  return addDays(addMonths(validFrom, validityMonths), -1);
}

export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-AU', { month: 'long', timeZone: 'UTC' });
}

/** Mod-89 ATO checksum on 11 digits (spaces ignored). */
export function isValidAbn(value: string): boolean {
  const digits = value.replace(/\s+/g, '');
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const nums = digits.split('').map(Number);
  nums[0] -= 1;
  return nums.reduce((sum, d, i) => sum + d * weights[i], 0) % 89 === 0;
}
