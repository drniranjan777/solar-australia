import { designTotals, type DesignLine } from './design-totals';

const line = (category: string, quantity: number, ratings: Partial<DesignLine> = {}): DesignLine => ({ category, quantity, panel_w: null, ac_kw: null, usable_kwh: null, ...ratings });

describe('designTotals', () => {
  it('adds up rated lines', () => {
    expect(designTotals('PVB', [line('panel', 22, { panel_w: '500' }), line('inverter', 1, { ac_kw: '10' }), line('battery', 2, { usable_kwh: '15' })])).toEqual({
      dcKw: '11',
      inverterAcKw: '10',
      hasStorage: true,
      batteryUsableKwh: '30',
    });
  });

  it('gives no partial sum when a line has no rating', () => {
    expect(designTotals('PVB', [line('panel', 22, { panel_w: '500' }), line('panel', 4), line('inverter', 1, { ac_kw: '0' }), line('battery', 1)])).toEqual({
      dcKw: null,
      inverterAcKw: null,
      hasStorage: true,
      batteryUsableKwh: null,
    });
  });

  it('has no storage on a PV job', () => {
    expect(designTotals('PV', [line('battery', 1, { usable_kwh: '15' })])).toEqual({ dcKw: null, inverterAcKw: null, hasStorage: false, batteryUsableKwh: null });
  });
});
