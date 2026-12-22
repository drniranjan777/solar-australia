/*
 * Pure helpers of the estimates module. No regulatory value lives here: quantities always come from
 * StcEngineService (published rule versions) or from figures a person entered and is accountable for;
 * rates come from the company's plan version; reference rates are entered by the user.
 */
import type { StcEstimateComparison, StcEstimateInputs } from '../../database/schema';
import type { StcComponentResult, StcComponentUnavailable } from '../stc-rules/engine/types';

export type Component = 'pv' | 'battery';

export const COMPONENT_LABELS: Record<Component, string> = { pv: 'Solar PV', battery: 'Battery' };

/** Snapshot rule label shown on C20 / UI-CA-10 ("PV • v6", "Battery • v4"). */
export function ruleLabel(component: Component, versionNo: number): string {
  return `${component === 'pv' ? 'PV' : 'Battery'} • v${versionNo}`;
}

/** quantity × rate (integer cents) or null when either is missing. */
export function externalValueCents(quantity: number | null | undefined, rateCents: number | null | undefined): number | null {
  if (quantity === null || quantity === undefined || rateCents === null || rateCents === undefined) return null;
  return quantity * rateCents;
}

export interface FeeInput {
  pvStcs: number | null;
  batteryStcs: number | null;
  pvRateCents: number | null;
  batteryRateCents: number | null;
}

/**
 * Platform service fee: PV certificates × PV rate + battery certificates × battery rate (plan
 * version rates). Unavailable when a component with certificates has no published rate, or when the
 * quantity itself is unavailable. Never a silent zero.
 */
export function platformFee(input: FeeInput): { available: true; billableUnits: number; amountCents: number } | { available: false; reason: string } {
  if (input.pvStcs === null && input.batteryStcs === null) return { available: false, reason: 'The certificate quantity is unavailable.' };
  const pv = input.pvStcs ?? 0;
  const battery = input.batteryStcs ?? 0;
  if ((pv > 0 && input.pvRateCents === null) || (battery > 0 && input.batteryRateCents === null)) {
    return { available: false, reason: 'Your plan has no published rate.' };
  }
  return { available: true, billableUnits: pv + battery, amountCents: pv * (input.pvRateCents ?? 0) + battery * (input.batteryRateCents ?? 0) };
}

export interface SnapshotForComparison {
  id: string;
  pvStcs: number | null;
  batteryStcs: number | null;
  totalStcs: number | null;
  pvRuleLabel: string | null;
  batteryRuleLabel: string | null;
  inputs: StcEstimateInputs;
}

/** C20 "Compare": per-component old vs new, totals and the inputs that changed. */
export function compareSnapshots(previous: SnapshotForComparison, next: SnapshotForComparison): StcEstimateComparison {
  const components = (['pv', 'battery'] as const)
    .filter((c) => (c === 'pv' ? previous.pvStcs !== null || next.pvStcs !== null || previous.pvRuleLabel || next.pvRuleLabel : previous.batteryStcs !== null || next.batteryStcs !== null || previous.batteryRuleLabel || next.batteryRuleLabel))
    .map((component) => ({
      component,
      previousQuantity: component === 'pv' ? previous.pvStcs : previous.batteryStcs,
      newQuantity: component === 'pv' ? next.pvStcs : next.batteryStcs,
      previousRuleLabel: component === 'pv' ? previous.pvRuleLabel : previous.batteryRuleLabel,
      newRuleLabel: component === 'pv' ? next.pvRuleLabel : next.batteryRuleLabel,
    }));
  const keys = [...new Set([...Object.keys(previous.inputs ?? {}), ...Object.keys(next.inputs ?? {})])].sort();
  const changedInputs = keys
    .filter((key) => JSON.stringify(previous.inputs?.[key] ?? null) !== JSON.stringify(next.inputs?.[key] ?? null))
    .map((key) => ({ key, previous: previous.inputs?.[key] ?? null, next: next.inputs?.[key] ?? null }));
  return { againstEstimateId: previous.id, components, previousTotal: previous.totalStcs, newTotal: next.totalStcs, changedInputs };
}

/** Job columns the estimate reads (jobs + site + battery line snapshot). */
export interface JobEstimateSource {
  jobType: 'PV' | 'PVB';
  installationDate: string | null;
  state: string | null;
  postcode: string | null;
  dcKw: string | null;
  deemingPeriodYears: number | null;
  pvSystemClass: string | null;
  panelCount: number;
  batteryUsableKwh: string | null;
  batteryConfiguration: string | null;
}

export const INPUT_LABELS: Record<string, string> = {
  installationDate: 'Installation date',
  postcode: 'Site postcode',
  state: 'Site state',
  pvCapacityKwDc: 'PV capacity (kW DC)',
  batteryUsableKwh: 'Battery usable capacity (kWh)',
};

const positive = (v: string | null): boolean => v !== null && Number(v) > 0;

/** Inputs stored with the snapshot plus the job fields still missing (C20 "Estimate unavailable" before any rule runs). */
export function jobEstimateInputs(job: JobEstimateSource): { inputs: StcEstimateInputs; missing: string[] } {
  const missing: string[] = [];
  if (!job.installationDate) missing.push('installationDate');
  if (!job.postcode) missing.push('postcode');
  if (!job.state) missing.push('state');
  if (!positive(job.dcKw)) missing.push('pvCapacityKwDc');
  if (job.jobType === 'PVB' && !positive(job.batteryUsableKwh)) missing.push('batteryUsableKwh');
  const inputs: StcEstimateInputs = {
    jobType: job.jobType,
    installationDate: job.installationDate ?? undefined,
    postcode: job.postcode ?? undefined,
    state: job.state ?? undefined,
    pvCapacityKwDc: job.dcKw ?? undefined,
    deemingPeriodYears: job.deemingPeriodYears ?? undefined,
    pvSystemClass: job.pvSystemClass ?? undefined,
    panelCount: job.panelCount,
  };
  if (job.jobType === 'PVB') {
    inputs.batteryUsableKwh = job.batteryUsableKwh ?? undefined;
    inputs.batteryConfiguration = job.batteryConfiguration ?? undefined;
  }
  for (const k of Object.keys(inputs)) if (inputs[k] === undefined) delete inputs[k];
  return { inputs, missing };
}

export type EngineComponent = StcComponentResult | StcComponentUnavailable;

export function isComponentResult(c: EngineComponent): c is StcComponentResult {
  return (c as StcComponentResult).stcs !== undefined;
}
