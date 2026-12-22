/**
 * ILLUSTRATIVE STC rule versions for development and staging (CONVENTIONS §2.7; BRD p11).
 *
 * These parameters are NOT verified regulatory values. They are chosen so that the BRD worked example
 * reproduces (11 kW PV → 65 STCs, 30 kWh usable battery → 154 STCs) and every version is flagged
 * `isIllustrative = true`, which the portals show with an "Illustrative" badge. A production deployment must
 * publish verified versions from the Clean Energy Regulator reference through S07 instead. The calculation
 * shape lives in the stc-rules module's engine; the values only ever live in stc_rule_versions.parameters.
 */
import type { StcFixtureInputs, StcRuleParameters, StcValidInputs } from '../../schema/master';

/** BRD p10 "Keep three figures separate" worked example, used as fixtures and in tests. */
export const BRD_WORKED_EXAMPLE = {
  installationDate: '2026-12-17',
  postcode: '3186',
  pvCapacityKw: '11',
  batteryUsableKwh: '30',
  pvStcs: 65,
  batteryStcs: 154,
  totalStcs: 219,
  /** External reference value per STC (separate proposal, not a platform price). */
  referenceValueCents: 3700,
  totalValueCents: 810_300,
  installationPriceCents: 2_245_000,
  customerBalanceCents: 1_434_700,
  /** Growth plan rate (40¢ per STC, PV and battery). */
  serviceFeeRateCents: 40,
  serviceFeeCents: 8_760,
  pvFeeCents: 2_600,
  batteryFeeCents: 6_160,
} as const;

export const ILLUSTRATIVE_SOURCE = {
  name: 'CER entitlements (illustrative demo values)',
  url: 'https://www.cleanenergyregulator.gov.au/',
  notes:
    'Demo-only reference. Values in versions that cite this source are illustrative, chosen to reproduce the BRD worked example; ' +
    'they are not verified against the CER calculator and must not be used for real estimates.',
} as const;

export interface DemoRuleVersion {
  ruleSetCode: string;
  ruleSetName: string;
  systemType: 'pv' | 'battery';
  description: string;
  versionNo: number;
  name: string;
  methodCode: 'pv_postcode_zone_deeming' | 'battery_capacity_band_taper';
  effectiveFrom: string;
  parameters: StcRuleParameters;
  validInputs: StcValidInputs;
  sourceReference: string;
  changeNote: string;
  fixtures: Array<{ name: string; inputs: StcFixtureInputs; expectedStcs: number; source: string }>;
}

export const DEMO_RULE_VERSIONS: readonly DemoRuleVersion[] = [
  {
    ruleSetCode: 'PV',
    ruleSetName: 'Small-scale solar PV',
    systemType: 'pv',
    description: 'PV entitlement by postcode zone, zone rating and deeming period.',
    versionNo: 1,
    name: 'Postcode and date (illustrative)',
    methodCode: 'pv_postcode_zone_deeming',
    effectiveFrom: '2026-01-01',
    parameters: {
      postcodeZones: [
        { postcodeFrom: '0800', postcodeTo: '0999', zone: 1 },
        { postcodeFrom: '2000', postcodeTo: '2999', zone: 3 },
        { postcodeFrom: '3000', postcodeTo: '3999', zone: 4 },
        { postcodeFrom: '4000', postcodeTo: '4999', zone: 3 },
        { postcodeFrom: '5000', postcodeTo: '5999', zone: 3 },
        { postcodeFrom: '6000', postcodeTo: '6999', zone: 3 },
        { postcodeFrom: '7000', postcodeTo: '7999', zone: 4 },
      ],
      zoneRatings: [
        { zone: 1, rating: '1.622', ratingUnit: 'MWh/kW' },
        { zone: 2, rating: '1.536', ratingUnit: 'MWh/kW' },
        { zone: 3, rating: '1.382', ratingUnit: 'MWh/kW' },
        { zone: 4, rating: '1.185', ratingUnit: 'MWh/kW' },
      ],
      deemingPeriods: [
        { ordinal: 1, installedFrom: '2026-01-01', installedTo: '2026-12-31', years: 5 },
        { ordinal: 2, installedFrom: '2027-01-01', installedTo: '2027-12-31', years: 4 },
      ],
    },
    validInputs: { maxEligibleKw: '100' },
    sourceReference: 'CER entitlements — illustrative demo values (not verified)',
    changeNote: 'Illustrative PV rule for development; reproduces the BRD worked example.',
    fixtures: [
      {
        name: 'BRD worked example: 11 kW PV, Brighton VIC 3186',
        inputs: { installationDate: BRD_WORKED_EXAMPLE.installationDate, postcode: BRD_WORKED_EXAMPLE.postcode, capacityKw: BRD_WORKED_EXAMPLE.pvCapacityKw, deemingYears: 5 },
        expectedStcs: BRD_WORKED_EXAMPLE.pvStcs,
        source: 'BRD v3 p10 worked example (illustrative)',
      },
    ],
  },
  {
    ruleSetCode: 'BATTERY',
    ruleSetName: 'Small-scale battery',
    systemType: 'battery',
    description: 'Battery entitlement by usable capacity band, taper and installation date band.',
    versionNo: 1,
    name: 'Capacity bands (illustrative)',
    methodCode: 'battery_capacity_band_taper',
    effectiveFrom: '2026-05-01',
    parameters: {
      capacityBands: [
        { ordinal: 1, lowerKwh: '0', lowerInclusive: true, upperKwh: '14', factorShare: '1.0000' },
        { ordinal: 2, lowerKwh: '14', lowerInclusive: false, upperKwh: '28', factorShare: '0.6000' },
        { ordinal: 3, lowerKwh: '28', lowerInclusive: false, upperKwh: '50', factorShare: '0.1500' },
      ],
      dateBands: [{ ordinal: 1, installedFrom: '2026-05-01', installedTo: null, factor: '6.8000', factorUnit: 'STCs per kWh' }],
    },
    validInputs: { minUsableKwh: '0', maxUsableKwh: '50', configurations: ['ac_coupled', 'dc_coupled'] },
    sourceReference: 'CER entitlements — illustrative demo values (not verified)',
    changeNote: 'Illustrative battery rule for development; reproduces the BRD worked example.',
    fixtures: [
      {
        name: 'BRD worked example: 30 kWh usable battery',
        inputs: { installationDate: BRD_WORKED_EXAMPLE.installationDate, usableKwh: BRD_WORKED_EXAMPLE.batteryUsableKwh, configuration: 'dc_coupled' },
        expectedStcs: BRD_WORKED_EXAMPLE.batteryStcs,
        source: 'BRD v3 p10 worked example (illustrative)',
      },
    ],
  },
];
