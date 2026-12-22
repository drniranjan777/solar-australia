import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sha256Hex } from '../../common/utils/crypto';
import type { StorageService } from '../storage/storage.service';
import { resolvePdfFonts, toWinAnsi } from './pdf-brand';
import { isEmbeddableImage } from './pdf-renderer';
import { canonicalJson, manifestSha256, PDF_RENDERER_VERSION, PdfService } from './pdf.service';
import type { PdfDocumentSpec } from './pdf.types';

/** 1 × 1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const COMPANY = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const CREATED = new Date('2026-12-17T03:13:00Z');

function fakeStorage(files: Record<string, Buffer> = {}) {
  const puts: Array<{ key: string; body: Buffer; contentType: string; metadata?: Record<string, string> }> = [];
  const storage = {
    put: jest.fn(async (key: string, body: Buffer, options: { contentType: string; metadata?: Record<string, string> }) => {
      puts.push({ key, body, contentType: options.contentType, metadata: options.metadata });
      return { sha256: sha256Hex(body), size: body.length };
    }),
    getBuffer: jest.fn(async (key: string) => {
      const f = files[key];
      if (!f) throw new Error(`NoSuchKey ${key}`);
      return f;
    }),
  };
  return { storage: storage as unknown as StorageService, puts, raw: storage };
}

function service(files?: Record<string, Buffer>) {
  const fake = fakeStorage(files);
  const svc = new PdfService(fake.storage);
  svc.useFonts(resolvePdfFonts([])); // Helvetica unless a test chooses Inter
  return { svc, ...fake };
}

function invoiceSpec(overrides: Partial<PdfDocumentSpec> = {}): PdfDocumentSpec {
  return {
    title: 'Payment receipt INV-881',
    author: 'Solara',
    subject: 'Receipt',
    keywords: ['invoice', 'INV-881'],
    createdAt: CREATED,
    header: { title: 'Payment receipt', right: 'INV-881' },
    footer: { left: 'Bayline Solar Pty Ltd • Issued 17 Dec 2026' },
    blocks: [
      { type: 'eyebrow', text: 'Platform service charge' },
      { type: 'heading', text: 'Payment receipt', level: 1 },
      { type: 'pill', text: 'Paid', tone: 'g' },
      {
        type: 'keyValue',
        columns: 2,
        rows: [
          { label: 'Billed to', value: 'Bayline Solar Pty Ltd' },
          { label: 'Issue date', value: '17 Dec 2026' },
          { label: 'Payment', value: 'TX-3519' },
          { label: 'Job', value: 'SL-1048' },
        ],
      },
      {
        type: 'table',
        columns: [
          { key: 'description', header: 'Description', width: 3 },
          { key: 'units', header: 'Units', align: 'right' },
          { key: 'rate', header: 'Rate', align: 'right' },
          { key: 'amount', header: 'Amount', align: 'right' },
        ],
        rows: [
          { description: 'PV service units', units: 65, rate: 'A$0.40', amount: 'A$26.00' },
          { description: 'Battery service units', units: 154, rate: 'A$0.40', amount: 'A$61.60' },
        ],
        footerRows: [{ description: 'Total', units: 219, rate: '', amount: 'A$87.60' }],
      },
      { type: 'amount', label: 'Amount received', value: 'A$87.60' },
      { type: 'alert', tone: 'b', title: 'Tax treatment to be confirmed', text: 'Tax fields depend on the agreed billing policy.' },
      { type: 'divider' },
      { type: 'paragraph', text: 'Illustrative receipt.', tone: 'small' },
    ],
    ...overrides,
  };
}

const pageObjects = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('PdfService', () => {
  it('renders the same input to the same bytes and hash (fixed creation date)', async () => {
    const { svc } = service();
    const a = await svc.render(invoiceSpec());
    const b = await svc.render(invoiceSpec());
    expect(a.buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.sha256).toBe(sha256Hex(a.buffer));
    expect(b.sha256).toBe(a.sha256);
    expect(b.buffer.equals(a.buffer)).toBe(true);
    expect(a.byteSize).toBe(a.buffer.length);
    expect(a.pageCount).toBe(1);
    expect(a.fontFamily).toBe('Helvetica');
  });

  it('writes the fixed dates and title into the metadata, so a different date or content changes the hash', async () => {
    const { svc } = service();
    const a = await svc.render(invoiceSpec());
    const text = a.buffer.toString('latin1');
    expect(text).toContain('D:20261217031300Z');
    expect(text.match(/D:20261217031300Z/g)).toHaveLength(2); // CreationDate and ModDate
    const later = await svc.render(invoiceSpec({ createdAt: new Date('2026-12-17T03:14:00Z') }));
    expect(later.sha256).not.toBe(a.sha256);
    const other = await svc.render(invoiceSpec({ title: 'Payment receipt INV-882' }));
    expect(other.sha256).not.toBe(a.sha256);
  });

  it('rejects an invalid creation date', async () => {
    const { svc } = service();
    await expect(svc.render(invoiceSpec({ createdAt: new Date('nope') }))).rejects.toThrow(/createdAt/);
  });

  it('breaks long tables across pages, repeating the header, and numbers every page', async () => {
    const { svc } = service();
    const rows = Array.from({ length: 120 }, (_, i) => ({ no: String(i + 1).padStart(3, '0'), serial: `SN-${100000 + i}`, status: 'Accepted' }));
    const spec = invoiceSpec({
      watermark: 'DRAFT',
      blocks: [
        { type: 'heading', text: 'Serial index', level: 1 },
        {
          type: 'table',
          columns: [
            { key: 'no', header: '#' },
            { key: 'serial', header: 'Serial', width: 3 },
            { key: 'status', header: 'Status', width: 2 },
          ],
          rows,
          caption: '120 serials',
        },
      ],
    });
    const result = await svc.render(spec);
    expect(result.pageCount).toBeGreaterThan(2);
    expect(pageObjects(result.buffer)).toBe(result.pageCount);
    const again = await svc.render(spec);
    expect(again.sha256).toBe(result.sha256);
  });

  it('prints an empty table with its empty text and keeps groups together', async () => {
    const { svc } = service();
    const result = await svc.render(
      invoiceSpec({
        blocks: [
          { type: 'spacer', size: 660 },
          {
            type: 'keepTogether',
            blocks: [
              { type: 'heading', text: 'Refunds' },
              { type: 'table', columns: [{ key: 'a', header: 'Reference' }], rows: [], emptyText: 'No refunds.' },
            ],
          },
          { type: 'pageBreak' },
          { type: 'paragraph', text: 'Last page' },
        ],
      }),
    );
    expect(result.pageCount).toBe(3);
  });

  it('embeds PNG images from a buffer or from storage and enforces the tenant prefix', async () => {
    const key = `companies/${COMPANY}/jobs/j1/cover.png`;
    const { svc, raw } = service({ [key]: PNG });
    const result = await svc.render(
      invoiceSpec({ blocks: [{ type: 'image', source: { storageKey: key }, caption: 'Site overview' }, { type: 'image', source: { buffer: PNG } }] }),
      { companyId: COMPANY },
    );
    expect(raw.getBuffer).toHaveBeenCalledWith(key);
    expect(result.buffer.toString('latin1')).toContain('/Subtype /Image');

    await expect(
      svc.render(invoiceSpec({ blocks: [{ type: 'image', source: { storageKey: `companies/${OTHER}/x.png` } }] }), { companyId: COMPANY }),
    ).rejects.toMatchObject({ code: 'TENANT_KEY_MISMATCH' });
  });

  it('fails on a missing or unsupported image unless placeholders are requested', async () => {
    const { svc } = service();
    const missing = invoiceSpec({ blocks: [{ type: 'image', source: { storageKey: `companies/${COMPANY}/missing.jpg` } }] });
    await expect(svc.render(missing)).rejects.toThrow(/could not be loaded/);
    const heic = invoiceSpec({ blocks: [{ type: 'image', source: { buffer: Buffer.from('....ftypheic') } }] });
    await expect(svc.render(heic)).rejects.toThrow(/JPEG or PNG/);
    const placeholder = await svc.render(missing, { onImageError: 'placeholder' });
    expect(placeholder.pageCount).toBe(1);
    expect(placeholder.buffer.toString('latin1')).not.toContain('/Subtype /Image');
  });

  it('stores the PDF privately with its hash and refuses another tenant key', async () => {
    const { svc, puts } = service();
    const key = `companies/${COMPANY}/invoices/inv-881.pdf`;
    const stored = await svc.renderToStorage(invoiceSpec(), key, { companyId: COMPANY, metadata: { invoiceNumber: 'INV-881' } });
    const rendered = await svc.render(invoiceSpec());
    expect(stored).toEqual({ key, sha256: rendered.sha256, byteSize: rendered.byteSize, pageCount: 1, fontFamily: 'Helvetica' });
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ key, contentType: 'application/pdf', metadata: { invoiceNumber: 'INV-881', sha256: rendered.sha256, renderer: PDF_RENDERER_VERSION } });
    await expect(svc.renderToStorage(invoiceSpec(), `companies/${OTHER}/x.pdf`, { companyId: COMPANY })).rejects.toMatchObject({ code: 'TENANT_KEY_MISMATCH' });
    expect(puts).toHaveLength(1);
  });

  const uiFonts = resolve(__dirname, '../../../../packages/ui/src/fonts');
  (existsSync(uiFonts) ? it : it.skip)('uses Inter when both faces are bundled, still deterministically', async () => {
    const fonts = resolvePdfFonts([uiFonts]);
    expect(fonts.family).toBe('Inter');
    const { svc } = service();
    svc.useFonts(fonts);
    const spec = invoiceSpec({ blocks: [...invoiceSpec().blocks, { type: 'paragraph', text: 'Unicode stays: ≥ 30 kWh → 219 STCs ✓' }] });
    const a = await svc.render(spec);
    const b = await svc.render(spec);
    expect(a.fontFamily).toBe('Inter');
    expect(a.sha256).toBe(b.sha256);
    expect(a.buffer.toString('latin1')).toContain('/FontFile2');
  });
});

describe('PDF helpers', () => {
  it('falls back to Helvetica when Inter is not bundled', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-fonts-'));
    try {
      expect(resolvePdfFonts([dir])).toEqual({ family: 'Helvetica', regular: 'Helvetica', bold: 'Helvetica-Bold' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maps text to what Helvetica can encode', () => {
    expect(toWinAnsi('SL-1048 • 65 × A$0.40 – A$26.00 — 40¢')).toBe('SL-1048 • 65 × A$0.40 – A$26.00 — 40¢');
    expect(toWinAnsi('≥ 30 kWh → ok ✓')).toBe('>= 30 kWh -> ok v');
    expect(toWinAnsi('Café Ōtautahi 日本')).toBe('Café ?tautahi ??');
  });

  it('detects JPEG and PNG by magic bytes', () => {
    expect(isEmbeddableImage(PNG)).toBe(true);
    expect(isEmbeddableImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(true);
    expect(isEmbeddableImage(Buffer.from('GIF89a'))).toBe(false);
  });

  it('hashes manifests independently of key order', () => {
    const a = { job: { number: 'SL-1048', version: 2 }, sections: ['01', '02'], at: new Date('2026-12-17T03:13:00Z'), skip: undefined };
    const b = { sections: ['01', '02'], at: '2026-12-17T03:13:00.000Z', job: { version: 2, number: 'SL-1048' } };
    expect(canonicalJson(a)).toBe('{"at":"2026-12-17T03:13:00.000Z","job":{"number":"SL-1048","version":2},"sections":["01","02"]}');
    expect(manifestSha256(a)).toBe(manifestSha256(b));
    expect(manifestSha256({ ...b, sections: ['02', '01'] })).not.toBe(manifestSha256(b));
  });
});
