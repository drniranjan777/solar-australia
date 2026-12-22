/**
 * Pure helpers of S07: editor form state built from a rule version, the PATCH body it produces,
 * client-side format checks (the server repeats them and adds the cross-row rules), labels and
 * default selection. No regulatory value lives here: tables and columns come from the method
 * schema returned by GET /platform/stc-rules/controls.
 */
import { formatDate, formatDecimal } from '@solara/ui';
import type {
  MethodColumn,
  MethodItem,
  RevisionReason,
  RoundingMode,
  RuleVersionStatus,
  StcRuleControls,
  StcRuleVersionDetail,
  StcRuleVersionSummary,
  Technology,
  UpdateRuleVersionBody,
} from './api';

export const TECHNOLOGY_LABELS: Record<Technology, string> = { pv: 'Solar PV', battery: 'Solar battery' };
export const TECHNOLOGY_SHORT: Record<Technology, string> = { pv: 'PV', battery: 'Battery' };
export const TECHNOLOGIES: Technology[] = ['pv', 'battery'];

/** Region option for a national version (stored as an empty regions list). */
export const NATIONAL = 'AU';

export type CellValue = string;
export type TableRows = Array<Record<string, CellValue>>;

export interface RuleForm {
  region: string;
  effectiveFrom: string;
  effectiveTo: string;
  referenceSourceId: string;
  sourceReference: string;
  sourceUrl: string;
  roundingMode: RoundingMode;
  roundingConfirmed: boolean;
  revisionReason: RevisionReason | '';
  revisionNote: string;
  changeNote: string;
  isIllustrative: boolean;
  tables: Record<string, TableRows>;
  validInputs: Record<string, string>;
}

// ---------------------------------------------------------------- status

/** S07 pill vocabulary (stcRule domain): published → Active, superseded/retired → Archived tone. */
export function statusPillValue(status: RuleVersionStatus): { value: string; label?: string } {
  switch (status) {
    case 'published':
      return { value: 'active' };
    case 'superseded':
      return { value: 'archived', label: 'Superseded' };
    case 'retired':
      return { value: 'archived', label: 'Retired' };
    default:
      return { value: status };
  }
}

export const STATUS_WORDS: Record<RuleVersionStatus, string> = {
  draft: 'draft',
  in_review: 'in review',
  scheduled: 'scheduled',
  published: 'active',
  superseded: 'superseded',
  retired: 'retired',
};

// ---------------------------------------------------------------- selection

/** Default selection on /stc-rules: newest draft, else newest in review, else newest active PV, else newest. */
export function defaultVersionId(items: readonly StcRuleVersionSummary[]): string | null {
  const byNewest = [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const pick =
    byNewest.find((v) => v.status === 'draft') ??
    byNewest.find((v) => v.status === 'in_review') ??
    byNewest.find((v) => v.status === 'published' && v.technology === 'pv') ??
    byNewest.find((v) => v.status === 'published') ??
    byNewest[0];
  return pick?.id ?? null;
}

export function methodOf(controls: StcRuleControls | undefined, code: string | undefined): MethodItem | undefined {
  return controls?.methods.find((m) => m.code === code);
}

// ---------------------------------------------------------------- form

function cell(value: unknown): CellValue {
  if (value === null || value === undefined) return '';
  return String(value);
}

export function formFromDetail(detail: StcRuleVersionDetail, method: MethodItem | undefined): RuleForm {
  const tables: Record<string, TableRows> = {};
  for (const table of method?.tables ?? []) {
    const rows = Array.isArray(detail.parameters[table.key]) ? (detail.parameters[table.key] as Array<Record<string, unknown>>) : [];
    tables[table.key] = rows.map((row) => Object.fromEntries(table.columns.map((c) => [c.key, cell(row[c.key])])));
  }
  const validInputs: Record<string, string> = {};
  for (const input of method?.validInputs ?? []) {
    const value = detail.validInputs[input.key];
    validInputs[input.key] = Array.isArray(value) ? value.join(', ') : cell(value);
  }
  return {
    region: detail.regions[0] ?? NATIONAL,
    effectiveFrom: detail.effectiveFrom,
    effectiveTo: detail.effectiveTo ?? '',
    referenceSourceId: detail.referenceSource?.id ?? '',
    sourceReference: detail.sourceReference,
    sourceUrl: detail.sourceUrl ?? '',
    roundingMode: detail.roundingMode,
    roundingConfirmed: detail.roundingConfirmed,
    revisionReason: detail.revisionReason ?? '',
    revisionNote: detail.revisionNote ?? '',
    changeNote: detail.changeNote ?? '',
    isIllustrative: detail.isIllustrative,
    tables,
    validInputs,
  };
}

export function emptyRow(columns: readonly MethodColumn[], previous?: Record<string, CellValue>): Record<string, CellValue> {
  // Units repeat down a table; bounds of a new row start at the previous row's upper bound.
  const row: Record<string, CellValue> = Object.fromEntries(columns.map((c) => [c.key, '']));
  if (!previous) return row;
  for (const c of columns) if (c.kind === 'text') row[c.key] = previous[c.key] ?? '';
  if ('lowerKwh' in row && previous.upperKwh) row.lowerKwh = previous.upperKwh;
  return row;
}

const isWhole = (v: string) => /^\d+$/.test(v);

function toTableRows(method: MethodItem, key: string, rows: TableRows): Array<Record<string, unknown>> {
  const table = method.tables.find((t) => t.key === key);
  if (!table) return [];
  const ordered = ['capacityBands', 'dateBands', 'deemingPeriods'].includes(key);
  return rows.map((row, index) => {
    const out: Record<string, unknown> = {};
    if (ordered) out.ordinal = index + 1;
    for (const c of table.columns) {
      const raw = (row[c.key] ?? '').trim();
      if (c.kind === 'integer') out[c.key] = isWhole(raw) ? Number(raw) : raw;
      else if (c.kind === 'date' && c.optional) out[c.key] = raw === '' ? null : raw;
      else out[c.key] = raw;
    }
    // Capacity bands: the first lower bound is inclusive, each later one exclusive (S07 rules).
    if (key === 'capacityBands') out.lowerInclusive = index === 0;
    return out;
  });
}

/** PATCH body for Save draft. */
export function payloadFromForm(form: RuleForm, method: MethodItem, rowVersion: number): UpdateRuleVersionBody {
  const parameters: Record<string, unknown> = {};
  for (const table of method.tables) parameters[table.key] = toTableRows(method, table.key, form.tables[table.key] ?? []);
  const validInputs: Record<string, unknown> = {};
  for (const input of method.validInputs) {
    const raw = (form.validInputs[input.key] ?? '').trim();
    if (raw === '') continue;
    if (input.kind === 'string_list') validInputs[input.key] = raw.split(',').map((s) => s.trim()).filter(Boolean);
    else if (input.kind === 'integer') validInputs[input.key] = isWhole(raw) ? Number(raw) : raw;
    else validInputs[input.key] = raw;
  }
  return {
    rowVersion,
    regions: form.region === NATIONAL ? [] : [form.region],
    effectiveFrom: form.effectiveFrom,
    effectiveTo: form.effectiveTo || null,
    referenceSourceId: form.referenceSourceId || null,
    sourceReference: form.sourceReference.trim(),
    sourceUrl: form.sourceUrl.trim() || null,
    roundingMode: form.roundingMode,
    roundingConfirmed: form.roundingConfirmed,
    ...(form.revisionReason ? { revisionReason: form.revisionReason } : {}),
    revisionNote: form.revisionNote.trim() || null,
    changeNote: form.changeNote.trim() || null,
    isIllustrative: form.isIllustrative,
    parameters,
    validInputs,
  };
}

// ---------------------------------------------------------------- client-side format checks

const DECIMAL = /^\d{1,7}(\.\d{1,6})?$/;
const POSTCODE = /^\d{4}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Format problem of one cell (the server also checks ranges, gaps and overlaps across rows). */
export function cellProblem(column: MethodColumn, value: string): string | null {
  const v = value.trim();
  if (v === '') return column.optional ? null : 'Required';
  switch (column.kind) {
    case 'decimal':
    case 'share':
      if (!DECIMAL.test(v)) return 'Enter a number, e.g. 14 or 0.6';
      if (column.decimals !== undefined && (v.split('.')[1]?.length ?? 0) > column.decimals) return `At most ${column.decimals} decimal places`;
      if (column.kind === 'share' && Number(v) > 1) return 'Enter a share from 0 to 1';
      return null;
    case 'integer':
      return isWhole(v) ? null : 'Enter a whole number';
    case 'postcode':
      return POSTCODE.test(v) ? null : 'Enter 4 digits, e.g. 0800';
    case 'date':
      return ISO_DATE.test(v) ? null : 'Enter a date';
    default:
      return null;
  }
}

/** Every client-side problem keyed like the server's field paths ("parameters.capacityBands.0.upperKwh"). */
export function formProblems(form: RuleForm, method: MethodItem | undefined): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!form.effectiveFrom) problems.effectiveFrom = 'Enter the effective date.';
  if (form.effectiveTo && form.effectiveFrom && form.effectiveTo < form.effectiveFrom) problems.effectiveTo = '"Effective to" must be on or after the effective date.';
  if (form.revisionReason === 'other' && !form.revisionNote.trim()) problems.revisionNote = 'Describe the revision when the reason is "Other".';
  if (form.sourceUrl.trim() && !/^https?:\/\/\S+$/.test(form.sourceUrl.trim())) problems.sourceUrl = 'Enter a web address starting with https://';
  for (const table of method?.tables ?? []) {
    (form.tables[table.key] ?? []).forEach((row, index) => {
      for (const c of table.columns) {
        const problem = cellProblem(c, row[c.key] ?? '');
        if (problem) problems[`parameters.${table.key}.${index}.${c.key}`] = problem;
      }
    });
  }
  for (const input of method?.validInputs ?? []) {
    const raw = (form.validInputs[input.key] ?? '').trim();
    if (!raw) continue;
    if (input.kind === 'decimal' && !DECIMAL.test(raw)) problems[`validInputs.${input.key}`] = 'Enter a number';
    if (input.kind === 'integer' && !isWhole(raw)) problems[`validInputs.${input.key}`] = 'Enter a whole number';
  }
  return problems;
}

// ---------------------------------------------------------------- labels

/** "0 to 14 kWh" for the first band, "Above 14 to 28 kWh" after (S07). */
export function bandLabel(row: Record<string, unknown>, index: number): string {
  const lower = String(row.lowerKwh ?? '');
  const upper = String(row.upperKwh ?? '');
  return index === 0 ? `${lower} to ${upper} kWh` : `Above ${lower} to ${upper} kWh`;
}

/** Share 0–1 as a percentage ("0.6000" → "60%"). */
export function shareLabel(value: unknown): string {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(n)) return '—';
  return `${Number((n * 100).toFixed(2))}%`;
}

export function periodLabel(from: string, to: string | null): string {
  return to ? `${formatDate(from)} to ${formatDate(to)}` : `From ${formatDate(from)}`;
}

/** Inputs of a fixture as one line ("Usable 14 kWh • installed 01 May 2026"); decimals trimmed like the rest of S07. */
export function fixtureInputsLabel(inputs: Record<string, unknown>): string {
  const parts: string[] = [];
  if (inputs.postcode) parts.push(`Postcode ${String(inputs.postcode)}`);
  if (inputs.capacityKw) parts.push(`${formatDecimal(String(inputs.capacityKw), { maxDecimals: 3 })} kW`);
  if (inputs.deemingYears) parts.push(`${String(inputs.deemingYears)} years`);
  if (inputs.systemClass) parts.push(String(inputs.systemClass).replace(/_/g, ' '));
  if (inputs.usableKwh) parts.push(`Usable ${formatDecimal(String(inputs.usableKwh), { maxDecimals: 3 })} kWh`);
  if (inputs.configuration) parts.push(String(inputs.configuration).replace(/_/g, ' '));
  if (inputs.installationDate) parts.push(`installed ${formatDate(String(inputs.installationDate))}`);
  return parts.join(' • ');
}

export function optionLabel(options: readonly { value: string; label: string }[] | undefined, value: string | null | undefined): string {
  if (!value) return '—';
  return options?.find((o) => o.value === value)?.label ?? value;
}

export function shortHash(hash: string | null | undefined): string {
  return hash ? hash.slice(0, 12) : '—';
}
