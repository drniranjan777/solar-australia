/*
 * Task instances generated at assignment (BRD p6 "Instantiation", "Quantity rule"; C08 step 3): one row
 * per definition, per installer (per_installer) or per equipment model (per_model), each with its
 * evidence slots ("six modules = six slots"). Pure: the dispatch service inserts what this returns.
 */
import type { QuantityRule } from '../../database/schema';
import type { JobQuantities } from '../checklists/checklist-rules';
import { requiredQuantity } from '../checklists/checklist-rules';

export interface PlanDefinition {
  id: string;
  code: string;
  label: string;
  slotLabel: string | null;
  quantityRule: QuantityRule;
  quantityCategory: string | null;
  minCount: number;
  applicable: boolean;
  notRequiredReason: string | null;
}

export interface PlanLine {
  id: string;
  category: 'panel' | 'inverter' | 'battery';
  quantity: number;
  /** Battery modules per unit (snapshot.moduleCount), default 1. */
  moduleCount: number;
  /** Product serial unit (snapshot.serialUnit): "module" for battery modules, else per unit. */
  serialUnit: string | null;
  modelLabel: string;
}

export interface PlanSlot {
  slotNo: number;
  label: string;
  jobEquipmentId: string | null;
  unitNo: number | null;
  moduleNo: number | null;
  subjectMembershipId: string | null;
}

export interface PlanInstance {
  definitionId: string;
  code: string;
  subjectMembershipId: string | null;
  jobEquipmentId: string | null;
  requiredQuantity: number;
  applicability: 'required' | 'not_required';
  notRequiredReason: string | null;
  slots: PlanSlot[];
}

const NOTHING_TO_CAPTURE = 'Nothing to capture for this job.';
const UNIT_NOUNS: Record<PlanLine['category'], string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };

const pad = (n: number) => String(n).padStart(2, '0');
const clip = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);

/** Counts for quantity rules from the job’s equipment lines, installers and boards. */
export function jobQuantities(lines: readonly PlanLine[], installers: number, requiredBoards: number | null): JobQuantities {
  const sum = (cat: PlanLine['category'], f: (l: PlanLine) => number) => lines.filter((l) => l.category === cat).reduce((n, l) => n + f(l), 0);
  const models = (cat: PlanLine['category']) => lines.filter((l) => l.category === cat).length;
  return {
    panels: sum('panel', (l) => l.quantity),
    inverters: sum('inverter', (l) => l.quantity),
    batteryModules: sum('battery', (l) => l.quantity * Math.max(1, l.moduleCount)),
    installers,
    batterySystems: sum('battery', (l) => l.quantity),
    distinctModels: { panel: models('panel'), inverter: models('inverter'), battery: models('battery') },
    requiredBoards: requiredBoards ?? 1,
  };
}

/** Unit slots across the lines of a category: one per unit, or one per module when counting modules. */
function unitSlots(lines: readonly PlanLine[], category: string | null, perModule: boolean): PlanSlot[] {
  const out: PlanSlot[] = [];
  for (const line of lines.filter((l) => l.category === category)) {
    for (let unit = 1; unit <= line.quantity; unit += 1) {
      const modules = perModule ? Math.max(1, line.moduleCount) : 1;
      for (let mod = 1; mod <= modules; mod += 1) {
        const noun = perModule ? 'Module' : UNIT_NOUNS[line.category];
        out.push({
          slotNo: out.length + 1,
          label: clip(`${noun} ${pad(out.length + 1)} • ${line.modelLabel}`),
          jobEquipmentId: line.id,
          unitNo: unit,
          moduleNo: perModule ? mod : null,
          subjectMembershipId: null,
        });
      }
    }
  }
  return out;
}

function genericSlots(label: string, quantity: number, subject: string | null, lineId: string | null): PlanSlot[] {
  return Array.from({ length: quantity }, (_, i) => ({
    slotNo: i + 1,
    label: clip(quantity > 1 ? `${label} ${pad(i + 1)}` : label),
    jobEquipmentId: lineId,
    unitNo: null,
    moduleNo: null,
    subjectMembershipId: subject,
  }));
}

/**
 * One slot for the array, each inverter and each battery system (END-01). Inverter and battery slots carry their
 * equipment line, so the app shows them with that equipment (M50); the array slot does when the job has one panel line.
 */
function componentSlots(base: string, lines: readonly PlanLine[]): PlanSlot[] {
  const panels = lines.filter((l) => l.category === 'panel' && l.quantity > 0);
  const units = [...unitSlots(lines, 'inverter', false), ...unitSlots(lines, 'battery', false)];
  const array = panels.length
    ? [{ label: 'Array', jobEquipmentId: panels.length === 1 ? panels[0]!.id : null, unitNo: null, moduleNo: null, subjectMembershipId: null }]
    : [];
  return [...array, ...units].map((s, i) => ({ ...s, slotNo: i + 1, label: clip(`${base} • ${s.label}`) }));
}

/**
 * Instances for one definition. Not-applicable definitions and applicable ones with nothing to count
 * become a single "Not required" row with a reason (never 0/0 shown as done).
 */
export function instancesFor(def: PlanDefinition, ctx: { lines: readonly PlanLine[]; installers: ReadonlyArray<{ memberId: string; name: string }>; counts: JobQuantities }): PlanInstance[] {
  const notRequired = (reason: string): PlanInstance => ({
    definitionId: def.id,
    code: def.code,
    subjectMembershipId: null,
    jobEquipmentId: null,
    requiredQuantity: 0,
    applicability: 'not_required',
    notRequiredReason: reason,
    slots: [],
  });
  if (!def.applicable) return [notRequired(def.notRequiredReason ?? 'Not required for this job.')];
  const base = def.slotLabel?.trim() || def.label;
  if (def.quantityRule === 'per_installer') {
    if (!ctx.installers.length) return [notRequired('No installer is assigned.')];
    const qty = requiredQuantity(def, { ...ctx.counts, installers: 1 });
    return ctx.installers.map((i) => ({
      definitionId: def.id,
      code: def.code,
      subjectMembershipId: i.memberId,
      jobEquipmentId: null,
      requiredQuantity: qty,
      applicability: qty > 0 ? 'required' : 'not_required',
      notRequiredReason: qty > 0 ? null : NOTHING_TO_CAPTURE,
      slots: genericSlots(`${base} • ${i.name}`, qty, i.memberId, null),
    }));
  }
  if (def.quantityRule === 'per_model') {
    const lines = ctx.lines.filter((l) => l.category === def.quantityCategory);
    if (!lines.length) return [notRequired(NOTHING_TO_CAPTURE)];
    const qty = Math.max(1, def.minCount);
    return lines.map((l) => ({
      definitionId: def.id,
      code: def.code,
      subjectMembershipId: null,
      jobEquipmentId: l.id,
      requiredQuantity: qty,
      applicability: 'required',
      notRequiredReason: null,
      slots: genericSlots(`${base} • ${l.modelLabel}`, qty, null, l.id),
    }));
  }
  const qty = requiredQuantity(def, ctx.counts);
  if (qty <= 0) return [notRequired(NOTHING_TO_CAPTURE)];
  let slots: PlanSlot[] = [];
  if (def.quantityRule === 'per_unit' || def.quantityRule === 'per_inverter' || def.quantityRule === 'per_system') {
    const category = def.quantityRule === 'per_inverter' ? 'inverter' : def.quantityRule === 'per_system' ? 'battery' : def.quantityCategory;
    slots = unitSlots(ctx.lines, category, false);
  } else if (def.quantityRule === 'per_module') {
    slots = unitSlots(ctx.lines, 'battery', true);
  } else if (def.quantityRule === 'per_serial_unit') {
    const category = def.quantityCategory;
    const perModule = category === 'battery' && ctx.lines.some((l) => l.category === 'battery' && l.serialUnit === 'module');
    slots = category ? unitSlots(ctx.lines, category, perModule) : [];
  } else if (def.quantityRule === 'per_component') {
    slots = componentSlots(base, ctx.lines);
  }
  // The rule’s minimum can exceed the units on the job; generic slots keep "quantity = slots".
  if (slots.length !== qty) slots = genericSlots(base, qty, null, null);
  return [{ definitionId: def.id, code: def.code, subjectMembershipId: null, jobEquipmentId: null, requiredQuantity: qty, applicability: 'required', notRequiredReason: null, slots }];
}
