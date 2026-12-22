import { CircleCheck, Clock3, Minus, XCircle, type LucideIcon } from 'lucide-react';
import { Pill, formatDateTime, formatTime, type Tone } from '@solara/ui';
import type { CompanySupportRequestSummary, SupportAccessEventView } from './api';

const STATUS: Record<string, { tone: Tone; icon: LucideIcon; label: string }> = {
  pending: { tone: 'y', icon: Clock3, label: 'Pending' },
  granted: { tone: 'g', icon: CircleCheck, label: 'Active' },
  declined: { tone: 'r', icon: XCircle, label: 'Declined' },
  expired: { tone: 'n', icon: Minus, label: 'Expired' },
  revoked: { tone: 'n', icon: Minus, label: 'Revoked' },
  ended: { tone: 'n', icon: Minus, label: 'Ended' },
  withdrawn: { tone: 'n', icon: Minus, label: 'Withdrawn' },
};

export function SupportStatusPill({ request }: { request: Pick<CompanySupportRequestSummary, 'status' | 'expiredBeforeDecision'> }) {
  const spec = request.expiredBeforeDecision ? { tone: 'n' as Tone, icon: Minus, label: 'Not answered' } : (STATUS[request.status] ?? { tone: 'n' as Tone, icon: Minus, label: request.status });
  return (
    <Pill tone={spec.tone} icon={spec.icon}>
      {spec.label}
    </Pill>
  );
}

/** C51 subtitle status label. */
export function statusLabel(request: Pick<CompanySupportRequestSummary, 'status' | 'grantedUntil' | 'expiredBeforeDecision'>, timeZone: string): string {
  switch (request.status) {
    case 'pending':
      return 'Awaiting company approval';
    case 'granted':
      return `Access active until ${formatTime(request.grantedUntil, timeZone, { zone: true })}`;
    case 'expired':
      return request.expiredBeforeDecision ? 'Expired before a decision' : 'Expired';
    default:
      return STATUS[request.status]?.label ?? request.status;
  }
}

export function durationLabel(minutes: number): string {
  if (minutes % 60 === 0 && minutes >= 60) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

const OBJECT_LABELS: Record<string, string> = {
  upload_event: 'upload event',
  delivery_log: 'delivery log',
  invoice_check: 'invoice check',
  job_record: 'job record',
  user_access: 'user access check',
};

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

export function EventResultPill({ event }: { event: SupportAccessEventView }) {
  if (event.result === 'allowed') {
    return (
      <Pill tone="g" icon={CircleCheck}>
        Allowed
      </Pill>
    );
  }
  return (
    <Pill tone="r" icon={XCircle}>
      {event.denialCode ? `Denied (${DENIALS[event.denialCode] ?? event.denialCode})` : 'Denied'}
    </Pill>
  );
}

export function when(value: string | null, timeZone: string): string {
  return value ? formatDateTime(value, timeZone, { zone: true, year: true }) : '—';
}

export function companyTimeZone(me: unknown): string {
  const m = me as { timezone?: string | null; company?: { timezone?: string | null } | null } | null;
  return m?.company?.timezone ?? m?.timezone ?? 'Australia/Melbourne';
}
