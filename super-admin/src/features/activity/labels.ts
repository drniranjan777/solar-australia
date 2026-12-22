import { addDaysIso, todayIso } from '@solara/ui';
import type { AuditEventItem } from './api';

// Labels mirror backend/src/modules/audit/audit-classification.ts (MODULE_LABELS, SOURCE_LABELS, ACTOR_KIND_LABELS).

/** S18 "All modules" (platform modules, in spec order). */
export const MODULE_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'companies', label: 'Companies' },
  { value: 'users', label: 'Users & access' },
  { value: 'plans', label: 'Plans & pricing' },
  { value: 'stc_rules', label: 'STC rules' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'tasks', label: 'Task library' },
  { value: 'checklist_templates', label: 'Checklist templates' },
  { value: 'ledger', label: 'Usage ledger' },
  { value: 'payments', label: 'Payments' },
  { value: 'communications', label: 'Email & SMS' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'support', label: 'Support access' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'settings', label: 'Settings' },
  { value: 'security', label: 'Sign-in & security' },
  { value: 'reports', label: 'Reports & exports' },
  { value: 'governance', label: 'Release governance' },
];

export const MODULE_LABELS: Record<string, string> = {
  ...Object.fromEntries(MODULE_FILTERS.map((m) => [m.value, m.label])),
  jobs: 'Jobs',
  field_capture: 'Field capture',
  corrections: 'Corrections',
  reviews: 'Reviews',
  signatures: 'Signatures',
  documents: 'Documents',
  estimates: 'Estimates',
  billing: 'Billing',
  exports: 'Exports',
  assignments: 'Assignments',
  team: 'Team',
};

export const RESULT_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'processed', label: 'Processed' },
  { value: 'published', label: 'Published' },
  { value: 'approved', label: 'Approved' },
  { value: 'saved', label: 'Saved' },
  { value: 'sent', label: 'Sent' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending', label: 'Pending' },
  { value: 'failed', label: 'Failed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'denied', label: 'Denied' },
  { value: 'closed', label: 'Closed' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'expired', label: 'Expired' },
];

export const ACTOR_KIND_LABELS: Record<string, string> = {
  platform_user: 'Platform user',
  company_user: 'Company user',
  support: 'Support access',
  system: 'System service',
  provider: 'Payment provider',
  signer: 'Customer signer',
};

export const SOURCE_LABELS: Record<string, string> = {
  super_admin_web: 'Super Admin web',
  company_admin_web: 'Company Admin web',
  field_app: 'Field app',
  signing_page: 'Signing page',
  api: 'API',
  worker: 'Background worker',
  provider_webhook: 'Provider webhook',
};

export const CHANNEL_WORDS: Record<string, string> = { sms: 'SMS', email: 'email', push: 'push notification' };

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

export type PeriodKey = 'today' | 'yesterday' | 'last7' | 'month' | 'custom' | 'all';

export const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'all', label: 'Any date' },
  { value: 'custom', label: 'Custom range…' },
];

/** from/to (inclusive ISO dates in the platform time zone) of a period preset. */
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
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    default:
      return {};
  }
}

/**
 * Target of a Reference cell (S18 "rendered as a link when the user may open the target"), from the
 * entity type and id; null when there is no page or the user lacks its permission.
 */
export function referenceHref(item: Pick<AuditEventItem, 'entityType' | 'entityId' | 'reference' | 'companyId'>, can: (code: string) => boolean): string | null {
  const id = item.entityId;
  const ref = item.reference ?? '';
  if (/^MSG-/i.test(ref) && (can('platform.communications.manage') || can('platform.audit.read'))) return `/notifications?tab=messages&ref=${encodeURIComponent(ref)}`;
  if (!id) return null;
  const enc = encodeURIComponent(id);
  switch (item.entityType) {
    case 'company':
      return can('platform.companies.read') ? `/companies/${enc}` : null;
    case 'payment':
    case 'payment_transaction':
      return can('platform.payments.read') ? `/transactions/${enc}` : null;
    case 'credit_adjustment':
      return can('platform.ledger.read') ? `/ledger/adjustments/${enc}` : null;
    case 'catalogue_import':
      return can('platform.catalogue.read') ? `/catalogue/import/${enc}/confirm` : null;
    case 'support_grant':
      return can('platform.support.request') || can('platform.support.access') ? `/support-access/${enc}` : null;
    case 'checklist_template':
      return can('platform.templates.read') ? `/checklist-templates/${enc}` : null;
    default:
      return null;
  }
}

/** "for 17 December" for one day, "for 01 – 17 Dec 2026" for a range, "" otherwise. */
export function periodPhrase(from: string | undefined, to: string | undefined): string {
  if (!from && !to) return '';
  const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { ...opts, timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  if (from && to && from === to) return ` for ${fmt(from, { day: '2-digit', month: 'long' })}`;
  if (from && to) return ` for ${fmt(from, { day: '2-digit' })} – ${fmt(to, { day: '2-digit', month: 'short', year: 'numeric' })}`;
  if (from) return ` from ${fmt(from, { day: '2-digit', month: 'short', year: 'numeric' })}`;
  return ` until ${fmt(to!, { day: '2-digit', month: 'short', year: 'numeric' })}`;
}
