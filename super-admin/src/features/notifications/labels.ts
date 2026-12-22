import { AlertOctagon, AlertTriangle, Bell, CheckCircle2, Circle, CircleDot, Info, type LucideIcon } from 'lucide-react';
import type { Tone } from '@solara/ui';

export const CATEGORY_LABELS: Record<string, string> = {
  all: 'All',
  approvals: 'Approvals',
  billing: 'Billing',
  payments: 'Payments',
  delivery: 'Delivery',
  support: 'Support',
  companies: 'Companies',
  catalogue: 'Catalogue',
  templates: 'Templates',
  security: 'Security',
  system: 'System',
  job: 'Jobs',
  signature: 'Signatures',
  team: 'Team',
};

/** Inbox filter chip order (UI-11). */
export const INBOX_CATEGORIES = ['all', 'approvals', 'billing', 'payments', 'delivery', 'support', 'companies', 'catalogue', 'templates', 'security', 'system'] as const;

export function severityMark(severity: string): { icon: LucideIcon; tone: Tone } {
  switch (severity) {
    case 'critical':
      return { icon: AlertOctagon, tone: 'r' };
    case 'warning':
      return { icon: AlertTriangle, tone: 'y' };
    case 'success':
      return { icon: CheckCircle2, tone: 'g' };
    case 'info':
      return { icon: Info, tone: 'b' };
    default:
      return { icon: Bell, tone: 'n' };
  }
}

const ACTION_STATES: Record<string, { tone: Tone; label: string }> = {
  review: { tone: 'y', label: 'Review' },
  flagged: { tone: 'r', label: 'Flagged' },
  received: { tone: 'b', label: 'Received' },
  resend: { tone: 'y', label: 'Resend' },
  pending: { tone: 'y', label: 'Pending' },
  resolved: { tone: 'g', label: 'Resolved' },
  open: { tone: 'b', label: 'Open' },
  retry: { tone: 'y', label: 'Retry' },
  active: { tone: 'g', label: 'Active' },
  granted: { tone: 'g', label: 'Granted' },
  declined: { tone: 'r', label: 'Declined' },
  closed: { tone: 'n', label: 'Closed' },
  failed: { tone: 'r', label: 'Failed' },
  refunded: { tone: 'n', label: 'Refunded' },
  outage: { tone: 'r', label: 'Outage' },
  new: { tone: 'b', label: 'New' },
  ready: { tone: 'g', label: 'Ready' },
};

/** Pill for the linked record's live state; null for "none". */
export function actionStatePill(state: string): { tone: Tone; label: string } | null {
  if (!state || state === 'none') return null;
  return ACTION_STATES[state] ?? { tone: 'n', label: state.charAt(0).toUpperCase() + state.slice(1).replace(/_/g, ' ') };
}

export const READ_ICON = { unread: CircleDot, read: Circle };

export const CHANNEL_LABELS: Record<string, string> = { email: 'Email', sms: 'SMS', push: 'App notification' };

export const MESSAGE_STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'sending', label: 'Sending' },
  { value: 'sent', label: 'Sent' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'retry', label: 'Retry' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const MESSAGE_CHANNEL_OPTIONS = [
  { value: '', label: 'All channels' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
  { value: 'push', label: 'App notification' },
];

export const MESSAGE_PERIOD_OPTIONS = [
  { value: '', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
];

/** Message pill values (StatusPill domain "message"). */
export const MESSAGE_PILL_VALUES = ['pending', 'sending', 'sent', 'delivered', 'retry', 'failed', 'cancelled'] as const;
export type MessagePillValue = (typeof MESSAGE_PILL_VALUES)[number];

export function messagePill(status: string): MessagePillValue {
  return (MESSAGE_PILL_VALUES as readonly string[]).includes(status) ? (status as MessagePillValue) : 'pending';
}
