import { ratedTotal, trimNumber } from '../jobs/job-totals';

export interface DesignLine {
  category: string;
  quantity: number;
  panel_w: string | null;
  ac_kw: string | null;
  usable_kwh: string | null;
}

export interface DesignTotals {
  dcKw: string | null;
  inverterAcKw: string | null;
  hasStorage: boolean;
  batteryUsableKwh: string | null;
}

/** Figures of the designer review (M25), with the shared rule: null as soon as one line has no rating. */
export function designTotals(jobType: string, lines: readonly DesignLine[]): DesignTotals {
  const total = (category: string, rating: (l: DesignLine) => string | null, perUnit = 1): string | null => {
    const sum = ratedTotal(lines.filter((l) => l.category === category), rating);
    return sum === null ? null : trimNumber(sum / perUnit);
  };
  const hasStorage = jobType !== 'PV' && lines.some((l) => l.category === 'battery');
  return {
    dcKw: total('panel', (l) => l.panel_w, 1000),
    inverterAcKw: total('inverter', (l) => l.ac_kw),
    hasStorage,
    batteryUsableKwh: hasStorage ? total('battery', (l) => l.usable_kwh) : null,
  };
}
