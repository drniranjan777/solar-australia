import { formatDate, formatDateTime, formatTime, todayIso, toIsoDate } from '@solara/ui';
import type { SignatureListTab } from './api';

/** UI-CA-07 tabs in display order, with their empty-state text. */
export const LIST_TABS: ReadonlyArray<{ id: SignatureListTab; label: string; empty: string }> = [
  { id: 'awaiting', label: 'Awaiting signature', empty: 'No signatures are waiting.' },
  { id: 'expiring', label: 'Links expiring', empty: 'No customer links expire in the next 24 hours.' },
  { id: 'expired_declined', label: 'Expired or declined', empty: 'No links have expired and no changes were requested.' },
  { id: 'complete', label: 'Complete', empty: 'No jobs have every declaration signed yet.' },
  { id: 'all', label: 'All jobs', empty: 'No jobs need declarations yet.' },
];

export const ROLE_FILTERS = [
  { value: '', label: 'All roles' },
  { value: 'installer', label: 'Installer' },
  { value: 'designer', label: 'Designer' },
  { value: 'electrician', label: 'Electrician' },
  { value: 'customer', label: 'Customer' },
];

export const CHANNEL_FILTERS = [
  { value: '', label: 'All channels' },
  { value: 'in_app', label: 'In app' },
  { value: 'in_person', label: 'In person' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
  { value: 'email_and_sms', label: 'Email and SMS' },
];

/** UI-CA-07 role cell labels (shorter than C16's card pills). */
export const CELL_LABELS: Record<string, string> = {
  signed: 'Signed',
  awaiting: 'Awaiting',
  expired: 'Expired',
  declined: 'Change requested',
  invalidated: 'Re-sign',
  not_requested: 'Not requested',
  not_required: 'Not required',
  cancelled: 'Cancelled',
};

/** "Signed" on C16: the time today, otherwise "17 Dec • 13:04". */
export function signedAtText(value: string | null, timeZone: string, now = new Date()): string {
  if (!value) return '—';
  return toIsoDate(value, timeZone) === todayIso(timeZone, now) ? formatTime(value, timeZone, { zone: true }) : formatDateTime(value, timeZone);
}

/** "18 Dec • 13:40", with `soon` when under two hours away (UI-CA-07 `.red`). */
export function expiryText(value: string | null, timeZone: string, now = new Date()): { text: string; soon: boolean } {
  if (!value) return { text: '—', soon: false };
  const ms = new Date(value).getTime() - now.getTime();
  return { text: formatDateTime(value, timeZone), soon: ms > 0 && ms < 2 * 3600_000 };
}

export function ttlLabel(hours: number): string {
  if (hours > 72 && hours % 24 === 0) return `${hours / 24} days`;
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

export function longDate(value: string | null, timeZone?: string | null): string {
  return value ? formatDate(value, { timeZone: timeZone ?? undefined, year: true }) : '—';
}

export function initialsOf(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? ''}${parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : ''}`.toUpperCase();
}
