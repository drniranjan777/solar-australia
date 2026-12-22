import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  Bell,
  CircleCheck,
  CircleDot,
  ClipboardCheck,
  Clock3,
  CreditCard,
  FileText,
  Info,
  MapPin,
  Minus,
  ScanBarcode,
  ScanLine,
  Shield,
  ShieldCheck,
  Signature,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { addDaysIso, formatDate, todayIso, toIsoDate, type Tone } from '@solara/ui';
import type { NotificationItem } from './api';

/** C29 tabs: `?category=all|job|signature|billing|support`. Team and security items appear under All activity only. */
export const INBOX_TABS = [
  { id: 'all', label: 'All activity', empty: 'You’re all caught up.' },
  { id: 'job', label: 'Job alerts', empty: 'No job alerts.' },
  { id: 'signature', label: 'Signatures', empty: 'No signature notifications.' },
  { id: 'billing', label: 'Billing', empty: 'No billing notifications.' },
  { id: 'support', label: 'Support', empty: 'No support notifications.' },
] as const;
export type InboxTab = (typeof INBOX_TABS)[number]['id'];

export function isInboxTab(value: string | null): value is InboxTab {
  return INBOX_TABS.some((t) => t.id === value);
}

const SEVERITY_TONES: Record<string, Tone> = { info: 'b', warning: 'y', critical: 'r', success: 'g', neutral: 'n' };

export function severityTone(severity: string): Tone {
  return SEVERITY_TONES[severity] ?? 'n';
}

/** Mark icons by the catalogue's lucide name, falling back to the severity glyph. */
const ICONS: Record<string, LucideIcon> = {
  shield: Shield,
  'shield-check': ShieldCheck,
  'scan-line': ScanLine,
  'scan-barcode': ScanBarcode,
  'map-pin': MapPin,
  'file-text': FileText,
  signature: Signature,
  'clipboard-check': ClipboardCheck,
  'credit-card': CreditCard,
  bell: Bell,
  users: Users,
  info: Info,
  'alert-triangle': AlertTriangle,
};

export function markIcon(n: Pick<NotificationItem, 'icon' | 'severity'>): LucideIcon {
  if (n.icon && ICONS[n.icon]) return ICONS[n.icon]!;
  switch (n.severity) {
    case 'critical':
      return AlertOctagon;
    case 'warning':
      return AlertTriangle;
    case 'success':
      return CircleCheck;
    case 'info':
      return Info;
    default:
      return Bell;
  }
}

/** C29 pills from `actionState`. `review` is amber for approvals and blue for submitted work. */
export function actionPill(n: Pick<NotificationItem, 'actionState' | 'requiresAction'>): { tone: Tone; icon: LucideIcon; label: string } | null {
  switch (n.actionState) {
    case 'review':
      return n.requiresAction === 'approval' ? { tone: 'y', icon: Clock3, label: 'Review' } : { tone: 'b', icon: CircleDot, label: 'Review' };
    case 'flagged':
      return { tone: 'r', icon: AlertCircle, label: 'Flagged' };
    case 'received':
      return { tone: 'g', icon: CircleCheck, label: 'Received' };
    case 'resend':
      return { tone: 'y', icon: Clock3, label: 'Resend' };
    case 'pending':
      return { tone: 'y', icon: Clock3, label: 'Pending' };
    case 'resolved':
      return { tone: 'n', icon: Minus, label: 'Done' };
    case 'granted':
    case 'active':
      return { tone: 'g', icon: CircleCheck, label: 'Granted' };
    case 'declined':
    case 'failed':
      return { tone: 'r', icon: XCircle, label: n.actionState === 'declined' ? 'Declined' : 'Failed' };
    case 'retry':
      return { tone: 'y', icon: Clock3, label: 'Retry' };
    case 'closed':
      return { tone: 'n', icon: Minus, label: n.actionState.charAt(0).toUpperCase() + n.actionState.slice(1) };
    case 'none':
      return null;
    default:
      return { tone: 'n', icon: Minus, label: n.actionState.charAt(0).toUpperCase() + n.actionState.slice(1).replace(/_/g, ' ') };
  }
}

/** "Today", "Yesterday", then "15 Dec 2026" (company time zone). */
export function dayLabel(isoDate: string, timeZone: string, now = new Date()): string {
  const today = todayIso(timeZone, now);
  if (isoDate === today) return 'Today';
  if (isoDate === addDaysIso(today, -1)) return 'Yesterday';
  return formatDate(isoDate);
}

export interface DayGroup {
  day: string;
  label: string;
  items: NotificationItem[];
}

/** Groups newest-first items by their day in the company time zone. */
export function groupByDay(items: readonly NotificationItem[], timeZone: string, now = new Date()): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const day = toIsoDate(item.createdAt, timeZone) ?? item.createdAt.slice(0, 10);
    const last = groups.at(-1);
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, label: dayLabel(day, timeZone, now), items: [item] });
  }
  return groups;
}
