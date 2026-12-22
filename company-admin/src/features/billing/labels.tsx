import { AlertCircle, CircleCheck, CircleDot, Clock3, Minus, XCircle } from 'lucide-react';
import { formatAud, formatRateCents, formatTime, formatDate, Pill, type Tone } from '@solara/ui';
import type { IconComponent } from '@solara/ui';

/** Invoice pills (C21 table, C35 header): icon + text, never colour alone. */
const INVOICE_PILLS: Record<string, { tone: Tone; icon: IconComponent; label: string }> = {
  issued: { tone: 'g', icon: CircleCheck, label: 'Paid' },
  partially_refunded: { tone: 'b', icon: CircleDot, label: 'Part refunded' },
  refunded: { tone: 'b', icon: CircleDot, label: 'Refunded' },
  void: { tone: 'n', icon: Minus, label: 'Void' },
};

export function InvoiceStatusPill({ status }: { status: string }) {
  const pill = INVOICE_PILLS[status] ?? { tone: 'n' as Tone, icon: CircleDot, label: humanise(status) };
  return (
    <Pill tone={pill.tone} icon={pill.icon}>
      {pill.label}
    </Pill>
  );
}

/** Receipt delivery (C35): queued / sent / delivered / failed. */
export function DeliveryPill({ status }: { status: string }) {
  if (status === 'failed' || status === 'bounced')
    return (
      <Pill tone="r" icon={AlertCircle}>
        Failed
      </Pill>
    );
  if (status === 'queued' || status === 'pending' || status === 'sending')
    return (
      <Pill tone="y" icon={Clock3}>
        Queued
      </Pill>
    );
  return (
    <Pill tone="g" icon={CircleCheck}>
      {status === 'delivered' ? 'Delivered' : 'Sent'}
    </Pill>
  );
}

/** C36 panel title and "Payment status" value by failure category. */
export function failureText(status: string, category: string | null): { title: string; status: string } {
  if (status === 'cancelled' || category === 'cancelled_by_user') return { title: 'Payment cancelled', status: 'Cancelled' };
  if (status === 'expired' || category === 'session_expired') return { title: 'Checkout expired', status: 'Expired' };
  if (category === 'card_declined' || category === 'insufficient_funds') return { title: 'Card declined', status: 'Declined' };
  if (category === 'authentication_failed') return { title: 'Verification failed', status: 'Failed' };
  return { title: 'Payment failed', status: 'Failed' };
}

export function FailedPill({ label }: { label: string }) {
  return (
    <Pill tone="r" icon={XCircle}>
      {label}
    </Pill>
  );
}

/** "40¢ per STC", or "PV 40¢ • Battery 45¢" when the component rates differ. */
export function rateLabel(pvRateCents: number, batteryRateCents: number, unit = 'STC'): string {
  if (pvRateCents === batteryRateCents) return `${formatRateCents(pvRateCents)} per ${unit}`;
  return `PV ${formatRateCents(pvRateCents)} • Battery ${formatRateCents(batteryRateCents)}`;
}

/** "14:30 AEDT", prefixed with the date when it is not today in the company zone. */
export function expiryLabel(iso: string, timeZone: string, now = new Date()): string {
  const sameDay = formatDate(iso, { timeZone }) === formatDate(now, { timeZone });
  const time = formatTime(iso, timeZone, { zone: true });
  return sameDay ? time : `${formatDate(iso, { timeZone })}, ${time}`;
}

export function signedUnits(units: number): string {
  return units > 0 ? `+${units.toLocaleString('en-AU')}` : units.toLocaleString('en-AU');
}

export function humanise(value: string): string {
  return value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export const aud = (cents: number | null | undefined) => formatAud(cents ?? null);

export const METHOD_LABELS: Record<string, string> = {
  hosted: 'Hosted checkout',
  credits: 'Prepaid credits',
  credits_and_hosted: 'Prepaid credits + hosted checkout',
};
