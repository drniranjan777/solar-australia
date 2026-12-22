import { applyDecorators } from '@nestjs/common';
import { ApiOkResponse, ApiProduces, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { once } from 'node:events';
import type { AuditService } from '../../core/audit/audit.service';
import { BusinessRuleError } from '../errors/app-errors';
import { DEFAULT_TIMEZONE, formatAuDate, formatLocalTime, localIsoDate } from '../utils/dates';
import { formatAud } from '../utils/money';

/*
 * CSV exports (CONVENTIONS §2.1): GET /things/export streams text/csv, UTF-8 with a BOM (so Excel
 * opens it as UTF-8), as an attachment, with en-AU dates and AUD amounts, capped at 50,000 rows, and
 * audited as "<entity>.exported". Text cells are defended against spreadsheet formula injection.
 *
 *   @Get('export') @RequirePermissions('operations.export') @ApiCsvResponse()
 *   async export(@Query() q: JobFilterDto, @Res() res: Response) {
 *     await exportCsv(res, this.audit, {
 *       entity: 'jobs', entityType: 'job', filename: 'jobs', filters: q,
 *       columns: [{ header: 'Job', value: (r) => r.number }, { header: 'Created', value: (r) => r.createdAt, format: 'datetime' }],
 *       rows: (limit) => this.jobs.listForExport(q, limit),
 *       timeZone: actor.companyTimezone,
 *     });
 *   }
 */

/** Maximum rows in one CSV export (CONVENTIONS §2.1). */
export const CSV_MAX_ROWS = 50_000;
/** UTF-8 byte order mark. */
export const CSV_BOM = '﻿';
const CHUNK_ROWS = 500;

/**
 * text: as is (formula-defended) · number/integer: plain numbers · date: DD/MM/YYYY ·
 * datetime: DD/MM/YYYY HH:mm TZ in the export timezone · aud: integer cents as A$1,296.00 ·
 * boolean: Yes/No.
 */
export type CsvFormat = 'text' | 'number' | 'integer' | 'date' | 'datetime' | 'aud' | 'boolean';

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
  format?: CsvFormat;
}

export type CsvRowSource<T> = readonly T[] | ((limit: number) => Promise<readonly T[]>);

export interface CsvWriteOptions<T> {
  /** File name; ".csv" and a date stamp are added when missing ("jobs" → "jobs-2026-12-18.csv"). */
  filename: string;
  columns: CsvColumn<T>[];
  /** Rows, or a loader called with the row limit (cap + 1, so an over-size export is detected). */
  rows: CsvRowSource<T>;
  /** Timezone for dates and times (the company timezone); default Australia/Melbourne. */
  timeZone?: string;
  maxRows?: number;
}

export interface CsvExportOptions<T> extends CsvWriteOptions<T> {
  /** Audit action prefix: "<entity>.exported" (e.g. "jobs" → "jobs.exported"). */
  entity: string;
  /** Audit entity type; defaults to entity. */
  entityType?: string;
  /** Filters the export used, kept in the audit entry. */
  filters?: Record<string, unknown>;
  /** Overrides the default audit summary ("Exported 120 rows to jobs-2026-12-18.csv"). */
  summary?: string;
  /** Tenant of the audit entry; defaults to the session's tenant (null for platform-wide). */
  companyId?: string | null;
}

/** Cells starting with these characters are read as formulas by spreadsheet applications. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** Prefixes an apostrophe to text that a spreadsheet would evaluate as a formula (OWASP CSV injection). */
export function defendFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Formats one value as cell text (unquoted). Null and undefined are empty. */
export function formatCsvValue(value: unknown, format: CsvFormat = 'text', timeZone = DEFAULT_TIMEZONE): string {
  if (value === null || value === undefined || value === '') return '';
  switch (format) {
    case 'number':
    case 'integer': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return defendFormula(String(value));
      return format === 'integer' ? String(Math.trunc(n)) : String(n);
    }
    case 'aud': {
      const cents = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(cents)) return defendFormula(String(value));
      return defendFormula(formatAud(Math.round(cents)));
    }
    case 'boolean':
      return value ? 'Yes' : 'No';
    case 'date': {
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatAuDate(value);
      const d = toDate(value);
      return d ? formatAuDate(localIsoDate(d, timeZone)) : defendFormula(String(value));
    }
    case 'datetime': {
      const d = toDate(value);
      return d ? `${formatAuDate(localIsoDate(d, timeZone))} ${formatLocalTime(d, timeZone)}` : defendFormula(String(value));
    }
    default: {
      if (value instanceof Date) return `${formatAuDate(localIsoDate(value, timeZone))} ${formatLocalTime(value, timeZone)}`;
      if (Array.isArray(value)) return defendFormula(value.map((v) => String(v)).join('; '));
      if (typeof value === 'object') return defendFormula(JSON.stringify(value));
      return defendFormula(String(value));
    }
  }
}

/** Quotes a cell when it contains a delimiter, quote or line break (RFC 4180). */
export function quoteCsvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One CSV record terminated by CRLF. */
export function csvLine(cells: string[]): string {
  return `${cells.map(quoteCsvCell).join(',')}\r\n`;
}

export function csvRow<T>(row: T, columns: CsvColumn<T>[], timeZone = DEFAULT_TIMEZONE): string {
  return csvLine(columns.map((c) => formatCsvValue(c.value(row), c.format, timeZone)));
}

export function csvHeader<T>(columns: CsvColumn<T>[]): string {
  return csvLine(columns.map((c) => defendFormula(c.header)));
}

/** Builds a whole CSV document in memory (small exports and tests). */
export function buildCsv<T>(columns: CsvColumn<T>[], rows: readonly T[], timeZone = DEFAULT_TIMEZONE): string {
  return CSV_BOM + csvHeader(columns) + rows.map((r) => csvRow(r, columns, timeZone)).join('');
}

/** "Jobs export" → "jobs-export-2026-12-18.csv" (the date in the export timezone). */
export function csvFilename(base: string, now = new Date(), timeZone = DEFAULT_TIMEZONE): string {
  const trimmed = base.replace(/\.csv$/i, '');
  const safe =
    trimmed
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'export';
  const stamped = /\d{4}-\d{2}-\d{2}$/.test(safe) ? safe : `${safe}-${localIsoDate(now, timeZone)}`;
  return `${stamped}.csv`;
}

async function loadRows<T>(source: CsvRowSource<T>, maxRows: number): Promise<readonly T[]> {
  const rows = typeof source === 'function' ? await source(maxRows + 1) : source;
  if (rows.length > maxRows) {
    throw new BusinessRuleError(
      'EXPORT_TOO_LARGE',
      `This export has more than ${maxRows.toLocaleString('en-AU')} rows. Narrow the filters and try again.`,
      { maxRows },
    );
  }
  return rows;
}

/** Streams rows to the response with backpressure. Headers are written here. */
async function streamRows<T>(res: Response, filename: string, columns: CsvColumn<T>[], rows: readonly T[], timeZone: string): Promise<void> {
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Row-Count', String(rows.length));
  const write = async (chunk: string) => {
    if (!res.write(chunk, 'utf8')) await once(res, 'drain');
  };
  await write(CSV_BOM + csvHeader(columns));
  for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
    let chunk = '';
    for (const row of rows.slice(i, i + CHUNK_ROWS)) chunk += csvRow(row, columns, timeZone);
    await write(chunk);
  }
  res.end();
}

/** Streams a CSV without auditing (use {@link exportCsv} for user exports). Returns the row count. */
export async function writeCsv<T>(res: Response, options: CsvWriteOptions<T>): Promise<{ rowCount: number; filename: string }> {
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const rows = await loadRows(options.rows, options.maxRows ?? CSV_MAX_ROWS);
  const filename = csvFilename(options.filename, new Date(), timeZone);
  await streamRows(res, filename, options.columns, rows, timeZone);
  return { rowCount: rows.length, filename };
}

/**
 * Loads the rows (rejecting an over-size export with 422 EXPORT_TOO_LARGE before anything is sent),
 * records the "<entity>.exported" audit entry, then streams the file.
 */
export async function exportCsv<T>(res: Response, audit: AuditService, options: CsvExportOptions<T>): Promise<{ rowCount: number; filename: string }> {
  const timeZone = options.timeZone ?? DEFAULT_TIMEZONE;
  const maxRows = options.maxRows ?? CSV_MAX_ROWS;
  const rows = await loadRows(options.rows, maxRows);
  const filename = csvFilename(options.filename, new Date(), timeZone);
  await audit.record({
    action: `${options.entity}.exported`,
    entityType: options.entityType ?? options.entity,
    entityId: null,
    ...(options.companyId !== undefined ? { companyId: options.companyId } : {}),
    summary: options.summary ?? `Exported ${rows.length.toLocaleString('en-AU')} ${rows.length === 1 ? 'row' : 'rows'} to ${filename}`,
    after: { rowCount: rows.length, filename, filters: stripEmpty(options.filters ?? {}) },
  });
  await streamRows(res, filename, options.columns, rows, timeZone);
  return { rowCount: rows.length, filename };
}

function stripEmpty(filters: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

/** Swagger declaration for a CSV export endpoint. */
export const ApiCsvResponse = (description = 'CSV file (UTF-8 with BOM), at most 50,000 rows.') =>
  applyDecorators(
    ApiProduces('text/csv'),
    ApiOkResponse({ description, content: { 'text/csv': { schema: { type: 'string', format: 'binary' } } } }),
    ApiUnprocessableEntityResponse({ description: 'EXPORT_TOO_LARGE: more than 50,000 rows match; narrow the filters.' }),
  );
