/*
 * Reading an uploaded catalogue file (S10): UTF-8 CSV with a header row, every cell kept as text exactly as
 * written (spelling, case and leading zeros preserved, BRD p6). No spreadsheet (XLSX) parser is installed,
 * so binary files are reported as unreadable with the "Save it as a UTF-8 CSV" message.
 */
import { parse } from 'csv-parse/sync';
import type { CatalogueImportColumn, CatalogueImportColumnMapping } from '../../../database/schema/master';
import { matchColumn } from '../catalogue.constants';

export interface ParsedFile {
  headers: string[];
  /** Data rows with their spreadsheet row number (header = row 1). */
  rows: Array<{ rowNo: number; cells: string[] }>;
}

export type ParseFailure = { kind: 'unreadable' | 'empty' | 'too_many_rows'; message: string };

export type ParseResult = { ok: true; file: ParsedFile } | ({ ok: false } & ParseFailure);

export const UNREADABLE_MESSAGE = 'Save it as a UTF-8 CSV with a header row.';

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  return sample.includes(0);
}

export function parseCatalogueFile(buffer: Buffer, maxRows: number): ParseResult {
  if (!buffer.length) return { ok: false, kind: 'empty', message: 'The file is empty. ' + UNREADABLE_MESSAGE };
  if (looksBinary(buffer)) return { ok: false, kind: 'unreadable', message: UNREADABLE_MESSAGE };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, kind: 'unreadable', message: UNREADABLE_MESSAGE };
  }
  let records: Array<{ record: string[]; info: { lines: number } }>;
  try {
    records = parse(text, { bom: true, relax_column_count: true, skip_empty_lines: true, info: true }) as unknown as Array<{
      record: string[];
      info: { lines: number };
    }>;
  } catch {
    return { ok: false, kind: 'unreadable', message: UNREADABLE_MESSAGE };
  }
  const nonBlank = records.filter((r) => r.record.some((cell) => cell.trim() !== ''));
  if (!nonBlank.length) return { ok: false, kind: 'empty', message: 'The file has no header row. ' + UNREADABLE_MESSAGE };
  const [header, ...data] = nonBlank;
  const headers = header.record.map((h) => h.trim());
  if (headers.some((h) => h === '')) return { ok: false, kind: 'unreadable', message: 'Every column needs a heading. ' + UNREADABLE_MESSAGE };
  const seen = new Set<string>();
  for (const h of headers) {
    const key = h.toLowerCase();
    if (seen.has(key)) return { ok: false, kind: 'unreadable', message: `The column "${h}" appears twice. Keep one column per field.` };
    seen.add(key);
  }
  if (!data.length) return { ok: false, kind: 'empty', message: 'The file has a header row but no data rows.' };
  if (data.length > maxRows) {
    return { ok: false, kind: 'too_many_rows', message: `Split the file into batches of up to ${maxRows.toLocaleString('en-AU')} rows.` };
  }
  return {
    ok: true,
    file: {
      headers,
      rows: data.map((r) => ({ rowNo: r.info.lines, cells: headers.map((_, i) => r.record[i] ?? '') })),
    },
  };
}

/** Recognised headers map to their column; the rest need a choice (S10 "Match the columns"). */
export function autoMapping(headers: readonly string[]): { mapping: CatalogueImportColumnMapping; unrecognised: string[] } {
  const mapping: CatalogueImportColumnMapping = {};
  const unrecognised: string[] = [];
  const used = new Set<CatalogueImportColumn>();
  for (const header of headers) {
    const column = matchColumn(header);
    if (column && !used.has(column)) {
      mapping[header] = column;
      used.add(column);
    } else {
      unrecognised.push(header);
    }
  }
  return { mapping, unrecognised };
}

/** Problems with a mapping chosen by the user: unknown headers, missing choices, one field mapped twice. */
export function mappingProblems(headers: readonly string[], mapping: CatalogueImportColumnMapping): Record<string, string[]> {
  const problems: Record<string, string[]> = {};
  const byColumn = new Map<string, string>();
  for (const key of Object.keys(mapping)) {
    if (!headers.includes(key)) problems[`columns.${key}`] = [`The file has no column called "${key}".`];
  }
  for (const header of headers) {
    const target = mapping[header];
    if (!target) {
      problems[`columns.${header}`] = ['Choose a catalogue field or Ignore.'];
      continue;
    }
    if (target === 'ignore') continue;
    const other = byColumn.get(target);
    if (other) problems[`columns.${header}`] = [`"${other}" is already matched to ${target}.`];
    else byColumn.set(target, header);
  }
  return problems;
}

/** First non-empty value per header (S10 mapping table "Sample value"). */
export function sampleValues(file: ParsedFile): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  file.headers.forEach((header, i) => {
    const row = file.rows.find((r) => (r.cells[i] ?? '').trim() !== '');
    out[header] = row ? row.cells[i] : null;
  });
  return out;
}
