import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import { downloadExport, filenameFromContentDisposition, openSignedUrl } from './helpers';
import { apiError, BASE, mockFetch } from './test/mock-fetch';

describe('filenameFromContentDisposition', () => {
  it.each([
    ['attachment; filename="jobs-2026-12-18.csv"', 'jobs-2026-12-18.csv'],
    ['attachment; filename=jobs.csv', 'jobs.csv'],
    ["attachment; filename*=UTF-8''Rapports%20%C3%A9t%C3%A9.csv", 'Rapports été.csv'],
    ['attachment; filename="fallback.csv"; filename*=UTF-8\'\'real%20name.csv', 'real name.csv'],
    ['attachment; filename="say \\"hi\\".csv"', 'say "hi".csv'],
    ['attachment; filename="../../etc/passwd"', 'passwd'],
    ['attachment; filename*=UTF-8\'\'bad%E0%A4%A.csv; filename="ok.csv"', 'ok.csv'],
    ['attachment', null],
    [null, null],
  ])('%s → %s', (header, expected) => {
    expect(filenameFromContentDisposition(header)).toBe(expected);
  });
});

describe('downloadExport', () => {
  let clicked: { href: string; download: string }[];
  const createObjectURL = vi.fn(() => 'blob:mock-1');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    clicked = [];
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true, writable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('GETs with auth and saves under the Content-Disposition filename', async () => {
    vi.useFakeTimers();
    const { fetch, calls } = mockFetch(
      () =>
        new Response('a,b\n1,2\n', {
          status: 200,
          headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="jobs-export.csv"' },
        }),
    );
    const client = createApiClient({ baseUrl: BASE, surface: 'company', clientApp: 'company-admin', fetch });
    client.session.setAccessToken('tok', 900);

    await downloadExport(client, '/jobs/export', { status: 'approved', q: '' }, 'jobs.csv');

    expect(calls[0]!.path).toBe('/jobs/export?status=approved');
    expect(calls[0]!.headers.get('Authorization')).toBe('Bearer tok');
    expect(clicked).toEqual([{ href: 'blob:mock-1', download: 'jobs-export.csv' }]);
    expect(document.querySelector('a[download]')).toBeNull();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-1');
  });

  it('uses the fallback name, then the last path segment', async () => {
    const { fetch } = mockFetch(() => new Response('x', { status: 200 }));
    const client = createApiClient({ baseUrl: BASE, surface: 'company', clientApp: 'company-admin', fetch });
    await downloadExport(client, '/reports/r1/download', undefined, 'report.pdf');
    await downloadExport(client, '/reports/r1/download');
    expect(clicked.map((c) => c.download)).toEqual(['report.pdf', 'download']);
  });

  it('throws ApiError and saves nothing on failure', async () => {
    const { fetch } = mockFetch(() => apiError(403, 'FORBIDDEN', "You don't have permission to export jobs."));
    const client = createApiClient({ baseUrl: BASE, surface: 'company', clientApp: 'company-admin', fetch });
    await expect(downloadExport(client, '/jobs/export')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(clicked).toEqual([]);
  });
});

describe('openSignedUrl', () => {
  it('opens the URL in a new tab without an opener', () => {
    const opened: { href: string; target: string; rel: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      opened.push({ href: this.href, target: this.target, rel: this.rel });
    });
    openSignedUrl('https://files.example.test/k?sig=1');
    expect(opened).toEqual([{ href: 'https://files.example.test/k?sig=1', target: '_blank', rel: 'noopener noreferrer' }]);
  });

  it('rejects non-http URLs', () => {
    expect(() => openSignedUrl('javascript:alert(1)')).toThrow(/isn't valid/);
  });
});
