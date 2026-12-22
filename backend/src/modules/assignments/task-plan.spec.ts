import { instancesFor, jobQuantities, type PlanDefinition, type PlanLine } from './task-plan';

const def = (over: Partial<PlanDefinition>): PlanDefinition => ({
  id: 'd1',
  code: 'PV-04',
  label: 'Panel serials',
  slotLabel: null,
  quantityRule: 'per_unit',
  quantityCategory: 'panel',
  minCount: 0,
  applicable: true,
  notRequiredReason: null,
  ...over,
});

const panels: PlanLine = { id: 'l1', category: 'panel', quantity: 3, moduleCount: 1, serialUnit: null, modelLabel: 'Trina Vertex S+' };
const inverter: PlanLine = { id: 'l2', category: 'inverter', quantity: 1, moduleCount: 1, serialUnit: null, modelLabel: 'Fronius Primo 5.0' };
const battery: PlanLine = { id: 'l3', category: 'battery', quantity: 1, moduleCount: 3, serialUnit: 'module', modelLabel: 'BYD HVS' };

describe('jobQuantities', () => {
  it('counts units, modules, models and boards', () => {
    expect(jobQuantities([panels, inverter, battery], 2, null)).toMatchObject({
      panels: 3,
      inverters: 1,
      batteryModules: 3,
      batterySystems: 1,
      installers: 2,
      requiredBoards: 1,
      distinctModels: { panel: 1, inverter: 1, battery: 1 },
    });
  });
});

describe('instancesFor', () => {
  const ctx = (lines: PlanLine[], installers = [{ memberId: 'leo', name: 'Leo Chen' }]) => ({ lines, installers, counts: jobQuantities(lines, installers.length, null) });

  it('creates one slot per panel linked to its equipment line', () => {
    const [i] = instancesFor(def({}), ctx([panels, inverter]));
    expect(i!.requiredQuantity).toBe(3);
    expect(i!.slots.map((s) => s.label)).toEqual(['Panel 01 • Trina Vertex S+', 'Panel 02 • Trina Vertex S+', 'Panel 03 • Trina Vertex S+']);
    expect(i!.slots.every((s) => s.jobEquipmentId === 'l1')).toBe(true);
  });

  it('creates one instance per installer with the installer as subject', () => {
    const out = instancesFor(def({ code: 'ARR-01', label: 'Arrival selfie', quantityRule: 'per_installer', quantityCategory: null, minCount: 1 }), ctx([panels], [
      { memberId: 'leo', name: 'Leo Chen' },
      { memberId: 'maya', name: 'Maya Ross' },
    ]));
    expect(out.map((i) => i.subjectMembershipId)).toEqual(['leo', 'maya']);
    expect(out[1]!.slots[0]!.label).toBe('Arrival selfie • Maya Ross');
  });

  it('creates one instance per model for label photos', () => {
    const out = instancesFor(def({ code: 'PV-01', quantityRule: 'per_model', minCount: 1 }), ctx([panels]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ jobEquipmentId: 'l1', requiredQuantity: 1 });
  });

  it('counts battery modules when the serial unit is the module', () => {
    const [i] = instancesFor(def({ code: 'BAT-02', quantityRule: 'per_module', quantityCategory: 'battery' }), ctx([panels, battery]));
    expect(i!.slots.map((s) => s.moduleNo)).toEqual([1, 2, 3]);
    expect(i!.slots[0]!.label).toBe('Module 01 • BYD HVS');
  });

  it('links installed views to the array, each inverter and each battery system', () => {
    const [i] = instancesFor(def({ code: 'END-01', label: 'Installed view', quantityRule: 'per_component', quantityCategory: null }), ctx([panels, { ...inverter, quantity: 2 }, battery]));
    expect(i!.requiredQuantity).toBe(4);
    expect(i!.slots.map((s) => [s.slotNo, s.jobEquipmentId, s.label])).toEqual([
      [1, 'l1', 'Installed view • Array'],
      [2, 'l2', 'Installed view • Inverter 01 • Fronius Primo 5.0'],
      [3, 'l2', 'Installed view • Inverter 02 • Fronius Primo 5.0'],
      [4, 'l3', 'Installed view • Battery 01 • BYD HVS'],
    ]);
  });

  it('marks not applicable and empty definitions "Not required" with a reason (no 0/0)', () => {
    expect(instancesFor(def({ applicable: false, notRequiredReason: 'Meter box is not separate.' }), ctx([panels]))[0]).toMatchObject({
      applicability: 'not_required',
      notRequiredReason: 'Meter box is not separate.',
      requiredQuantity: 0,
    });
    expect(instancesFor(def({ code: 'BAT-02', quantityRule: 'per_module', quantityCategory: 'battery' }), ctx([panels]))[0]).toMatchObject({
      applicability: 'not_required',
      notRequiredReason: 'Nothing to capture for this job.',
    });
  });
});
