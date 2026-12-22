import { describe, expect, it } from 'vitest';
import type { StcRuleVersionSummary } from './api';
import { fixtureBody } from './FixturesModal';
import { BATTERY_METHOD, batteryDetail } from './testData';
import { bandLabel, cellProblem, defaultVersionId, emptyRow, fixtureInputsLabel, formFromDetail, formProblems, payloadFromForm, shareLabel, statusPillValue } from './model';

const summary = (id: string, status: StcRuleVersionSummary['status'], technology: 'pv' | 'battery', updatedAt: string): StcRuleVersionSummary => ({
  ...batteryDetail(),
  id,
  status,
  technology,
  updatedAt,
});

describe('S07 model', () => {
  it('maps rule statuses onto the stcRule pill vocabulary', () => {
    expect(statusPillValue('published')).toEqual({ value: 'active' });
    expect(statusPillValue('superseded')).toEqual({ value: 'archived', label: 'Superseded' });
    expect(statusPillValue('retired')).toEqual({ value: 'archived', label: 'Retired' });
    expect(statusPillValue('in_review')).toEqual({ value: 'in_review' });
  });

  it('selects the newest draft, else in review, else the active PV version', () => {
    expect(defaultVersionId([])).toBeNull();
    const items = [summary('a', 'published', 'battery', '2026-01-03'), summary('b', 'published', 'pv', '2026-01-01'), summary('c', 'draft', 'battery', '2026-01-02')];
    expect(defaultVersionId(items)).toBe('c');
    expect(defaultVersionId(items.slice(0, 2))).toBe('b');
    expect(defaultVersionId([summary('d', 'in_review', 'pv', '2026-01-01'), ...items.slice(0, 2)])).toBe('d');
  });

  it('labels capacity bands and shares as S07 shows them', () => {
    expect(bandLabel({ lowerKwh: '0', upperKwh: '14' }, 0)).toBe('0 to 14 kWh');
    expect(bandLabel({ lowerKwh: '14', upperKwh: '28' }, 1)).toBe('Above 14 to 28 kWh');
    expect(shareLabel('0.6000')).toBe('60%');
    expect(shareLabel('0.1525')).toBe('15.25%');
    expect(shareLabel('')).toBe('—');
  });

  it('round-trips a version through the form into a PATCH body with ordinals and inclusive bounds', () => {
    const form = formFromDetail(batteryDetail(), BATTERY_METHOD);
    expect(form.tables.capacityBands[1]).toEqual({ lowerKwh: '10', upperKwh: '20', factorShare: '0.5000' });
    expect(form.validInputs.configurations).toBe('ac_coupled, dc_coupled');
    form.tables.capacityBands.push(emptyRow(BATTERY_METHOD.tables[0].columns, form.tables.capacityBands[1]));
    form.tables.capacityBands[2].upperKwh = '30';
    form.tables.capacityBands[2].factorShare = '0.1';
    form.region = 'VIC';
    const body = payloadFromForm(form, BATTERY_METHOD, 3);
    expect(body).toMatchObject({ rowVersion: 3, regions: ['VIC'], effectiveTo: null, referenceSourceId: 'src-1', revisionReason: 'date_change' });
    expect(body.parameters).toEqual({
      capacityBands: [
        { ordinal: 1, lowerKwh: '0', upperKwh: '10', factorShare: '1.0000', lowerInclusive: true },
        { ordinal: 2, lowerKwh: '10', upperKwh: '20', factorShare: '0.5000', lowerInclusive: false },
        { ordinal: 3, lowerKwh: '20', upperKwh: '30', factorShare: '0.1', lowerInclusive: false },
      ],
      dateBands: [{ ordinal: 1, installedFrom: '2027-07-01', installedTo: null, factor: '2.5000', factorUnit: 'STCs per kWh' }],
    });
    expect(body.validInputs).toEqual({ maxUsableKwh: '20', configurations: ['ac_coupled', 'dc_coupled'] });
  });

  it('flags format problems with the server field paths', () => {
    const form = formFromDetail(batteryDetail(), BATTERY_METHOD);
    form.tables.capacityBands[0].upperKwh = '10 kWh';
    form.tables.capacityBands[1].factorShare = '1.5';
    form.effectiveTo = '2027-01-01';
    form.revisionReason = 'other';
    expect(formProblems(form, BATTERY_METHOD)).toEqual({
      effectiveTo: '"Effective to" must be on or after the effective date.',
      revisionNote: 'Describe the revision when the reason is "Other".',
      'parameters.capacityBands.0.upperKwh': 'Enter a number, e.g. 14 or 0.6',
      'parameters.capacityBands.1.factorShare': 'Enter a share from 0 to 1',
    });
    expect(cellProblem({ key: 'p', label: 'P', kind: 'postcode' }, '800')).toBe('Enter 4 digits, e.g. 0800');
    expect(cellProblem({ key: 'p', label: 'P', kind: 'postcode' }, '0800')).toBeNull();
    expect(cellProblem({ key: 'r', label: 'R', kind: 'decimal', decimals: 4 }, '1.12345')).toBe('At most 4 decimal places');
    expect(cellProblem({ key: 't', label: 'T', kind: 'date', optional: true }, '')).toBeNull();
  });

  it('builds fixture bodies per technology and describes their inputs', () => {
    const base = { name: 'Band edge', installationDate: '2027-07-01', postcode: '', capacityKw: '', deemingYears: '', systemClass: '', usableKwh: '10', configuration: 'ac_coupled', expectedStcs: '25', referenceCapturedOn: '', source: '' };
    expect(fixtureBody(base, 'battery').body).toEqual({ name: 'Band edge', inputs: { installationDate: '2027-07-01', usableKwh: '10', configuration: 'ac_coupled' }, expectedStcs: 25 });
    expect(fixtureBody({ ...base, expectedStcs: '2.5' }, 'battery').problems).toHaveProperty('expectedStcs');
    expect(fixtureBody(base, 'pv').problems).toEqual({ 'inputs.postcode': 'Enter a 4-digit postcode.', 'inputs.capacityKw': 'Enter the capacity in kW.' });
    expect(fixtureInputsLabel({ installationDate: '2026-05-01', usableKwh: '14' })).toBe('Usable 14 kWh • installed 01 May 2026');
    expect(fixtureInputsLabel({ usableKwh: '13.500', capacityKw: '6.60' })).toBe('6.6 kW • Usable 13.5 kWh');
  });
});
