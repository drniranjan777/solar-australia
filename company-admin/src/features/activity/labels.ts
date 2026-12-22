import { addDaysIso, formatDate, formatDateRange, todayIso } from '@solara/ui';
import type { ActivityItem } from './api';

/** C30 "Event type" groups (backend COMPANY_EVENT_TYPES keys). */
export const EVENT_TYPE_OPTIONS = [
  { value: '', label: 'All event types' },
  { value: 'field_capture', label: 'Field capture' },
  { value: 'corrections', label: 'Corrections' },
  { value: 'reviews', label: 'Reviews and approvals' },
  { value: 'signatures', label: 'Signatures' },
  { value: 'documents', label: 'Documents' },
  { value: 'estimates', label: 'Estimates' },
  { value: 'billing', label: 'Billing' },
  { value: 'exports', label: 'Exports' },
  { value: 'assignments', label: 'Assignments' },
  { value: 'jobs', label: 'Jobs' },
  { value: 'access', label: 'Access' },
] as const;

export type PeriodKey = 'today' | 'yesterday' | 'last7' | 'last30' | 'all' | 'custom';

export const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'all', label: 'All dates' },
  { value: 'custom', label: 'Custom range…' },
];

/** Inclusive ISO dates of a preset in the company time zone. */
export function periodRange(period: PeriodKey, timeZone: string, now = new Date()): { from?: string; to?: string } {
  const today = todayIso(timeZone, now);
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const day = addDaysIso(today, -1);
      return { from: day, to: day };
    }
    case 'last7':
      return { from: addDaysIso(today, -6), to: today };
    case 'last30':
      return { from: addDaysIso(today, -29), to: today };
    default:
      return {};
  }
}

/** " on 17 Dec 2026", " from 01 – 17 Dec 2026" or "" for all dates. */
export function periodPhrase(from?: string, to?: string): string {
  if (from && to && from === to) return ` on ${formatDate(from)}`;
  if (from && to) return ` from ${formatDateRange(from, to)}`;
  if (from) return ` since ${formatDate(from)}`;
  if (to) return ` up to ${formatDate(to)}`;
  return '';
}

export const DATA_KIND_OPTIONS = [
  { value: '', label: 'All location data' },
  { value: 'coordinates', label: 'Coordinates' },
  { value: 'map', label: 'Map' },
  { value: 'distance', label: 'Distance' },
];

export const DATA_KIND_LABELS: Record<string, string> = { coordinates: 'Coordinates', map: 'Map', distance: 'Distance' };

export const SUBJECT_LABELS: Record<string, string> = {
  job: 'Job',
  site: 'Site',
  site_pin_history: 'Site pin history',
  evidence_asset: 'Evidence photo',
  capture_event: 'Capture event',
  field_check_in: 'Field check-in',
  site_review_request: 'Site review request',
  job_visit: 'Job visit',
};

export const LOCATION_ACTOR_LABELS: Record<string, string> = { user: 'Team member', support: 'Solara support (approved access)', signer: 'Customer signer', system: 'System service' };

/** Where a row leads (C30 "Actions"); null when there is no page for it. */
export function subjectHref(row: Pick<ActivityItem, 'entityType' | 'entityId' | 'jobId'>): string | null {
  const id = row.entityId;
  switch (row.entityType) {
    case 'support_grant':
      return id ? `/support/${id}` : null;
    case 'payment':
      return id ? `/billing/payments/${id}` : null;
    case 'invoice':
      return id ? `/billing/invoices/${id}` : null;
    case 'evidence_asset':
      return id && row.jobId ? `/jobs/${row.jobId}/photos/${id}` : null;
    case 'correction_issue':
    case 'issue':
      return id && row.jobId ? `/jobs/${row.jobId}/audit/${id}` : null;
    case 'signature_request':
      return row.jobId ? `/jobs/${row.jobId}/signatures` : null;
    case 'document':
      return id && row.jobId ? `/jobs/${row.jobId}/documents/${id}` : null;
    case 'membership':
    case 'team_member':
      return id ? `/team/${id}` : null;
    default:
      return row.jobId ? `/jobs/${row.jobId}` : null;
  }
}
