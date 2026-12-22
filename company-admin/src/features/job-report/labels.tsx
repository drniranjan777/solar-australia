import { AlertTriangle, CircleCheck, CircleDot, Clock3, FileWarning, Loader2, Minus, PencilLine, XCircle } from 'lucide-react';
import { formatAud, formatNumber, formatRateCents, Pill, type IconComponent, type Tone } from '@solara/ui';
import type { ContentState, PackCover, PackState, PackStatus, ReportFee } from './api';

interface PillSpec {
  tone: Tone;
  icon: IconComponent;
  label: string;
  spin?: boolean;
}

/** Pack contents state (C19): icon + text, never colour alone. */
const CONTENT: Record<ContentState, PillSpec> = {
  ready: { tone: 'g', icon: CircleCheck, label: 'Ready' },
  pending: { tone: 'y', icon: Clock3, label: 'Pending' },
  missing: { tone: 'r', icon: AlertTriangle, label: 'Missing' },
  not_required: { tone: 'n', icon: Minus, label: 'Not required' },
};

export function ContentPill({ state }: { state: ContentState }) {
  const p = CONTENT[state] ?? CONTENT.pending;
  return (
    <Pill tone={p.tone} icon={p.icon}>
      {p.label}
    </Pill>
  );
}

/** Sheet header pill (C19, C48, UI-JW-10). */
const PACK_STATE: Record<PackState, PillSpec> = {
  draft: { tone: 'y', icon: PencilLine, label: 'Draft' },
  approved: { tone: 'g', icon: CircleCheck, label: 'Approved' },
  exported: { tone: 'g', icon: CircleCheck, label: 'Approved' },
};

export function PackStatePill({ state }: { state: PackState }) {
  const p = PACK_STATE[state];
  return (
    <Pill tone={p.tone} icon={p.icon}>
      {p.label}
    </Pill>
  );
}

/** Generated pack status (C19 "Previous exports", C48 header). */
const PACK_STATUS: Record<PackStatus, PillSpec> = {
  queued: { tone: 'b', icon: Clock3, label: 'Queued' },
  generating: { tone: 'b', icon: Loader2, label: 'Generating', spin: true },
  ready: { tone: 'g', icon: CircleCheck, label: 'Ready' },
  failed: { tone: 'r', icon: XCircle, label: 'Generation failed' },
  superseded: { tone: 'n', icon: FileWarning, label: 'Superseded' },
};

export function PackStatusPill({ status }: { status: PackStatus }) {
  const p = PACK_STATUS[status] ?? { tone: 'n' as Tone, icon: CircleDot, label: status };
  return (
    <Pill tone={p.tone} icon={p.icon} spin={p.spin}>
      {p.label}
    </Pill>
  );
}

export const SIGNATURE_DOCS_LABEL: Record<PackCover['signaturesDocsStatus'], string> = {
  reviewed: 'Reviewed',
  pending: 'Pending',
  missing: 'Missing',
  not_required: 'Not required',
};

/**
 * "219 × A$0.40" when PV and battery share a rate, otherwise "65 × A$0.40 + 154 × A$0.30". Rates come
 * from the quote or the active plan version; null when no rate is configured.
 */
export function feeFormula(fee: Pick<ReportFee, 'pvUnits' | 'batteryUnits' | 'pvRateCents' | 'batteryRateCents'>): string | null {
  const { pvUnits, batteryUnits, pvRateCents, batteryRateCents } = fee;
  const rate = (c: number) => formatRateCents(c, 'aud');
  if (pvUnits + batteryUnits === 0) return null;
  if (batteryUnits === 0) return pvRateCents === null ? null : `${formatNumber(pvUnits)} × ${rate(pvRateCents)}`;
  if (pvUnits === 0) return batteryRateCents === null ? null : `${formatNumber(batteryUnits)} × ${rate(batteryRateCents)}`;
  if (pvRateCents === null || batteryRateCents === null) return null;
  if (pvRateCents === batteryRateCents) return `${formatNumber(pvUnits + batteryUnits)} × ${rate(pvRateCents)}`;
  return `${formatNumber(pvUnits)} × ${rate(pvRateCents)} + ${formatNumber(batteryUnits)} × ${rate(batteryRateCents)}`;
}

export const amountText = (cents: number | null) => (cents === null ? 'Not available' : formatAud(cents));

/** Eyebrow of the C19 dark panel. */
export function exportEyebrow(fee: ReportFee, exportedBefore: boolean): string {
  if (fee.kind === 'delta') return 'Changed job export';
  return exportedBefore ? 'Final export' : 'First final export';
}
