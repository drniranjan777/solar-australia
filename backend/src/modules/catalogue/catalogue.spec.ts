import { addIsoDays, daysBetween, displayStatusOf } from './catalogue-status';
import { candidateKeyOf, matchColumn, percentToRatio, ratioToPercent, trimDecimal } from './catalogue.constants';
import { selectabilityOf } from './company-catalogue.service';
import { autoMapping, mappingProblems, parseCatalogueFile, sampleValues } from './import/import-file';
import { type ExistingProduct, validateRows } from './import/validate-rows';
import { changedColumns, displayValue, type ProductValues } from './product-values';

const TODAY = '2026-12-19';
const HEADER = 'category,manufacturer,brand,series,model,variant,listing_id,panel_w,nominal_ac_kw,mppt_count,nominal_kwh,usable_kwh,serial_unit,approved_on,expires_on,source,verified_on,status,version';

function csv(...rows: string[]): Buffer {
  return Buffer.from([HEADER, ...rows].join('\n'), 'utf8');
}

function parsed(buffer: Buffer) {
  const result = parseCatalogueFile(buffer, 5000);
  if (!result.ok) throw new Error(result.message);
  return result.file;
}

function baseValues(over: Partial<ProductValues> = {}): ProductValues {
  return {
    category: 'battery',
    manufacturer: 'Baycell',
    brand: 'Baycell',
    series: 'Stack',
    model: 'BC-5',
    variant: 'BC05',
    listingId: 'DEMO-BC-5',
    source: 'product_register',
    approvedOn: '2025-06-21',
    expiresOn: '2028-06-21',
    verifiedOn: '2026-12-15',
    panelW: null,
    nominalAcKw: null,
    mpptCount: null,
    maxDcLoadingRatio: null,
    nominalKwh: '5.50',
    usableKwh: '5.50',
    moduleCount: null,
    supportedConfiguration: null,
    serialUnit: 'module',
    serialPattern: null,
    status: 'active',
    ...over,
  };
}

function lookupOf(products: ExistingProduct[]) {
  return {
    byListingId: (id: string) => products.find((p) => p.listingId?.toLowerCase() === id.toLowerCase()),
    byCandidateKey: (key: string) => products.find((p) => p.candidateKey === key),
  };
}

describe('catalogue status', () => {
  it('applies the S08 precedence', () => {
    const base = { status: 'active' as const, verificationStatus: 'verified' as const, expiresOn: '2028-06-03' };
    expect(displayStatusOf(base, TODAY, 90)).toBe('active');
    expect(displayStatusOf({ ...base, expiresOn: '2027-01-20' }, TODAY, 90)).toBe('expiring');
    expect(displayStatusOf({ ...base, expiresOn: '2026-12-18' }, TODAY, 90)).toBe('expired');
    expect(displayStatusOf({ ...base, verificationStatus: 'unverified' }, TODAY, 90)).toBe('unverified');
    expect(displayStatusOf({ ...base, status: 'draft', expiresOn: '2020-01-01' }, TODAY, 90)).toBe('draft');
    expect(displayStatusOf({ ...base, status: 'retired', expiresOn: '2020-01-01' }, TODAY, 90)).toBe('retired');
  });

  it('counts calendar days', () => {
    expect(daysBetween('2026-12-19', '2027-01-20')).toBe(32);
    expect(addIsoDays('2026-12-19', 90)).toBe('2027-03-19');
  });

  it('normalises candidate keys and percentages', () => {
    expect(candidateKeyOf('panel', '  Aurora Works ', 'AX-500', 'AX5')).toBe('panel|aurora works|ax-500|ax5');
    expect(percentToRatio('133.3')).toBe('1.333');
    expect(ratioToPercent('1.333')).toBe('133.3');
    expect(trimDecimal('5.00')).toBe('5');
    expect(matchColumn('Listing ID')).toBe('listing_id');
  });
});

describe('import file', () => {
  it('keeps cells as text, including leading zeros', () => {
    const file = parsed(csv('Battery,Baycell,Baycell,Stack,BC-5,0BC05,DEMO-BC-5,,,,5.2,5,module,2025-06-21,2028-06-21,Demo only,,Draft,'));
    expect(file.headers).toHaveLength(19);
    expect(file.rows[0].rowNo).toBe(2);
    expect(file.rows[0].cells[5]).toBe('0BC05');
    expect(sampleValues(file).model).toBe('BC-5');
  });

  it('rejects binary files and over-long files', () => {
    const binary = parseCatalogueFile(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), 10);
    expect(binary.ok).toBe(false);
    const big = parseCatalogueFile(csv('a,b', 'c,d', 'e,f'), 2);
    expect(big).toMatchObject({ ok: false, kind: 'too_many_rows' });
  });

  it('maps known headers and reports the rest', () => {
    const { mapping, unrecognised } = autoMapping(['Category', 'Model', 'Rated W']);
    expect(mapping).toEqual({ Category: 'category', Model: 'model' });
    expect(unrecognised).toEqual(['Rated W']);
    expect(mappingProblems(['Category', 'Model', 'Rated W'], mapping)).toHaveProperty(['columns.Rated W']);
    expect(mappingProblems(['Category', 'Model', 'Rated W'], { ...mapping, 'Rated W': 'model' })['columns.Rated W'][0]).toContain('already matched');
  });
});

describe('validateRows', () => {
  const existing: ExistingProduct = {
    productId: 'p-bc5',
    candidateKey: candidateKeyOf('battery', 'Baycell', 'BC-5', 'BC05'),
    listingId: 'DEMO-BC-5',
    currentVersionNo: 1,
    values: baseValues(),
  };
  const mapping = autoMapping(HEADER.split(',')).mapping;

  it('classifies inserts, revisions, unchanged and blocked rows', () => {
    const file = parsed(
      csv(
        'Panel,Aurora Works,Aurora Works,AX,AX-500,AX5,DEMO-AX-500,500,,,,,panel,2025-06-03,2028-06-03,Product register,2026-12-15,Active,',
        'Battery,Baycell,Baycell,Stack,BC-5,BC05,DEMO-BC-5,,,,5.5,5.0,module,2025-06-21,2028-06-21,Product register,2026-12-15,Active,1',
        'Battery,Baycell,Baycell,Stack,BC-5,BC05,DEMO-BC-5,,,,5.5,5.0,module,2025-06-21,2028-06-21,Product register,2026-12-15,Active,1',
      ),
    );
    const result = validateRows(file, mapping, lookupOf([existing]), TODAY);
    expect(result.insertCount).toBe(1);
    expect(result.revisionCount).toBe(1);
    expect(result.blockedCount).toBe(1);
    expect(result.rows[1].changes).toEqual([{ column: 'usable_kwh', previous: '5.5', next: '5' }]);
    expect(result.rows[2].errors[0]).toMatchObject({ code: 'duplicate_in_file', problem: 'Duplicate entry', correction: 'Keep one approved row' });
    // verified_on from the file is a claim: a second administrator verifies it after the import.
    expect(result.rows[0].verificationStatus).toBe('pending_verification');
  });

  it('treats an identical row as unchanged', () => {
    const file = parsed(csv('Battery,Baycell,Baycell,Stack,BC-5,BC05,DEMO-BC-5,,,,5.5,5.5,module,2025-06-21,2028-06-21,Product register,2026-12-15,Active,1'));
    expect(validateRows(file, mapping, lookupOf([existing]), TODAY).rows[0].action).toBe('unchanged');
  });

  it('blocks capacity, date, expiry and stale revision problems', () => {
    const file = parsed(
      csv(
        'Battery,Baycell,Baycell,Stack,BC-9,,,,,,5,6,module,,,Demo only,,Draft,',
        'Panel,Aurora Works,Aurora Works,AX,AX-1,,X1,400,,,,,panel,2025-06-03,2025-01-01,Demo only,,Draft,',
        'Panel,Aurora Works,Aurora Works,AX,AX-2,,X2,400,,,,,panel,2020-01-01,2026-01-01,Product register,2025-01-01,Active,',
        'Battery,Baycell,Baycell,Stack,BC-5,BC05,DEMO-BC-5,,,,5.5,5,module,2025-06-21,2028-06-21,Product register,2026-12-15,Active,3',
        'Panel,Aurora Works,Aurora Works,AX,AX-3,,X3,abc,,,,,panel,03/06/2025,,Demo only,,Draft,',
      ),
    );
    const rows = validateRows(file, mapping, lookupOf([existing]), TODAY).rows;
    expect(rows.map((r) => r.action)).toEqual(['blocked', 'blocked', 'blocked', 'blocked', 'blocked']);
    expect(rows[0].errors[0]).toMatchObject({ code: 'capacity_exceeds_nominal', problem: 'Value exceeds nominal' });
    expect(rows[1].errors[0].code).toBe('expiry_not_after_approval');
    expect(rows[2].errors[0]).toMatchObject({ code: 'listing_expired', correction: 'Import as Retired or update the expiry date' });
    expect(rows[3].errors[0]).toMatchObject({ code: 'stale_revision', problem: 'Based on revision 3; current is 1' });
    expect(rows[4].errors.map((e) => e.code)).toEqual(expect.arrayContaining(['invalid_number', 'invalid_date']));
  });

  it('flags a listing ID that belongs to another model', () => {
    const file = parsed(csv('Battery,Baycell,Baycell,Stack,BC-7,,DEMO-BC-5,,,,7,7,module,,,Demo only,,Draft,'));
    const row = validateRows(file, mapping, lookupOf([existing]), TODAY).rows[0];
    expect(row.errors[0]).toMatchObject({ code: 'listing_conflict', problem: 'Listing ID belongs to another model' });
  });

  it('imports demo-only and unverified rows as unverified with a warning', () => {
    const file = parsed(csv('Panel,Demo Solar,Demo Solar,,PV-600,,,600,,,,,panel,,,Demo only,,Draft,'));
    const row = validateRows(file, mapping, lookupOf([]), TODAY).rows[0];
    expect(row.action).toBe('insert');
    expect(row.verificationStatus).toBe('unverified');
    expect(row.warnings[0].code).toBe('unverified_source');
  });

  it('reports missing required columns for the category', () => {
    const file = parsed(Buffer.from('category,manufacturer,brand,model\nBattery,Baycell,Baycell,BC-9\n'));
    const row = validateRows(file, autoMapping(['category', 'manufacturer', 'brand', 'model']).mapping, lookupOf([]), TODAY).rows[0];
    expect(row.errors.map((e) => e.column)).toEqual(expect.arrayContaining(['usable_kwh', 'serial_unit']));
  });
});

describe('product values', () => {
  it('compares numbers numerically and text exactly', () => {
    const a = baseValues();
    expect(changedColumns(a, { ...a, usableKwh: '5.5' })).toEqual([]);
    expect(changedColumns(a, { ...a, model: 'bc-5' })).toEqual(['model']);
    expect(displayValue('status', a)).toBe('Active');
    expect(displayValue('source', a)).toBe('Product register');
  });
});

describe('selectability', () => {
  const p = { status: 'active' as const, verificationStatus: 'verified' as const, approvedOn: '2025-01-01', expiresOn: '2028-01-01' };
  it('needs a usage licence for real data and blocks expired or retired listings', () => {
    expect(selectabilityOf(p, 'product_register', TODAY, 90, true)).toMatchObject({ selectable: true, state: 'selectable' });
    expect(selectabilityOf(p, 'product_register', TODAY, 90, false)).toMatchObject({ selectable: false, state: 'licence_required' });
    expect(selectabilityOf(p, 'demo_only', TODAY, 90, false).selectable).toBe(true);
    expect(selectabilityOf({ ...p, expiresOn: '2026-01-01' }, 'demo_only', TODAY, 90, true)).toMatchObject({ selectable: false, state: 'expired' });
    expect(selectabilityOf({ ...p, status: 'retired' }, 'demo_only', TODAY, 90, true).state).toBe('retired');
    expect(selectabilityOf({ ...p, verificationStatus: 'unverified' }, 'demo_only', TODAY, 90, true).state).toBe('pending_verification');
  });
});
