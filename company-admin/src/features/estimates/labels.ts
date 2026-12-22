import { formatRateCents } from '@solara/ui';
import type { EstimateBasis, EstimateFee } from './api';

export const BASIS_LABELS: Record<EstimateBasis, string> = {
  verified_rule: 'Verified rule',
  example_only: 'Example only',
  manual_reconciliation: 'Manual reconciliation',
  entered_quantities: 'Verified quantities',
};

/** "40¢ per STC" or "PV 40¢ • Battery 45¢" (C20, UI-CA-10). */
export function rateText(fee: Pick<EstimateFee, 'pvRateCents' | 'batteryRateCents'>, jobType: 'PV' | 'PVB' = 'PVB'): string {
  const pv = fee.pvRateCents;
  const battery = fee.batteryRateCents;
  if (jobType === 'PV' || battery === null || battery === pv) return pv === null ? 'No published rate' : `${formatRateCents(pv)} per STC`;
  return `PV ${pv === null ? '—' : formatRateCents(pv)} • Battery ${formatRateCents(battery)}`;
}

/** "PV v6 • Battery v4" from snapshot rule labels ("PV • v6"). */
export function rulesText(pv: string | null, battery: string | null): string {
  return [pv, battery].filter(Boolean).map((l) => l!.replace(' • ', ' ')).join(' • ') || '—';
}

