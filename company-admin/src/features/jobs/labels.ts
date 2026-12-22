import type { Query } from '@solara/api-client';
import type { JobFilters, JobTab } from './api';

/** Display labels of backend enum values (company-admin-1 §0.2, §0.7–§0.10; the validation messages use the same wording). */
export const JOB_TYPE_LABELS: Record<string, string> = { PV: 'Solar PV', PVB: 'PV + battery' };
export const CLIENT_TYPE_LABELS: Record<string, string> = { individual: 'Individual', organisation: 'Organisation' };
export const GRID_LABELS: Record<string, string> = {
  grid_connected: 'Grid connected (no battery)',
  grid_with_storage: 'Grid with battery storage',
  stand_alone: 'Stand-alone (off grid)',
};
export const CLASSIFICATION_LABELS: Record<string, string> = {
  new: 'New system',
  replacement: 'Replacement',
  additional: 'Additional system',
  extension: 'Extension of an existing system',
};
export const BUILDING_STATUS_LABELS: Record<string, string> = { existing: 'Existing building', new_build: 'New build', under_construction: 'Under construction' };
export const PROPERTY_USE_LABELS: Record<string, string> = { residential: 'Residential', school: 'School', commercial: 'Commercial', other: 'Other' };
export const MOUNTING_LABELS: Record<string, string> = { building: 'Building mounted', ground: 'Ground mounted' };
export const CANCEL_REASON_LABELS: Record<string, string> = {
  draft_discarded: 'Draft discarded',
  customer_cancelled: 'Customer cancelled',
  duplicate: 'Duplicate job',
  other: 'Other',
};
export const CATEGORY_LABELS: Record<string, string> = { panel: 'Panels', inverter: 'Inverters', battery: 'Batteries' };
export const SEVERITY_LABELS: Record<string, string> = {
  required: 'Required',
  format: 'Format',
  conflict: 'Conflict',
  warning: 'Warning',
  before_approval: 'Before approval',
};
export const STEP_LABELS: Record<string, string> = {
  customer: 'Customer',
  site: 'Site',
  equipment: 'Equipment',
  details: 'Job details',
  team: 'Team and assignments',
  review: 'Review and assign',
};

export const JOB_TABS: ReadonlyArray<{ id: JobTab; label: string; countKey: 'all' | 'assigned' | 'inProgress' | 'review' | 'corrections' | 'approved' | 'exported' | 'drafts' }> = [
  { id: 'all', label: 'All jobs', countKey: 'all' },
  { id: 'assigned', label: 'Assigned', countKey: 'assigned' },
  { id: 'in_progress', label: 'In progress', countKey: 'inProgress' },
  { id: 'review', label: 'In review', countKey: 'review' },
  { id: 'corrections', label: 'Corrections', countKey: 'corrections' },
  { id: 'approved', label: 'Approved', countKey: 'approved' },
  { id: 'exported', label: 'Exported', countKey: 'exported' },
  { id: 'drafts', label: 'Drafts', countKey: 'drafts' },
];

export const STATUS_FILTER_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'field_submitted', label: 'Submitted from the field' },
  { value: 'in_review', label: 'In review' },
  { value: 'correction', label: 'Correction needed' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'approved', label: 'Approved' },
  { value: 'exported', label: 'Exported' },
  { value: 'cancelled', label: 'Cancelled' },
];

const ARRAY_FILTERS = ['installerIds', 'partnerIds', 'retailerIds', 'accountManagerIds', 'status', 'externalStatus'] as const;
const SCALAR_FILTERS = ['jobType', 'from', 'to', 'clientType', 'productVerified', 'installationVerified', 'auditIssues', 'actionNeeded'] as const;

/**
 * Reads the C02/C33 filters from the URL. The search text `q` is not a URL filter: it lives in the history
 * state (lib/historyText) so personal details never reach the address bar.
 */
export function filtersFromSearch(params: URLSearchParams): JobFilters {
  const out: JobFilters = {};
  for (const key of SCALAR_FILTERS) {
    const v = params.get(key);
    if (v) out[key] = v;
  }
  for (const key of ARRAY_FILTERS) {
    const v = params.getAll(key).filter(Boolean);
    if (v.length) out[key] = v;
  }
  return out;
}

/** Writes filters (never `q`) into search params, keeping other params (tab, sort) as they are; resets the page. */
export function applyFilters(params: URLSearchParams, filters: JobFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of [...SCALAR_FILTERS, ...ARRAY_FILTERS]) next.delete(key);
  next.delete('q');
  next.delete('page');
  for (const key of SCALAR_FILTERS) {
    const v = filters[key];
    if (v) next.set(key, v);
  }
  for (const key of ARRAY_FILTERS) for (const v of filters[key] ?? []) next.append(key, v);
  return next;
}

export function filtersToQuery(filters: JobFilters): Query {
  return { ...filters };
}

/** Number of active filters other than the search text (badge on the Filters button). */
export function activeFilterCount(filters: JobFilters): number {
  let n = 0;
  for (const [key, value] of Object.entries(filters)) {
    if (key === 'q') continue;
    if (Array.isArray(value) ? value.length : value) n += key === 'from' || key === 'to' ? 0.5 : 1;
  }
  return Math.ceil(n);
}

/** "8.8 kW" from a decimal string. */
export function kw(value: string | null | undefined, suffix = 'kW'): string | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? `${Number(n.toFixed(3))} ${suffix}` : null;
}

export const NOT_ENTERED = 'Not entered';

/**
 * A capacity total for the screen: "8.8 kW"; "Not entered" while equipment of the category (`count`) has no
 * rating, because the server then sends no total; null without equipment of the category.
 */
export function capacity(value: string | null | undefined, count: number, suffix = 'kW'): string | null {
  if (Number(value) > 0) return kw(value, suffix);
  return count > 0 ? NOT_ENTERED : null;
}

/** "8.8 kW", "13.5 kWh", "PV capacity not entered" for the System column; empty without equipment. */
export function systemSizes(system: { dcKw: string | null; batteryUsableKwh: string | null; panelCount: number; batteryModuleCount: number }): string[] {
  const name = (label: string, text: string | null) => (text === NOT_ENTERED ? `${label} capacity not entered` : text);
  return [name('PV', capacity(system.dcKw, system.panelCount)), name('Battery', capacity(system.batteryUsableKwh, system.batteryModuleCount, 'kWh'))].filter((s): s is string => !!s);
}

/** Wizard route of a job's step. */
export function stepPath(jobId: string, step: string): string {
  const segment = step === 'review' ? 'validation' : step;
  return `/jobs/${jobId}/edit/${segment}`;
}
