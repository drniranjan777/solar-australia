/**
 * The seeds embed copies of docs/reference/Task_matrix.csv and Equipment_template.csv so they run where the
 * docs folder is not shipped. These tests fail when an embedded copy and its CSV drift apart.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EQUIPMENT_TEMPLATE_ROWS } from './demo/catalogue-data';
import { TASK_MATRIX, TASK_MATRIX_HEADER } from './reference/task-matrix';
import { orderSeeders } from './support';

const REFERENCE_DIR = resolve(__dirname, '../../../../docs/reference');

/** Minimal RFC 4180 parser (quoted fields, doubled quotes, CRLF), enough for the reference files. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

const haveDocs = existsSync(resolve(REFERENCE_DIR, 'Task_matrix.csv'));
const describeWithDocs = haveDocs ? describe : describe.skip;

describeWithDocs('embedded reference data matches docs/reference', () => {
  it('Task_matrix.csv', () => {
    const [header, ...rows] = parseCsv(readFileSync(resolve(REFERENCE_DIR, 'Task_matrix.csv'), 'utf8'));
    expect(header).toEqual([...TASK_MATRIX_HEADER]);
    expect(TASK_MATRIX.map((r) => Object.values(r))).toEqual(rows);
  });

  it('Equipment_template.csv', () => {
    const [header, ...rows] = parseCsv(readFileSync(resolve(REFERENCE_DIR, 'Equipment_template.csv'), 'utf8'));
    expect(Object.keys(EQUIPMENT_TEMPLATE_ROWS[0])).toEqual(header);
    expect(EQUIPMENT_TEMPLATE_ROWS.map((r) => Object.values(r))).toEqual(rows);
  });
});

describe('orderSeeders', () => {
  const run = async () => undefined;
  it('sorts by order, then registration order, and rejects duplicate names', () => {
    expect(orderSeeders([{ name: 'b', run }, { name: 'a', order: 5, run }, { name: 'c', run }]).map((s) => s.name)).toEqual(['a', 'b', 'c']);
    expect(() => orderSeeders([{ name: 'x', run }, { name: 'x', run }])).toThrow();
  });
});
