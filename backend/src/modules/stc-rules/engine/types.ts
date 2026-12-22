/**
 * Types shared by the STC engine (pure functions), StcEngineService and the S07 workflow.
 * Regulatory values never appear here: they are rule parameters (stc_rule_versions.parameters).
 */
import type {
  StcFixtureInputs,
  StcFixtureStatus,
  StcMethodCode,
  StcRoundingMode,
  StcRuleParameters,
  StcRuleVersionStatus,
  StcValidInputs,
} from '../../../database/schema';

export type StcTechnology = 'pv' | 'battery';

export const AU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'] as const;
export type AuState = (typeof AU_STATES)[number];

/** Version of the calculation code; recorded on every test run and calculation. */
export const STC_ENGINE_VERSION = 'stc-engine/1.0.0';

/** The rule version fields the engine needs (from stc_rule_versions + rule set + reference source). */
export interface RuleVersionSnapshot {
  id: string;
  ruleSetCode: string;
  technology: StcTechnology;
  versionNo: number;
  name: string;
  status: StcRuleVersionStatus;
  methodCode: StcMethodCode;
  /** Empty = national. */
  regions: string[];
  effectiveFrom: string;
  /** Inclusive; null = open-ended. */
  effectiveTo: string | null;
  parameters: StcRuleParameters;
  parametersHash: string | null;
  validInputs: StcValidInputs;
  roundingMode: StcRoundingMode;
  referenceSourceId: string | null;
  referenceSourceName: string | null;
  sourceReference: string;
  isIllustrative: boolean;
}

/** PV inputs of one calculation (C20 calculator, jobs, fixtures). Decimals are strings. */
export interface PvComponentInput {
  /** Four-digit postcode of the installation ("0800" keeps its leading zero). */
  postcode?: string | null;
  /** Rated capacity in kW. */
  capacityKw?: string | null;
  /** Deeming years requested; defaults to the maximum of the period, never more. */
  deemingYears?: number | null;
  /** PV system class, validated against validInputs.systemClasses (BRD p11). */
  systemClass?: string | null;
  /** Panel count; below validInputs.minPanelCount only warns (BRD p3). */
  panelCount?: number | null;
}

export interface BatteryComponentInput {
  /** Usable capacity in kWh. */
  usableKwh?: string | null;
  /** Configuration code, validated against validInputs.configurations. */
  configuration?: string | null;
}

/**
 * Input of StcEngineService.calculate(). Each component present is calculated with the rule version
 * that applies to it on the installation date; a missing component is simply not part of the total.
 */
export interface StcCalculationInputs {
  /** State or territory of the site; selects a state version over a national one. */
  state?: string | null;
  /** Site postcode; used for PV when pv.postcode is not given. */
  postcode?: string | null;
  pv?: PvComponentInput | null;
  battery?: BatteryComponentInput | null;
}

export interface StcCalculateOptions {
  /**
   * Allow versions flagged isIllustrative. Honoured only outside production (APP_ENV development, test
   * or staging); illustrative results are flagged so every screen shows the "Illustrative" badge.
   */
  allowIllustrative?: boolean;
}

export const STC_UNAVAILABLE_REASONS = [
  'no_rule_version',
  'illustrative_not_permitted',
  'installation_date_invalid',
  'no_components',
  'invalid_input',
  'parameters_incomplete',
  'postcode_not_covered',
  'zone_rating_missing',
  'deeming_period_missing',
  'deeming_years_invalid',
  'capacity_above_maximum',
  'capacity_below_minimum',
  'system_class_required',
  'system_class_not_eligible',
  'configuration_not_eligible',
  'date_band_missing',
  'outside_effective_period',
] as const;
export type StcUnavailableReason = (typeof STC_UNAVAILABLE_REASONS)[number];

export const STC_WARNING_CODES = ['panel_count_below_minimum', 'illustrative_rule'] as const;
export type StcWarningCode = (typeof STC_WARNING_CODES)[number];

export interface StcWarning {
  code: StcWarningCode;
  message: string;
}

/** Outcome of one method run on one version. */
export type MethodOutcome =
  | { ok: true; stcs: number; unrounded: string; breakdown: Record<string, unknown>; warnings: StcWarning[] }
  | { ok: false; reason: StcUnavailableReason; message: string; field?: string };

/** Provenance of a calculated component (stored with every estimate, BRD p11). */
export interface StcComponentResult {
  technology: StcTechnology;
  stcs: number;
  /** Unrounded quantity before the version's rounding mode, as exact decimal text. */
  unrounded: string;
  ruleVersionId: string;
  ruleSetCode: string;
  versionNo: number;
  versionName: string;
  methodCode: StcMethodCode;
  parametersHash: string;
  roundingMode: StcRoundingMode;
  referenceSourceId: string | null;
  referenceSourceName: string | null;
  sourceReference: string;
  isIllustrative: boolean;
  /** Intermediate values (zone, rating, deeming years, band shares, factor) for review. */
  breakdown: Record<string, unknown>;
  warnings: StcWarning[];
}

export interface StcComponentUnavailable {
  technology: StcTechnology;
  reason: StcUnavailableReason;
  message: string;
  field?: string;
  /** The version that was tried, when one applied but rejected the inputs. */
  ruleVersionId?: string;
}

export interface StcCalculationResult {
  unavailable: false;
  installationDate: string;
  totalStcs: number;
  components: StcComponentResult[];
  /** True when any component used an illustrative version (show the "Illustrative" badge). */
  illustrative: boolean;
  warnings: StcWarning[];
  engineVersion: string;
  calculatedAt: string;
}

/** "Estimate unavailable" (BRD p11-12): never zero; charging is blocked by the callers. */
export interface StcCalculationUnavailable {
  unavailable: true;
  reason: StcUnavailableReason;
  message: string;
  installationDate: string | null;
  /** Per-component outcomes (calculated ones included) so screens can explain which part failed. */
  components: Array<StcComponentResult | StcComponentUnavailable>;
  engineVersion: string;
  calculatedAt: string;
}

export type StcCalculation = StcCalculationResult | StcCalculationUnavailable;

/** Rule options for a technology on a date (jobs wizard C05, C20 calculator; BRD p3-04, p11-06). */
export interface StcRuleOptions {
  technology: StcTechnology;
  available: boolean;
  reason?: StcUnavailableReason;
  message?: string;
  ruleVersionId?: string;
  versionNo?: number;
  isIllustrative?: boolean;
  methodCode?: StcMethodCode;
  validInputs?: StcValidInputs;
  /** PV: the largest deeming period on the date. */
  maxDeemingYears?: number | null;
}

/** A parameter or input problem found by validation (paths use dots: parameters.capacityBands.1.upperKwh). */
export interface StcValidationIssue {
  path: string;
  message: string;
}

/** Fixture as the engine sees it (stc_rule_test_cases). */
export interface FixtureSnapshot {
  id: string;
  name: string;
  inputs: StcFixtureInputs;
  expectedStcs: number;
  lastStatus: StcFixtureStatus;
}

/** Boundary test of one parameter row (S07 "Boundary test" column). */
export type BoundaryStatus = 'matched' | 'review' | 'mismatch' | 'not_run';
