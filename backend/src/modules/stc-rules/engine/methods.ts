/**
 * STC calculation methods (S07 "method code"). A method is the calculation SHAPE, versioned in code
 * (STC_ENGINE_VERSION) and covered by fixtures; every value it uses — postcode zones, zone ratings,
 * deeming periods, capacity bands, factor shares, date-band factors, limits, eligible classes and the
 * rounding mode — is a published, versioned rule parameter (BRD p11; CONVENTIONS §2.7). No regulatory
 * constant lives in this file.
 *
 *   pv_postcode_zone_deeming      STCs = round(capacityKw × rating(zone(postcode)) × deemingYears(date))
 *   battery_capacity_band_taper   STCs = round(Σ overlap(usableKwh, band) × factorShare(band) × factor(date))
 */
import type { StcCapacityBand, StcDateBand, StcDeemingPeriod, StcMethodCode, StcPostcodeZoneRange, StcRuleParameters, StcValidInputs, StcZoneRating } from '../../../database/schema';
import { decimalPlaces, Exact, isPlainDecimal } from './decimal';
import type {
  BatteryComponentInput,
  BoundaryStatus,
  FixtureSnapshot,
  MethodOutcome,
  PvComponentInput,
  RuleVersionSnapshot,
  StcTechnology,
  StcValidationIssue,
  StcWarning,
} from './types';

// ------------------------------------------------------------------ small helpers

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const POSTCODE = /^\d{4}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The ISO date after `iso` (calendar arithmetic in UTC, no time zone shift). */
export function nextIsoDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function previousIsoDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Inclusive date range check; null `to` is open-ended. ISO dates compare as text. */
export function dateWithin(date: string, from: string, to: string | null | undefined): boolean {
  return date >= from && (to === null || to === undefined || date <= to);
}

function byOrdinal<T extends { ordinal: number }>(rows: readonly T[] | undefined): T[] {
  return [...(rows ?? [])].sort((a, b) => a.ordinal - b.ordinal);
}

/** Human date for messages ("01/05/2026"), day first (BRD p13). */
export function auDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function fail(reason: Extract<MethodOutcome, { ok: false }>['reason'], message: string, field?: string): MethodOutcome {
  return field ? { ok: false, reason, message, field } : { ok: false, reason, message };
}

// ------------------------------------------------------------------ method metadata (rendered generically by S07)

export interface ParameterColumn {
  key: string;
  label: string;
  kind: 'decimal' | 'share' | 'integer' | 'postcode' | 'date' | 'text' | 'boolean';
  /** Maximum decimal places for decimal/share columns. */
  decimals?: number;
  optional?: boolean;
}

export interface ParameterTable {
  key: keyof StcRuleParameters;
  label: string;
  columns: ParameterColumn[];
  /** Fixtures are required for every row of this table before submission (S07 unlock conditions). */
  requiresFixturePerRow: boolean;
}

export interface ValidInputField {
  key: keyof StcValidInputs;
  label: string;
  kind: 'decimal' | 'integer' | 'string_list';
  required: boolean;
}

export interface MethodDefinition {
  code: StcMethodCode;
  technology: StcTechnology;
  /** S07 rule library summary ("Postcode and date", "Capacity bands"). */
  label: string;
  description: string;
  tables: ParameterTable[];
  validInputs: ValidInputField[];
  /** Fixture input fields shown in "Add fixture". */
  fixtureInputs: Array<'postcode' | 'capacityKw' | 'deemingYears' | 'systemClass' | 'usableKwh' | 'configuration'>;
}

export const METHOD_DEFINITIONS: Record<StcMethodCode, MethodDefinition> = {
  pv_postcode_zone_deeming: {
    code: 'pv_postcode_zone_deeming',
    technology: 'pv',
    label: 'Postcode and date',
    description: 'Rated capacity × zone rating of the postcode × deeming years for the installation date, rounded with the version’s mode.',
    tables: [
      {
        key: 'postcodeZones',
        label: 'Postcode zones',
        columns: [
          { key: 'postcodeFrom', label: 'Postcode from', kind: 'postcode' },
          { key: 'postcodeTo', label: 'Postcode to', kind: 'postcode' },
          { key: 'zone', label: 'Zone', kind: 'integer' },
        ],
        requiresFixturePerRow: false,
      },
      {
        key: 'zoneRatings',
        label: 'Zone ratings',
        columns: [
          { key: 'zone', label: 'Zone', kind: 'integer' },
          { key: 'rating', label: 'Rating', kind: 'decimal', decimals: 4 },
          { key: 'ratingUnit', label: 'Unit', kind: 'text' },
        ],
        requiresFixturePerRow: false,
      },
      {
        key: 'deemingPeriods',
        label: 'Deeming period',
        columns: [
          { key: 'installedFrom', label: 'Installed from', kind: 'date' },
          { key: 'installedTo', label: 'Installed to', kind: 'date', optional: true },
          { key: 'years', label: 'Years', kind: 'integer' },
        ],
        requiresFixturePerRow: true,
      },
    ],
    validInputs: [
      { key: 'maxEligibleKw', label: 'Maximum eligible capacity (kW)', kind: 'decimal', required: true },
      { key: 'systemClasses', label: 'Eligible system classes', kind: 'string_list', required: false },
      { key: 'minPanelCount', label: 'Minimum panel count (warning only)', kind: 'integer', required: false },
    ],
    fixtureInputs: ['postcode', 'capacityKw', 'deemingYears', 'systemClass'],
  },
  battery_capacity_band_taper: {
    code: 'battery_capacity_band_taper',
    technology: 'battery',
    label: 'Capacity bands',
    description: 'Usable capacity split across capacity bands, each weighted by its factor share, × the factor of the installation date band, rounded with the version’s mode.',
    tables: [
      {
        key: 'capacityBands',
        label: 'Capacity bands',
        columns: [
          { key: 'lowerKwh', label: 'Lower (kWh)', kind: 'decimal', decimals: 2 },
          { key: 'upperKwh', label: 'Upper (kWh)', kind: 'decimal', decimals: 2 },
          { key: 'factorShare', label: 'Factor share', kind: 'share', decimals: 4 },
        ],
        requiresFixturePerRow: true,
      },
      {
        key: 'dateBands',
        label: 'Date bands',
        columns: [
          { key: 'installedFrom', label: 'Installed from', kind: 'date' },
          { key: 'installedTo', label: 'Installed to', kind: 'date', optional: true },
          { key: 'factor', label: 'Factor', kind: 'decimal', decimals: 4 },
          { key: 'factorUnit', label: 'Unit', kind: 'text' },
        ],
        requiresFixturePerRow: true,
      },
    ],
    validInputs: [
      { key: 'minUsableKwh', label: 'Minimum usable capacity (kWh)', kind: 'decimal', required: false },
      { key: 'maxUsableKwh', label: 'Maximum usable capacity (kWh)', kind: 'decimal', required: true },
      { key: 'configurations', label: 'Accepted configurations', kind: 'string_list', required: false },
    ],
    fixtureInputs: ['usableKwh', 'configuration'],
  },
};

export function methodFor(code: StcMethodCode): MethodDefinition {
  return METHOD_DEFINITIONS[code];
}

/** Default method of a technology for a blank version. */
export function defaultMethodFor(technology: StcTechnology): StcMethodCode {
  return technology === 'pv' ? 'pv_postcode_zone_deeming' : 'battery_capacity_band_taper';
}

/** Empty parameter tables for a blank version of a method. */
export function emptyParameters(code: StcMethodCode): StcRuleParameters {
  return code === 'pv_postcode_zone_deeming' ? { postcodeZones: [], zoneRatings: [], deemingPeriods: [] } : { capacityBands: [], dateBands: [] };
}

// ------------------------------------------------------------------ lookups

function zoneOf(zones: readonly StcPostcodeZoneRange[] | undefined, postcode: string): StcPostcodeZoneRange | undefined {
  return (zones ?? []).find((z) => postcode >= z.postcodeFrom && postcode <= z.postcodeTo);
}

function ratingOf(ratings: readonly StcZoneRating[] | undefined, zone: number): StcZoneRating | undefined {
  return (ratings ?? []).find((r) => r.zone === zone);
}

function periodOn<T extends { installedFrom: string; installedTo: string | null }>(rows: readonly T[] | undefined, date: string): T | undefined {
  return (rows ?? []).find((r) => dateWithin(date, r.installedFrom, r.installedTo));
}

// ------------------------------------------------------------------ calculations

function calculatePv(version: RuleVersionSnapshot, input: PvComponentInput, date: string): MethodOutcome {
  const p = version.parameters;
  const valid = version.validInputs ?? {};
  if (!p.postcodeZones?.length || !p.zoneRatings?.length || !p.deemingPeriods?.length) {
    return fail('parameters_incomplete', `PV rule v${version.versionNo} has incomplete parameter tables.`);
  }

  const classes = (valid.systemClasses ?? []).filter((c) => c.trim() !== '');
  if (classes.length) {
    const cls = input.systemClass?.trim();
    if (!cls) return fail('system_class_required', `Choose the PV system class. Eligible classes: ${classes.join(', ')}.`, 'pv.systemClass');
    if (!classes.some((c) => c.toLowerCase() === cls.toLowerCase())) {
      return fail('system_class_not_eligible', `System class "${cls}" is not eligible under PV rule v${version.versionNo}.`, 'pv.systemClass');
    }
  }

  const postcode = input.postcode?.trim() ?? '';
  if (!POSTCODE.test(postcode)) return fail('invalid_input', 'Enter a four-digit postcode.', 'pv.postcode');
  const capacity = isPlainDecimal(input.capacityKw) ? Exact.parse(input.capacityKw) : null;
  if (!capacity || !capacity.gt(Exact.ZERO)) return fail('invalid_input', 'Enter the PV capacity in kW (greater than zero).', 'pv.capacityKw');

  const maxKw = Exact.parse(valid.maxEligibleKw ?? null);
  if (!maxKw) return fail('parameters_incomplete', `PV rule v${version.versionNo} has no maximum eligible capacity.`);
  if (capacity.gt(maxKw)) {
    return fail('capacity_above_maximum', `${capacity.toString()} kW is above the maximum eligible capacity of ${maxKw.toString()} kW.`, 'pv.capacityKw');
  }

  const zone = zoneOf(p.postcodeZones, postcode);
  if (!zone) return fail('postcode_not_covered', `Postcode ${postcode} is not covered by PV rule v${version.versionNo}.`, 'pv.postcode');
  const rating = ratingOf(p.zoneRatings, zone.zone);
  const ratingValue = rating ? Exact.parse(rating.rating) : null;
  if (!rating || !ratingValue) return fail('zone_rating_missing', `Zone ${zone.zone} has no rating in PV rule v${version.versionNo}.`);

  const period = periodOn(p.deemingPeriods, date);
  if (!period) return fail('deeming_period_missing', `No deeming period covers ${auDate(date)} in PV rule v${version.versionNo}.`);
  let years = period.years;
  if (input.deemingYears !== null && input.deemingYears !== undefined) {
    if (!Number.isInteger(input.deemingYears) || input.deemingYears < 1 || input.deemingYears > period.years) {
      return fail('deeming_years_invalid', `Deeming years must be a whole number from 1 to ${period.years} for ${auDate(date)}.`, 'pv.deemingYears');
    }
    years = input.deemingYears;
  }

  const unrounded = capacity.mul(ratingValue).mul(Exact.of(years));
  const stcs = Number(unrounded.round(version.roundingMode));
  const warnings: StcWarning[] = [];
  const minPanels = valid.minPanelCount;
  if (typeof minPanels === 'number' && minPanels > 0 && typeof input.panelCount === 'number' && input.panelCount < minPanels) {
    warnings.push({ code: 'panel_count_below_minimum', message: `${input.panelCount} panels is below the minimum of ${minPanels} for PV rule v${version.versionNo}.` });
  }
  return {
    ok: true,
    stcs,
    unrounded: unrounded.toString(),
    breakdown: {
      postcode,
      zone: zone.zone,
      zoneRange: `${zone.postcodeFrom}–${zone.postcodeTo}`,
      rating: rating.rating,
      ratingUnit: rating.ratingUnit,
      capacityKw: capacity.toString(),
      deemingYears: years,
      maxDeemingYears: period.years,
      deemingPeriod: { installedFrom: period.installedFrom, installedTo: period.installedTo },
      systemClass: input.systemClass ?? null,
      roundingMode: version.roundingMode,
    },
    warnings,
  };
}

function calculateBattery(version: RuleVersionSnapshot, input: BatteryComponentInput, date: string): MethodOutcome {
  const p = version.parameters;
  const valid = version.validInputs ?? {};
  const bands = byOrdinal(p.capacityBands);
  if (!bands.length || !p.dateBands?.length) {
    return fail('parameters_incomplete', `Battery rule v${version.versionNo} has incomplete parameter tables.`);
  }
  const usable = isPlainDecimal(input.usableKwh) ? Exact.parse(input.usableKwh) : null;
  if (!usable || !usable.gt(Exact.ZERO)) return fail('invalid_input', 'Enter the usable battery capacity in kWh (greater than zero).', 'battery.usableKwh');

  const min = Exact.parse(valid.minUsableKwh ?? null);
  if (min && usable.lt(min)) {
    return fail('capacity_below_minimum', `${usable.toString()} kWh is below the minimum usable capacity of ${min.toString()} kWh.`, 'battery.usableKwh');
  }
  const max = Exact.parse(valid.maxUsableKwh ?? null) ?? Exact.parse(bands[bands.length - 1].upperKwh);
  if (!max) return fail('parameters_incomplete', `Battery rule v${version.versionNo} has no maximum usable capacity.`);
  if (usable.gt(max)) {
    return fail('capacity_above_maximum', `${usable.toString()} kWh is above the maximum usable capacity of ${max.toString()} kWh.`, 'battery.usableKwh');
  }

  const configurations = (valid.configurations ?? []).filter((c) => c.trim() !== '');
  if (configurations.length) {
    const cfg = input.configuration?.trim();
    if (!cfg || !configurations.includes(cfg)) {
      return fail('configuration_not_eligible', `Choose an accepted battery configuration: ${configurations.join(', ')}.`, 'battery.configuration');
    }
  }

  const dateBand = periodOn(p.dateBands, date);
  const factor = dateBand ? Exact.parse(dateBand.factor) : null;
  if (!dateBand || !factor) return fail('date_band_missing', `No date band covers ${auDate(date)} in battery rule v${version.versionNo}.`);

  let effective = Exact.ZERO;
  const shares: Array<Record<string, unknown>> = [];
  for (const band of bands) {
    const lower = Exact.parse(band.lowerKwh);
    const upper = Exact.parse(band.upperKwh);
    const share = Exact.parse(band.factorShare);
    if (!lower || !upper || !share) return fail('parameters_incomplete', `Capacity band ${band.ordinal} of battery rule v${version.versionNo} is incomplete.`);
    const within = Exact.max(Exact.ZERO, Exact.min(usable, upper).sub(lower));
    const weighted = within.mul(share);
    effective = effective.add(weighted);
    shares.push({ ordinal: band.ordinal, lowerKwh: band.lowerKwh, upperKwh: band.upperKwh, factorShare: band.factorShare, kwhInBand: within.toString(), weightedKwh: weighted.toString() });
  }
  if (usable.gt(Exact.parse(bands[bands.length - 1].upperKwh) ?? Exact.ZERO)) {
    return fail('capacity_above_maximum', `${usable.toString()} kWh is above the last capacity band of battery rule v${version.versionNo}.`, 'battery.usableKwh');
  }

  const unrounded = effective.mul(factor);
  return {
    ok: true,
    stcs: Number(unrounded.round(version.roundingMode)),
    unrounded: unrounded.toString(),
    breakdown: {
      usableKwh: usable.toString(),
      configuration: input.configuration ?? null,
      bands: shares,
      weightedKwh: effective.toString(),
      factor: dateBand.factor,
      factorUnit: dateBand.factorUnit,
      dateBand: { installedFrom: dateBand.installedFrom, installedTo: dateBand.installedTo },
      roundingMode: version.roundingMode,
    },
    warnings: [],
  };
}

/**
 * Runs the version's method on one component. The caller has already chosen the version for the
 * installation date; a date outside the version's period is reported, never extrapolated.
 */
export function runMethod(version: RuleVersionSnapshot, input: PvComponentInput | BatteryComponentInput, installationDate: string): MethodOutcome {
  if (!isIsoDate(installationDate)) return fail('installation_date_invalid', 'Enter a valid installation date.', 'installationDate');
  if (!dateWithin(installationDate, version.effectiveFrom, version.effectiveTo)) {
    return fail('outside_effective_period', `${auDate(installationDate)} is outside the effective period of ${version.technology === 'pv' ? 'PV' : 'battery'} rule v${version.versionNo}.`, 'installationDate');
  }
  switch (version.methodCode) {
    case 'pv_postcode_zone_deeming':
      return calculatePv(version, input as PvComponentInput, installationDate);
    case 'battery_capacity_band_taper':
      return calculateBattery(version, input as BatteryComponentInput, installationDate);
    default: {
      const unknown: never = version.methodCode;
      return fail('parameters_incomplete', `Method ${String(unknown)} is not supported by this engine version.`);
    }
  }
}

/** Component input of a fixture for the version's method. */
export function fixtureComponentInput(version: Pick<RuleVersionSnapshot, 'methodCode'>, fixture: Pick<FixtureSnapshot, 'inputs'>): PvComponentInput | BatteryComponentInput {
  const i = fixture.inputs;
  return version.methodCode === 'pv_postcode_zone_deeming'
    ? { postcode: i.postcode ?? null, capacityKw: i.capacityKw ?? null, deemingYears: i.deemingYears ?? null, systemClass: i.systemClass ?? null }
    : { usableKwh: i.usableKwh ?? null, configuration: i.configuration ?? null };
}

// ------------------------------------------------------------------ parameter validation (S07 inputs / validation)

function checkDecimal(issues: StcValidationIssue[], path: string, value: unknown, label: string, opts: { decimals?: number; min?: Exact; max?: Exact; positive?: boolean } = {}): Exact | null {
  if (!isPlainDecimal(value)) {
    issues.push({ path, message: `Enter ${label} as a number.` });
    return null;
  }
  const x = Exact.parse(value)!;
  if (opts.decimals !== undefined && decimalPlaces(value) > opts.decimals) {
    issues.push({ path, message: `Use at most ${opts.decimals} decimal places for ${label}.` });
  }
  if (opts.positive && !x.gt(Exact.ZERO)) issues.push({ path, message: `${capitalise(label)} must be greater than zero.` });
  if (opts.min && x.lt(opts.min)) issues.push({ path, message: `${capitalise(label)} must be at least ${opts.min.toString()}.` });
  if (opts.max && x.gt(opts.max)) issues.push({ path, message: `${capitalise(label)} must be at most ${opts.max.toString()}.` });
  return x;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Contiguous, non-overlapping date periods starting on the version's effective date and inside its period. */
function checkPeriods(
  issues: StcValidationIssue[],
  table: string,
  rows: ReadonlyArray<{ ordinal: number; installedFrom: string; installedTo: string | null }>,
  effectiveFrom: string,
  effectiveTo: string | null,
): void {
  rows.forEach((row, i) => {
    const path = `parameters.${table}.${i}`;
    if (!isIsoDate(row.installedFrom)) issues.push({ path: `${path}.installedFrom`, message: 'Enter the first installation date of this row.' });
    if (row.installedTo !== null && !isIsoDate(row.installedTo)) issues.push({ path: `${path}.installedTo`, message: 'Enter a valid last installation date, or leave it open.' });
    if (isIsoDate(row.installedFrom) && isIsoDate(row.installedTo) && row.installedTo < row.installedFrom) {
      issues.push({ path: `${path}.installedTo`, message: 'The last installation date must be on or after the first.' });
    }
    if (i === 0 && isIsoDate(row.installedFrom) && row.installedFrom !== effectiveFrom) {
      issues.push({ path: `${path}.installedFrom`, message: `The first row must start on the effective date (${auDate(effectiveFrom)}).` });
    }
    if (i > 0) {
      const prev = rows[i - 1];
      if (prev.installedTo === null) {
        issues.push({ path: `parameters.${table}.${i - 1}.installedTo`, message: 'Only the last row can be open-ended.' });
      } else if (isIsoDate(prev.installedTo) && isIsoDate(row.installedFrom) && row.installedFrom !== nextIsoDate(prev.installedTo)) {
        issues.push({ path: `${path}.installedFrom`, message: `Rows must be contiguous: start on ${auDate(nextIsoDate(prev.installedTo))}.` });
      }
    }
    // An open-ended last row is fine: the version's own period ends it.
    if (effectiveTo && isIsoDate(row.installedTo) && row.installedTo > effectiveTo) {
      issues.push({ path: `${path}.installedTo`, message: `Rows must end by the version's last effective date (${auDate(effectiveTo)}).` });
    }
  });
}

function checkOrdinals(issues: StcValidationIssue[], table: string, rows: ReadonlyArray<{ ordinal: number }>): void {
  rows.forEach((row, i) => {
    if (row.ordinal !== i + 1) issues.push({ path: `parameters.${table}.${i}.ordinal`, message: 'Rows must be numbered 1, 2, 3… in order.' });
  });
}

function validatePv(parameters: StcRuleParameters, valid: StcValidInputs, effectiveFrom: string, effectiveTo: string | null): StcValidationIssue[] {
  const issues: StcValidationIssue[] = [];
  const zones = parameters.postcodeZones ?? [];
  const ratings = parameters.zoneRatings ?? [];
  const periods = parameters.deemingPeriods ?? [];
  if (!zones.length) issues.push({ path: 'parameters.postcodeZones', message: 'Add at least one postcode zone.' });
  if (!ratings.length) issues.push({ path: 'parameters.zoneRatings', message: 'Add at least one zone rating.' });
  if (!periods.length) issues.push({ path: 'parameters.deemingPeriods', message: 'Add at least one deeming period.' });

  zones.forEach((z, i) => {
    const path = `parameters.postcodeZones.${i}`;
    if (!POSTCODE.test(z.postcodeFrom ?? '')) issues.push({ path: `${path}.postcodeFrom`, message: 'Enter a four-digit postcode (keep leading zeros, e.g. 0800).' });
    if (!POSTCODE.test(z.postcodeTo ?? '')) issues.push({ path: `${path}.postcodeTo`, message: 'Enter a four-digit postcode (keep leading zeros, e.g. 0800).' });
    if (POSTCODE.test(z.postcodeFrom ?? '') && POSTCODE.test(z.postcodeTo ?? '') && z.postcodeTo < z.postcodeFrom) {
      issues.push({ path: `${path}.postcodeTo`, message: '"Postcode to" must not be lower than "Postcode from".' });
    }
    if (!Number.isInteger(z.zone) || z.zone < 1) issues.push({ path: `${path}.zone`, message: 'Zone must be a whole number of 1 or more.' });
    else if (!ratings.some((r) => r.zone === z.zone)) issues.push({ path: `${path}.zone`, message: `Zone ${z.zone} has no rating.` });
  });
  const sorted = zones.map((z, i) => ({ z, i })).sort((a, b) => (a.z.postcodeFrom < b.z.postcodeFrom ? -1 : a.z.postcodeFrom > b.z.postcodeFrom ? 1 : 0));
  for (let k = 1; k < sorted.length; k++) {
    const prev = sorted[k - 1].z;
    const cur = sorted[k];
    if (cur.z.postcodeFrom <= prev.postcodeTo) {
      issues.push({ path: `parameters.postcodeZones.${cur.i}.postcodeFrom`, message: `Overlaps postcodes ${prev.postcodeFrom}–${prev.postcodeTo}.` });
    }
  }

  const seenZones = new Set<number>();
  ratings.forEach((r, i) => {
    const path = `parameters.zoneRatings.${i}`;
    if (!Number.isInteger(r.zone) || r.zone < 1) issues.push({ path: `${path}.zone`, message: 'Zone must be a whole number of 1 or more.' });
    else if (seenZones.has(r.zone)) issues.push({ path: `${path}.zone`, message: `Zone ${r.zone} is rated twice.` });
    seenZones.add(r.zone);
    checkDecimal(issues, `${path}.rating`, r.rating, 'the rating', { decimals: 4, min: Exact.ZERO });
    if (!r.ratingUnit?.trim()) issues.push({ path: `${path}.ratingUnit`, message: 'Enter the rating unit from the reference.' });
  });

  checkOrdinals(issues, 'deemingPeriods', periods);
  periods.forEach((d, i) => {
    if (!Number.isInteger(d.years) || d.years < 1 || d.years > 15) issues.push({ path: `parameters.deemingPeriods.${i}.years`, message: 'Deeming years must be a whole number from 1 to 15.' });
  });
  checkPeriods(issues, 'deemingPeriods', byOrdinal(periods), effectiveFrom, effectiveTo);

  if (valid.maxEligibleKw === undefined || valid.maxEligibleKw === null || valid.maxEligibleKw === '') {
    issues.push({ path: 'validInputs.maxEligibleKw', message: 'Enter the maximum eligible capacity (kW).' });
  } else {
    checkDecimal(issues, 'validInputs.maxEligibleKw', valid.maxEligibleKw, 'the maximum eligible capacity', { decimals: 2, positive: true });
  }
  checkStringList(issues, 'validInputs.systemClasses', valid.systemClasses, 'system class');
  if (valid.minPanelCount !== undefined && valid.minPanelCount !== null && (!Number.isInteger(valid.minPanelCount) || valid.minPanelCount < 1)) {
    issues.push({ path: 'validInputs.minPanelCount', message: 'Minimum panel count must be a whole number of 1 or more.' });
  }
  return issues;
}

function checkStringList(issues: StcValidationIssue[], path: string, list: string[] | undefined, label: string): void {
  if (!list) return;
  const seen = new Set<string>();
  list.forEach((v, i) => {
    const t = (v ?? '').trim();
    if (!t) issues.push({ path: `${path}.${i}`, message: `Enter the ${label} or remove the row.` });
    else if (seen.has(t.toLowerCase())) issues.push({ path: `${path}.${i}`, message: `"${t}" is listed twice.` });
    seen.add(t.toLowerCase());
  });
}

function validateBattery(parameters: StcRuleParameters, valid: StcValidInputs, effectiveFrom: string, effectiveTo: string | null): StcValidationIssue[] {
  const issues: StcValidationIssue[] = [];
  const bands = parameters.capacityBands ?? [];
  const dateBands = parameters.dateBands ?? [];
  if (!bands.length) issues.push({ path: 'parameters.capacityBands', message: 'Add at least one capacity band.' });
  if (!dateBands.length) issues.push({ path: 'parameters.dateBands', message: 'Add at least one date band.' });

  checkOrdinals(issues, 'capacityBands', bands);
  const ordered: StcCapacityBand[] = byOrdinal(bands);
  let prevUpper: Exact | null = null;
  ordered.forEach((b, i) => {
    const path = `parameters.capacityBands.${i}`;
    const lower = checkDecimal(issues, `${path}.lowerKwh`, b.lowerKwh, 'the lower bound', { decimals: 2, min: Exact.ZERO });
    const upper = checkDecimal(issues, `${path}.upperKwh`, b.upperKwh, 'the upper bound', { decimals: 2 });
    checkDecimal(issues, `${path}.factorShare`, b.factorShare, 'the factor share', { decimals: 4, min: Exact.ZERO, max: Exact.ONE });
    if (lower && upper && !upper.gt(lower)) issues.push({ path: `${path}.upperKwh`, message: 'The upper bound must be above the lower bound.' });
    if (i === 0) {
      if (lower && !lower.eq(Exact.ZERO)) issues.push({ path: `${path}.lowerKwh`, message: 'The first band starts at 0 kWh.' });
      if (!b.lowerInclusive) issues.push({ path: `${path}.lowerInclusive`, message: 'The first band includes its lower bound.' });
    } else {
      if (lower && prevUpper && !lower.eq(prevUpper)) issues.push({ path: `${path}.lowerKwh`, message: `Bands must not leave gaps or overlap: start at ${prevUpper.toString()} kWh.` });
      if (b.lowerInclusive) issues.push({ path: `${path}.lowerInclusive`, message: 'Later bands start above the previous upper bound.' });
    }
    prevUpper = upper;
  });

  const max = valid.maxUsableKwh;
  if (max === undefined || max === null || max === '') {
    issues.push({ path: 'validInputs.maxUsableKwh', message: 'Enter the maximum usable capacity (kWh).' });
  } else {
    const maxX = checkDecimal(issues, 'validInputs.maxUsableKwh', max, 'the maximum usable capacity', { decimals: 2, positive: true });
    const last = ordered.length ? Exact.parse(ordered[ordered.length - 1].upperKwh) : null;
    if (maxX && last && !last.eq(maxX)) {
      issues.push({ path: `parameters.capacityBands.${ordered.length - 1}.upperKwh`, message: `The last band must end at the maximum usable capacity (${maxX.toString()} kWh).` });
    }
  }
  if (valid.minUsableKwh !== undefined && valid.minUsableKwh !== null && valid.minUsableKwh !== '') {
    const minX = checkDecimal(issues, 'validInputs.minUsableKwh', valid.minUsableKwh, 'the minimum usable capacity', { decimals: 2, min: Exact.ZERO });
    const maxX = Exact.parse(valid.maxUsableKwh ?? null);
    if (minX && maxX && !minX.lt(maxX)) issues.push({ path: 'validInputs.minUsableKwh', message: 'The minimum must be below the maximum usable capacity.' });
  }
  checkStringList(issues, 'validInputs.configurations', valid.configurations, 'configuration');

  checkOrdinals(issues, 'dateBands', dateBands);
  const orderedDates: StcDateBand[] = byOrdinal(dateBands);
  orderedDates.forEach((d, i) => {
    const path = `parameters.dateBands.${i}`;
    checkDecimal(issues, `${path}.factor`, d.factor, 'the factor', { decimals: 4, min: Exact.ZERO });
    if (!d.factorUnit?.trim()) issues.push({ path: `${path}.factorUnit`, message: 'Enter the factor unit from the reference.' });
  });
  checkPeriods(issues, 'dateBands', orderedDates, effectiveFrom, effectiveTo);
  return issues;
}

/** Cross-row validation of a version's parameters and valid inputs (blocks submission, shown inline). */
export function validateParameters(
  methodCode: StcMethodCode,
  parameters: StcRuleParameters,
  validInputs: StcValidInputs,
  effectiveFrom: string,
  effectiveTo: string | null,
): StcValidationIssue[] {
  return methodCode === 'pv_postcode_zone_deeming'
    ? validatePv(parameters ?? {}, validInputs ?? {}, effectiveFrom, effectiveTo)
    : validateBattery(parameters ?? {}, validInputs ?? {}, effectiveFrom, effectiveTo);
}

// ------------------------------------------------------------------ boundary tests (S07 "Boundary test" column)

function worst(statuses: FixtureSnapshot['lastStatus'][]): BoundaryStatus {
  if (!statuses.length) return 'review';
  if (statuses.some((s) => s === 'mismatch' || s === 'error')) return 'mismatch';
  if (statuses.some((s) => s === 'not_run')) return 'not_run';
  return 'matched';
}

export interface BoundaryRow {
  table: keyof StcRuleParameters;
  index: number;
  status: BoundaryStatus;
  fixtureIds: string[];
}

/**
 * The "Boundary test" of each parameter row: the worst status of the fixtures at or inside the row's
 * bounds ("Review" when no fixture covers it yet).
 */
export function boundaryTests(version: Pick<RuleVersionSnapshot, 'methodCode' | 'parameters'>, fixtures: readonly FixtureSnapshot[]): BoundaryRow[] {
  const p = version.parameters ?? {};
  const rows: BoundaryRow[] = [];
  const add = (table: keyof StcRuleParameters, index: number, matches: FixtureSnapshot[]) =>
    rows.push({ table, index, status: worst(matches.map((f) => f.lastStatus)), fixtureIds: matches.map((f) => f.id) });

  if (version.methodCode === 'battery_capacity_band_taper') {
    (p.capacityBands ?? []).forEach((band, index) => {
      const lower = Exact.parse(band.lowerKwh);
      const upper = Exact.parse(band.upperKwh);
      add(
        'capacityBands',
        index,
        fixtures.filter((f) => {
          const u = Exact.parse(f.inputs.usableKwh ?? null);
          return !!u && !!lower && !!upper && u.gte(lower) && u.lte(upper);
        }),
      );
    });
    (p.dateBands ?? []).forEach((band, index) =>
      add('dateBands', index, fixtures.filter((f) => isIsoDate(f.inputs.installationDate) && dateWithin(f.inputs.installationDate, band.installedFrom, band.installedTo))),
    );
  } else {
    (p.postcodeZones ?? []).forEach((zone, index) =>
      add('postcodeZones', index, fixtures.filter((f) => !!f.inputs.postcode && f.inputs.postcode >= zone.postcodeFrom && f.inputs.postcode <= zone.postcodeTo)),
    );
    (p.zoneRatings ?? []).forEach((rating, index) =>
      add('zoneRatings', index, fixtures.filter((f) => !!f.inputs.postcode && zoneOf(p.postcodeZones, f.inputs.postcode)?.zone === rating.zone)),
    );
    (p.deemingPeriods ?? []).forEach((period: StcDeemingPeriod, index) =>
      add('deemingPeriods', index, fixtures.filter((f) => isIsoDate(f.inputs.installationDate) && dateWithin(f.inputs.installationDate, period.installedFrom, period.installedTo))),
    );
  }
  return rows;
}
