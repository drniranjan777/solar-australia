/**
 * Pure STC engine: picks the applicable rule version for a technology, region and installation date,
 * runs its method and assembles the result with full provenance. StcEngineService feeds it the rule
 * versions from PostgreSQL; unit tests feed it snapshots directly.
 */
import { auDate, dateWithin, fixtureComponentInput, isIsoDate, runMethod } from './methods';
import {
  STC_ENGINE_VERSION,
  type BatteryComponentInput,
  type FixtureSnapshot,
  type PvComponentInput,
  type RuleVersionSnapshot,
  type StcCalculation,
  type StcCalculationInputs,
  type StcComponentResult,
  type StcComponentUnavailable,
  type StcTechnology,
  type StcUnavailableReason,
  type StcWarning,
} from './types';

/** Statuses that serve calculations: the active version and superseded ones for their own period (T09). */
export const SERVING_STATUSES = ['published', 'superseded'] as const;

const TECH_LABEL: Record<StcTechnology, string> = { pv: 'PV', battery: 'battery' };

export type VersionSelection =
  | { ok: true; version: RuleVersionSnapshot }
  | { ok: false; reason: Extract<StcUnavailableReason, 'no_rule_version' | 'illustrative_not_permitted'>; message: string };

/**
 * The version serving `technology` on `date` in `state`: published or superseded, effective on the date,
 * a state version before a national one, highest version number last resort. Illustrative versions are
 * skipped unless allowed.
 */
export function selectVersion(
  candidates: readonly RuleVersionSnapshot[],
  technology: StcTechnology,
  date: string,
  state: string | null | undefined,
  allowIllustrative: boolean,
): VersionSelection {
  const region = state?.trim().toUpperCase() || null;
  const applicable = candidates.filter(
    (v) =>
      v.technology === technology &&
      (SERVING_STATUSES as readonly string[]).includes(v.status) &&
      dateWithin(date, v.effectiveFrom, v.effectiveTo) &&
      (v.regions.length === 0 || (region !== null && v.regions.includes(region))),
  );
  const usable = applicable.filter((v) => allowIllustrative || !v.isIllustrative);
  if (!usable.length) {
    if (applicable.length) {
      return {
        ok: false,
        reason: 'illustrative_not_permitted',
        message: `Only an illustrative ${TECH_LABEL[technology]} rule covers ${auDate(date)}. Estimate unavailable until a verified rule is published.`,
      };
    }
    return { ok: false, reason: 'no_rule_version', message: `No verified ${TECH_LABEL[technology]} rule covers ${auDate(date)}${region ? ` in ${region}` : ''}. Estimate unavailable.` };
  }
  usable.sort((a, b) => {
    const stateFirst = Number(b.regions.length > 0) - Number(a.regions.length > 0);
    return stateFirst || b.versionNo - a.versionNo;
  });
  return { ok: true, version: usable[0] };
}

function componentResult(version: RuleVersionSnapshot, technology: StcTechnology, stcs: number, unrounded: string, breakdown: Record<string, unknown>, warnings: StcWarning[]): StcComponentResult {
  return {
    technology,
    stcs,
    unrounded,
    ruleVersionId: version.id,
    ruleSetCode: version.ruleSetCode,
    versionNo: version.versionNo,
    versionName: version.name,
    methodCode: version.methodCode,
    parametersHash: version.parametersHash ?? '',
    roundingMode: version.roundingMode,
    referenceSourceId: version.referenceSourceId,
    referenceSourceName: version.referenceSourceName,
    sourceReference: version.sourceReference,
    isIllustrative: version.isIllustrative,
    breakdown,
    warnings: version.isIllustrative
      ? [...warnings, { code: 'illustrative_rule', message: `${technology === 'pv' ? 'PV' : 'Battery'} rule v${version.versionNo} is illustrative: not for real estimates.` }]
      : warnings,
  };
}

/**
 * Calculates every component present in the inputs. Any component that cannot be calculated makes the
 * whole result "Estimate unavailable" (never zero, BRD p11); the per-component outcomes stay visible.
 */
export function calculateWith(
  candidates: readonly RuleVersionSnapshot[],
  inputs: StcCalculationInputs,
  installationDate: string,
  options: { allowIllustrative: boolean; now?: Date },
): StcCalculation {
  const calculatedAt = (options.now ?? new Date()).toISOString();
  const base = { engineVersion: STC_ENGINE_VERSION, calculatedAt };
  if (!isIsoDate(installationDate)) {
    return { unavailable: true, reason: 'installation_date_invalid', message: 'Enter a valid installation date.', installationDate: null, components: [], ...base };
  }

  const requested: Array<{ technology: StcTechnology; input: PvComponentInput | BatteryComponentInput }> = [];
  if (inputs.pv) requested.push({ technology: 'pv', input: { ...inputs.pv, postcode: inputs.pv.postcode ?? inputs.postcode ?? null } });
  if (inputs.battery) requested.push({ technology: 'battery', input: inputs.battery });
  if (!requested.length) {
    return { unavailable: true, reason: 'no_components', message: 'Add PV or battery details to estimate STCs.', installationDate, components: [], ...base };
  }

  const outcomes: Array<StcComponentResult | StcComponentUnavailable> = [];
  for (const { technology, input } of requested) {
    const selection = selectVersion(candidates, technology, installationDate, inputs.state, options.allowIllustrative);
    if (!selection.ok) {
      outcomes.push({ technology, reason: selection.reason, message: selection.message });
      continue;
    }
    const outcome = runMethod(selection.version, input, installationDate);
    if (!outcome.ok) {
      const unavailable: StcComponentUnavailable = { technology, reason: outcome.reason, message: outcome.message, ruleVersionId: selection.version.id };
      if (outcome.field) unavailable.field = outcome.field;
      outcomes.push(unavailable);
      continue;
    }
    outcomes.push(componentResult(selection.version, technology, outcome.stcs, outcome.unrounded, outcome.breakdown, outcome.warnings));
  }

  const failed = outcomes.find((o): o is StcComponentUnavailable => 'reason' in o);
  if (failed) {
    return { unavailable: true, reason: failed.reason, message: failed.message, installationDate, components: outcomes, ...base };
  }
  const components = outcomes as StcComponentResult[];
  return {
    unavailable: false,
    installationDate,
    totalStcs: components.reduce((sum, c) => sum + c.stcs, 0),
    components,
    illustrative: components.some((c) => c.isIllustrative),
    warnings: components.flatMap((c) => c.warnings),
    ...base,
  };
}

/** Result of one fixture inside a test run (stc_rule_test_runs.results). */
export interface FixtureRunResult {
  testCaseId: string;
  expectedStcs: number;
  actualStcs: number | null;
  status: 'matched' | 'mismatch' | 'error';
  error?: string;
  trace?: Record<string, unknown>;
}

/** Runs a fixture against the version's own parameters (not resolution): S07 "Run tests". */
export function runFixture(version: RuleVersionSnapshot, fixture: FixtureSnapshot): FixtureRunResult {
  const outcome = runMethod(version, fixtureComponentInput(version, fixture), fixture.inputs.installationDate);
  if (!outcome.ok) {
    return { testCaseId: fixture.id, expectedStcs: fixture.expectedStcs, actualStcs: null, status: 'error', error: outcome.message, trace: { reason: outcome.reason } };
  }
  return {
    testCaseId: fixture.id,
    expectedStcs: fixture.expectedStcs,
    actualStcs: outcome.stcs,
    status: outcome.stcs === fixture.expectedStcs ? 'matched' : 'mismatch',
    trace: { unrounded: outcome.unrounded, ...outcome.breakdown },
  };
}
