import { PassThrough } from 'node:stream';
import type { Response } from 'express';
import type { AuditService } from '../../core/audit/audit.service';
import { buildCsv, CSV_BOM, csvFilename, defendFormula, exportCsv, formatCsvValue, quoteCsvCell, writeCsv } from './csv';

/** A writable stand-in for express Response that captures headers and body. */
function fakeResponse() {
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  stream.on('data', (c: Buffer) => chunks.push(c));
  const headers: Record<string, string> = {};
  const res = Object.assign(stream, {
    statusCode: 200,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
  });
  return { res: res as unknown as Response, headers, body: () => Buffer.concat(chunks).toString('utf8') };
}

describe('CSV formatting', () => {
  it('formats en-AU dates and date-times in the export timezone', () => {
    expect(formatCsvValue('2026-12-03', 'date')).toBe('03/12/2026');
    // 2026-12-17T23:30Z is 18 Dec 10:30 AEDT in Melbourne.
    expect(formatCsvValue(new Date('2026-12-17T23:30:00Z'), 'date')).toBe('18/12/2026');
    expect(formatCsvValue(new Date('2026-12-17T23:30:00Z'), 'datetime')).toBe('18/12/2026 10:30 AEDT');
    expect(formatCsvValue('2026-06-01T02:00:00Z', 'datetime', 'Australia/Perth')).toBe('01/06/2026 10:00 AWST');
  });

  it('formats integer cents as AUD and keeps numbers plain', () => {
    expect(formatCsvValue(129600, 'aud')).toBe('A$1,296.00');
    expect(formatCsvValue(-800, 'aud')).toBe("'-A$8.00");
    expect(formatCsvValue(-12, 'integer')).toBe('-12');
    expect(formatCsvValue(6.6, 'number')).toBe('6.6');
    expect(formatCsvValue(true, 'boolean')).toBe('Yes');
    expect(formatCsvValue(null, 'aud')).toBe('');
  });

  it('defends text cells against formula injection', () => {
    for (const evil of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd']) expect(defendFormula(evil)).toBe(`'${evil}`);
    expect(defendFormula('Bayline Solar')).toBe('Bayline Solar');
    expect(formatCsvValue('=1+1')).toBe("'=1+1");
  });

  it('quotes delimiters, quotes and line breaks (RFC 4180)', () => {
    expect(quoteCsvCell('a,b')).toBe('"a,b"');
    expect(quoteCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(quoteCsvCell('two\nlines')).toBe('"two\nlines"');
    expect(quoteCsvCell('plain')).toBe('plain');
  });

  it('builds a document with a BOM, header and CRLF rows', () => {
    const csv = buildCsv([{ header: 'Job', value: (r: { n: string }) => r.n }], [{ n: 'SL-1001' }, { n: '=cmd' }]);
    expect(csv).toBe(`${CSV_BOM}Job\r\nSL-1001\r\n'=cmd\r\n`);
  });

  it('names files safely with the local date', () => {
    expect(csvFilename('Jobs export', new Date('2026-12-17T23:30:00Z'))).toBe('jobs-export-2026-12-18.csv');
    expect(csvFilename('../../etc/passwd', new Date('2026-12-17T00:00:00Z'))).toBe('..-..-etc-passwd-2026-12-17.csv');
    expect(csvFilename('ledger-2026-12-01.csv')).toBe('ledger-2026-12-01.csv');
  });
});

describe('writeCsv / exportCsv', () => {
  const columns = [
    { header: 'Reference', value: (r: { ref: string; cents: number }) => r.ref },
    { header: 'Amount', value: (r: { ref: string; cents: number }) => r.cents, format: 'aud' as const },
  ];

  it('streams text/csv as an attachment', async () => {
    const { res, headers, body } = fakeResponse();
    const out = await writeCsv(res, { filename: 'payments', columns, rows: [{ ref: 'TX-1', cents: 876 }] });
    expect(out.rowCount).toBe(1);
    expect(headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(headers['content-disposition']).toMatch(/^attachment; filename="payments-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(headers['x-row-count']).toBe('1');
    expect(body()).toBe(`${CSV_BOM}Reference,Amount\r\nTX-1,A$8.76\r\n`);
  });

  it('asks the loader for one row more than the cap and rejects an over-size export before writing', async () => {
    const { res, headers } = fakeResponse();
    const loader = jest.fn(async (limit: number) => Array.from({ length: limit }, (_, i) => ({ ref: `TX-${i}`, cents: i })));
    await expect(writeCsv(res, { filename: 'x', columns, rows: loader, maxRows: 3 })).rejects.toMatchObject({ code: 'EXPORT_TOO_LARGE', status: 422 });
    expect(loader).toHaveBeenCalledWith(4);
    expect(headers['content-type']).toBeUndefined();
  });

  it('records "<entity>.exported" with the row count and filters', async () => {
    const { res } = fakeResponse();
    const record = jest.fn(async () => undefined);
    await exportCsv(res, { record } as unknown as AuditService, {
      entity: 'payments',
      entityType: 'payment',
      filename: 'payments',
      columns,
      rows: [{ ref: 'TX-1', cents: 1 }, { ref: 'TX-2', cents: 2 }],
      filters: { status: 'paid', q: '' },
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payments.exported', entityType: 'payment', entityId: null, after: expect.objectContaining({ rowCount: 2, filters: { status: 'paid' } }) }),
    );
  });
});
