/**
 * Engine unit tests. Rule values come from test data (the illustrative demo versions and inline
 * snapshots), never from the engine: the BRD worked example (65 PV + 154 battery = 219 STCs) is a
 * fixture of the illustrative rule, and changing any parameter changes the result.
 */
import { BRD_WORKED_EXAMPLE, DEMO_RULE_VERSIONS } from '../../../database/seed/demo/stc-data';
import { hashCanonical } from '../../../database/seed/support';
import type { StcRuleParameters } from '../../../database/schema';
import { calculateWith, runFixture, selectVersion } from './engine';
import { parametersHash } from './hash';
import { boundaryTests, emptyParameters, runMethod, validateParameters } from './methods';
import type { FixtureSnapshot, RuleVersionSnapshot, StcCalculationResult, StcCalculationUnavailable } from './types';

function snapshot(index: 0 | 1, overrides: Partial<RuleVersionSnapshot> = {}): RuleVersionSnapshot {
  const v = DEMO_RULE_VERSIONS[index];
  return {
    id: `${v.ruleSetCode.toLowerCase()}-v${v.versionNo}`,
    ruleSetCode: v.ruleSetCode,
    technology: v.systemType,
    versionNo: v.versionNo,
    name: v.name,
    status: 'published',
    methodCode: v.methodCode,
    regions: [],
    effectiveFrom: v.effectiveFrom,
    effectiveTo: null,
    parameters: structuredClone(v.parameters),
    parametersHash: hashCanonical(v.parameters),
    validInputs: structuredClone(v.validInputs),
    roundingMode: 'floor',
    referenceSourceId: 'src-1',
    referenceSourceName: 'Reference',
    sourceReference: v.sourceReference,
    isIllustrative: true,
    ...overrides,
  };
}

const pv = (o: Partial<RuleVersionSnapshot> = {}) => snapshot(0, o);
const battery = (o: Partial<RuleVersionSnapshot> = {}) => snapshot(1, o);

const workedInputs = {
  state: 'VIC',
  postcode: BRD_WORKED_EXAMPLE.postcode,
  pv: { capacityKw: BRD_WORKED_EXAMPLE.pvCapacityKw, deemingYears: 5 },
  battery: { usableKwh: BRD_WORKED_EXAMPLE.batteryUsableKwh, configuration: 'dc_coupled' },
};

describe('calculateWith (BRD worked example on the illustrative rule)', () => {
  it('reproduces 65 PV + 154 battery = 219 STCs with full provenance when illustrative rules are allowed', () => {
    const result = calculateWith([pv(), battery()], workedInputs, BRD_WORKED_EXAMPLE.installationDate, { allowIllustrative: true, now: new Date('2026-12-17T03:00:00Z') });
    expect(result.unavailable).toBe(false);
    const r = result as StcCalculationResult;
    expect(r.totalStcs).toBe(BRD_WORKED_EXAMPLE.totalStcs);
    expect(r.components.map((c) => [c.technology, c.stcs])).toEqual([
      ['pv', BRD_WORKED_EXAMPLE.pvStcs],
      ['battery', BRD_WORKED_EXAMPLE.batteryStcs],
    ]);
    expect(r.illustrative).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(['illustrative_rule', 'illustrative_rule']);
    const [pvc, bc] = r.components;
    expect(pvc).toMatchObject({ ruleVersionId: 'pv-v1', versionNo: 1, roundingMode: 'floor', unrounded: '65.175', parametersHash: hashCanonical(DEMO_RULE_VERSIONS[0].parameters) });
    expect(pvc.breakdown).toMatchObject({ zone: 4, rating: '1.185', deemingYears: 5, maxDeemingYears: 5, capacityKw: '11' });
    expect(bc).toMatchObject({ unrounded: '154.36' });
    expect(bc.breakdown).toMatchObject({ weightedKwh: '22.7', factor: '6.8000' });
    expect(r.calculatedAt).toBe('2026-12-17T03:00:00.000Z');
    expect(r.engineVersion).toMatch(/^stc-engine\//);
  });

  it('answers "Estimate unavailable" (never zero) when only illustrative versions apply and they are not allowed', () => {
    const result = calculateWith([pv(), battery()], workedInputs, BRD_WORKED_EXAMPLE.installationDate, { allowIllustrative: false }) as StcCalculationUnavailable;
    expect(result.unavailable).toBe(true);
    expect(result.reason).toBe('illustrative_not_permitted');
    expect(result.components).toHaveLength(2);
    expect('totalStcs' in result).toBe(false);
  });

  it('uses a verified (non-illustrative) version without the flag', () => {
    const result = calculateWith([pv({ isIllustrative: false })], { postcode: '3186', pv: { capacityKw: '6.6' } }, '2026-08-01', { allowIllustrative: false }) as StcCalculationResult;
    expect(result.unavailable).toBe(false);
    // 6.6 × 1.185 × 5 = 39.105 → floor 39
    expect(result.totalStcs).toBe(39);
    expect(result.illustrative).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it('is unavailable when no version covers the date (battery before 1 May 2026) and keeps the PV part visible', () => {
    const result = calculateWith([pv(), battery()], workedInputs, '2026-04-30', { allowIllustrative: true }) as StcCalculationUnavailable;
    expect(result.unavailable).toBe(true);
    expect(result.reason).toBe('no_rule_version');
    expect(result.components[0]).toMatchObject({ technology: 'pv', stcs: 65 });
    expect(result.components[1]).toMatchObject({ technology: 'battery', reason: 'no_rule_version' });
  });

  it('rejects invalid dates and empty inputs', () => {
    expect(calculateWith([pv()], workedInputs, '2026-02-30', { allowIllustrative: true })).toMatchObject({ unavailable: true, reason: 'installation_date_invalid' });
    expect(calculateWith([pv()], { state: 'VIC' }, '2026-06-01', { allowIllustrative: true })).toMatchObject({ unavailable: true, reason: 'no_components' });
  });

  it('follows the parameters: a different rating or rounding mode changes the answer', () => {
    const params: StcRuleParameters = structuredClone(DEMO_RULE_VERSIONS[0].parameters);
    params.zoneRatings = params.zoneRatings!.map((z) => (z.zone === 4 ? { ...z, rating: '1.2' } : z));
    const changed = calculateWith([pv({ parameters: params })], { postcode: '3186', pv: { capacityKw: '11', deemingYears: 5 } }, '2026-12-17', { allowIllustrative: true }) as StcCalculationResult;
    expect(changed.totalStcs).toBe(66); // 11 × 1.2 × 5
    const ceiling = calculateWith([pv({ roundingMode: 'ceil' })], { postcode: '3186', pv: { capacityKw: '11' } }, '2026-12-17', { allowIllustrative: true }) as StcCalculationResult;
    expect(ceiling.totalStcs).toBe(66); // ceil(65.175)
  });
});

describe('selectVersion', () => {
  const national = pv({ id: 'national', versionNo: 2, isIllustrative: false });
  const vic = pv({ id: 'vic', versionNo: 3, regions: ['VIC'], isIllustrative: false });

  it('prefers a state version over a national one, and falls back to national elsewhere', () => {
    expect(selectVersion([national, vic], 'pv', '2026-06-01', 'VIC', false)).toMatchObject({ ok: true, version: { id: 'vic' } });
    expect(selectVersion([national, vic], 'pv', '2026-06-01', 'NSW', false)).toMatchObject({ ok: true, version: { id: 'national' } });
    expect(selectVersion([vic], 'pv', '2026-06-01', null, false)).toMatchObject({ ok: false, reason: 'no_rule_version' });
  });

  it('serves superseded versions inside their own period and never drafts, reviews or retired ones', () => {
    const old = pv({ id: 'old', status: 'superseded', effectiveTo: '2026-06-30', isIllustrative: false });
    const next = pv({ id: 'next', versionNo: 2, effectiveFrom: '2026-07-01', isIllustrative: false });
    expect(selectVersion([old, next], 'pv', '2026-06-30', 'VIC', false)).toMatchObject({ version: { id: 'old' } });
    expect(selectVersion([old, next], 'pv', '2026-07-01', 'VIC', false)).toMatchObject({ version: { id: 'next' } });
    for (const status of ['draft', 'in_review', 'scheduled', 'retired'] as const) {
      expect(selectVersion([pv({ status, isIllustrative: false })], 'pv', '2026-06-01', 'VIC', false).ok).toBe(false);
    }
  });
});

describe('runMethod (PV)', () => {
  it('validates the system class from rule parameters (BRD p11-06)', () => {
    const v = pv({ validInputs: { maxEligibleKw: '100', systemClasses: ['grid_connected'] } });
    expect(runMethod(v, { postcode: '3186', capacityKw: '11' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'system_class_required', field: 'pv.systemClass' });
    expect(runMethod(v, { postcode: '3186', capacityKw: '11', systemClass: 'off_grid' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'system_class_not_eligible' });
    expect(runMethod(v, { postcode: '3186', capacityKw: '11', systemClass: 'GRID_CONNECTED' }, '2026-12-17')).toMatchObject({ ok: true, stcs: 65 });
  });

  it('warns (without blocking) when the panel count is below the rule minimum (BRD p3-04)', () => {
    const v = pv({ validInputs: { maxEligibleKw: '100', minPanelCount: 4 } });
    const out = runMethod(v, { postcode: '3186', capacityKw: '1.2', panelCount: 3 }, '2026-12-17');
    expect(out).toMatchObject({ ok: true, warnings: [{ code: 'panel_count_below_minimum' }] });
  });

  it('caps deeming years at the period maximum and rejects more', () => {
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '11', deemingYears: 3 }, '2026-12-17')).toMatchObject({ ok: true, stcs: 39 }); // 39.105
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '11', deemingYears: 6 }, '2026-12-17')).toMatchObject({ ok: false, reason: 'deeming_years_invalid' });
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '11' }, '2027-03-01')).toMatchObject({ ok: true, breakdown: { deemingYears: 4 } });
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '11' }, '2028-01-01')).toMatchObject({ ok: false, reason: 'deeming_period_missing' });
  });

  it('keeps leading-zero postcodes as text and reports uncovered postcodes and capacity limits', () => {
    expect(runMethod(pv(), { postcode: '0800', capacityKw: '5' }, '2026-12-17')).toMatchObject({ ok: true, breakdown: { zone: 1 } });
    expect(runMethod(pv(), { postcode: '1500', capacityKw: '5' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'postcode_not_covered' });
    expect(runMethod(pv(), { postcode: '800', capacityKw: '5' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'invalid_input' });
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '100.01' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'capacity_above_maximum' });
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '0' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'invalid_input' });
    expect(runMethod(pv(), { postcode: '3186', capacityKw: '11' }, '2025-12-31')).toMatchObject({ ok: false, reason: 'outside_effective_period' });
  });

  it('reports incomplete parameter tables instead of guessing', () => {
    expect(runMethod(pv({ parameters: emptyParameters('pv_postcode_zone_deeming') }), { postcode: '3186', capacityKw: '5' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'parameters_incomplete' });
    const noRating = structuredClone(DEMO_RULE_VERSIONS[0].parameters);
    noRating.zoneRatings = noRating.zoneRatings!.filter((z) => z.zone !== 4);
    expect(runMethod(pv({ parameters: noRating }), { postcode: '3186', capacityKw: '5' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'zone_rating_missing' });
  });
});

describe('runMethod (battery)', () => {
  it.each([
    ['14', 95], // 14 × 1 × 6.8 = 95.2
    ['14.01', 95], // 14 + 0.006 → 95.2408
    ['28', 152], // 14 + 8.4 = 22.4 × 6.8 = 152.32
    ['50', 174], // 22.4 + 3.3 = 25.7 × 6.8 = 174.76
    ['5', 34], // 34
  ])('splits %s kWh across the capacity bands → %s STCs', (usable, expected) => {
    expect(runMethod(battery(), { usableKwh: usable, configuration: 'ac_coupled' }, '2026-12-17')).toMatchObject({ ok: true, stcs: expected });
  });

  it('enforces the usable capacity bounds, configurations and date bands from the parameters', () => {
    expect(runMethod(battery(), { usableKwh: '50.01', configuration: 'ac_coupled' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'capacity_above_maximum' });
    expect(runMethod(battery({ validInputs: { minUsableKwh: '5', maxUsableKwh: '50' } }), { usableKwh: '4.99' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'capacity_below_minimum' });
    expect(runMethod(battery(), { usableKwh: '10', configuration: 'hybrid' }, '2026-12-17')).toMatchObject({ ok: false, reason: 'configuration_not_eligible' });
    const params = structuredClone(DEMO_RULE_VERSIONS[1].parameters);
    params.dateBands = [{ ordinal: 1, installedFrom: '2026-05-01', installedTo: '2026-06-30', factor: '6.8000', factorUnit: 'STCs per kWh' }];
    expect(runMethod(battery({ parameters: params }), { usableKwh: '10', configuration: 'ac_coupled' }, '2026-07-01')).toMatchObject({ ok: false, reason: 'date_band_missing' });
  });

  it('applies the rounding mode of the version', () => {
    expect(runMethod(battery({ roundingMode: 'half_up' }), { usableKwh: '30', configuration: 'dc_coupled' }, '2026-12-17')).toMatchObject({ stcs: 154 });
    expect(runMethod(battery({ roundingMode: 'ceil' }), { usableKwh: '30', configuration: 'dc_coupled' }, '2026-12-17')).toMatchObject({ stcs: 155 });
  });
});

describe('fixtures and boundary tests', () => {
  const fx = (id: string, inputs: FixtureSnapshot['inputs'], expectedStcs: number, lastStatus: FixtureSnapshot['lastStatus'] = 'not_run'): FixtureSnapshot => ({ id, name: id, inputs, expectedStcs, lastStatus });

  it('marks a fixture matched, mismatched or errored', () => {
    const v = battery();
    expect(runFixture(v, fx('a', { installationDate: '2026-12-17', usableKwh: '30', configuration: 'dc_coupled' }, 154))).toMatchObject({ status: 'matched', actualStcs: 154 });
    expect(runFixture(v, fx('b', { installationDate: '2026-12-17', usableKwh: '30', configuration: 'dc_coupled' }, 155))).toMatchObject({ status: 'mismatch', actualStcs: 154 });
    expect(runFixture(v, fx('c', { installationDate: '2026-04-30', usableKwh: '30', configuration: 'dc_coupled' }, 154))).toMatchObject({ status: 'error', actualStcs: null });
  });

  it('reports the worst fixture status per band, and Review where no fixture covers a band', () => {
    const rows = boundaryTests(battery(), [
      fx('low', { installationDate: '2026-05-01', usableKwh: '14' }, 95, 'matched'),
      fx('mid', { installationDate: '2026-12-17', usableKwh: '20' }, 0, 'mismatch'),
    ]);
    const cap = rows.filter((r) => r.table === 'capacityBands').map((r) => r.status);
    expect(cap).toEqual(['matched', 'mismatch', 'review']);
    expect(rows.find((r) => r.table === 'dateBands')?.status).toBe('mismatch');
  });

  it('maps PV fixtures to postcode zones, zone ratings and deeming periods', () => {
    const rows = boundaryTests(pv(), [fx('w', { installationDate: '2026-12-17', postcode: '3186', capacityKw: '11' }, 65, 'matched')]);
    expect(rows.find((r) => r.table === 'postcodeZones' && r.index === 2)?.status).toBe('matched');
    expect(rows.find((r) => r.table === 'postcodeZones' && r.index === 0)?.status).toBe('review');
    expect(rows.filter((r) => r.table === 'zoneRatings').map((r) => r.status)).toEqual(['review', 'review', 'review', 'matched']);
    expect(rows.filter((r) => r.table === 'deemingPeriods').map((r) => r.status)).toEqual(['matched', 'review']);
  });
});

describe('validateParameters', () => {
  it('accepts the illustrative demo versions', () => {
    for (const v of DEMO_RULE_VERSIONS) expect(validateParameters(v.methodCode, v.parameters, v.validInputs, v.effectiveFrom, null)).toEqual([]);
  });

  it('finds gaps, overlaps, bad shares and a last band that misses the maximum', () => {
    const p: StcRuleParameters = {
      capacityBands: [
        { ordinal: 1, lowerKwh: '0', lowerInclusive: true, upperKwh: '14', factorShare: '1.0000' },
        { ordinal: 2, lowerKwh: '15', lowerInclusive: false, upperKwh: '28', factorShare: '1.2' },
        { ordinal: 3, lowerKwh: '28', lowerInclusive: false, upperKwh: '40', factorShare: '0.15001' },
      ],
      dateBands: [
        { ordinal: 1, installedFrom: '2026-05-02', installedTo: '2026-06-30', factor: '6.8', factorUnit: 'STCs per kWh' },
        { ordinal: 2, installedFrom: '2026-07-02', installedTo: null, factor: '-1', factorUnit: '' },
      ],
    };
    const paths = validateParameters('battery_capacity_band_taper', p, { maxUsableKwh: '50' }, '2026-05-01', null).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'parameters.capacityBands.1.lowerKwh',
        'parameters.capacityBands.1.factorShare',
        'parameters.capacityBands.2.factorShare',
        'parameters.capacityBands.2.upperKwh',
        'parameters.dateBands.0.installedFrom',
        'parameters.dateBands.1.installedFrom',
        'parameters.dateBands.1.factor',
        'parameters.dateBands.1.factorUnit',
      ]),
    );
  });

  it('checks PV postcodes (text, no overlaps), ratings per zone and deeming years', () => {
    const p: StcRuleParameters = {
      postcodeZones: [
        { postcodeFrom: '0800', postcodeTo: '0999', zone: 1 },
        { postcodeFrom: '0900', postcodeTo: '1200', zone: 2 },
        { postcodeFrom: '800', postcodeTo: '0700', zone: 0 },
      ],
      zoneRatings: [{ zone: 1, rating: '1.62222', ratingUnit: 'MWh/kW' }],
      deemingPeriods: [{ ordinal: 1, installedFrom: '2026-01-01', installedTo: null, years: 16 }],
    };
    const paths = validateParameters('pv_postcode_zone_deeming', p, {}, '2026-01-01', null).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'parameters.postcodeZones.1.postcodeFrom',
        'parameters.postcodeZones.1.zone',
        'parameters.postcodeZones.2.postcodeFrom',
        'parameters.postcodeZones.2.zone',
        'parameters.zoneRatings.0.rating',
        'parameters.deemingPeriods.0.years',
        'validInputs.maxEligibleKw',
      ]),
    );
  });

  it('requires at least one row in each table of a blank version', () => {
    expect(validateParameters('battery_capacity_band_taper', emptyParameters('battery_capacity_band_taper'), {}, '2026-01-01', null).map((i) => i.path)).toEqual(
      expect.arrayContaining(['parameters.capacityBands', 'parameters.dateBands', 'validInputs.maxUsableKwh']),
    );
  });
});

describe('parametersHash', () => {
  it('matches the seeded hash and ignores object key order (jsonb reorders keys)', () => {
    const params = DEMO_RULE_VERSIONS[1].parameters;
    expect(parametersHash(params)).toBe(hashCanonical(params));
    const reordered = JSON.parse(JSON.stringify({ dateBands: params.dateBands, capacityBands: params.capacityBands!.map((b) => ({ factorShare: b.factorShare, upperKwh: b.upperKwh, lowerInclusive: b.lowerInclusive, lowerKwh: b.lowerKwh, ordinal: b.ordinal })) }));
    expect(parametersHash(reordered)).toBe(parametersHash(params));
    expect(parametersHash(params)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when any value changes', () => {
    const params = structuredClone(DEMO_RULE_VERSIONS[1].parameters);
    const before = parametersHash(params);
    params.capacityBands![2].factorShare = '0.1501';
    expect(parametersHash(params)).not.toBe(before);
  });
});
