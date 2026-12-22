import {
  applicability,
  definitionFieldProblems,
  diffSummary,
  diffVersions,
  findCycle,
  previewLines,
  requiredQuantity,
  validateVersion,
  type RuleDefinition,
} from './checklist-rules';

let n = 0;
function def(overrides: Partial<RuleDefinition> = {}): RuleDefinition {
  n += 1;
  return {
    id: overrides.id ?? `d${n}`,
    code: overrides.code ?? `TST-${String(n).padStart(2, '0')}`,
    label: overrides.label ?? `Task ${n}`,
    displayOrder: overrides.displayOrder ?? n,
    stage: 'equipment',
    jobTypes: ['PVB'],
    applicability: 'required',
    conditionKey: null,
    notRequiredReason: null,
    evidenceType: 'photo',
    eligibleRoles: ['installer'],
    quantityRule: 'fixed',
    quantityCategory: null,
    minCount: 1,
    acceptsBarcode: false,
    assignmentGroupCode: null,
    previewIcon: null,
    previewGroup: null,
    ...overrides,
  };
}

const SAMPLE = { panels: 22, inverters: 1, batteryModules: 6, installers: 1 };

describe('requiredQuantity (BRD p6 quantity rule)', () => {
  it('counts one serial slot per battery module: six modules give six slots', () => {
    expect(requiredQuantity(def({ quantityRule: 'per_module', quantityCategory: 'battery' }), SAMPLE)).toBe(6);
  });

  it('uses the panel count for per-unit panel rules and the fixed count for fixed rules', () => {
    expect(requiredQuantity(def({ quantityRule: 'per_unit', quantityCategory: 'panel' }), SAMPLE)).toBe(22);
    expect(requiredQuantity(def({ quantityRule: 'fixed', minCount: 3 }), SAMPLE)).toBe(3);
  });

  it('is 0 (not required) when the job has nothing the rule counts, never a 0/0 success', () => {
    expect(requiredQuantity(def({ quantityRule: 'per_module', quantityCategory: 'battery' }), { ...SAMPLE, batteryModules: 0 })).toBe(0);
  });

  it('applies the minimum as a floor for per-unit rules', () => {
    expect(requiredQuantity(def({ quantityRule: 'per_installer', minCount: 2 }), SAMPLE)).toBe(2);
  });

  it('counts the array, each inverter and each battery system for per_component', () => {
    expect(requiredQuantity(def({ quantityRule: 'per_component' }), { ...SAMPLE, inverters: 2 })).toBe(4);
  });
});

describe('applicability', () => {
  const conditional = def({ applicability: 'conditional', conditionKey: 'meter_box_separate', notRequiredReason: 'The meter shares the switchboard enclosure.' });

  it('is not required with the reason when the condition is false', () => {
    expect(applicability(conditional, 'PVB', { meter_box_separate: false })).toEqual({ applicable: false, reason: 'The meter shares the switchboard enclosure.' });
  });

  it('is required when the condition holds', () => {
    expect(applicability(conditional, 'PVB', { meter_box_separate: true }).applicable).toBe(true);
  });

  it('excludes other job types', () => {
    expect(applicability(def({ jobTypes: ['PVB'] }), 'PV', {}).applicable).toBe(false);
  });
});

describe('definitionFieldProblems (S12 inputs)', () => {
  it('requires the template job type', () => {
    expect(definitionFieldProblems(def({ jobTypes: ['PV'] }), 'PVB').jobTypes).toEqual(['This template is for PV + battery jobs.']);
  });

  it('rejects Storage and per-module counts outside PV + battery', () => {
    const problems = definitionFieldProblems(def({ jobTypes: ['PV'], stage: 'storage', quantityRule: 'per_module', quantityCategory: 'battery' }), 'PV');
    expect(problems.stage).toBeDefined();
    expect(problems.quantityRule).toBeDefined();
  });

  it('rejects one per installer without Installer and per board without photo or document evidence', () => {
    expect(definitionFieldProblems(def({ quantityRule: 'per_installer', eligibleRoles: ['technician'] }), 'PVB').quantityRule).toBeDefined();
    expect(definitionFieldProblems(def({ quantityRule: 'per_required_board', evidenceType: 'selfie' }), 'PVB').quantityRule).toBeDefined();
  });

  it('rejects an accuracy limit above the site radius', () => {
    const problems = definitionFieldProblems({ ...def(), locationPolicy: { required: true, radiusMetres: 20, maxAccuracyMetres: 50 } }, 'PVB');
    expect(problems['locationPolicy.maxAccuracyMetres']).toEqual(["Accuracy limit can't exceed the site radius."]);
  });

  it('allows a fixed count of 0 only for conditional tasks', () => {
    expect(definitionFieldProblems(def({ minCount: 0 }), 'PVB').minCount).toBeDefined();
    expect(definitionFieldProblems(def({ minCount: 0, applicability: 'conditional' }), 'PVB').minCount).toBeUndefined();
  });
});

describe('findCycle / validateVersion', () => {
  it('names the cycle with task codes', () => {
    const a = def({ id: 'a', code: 'BAT-02' });
    const b = def({ id: 'b', code: 'BAT-03' });
    expect(findCycle([a, b], [{ definitionId: 'b', dependsOnId: 'a' }, { definitionId: 'a', dependsOnId: 'b' }])).toEqual(['BAT-02', 'BAT-03', 'BAT-02']);
    expect(findCycle([a, b], [{ definitionId: 'b', dependsOnId: 'a' }])).toBeNull();
  });

  it('reports job type mismatches, impossible counts, dependency job types and missing groups', () => {
    const pvOnly = def({ id: 'p', code: 'PV-09', jobTypes: ['PV', 'PVB'] });
    const battery = def({ id: 'q', code: 'BAT-09', quantityRule: 'per_module', quantityCategory: 'battery', assignmentGroupCode: 'nope' });
    const problems = validateVersion('PVB', [pvOnly, battery], [{ definitionId: 'p', dependsOnId: 'q', required: true }], new Set(['stage_photos']));
    const codes = problems.map((p) => p.code).sort();
    expect(codes).toEqual(['assignment_group_missing', 'dependency_job_type']);
  });

  it('passes a consistent version', () => {
    expect(validateVersion('PVB', [def({ id: 'x' }), def({ id: 'y' })], [{ definitionId: 'y', dependsOnId: 'x', required: true }], new Set())).toEqual([]);
  });
});

describe('previewLines (S13)', () => {
  it('merges definitions sharing a preview group and sums their quantities', () => {
    const lines = previewLines(
      'PVB',
      [
        def({ code: 'BAT-02', evidenceType: 'label_photo', quantityRule: 'per_module', quantityCategory: 'battery', previewGroup: 'Storage • battery', displayOrder: 1 }),
        def({ code: 'BAT-03', evidenceType: 'serial_scan', acceptsBarcode: true, quantityRule: 'per_module', quantityCategory: 'battery', previewGroup: 'Storage • battery', displayOrder: 2 }),
        def({ code: 'END-02', evidenceType: 'selfie', quantityRule: 'per_installer', displayOrder: 3 }),
      ],
      SAMPLE,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ label: 'Storage • battery', quantity: 12, noun: 'items', icon: 'battery', codes: ['BAT-02', 'BAT-03'] });
    expect(lines[1]).toMatchObject({ quantity: 1, noun: 'photo', icon: 'user-check' });
  });

  it('shows "Professionals, then customer" for mixed declarations', () => {
    const lines = previewLines(
      'PV',
      [
        def({ jobTypes: ['PV'], evidenceType: 'signature', eligibleRoles: ['installer'], quantityRule: 'per_signatory', previewGroup: 'Declarations' }),
        def({ jobTypes: ['PV'], evidenceType: 'signature', eligibleRoles: ['customer'], quantityRule: 'per_signatory', previewGroup: 'Declarations' }),
      ],
      SAMPLE,
    );
    expect(lines[0]).toMatchObject({ roleLabel: 'Professionals, then customer', quantity: 2, noun: 'signers' });
  });

  it('marks lines with nothing to capture as not required', () => {
    const [line] = previewLines('PVB', [def({ quantityRule: 'per_module', quantityCategory: 'battery' })], { ...SAMPLE, batteryModules: 0 });
    expect(line.applicable).toBe(false);
    expect(line.reason).toBeTruthy();
  });
});

describe('diffVersions (UI-08-A)', () => {
  it('lists added, removed and changed fields by task code', () => {
    const entries = diffVersions(
      [
        { code: 'BAT-03', label: 'Battery serials', minCount: 1, dependencies: ['BAT-02'] },
        { code: 'OLD-01', label: 'Old task' },
      ],
      [
        { code: 'BAT-03', label: 'Battery serials', minCount: 2, dependencies: ['BAT-02'] },
        { code: 'NEW-01', label: 'New task' },
      ],
    );
    expect(entries).toEqual([
      { taskCode: 'BAT-03', change: 'changed', field: 'minCount', previous: 1, next: 2 },
      { taskCode: 'NEW-01', change: 'added', field: null, previous: null, next: 'New task' },
      { taskCode: 'OLD-01', change: 'removed', field: null, previous: 'Old task', next: null },
    ]);
    expect(diffSummary(entries)).toEqual({ added: 1, changed: 1, removed: 1 });
  });

  it('ignores the order of array values', () => {
    expect(diffVersions([{ code: 'A-01', eligibleRoles: ['installer', 'technician'] }], [{ code: 'A-01', eligibleRoles: ['technician', 'installer'] }])).toEqual([]);
  });
});
