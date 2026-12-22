import { Boxes, BellRing, CircleDashed, CreditCard, HardDrive, MapPin, Plug, Send, type LucideIcon } from 'lucide-react';

/** Lucide icon for the catalogue's icon name (UI-12 rows). */
export const INTEGRATION_ICONS: Record<string, LucideIcon> = {
  'map-pin': MapPin,
  send: Send,
  'bell-ring': BellRing,
  'credit-card': CreditCard,
  'hard-drive': HardDrive,
  boxes: Boxes,
};

export function integrationIcon(name: string): LucideIcon {
  return INTEGRATION_ICONS[name] ?? Plug;
}

/** StatusPill "integration" domain value; "untested" has no own pill, so it shows as Not connected with its own label. */
export function integrationPillValue(status: string): 'not_connected' | 'sandbox' | 'connected' | 'degraded' | 'outage' {
  if (status === 'sandbox' || status === 'connected' || status === 'degraded' || status === 'outage') return status;
  return 'not_connected';
}

export function integrationPillLabel(status: string): string | undefined {
  return status === 'untested' ? 'Not tested' : undefined;
}

export const UNTESTED_ICON = CircleDashed;

export const ENVIRONMENT_LABELS: Record<string, string> = { sandbox: 'Sandbox', live: 'Live' };

export const LICENCE_STATUS: Record<string, { tone: 'g' | 'y' | 'n'; label: string }> = {
  pending: { tone: 'y', label: 'Pending activation' },
  active: { tone: 'g', label: 'Active' },
  revoked: { tone: 'n', label: 'Revoked' },
};
