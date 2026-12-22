import { computeTotals } from '../jobs/job-totals';
import { compareSnapshots, externalValueCents, jobEstimateInputs, platformFee, ruleLabel } from './estimate-math';

describe('estimate-math', () => {
  it('labels rules like the C20 snapshot', () => {
    expect(ruleLabel('pv', 6)).toBe('PV • v6');
    expect(ruleLabel('battery', 4)).toBe('Battery • v4');
  });

  it('computes the external value only with a quantity and a rate', () => {
    expect(externalValueCents(219, 3700)).toBe(810_300);
    expect(externalValueCents(219, null)).toBeNull();
    expect(externalValueCents(null, 3700)).toBeNull();
    expect(externalValueCents(0, 3700)).toBe(0);
  });

  it('computes the platform fee from plan rates and never falls back to zero', () => {
    expect(platformFee({ pvStcs: 65, batteryStcs: 154, pvRateCents: 40, batteryRateCents: 40 })).toEqual({ available: true, billableUnits: 219, amountCents: 8760 });
    expect(platformFee({ pvStcs: 65, batteryStcs: 154, pvRateCents: 40, batteryRateCents: 45 })).toEqual({ available: true, billableUnits: 219, amountCents: 65 * 40 + 154 * 45 });
    expect(platformFee({ pvStcs: 65, batteryStcs: null, pvRateCents: 40, batteryRateCents: null })).toEqual({ available: true, billableUnits: 65, amountCents: 2600 });
    expect(platformFee({ pvStcs: 65, batteryStcs: 154, pvRateCents: 40, batteryRateCents: null })).toEqual({ available: false, reason: 'Your plan has no published rate.' });
    expect(platformFee({ pvStcs: null, batteryStcs: null, pvRateCents: 40, batteryRateCents: 40 })).toMatchObject({ available: false });
  });

  it('compares snapshots per component and lists changed inputs', () => {
    const cmp = compareSnapshots(
      { id: 'a', pvStcs: 60, batteryStcs: 152, totalStcs: 212, pvRuleLabel: 'PV • v5', batteryRuleLabel: 'Battery • v4', inputs: { pvCapacityKwDc: '10', postcode: '3186' } },
      { id: 'b', pvStcs: 65, batteryStcs: 154, totalStcs: 219, pvRuleLabel: 'PV • v6', batteryRuleLabel: 'Battery • v4', inputs: { pvCapacityKwDc: '11', postcode: '3186' } },
    );
    expect(cmp).toEqual({
      againstEstimateId: 'a',
      components: [
        { component: 'pv', previousQuantity: 60, newQuantity: 65, previousRuleLabel: 'PV • v5', newRuleLabel: 'PV • v6' },
        { component: 'battery', previousQuantity: 152, newQuantity: 154, previousRuleLabel: 'Battery • v4', newRuleLabel: 'Battery • v4' },
      ],
      previousTotal: 212,
      newTotal: 219,
      changedInputs: [{ key: 'pvCapacityKwDc', previous: '10', next: '11' }],
    });
  });

  it('reports missing job inputs', () => {
    const { inputs, missing } = jobEstimateInputs({
      jobType: 'PVB',
      installationDate: '2026-12-17',
      state: 'VIC',
      postcode: '3186',
      dcKw: '11.000',
      deemingPeriodYears: 5,
      pvSystemClass: null,
      panelCount: 22,
      batteryUsableKwh: null,
      batteryConfiguration: 'ac_coupled',
    });
    expect(missing).toEqual(['batteryUsableKwh']);
    expect(inputs).toMatchObject({ jobType: 'PVB', installationDate: '2026-12-17', pvCapacityKwDc: '11.000', deemingPeriodYears: 5, batteryConfiguration: 'ac_coupled' });
    expect('pvSystemClass' in inputs).toBe(false);
  });

  it('treats an unrated panel or battery as a missing input, never as a smaller system', () => {
    const line = (category: string, quantity: number, ratings: Record<string, string | null>) => ({ category, quantity, snapshot: { panelW: null, usableKwh: null, nominalKwh: null, moduleCount: null, ...ratings } }) as never;
    const { dcKw, batteryUsableKwh, panelCount } = computeTotals([line('panel', 20, { panelW: '440' }), line('panel', 5, {}), line('battery', 1, { usableKwh: '10' }), line('battery', 1, {})]);
    const { inputs, missing } = jobEstimateInputs({
      jobType: 'PVB', installationDate: '2026-12-17', state: 'VIC', postcode: '3186', dcKw, deemingPeriodYears: 5, pvSystemClass: null, panelCount, batteryUsableKwh, batteryConfiguration: null,
    });
    expect(missing).toEqual(['pvCapacityKwDc', 'batteryUsableKwh']);
    expect(inputs).not.toHaveProperty('pvCapacityKwDc');
    expect(inputs).not.toHaveProperty('batteryUsableKwh');
  });
});
