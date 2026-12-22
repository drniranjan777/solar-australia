/* Capacity totals of a job's active equipment lines (BRD p7: DC from panels, AC from inverters, nominal and usable storage). */
import type { JobTotals } from './dto/jobs.response';
import type { EquipmentLineRow } from './job-types';

type Rating = string | number | null | undefined;
type TotalsLine = Pick<EquipmentLineRow, 'category' | 'quantity' | 'snapshot'> & Partial<Pick<EquipmentLineRow, 'removedAt'>>;

/** "6.600" → "6.6", "11.000" → "11" (≤ 3 dp, trailing zeros trimmed). */
export function trimNumber(value: number, dp = 3): string {
  return Number(value.toFixed(dp)).toString();
}

/**
 * Σ quantity × unit rating of the lines of one category. Null without lines, and null as soon as one line
 * has no positive rating: a sum that leaves a line out looks complete, so it must never be stored, signed,
 * used for an estimate or charged for. Every capacity total goes through this function.
 */
export function ratedTotal<T extends { quantity: number | string }>(lines: readonly T[], rating: (line: T) => Rating): number | null {
  if (!lines.length || lines.some((l) => !(Number(rating(l)) > 0))) return null;
  return lines.reduce((n, l) => n + Number(rating(l)) * Number(l.quantity), 0);
}

/** A stored capacity as text ("11.000" → "11"); null when nobody entered a positive one. */
export function capacityText(value: string | null | undefined): string | null {
  return Number(value) > 0 ? trimNumber(Number(value)) : null;
}

export function computeTotals(lines: readonly TotalsLine[]): JobTotals {
  const of = (category: string) => lines.filter((l) => !l.removedAt && l.category === category);
  const panels = of('panel');
  const inverters = of('inverter');
  const batteries = of('battery');
  const count = (rows: readonly TotalsLine[]) => rows.reduce((n, l) => n + l.quantity, 0);
  const watts = ratedTotal(panels, (l) => l.snapshot.panelW);
  const dc = watts === null ? null : watts / 1000;
  const ac = ratedTotal(inverters, (l) => l.snapshot.nominalAcKw);
  return {
    dcKw: dc?.toFixed(3) ?? null,
    acKw: ac?.toFixed(3) ?? null,
    dcAcRatio: dc !== null && ac !== null ? (dc / ac).toFixed(2) : null,
    batteryNominalKwh: ratedTotal(batteries, (l) => l.snapshot.nominalKwh)?.toFixed(3) ?? null,
    batteryUsableKwh: ratedTotal(batteries, (l) => l.snapshot.usableKwh)?.toFixed(3) ?? null,
    panelCount: count(panels),
    inverterCount: count(inverters),
    batteryModuleCount: batteries.reduce((n, l) => n + l.quantity * (l.snapshot.moduleCount ?? 1), 0),
  };
}
