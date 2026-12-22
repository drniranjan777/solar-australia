import { AlertTriangle, CheckCircle2, CircleDashed, CircleOff, Clock3, FlaskConical, RefreshCw, Send, XCircle } from 'lucide-react';
import type { IconComponent, Tone } from '@solara/ui';
import type { MessageChannel, RuleDeliveryState, RuleTiming } from './api';

export interface PillSpec {
  tone: Tone;
  icon: IconComponent;
  label: string;
}

/** S17 provider card status: the saved channel's connection state (icon + text). */
export function channelStatusPill(configStatus: string, configured: boolean): PillSpec {
  if (!configured || configStatus === 'not_configured') return { tone: 'n', icon: CircleOff, label: 'Not configured' };
  switch (configStatus) {
    case 'connected':
      return { tone: 'g', icon: CheckCircle2, label: 'Connected' };
    case 'error':
      return { tone: 'r', icon: XCircle, label: 'Test failed' };
    case 'disabled':
      return { tone: 'n', icon: CircleOff, label: 'Disabled' };
    default:
      return { tone: 'y', icon: CircleDashed, label: 'Not tested' };
  }
}

export function environmentPill(environment: string | null): PillSpec | null {
  if (environment === 'live') return { tone: 'g', icon: CheckCircle2, label: 'Live' };
  if (environment === 'sandbox') return { tone: 'b', icon: FlaskConical, label: 'Sandbox' };
  return null;
}

export function domainPill(status: string): PillSpec {
  if (status === 'verified') return { tone: 'g', icon: CheckCircle2, label: 'Domain verified' };
  if (status === 'failed') return { tone: 'r', icon: XCircle, label: 'Domain verification failed' };
  return { tone: 'y', icon: Clock3, label: 'Domain verification pending' };
}

/** Delivery rules table "Last delivery" column. */
export function deliveryPill(state: RuleDeliveryState | string): PillSpec {
  switch (state) {
    case 'sent':
      return { tone: 'g', icon: Send, label: 'Sent' };
    case 'retry':
      return { tone: 'y', icon: RefreshCw, label: 'Retrying' };
    case 'failed':
      return { tone: 'r', icon: AlertTriangle, label: 'Failed' };
    case 'pending':
      return { tone: 'b', icon: Clock3, label: 'Pending' };
    case 'off':
      return { tone: 'n', icon: CircleOff, label: 'Off' };
    default:
      return { tone: 'n', icon: CircleDashed, label: 'Not sent yet' };
  }
}

export const CHANNEL_LABELS: Record<MessageChannel, string> = { push: 'App notification', email: 'Email', sms: 'SMS' };

export const TIMING_LABELS: Record<RuleTiming, string> = {
  immediate: 'Immediately',
  after_professionals_sign: 'After the professionals sign',
  before_due: 'Hours before due',
  reminder_until_done: 'Remind until done',
  before_expiry: 'Days before expiry',
};

/** Timings a rule may use; mirrors the backend rule check (expiry warnings stay on expiry timing). */
export function timingOptions(triggerKey: string, current: RuleTiming): RuleTiming[] {
  if (current === 'before_expiry') return ['before_expiry'];
  const options: RuleTiming[] = ['immediate', 'before_due', 'reminder_until_done'];
  return triggerKey === 'signature_request' ? ['after_professionals_sign', ...options] : options;
}
