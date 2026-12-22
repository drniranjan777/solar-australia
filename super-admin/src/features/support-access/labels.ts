import { formatDateTime, formatTime } from '@solara/ui';
import type { SupportAccessEventView, SupportGrantStatus, SupportRequestDetail } from './api';

/**
 * Status values the pill dictionary knows: a lapsed request reads "Not answered", and access ended by
 * platform support reads "Revoked" (S20-A "End access now" → revoked).
 */
export function pillValue(status: SupportGrantStatus): string {
  if (status === 'lapsed') return 'not_answered';
  if (status === 'ended') return 'revoked';
  return status;
}

/** S20-A heading status phrase. */
export function statusPhrase(request: Pick<SupportRequestDetail, 'status' | 'expiresAt'>, timeZone: string): string {
  switch (request.status) {
    case 'pending':
      return 'Awaiting company approval';
    case 'active':
      return `Access active until ${formatTime(request.expiresAt, timeZone, { zone: true })}`;
    case 'expired':
      return 'Expired';
    case 'revoked':
    case 'ended':
      return 'Revoked';
    case 'declined':
      return 'Declined';
    case 'withdrawn':
      return 'Withdrawn';
    case 'lapsed':
      return 'Not answered';
    default:
      return request.status;
  }
}

const OBJECT_LABELS: Record<string, string> = {
  upload_event: 'upload event',
  delivery_log: 'delivery log',
  invoice_check: 'invoice check',
  job_record: 'job record',
  user_access: 'user access',
};

/** "Viewed upload event", "Download attempt". */
export function eventAction(event: SupportAccessEventView): string {
  if (event.action === 'resource_viewed') return `Viewed ${OBJECT_LABELS[event.objectType] ?? event.objectType.replace(/_/g, ' ')}`;
  if (event.action === 'download_attempt') return 'Download attempt';
  return event.action.replace(/[._]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

const DENIALS: Record<string, string> = {
  GRANT_NOT_ACTIVE: 'access not active',
  GRANT_NOT_YOURS: 'not the requester',
  DOWNLOAD_DENIED: 'downloads disabled',
};

export function eventResult(event: SupportAccessEventView): string {
  if (event.result === 'allowed') return 'Allowed';
  return event.denialCode ? `Denied (${DENIALS[event.denialCode] ?? event.denialCode})` : 'Denied';
}

export function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function when(value: string | null, timeZone: string): string {
  return value ? formatDateTime(value, timeZone, { zone: true, year: true }) : '—';
}
