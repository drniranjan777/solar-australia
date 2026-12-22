/**
 * PDF rendering service end to end (src/core/pdf): resolved from the core module, rendered into private
 * storage with the local driver, read back byte-for-byte, and reproducible (BRD p10 versioned pack with a
 * stable content hash; C35 invoice PDFs). Another tenant's storage keys are refused.
 */
import { createHash } from 'node:crypto';
import { PdfService } from '../src/core/pdf/pdf.service';
import { StorageService } from '../src/core/storage/storage.service';
import { createTestApp, type TestApp } from './support/test-app';

const COMPANY = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const OTHER = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('core PDF service', () => {
  let t: TestApp;
  let pdf: PdfService;
  let storage: StorageService;

  beforeAll(async () => {
    t = await createTestApp({ modules: [] });
    pdf = t.app.get(PdfService);
    storage = t.app.get(StorageService);
  });

  afterAll(async () => {
    await t.close();
  });

  const spec = (coverKey: string) => ({
    title: 'Evidence pack SL-1048 v2',
    author: 'Bayline Solar',
    createdAt: new Date('2026-12-17T03:13:00Z'),
    header: { title: 'Installation report', right: 'SL-1048 • Pack v2' },
    footer: { left: 'Bayline Solar • Exported 17 Dec 2026 14:13 AEDT' },
    blocks: [
      { type: 'eyebrow' as const, text: 'Installation report / SL-1048' },
      { type: 'heading' as const, text: 'Linden Road solar', level: 1 as const },
      { type: 'image' as const, source: { storageKey: coverKey }, caption: 'Site overview' },
      { type: 'keyValue' as const, rows: [{ label: 'Serials', value: '29 of 29' }, { label: 'Indicative STCs', value: '219' }] },
    ],
  });

  it('renders into private storage with a reproducible content hash', async () => {
    const cover = StorageService.companyKey(COMPANY, 'jobs', 'sl-1048', 'cover.png');
    await storage.put(cover, PNG, { contentType: 'image/png' });
    const key = StorageService.companyKey(COMPANY, 'reports', 'sl-1048', 'pack-v2.pdf');

    const stored = await pdf.renderToStorage(spec(cover), key, { companyId: COMPANY });
    const bytes = await storage.getBuffer(key);
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(stored).toMatchObject({ key, byteSize: bytes.length, pageCount: 1 });
    expect(stored.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(['Inter', 'Helvetica']).toContain(stored.fontFamily);

    // A retry from the same frozen inputs reproduces the same bytes.
    const again = await pdf.renderToStorage(spec(cover), StorageService.companyKey(COMPANY, 'reports', 'sl-1048', 'pack-v2-retry.pdf'), { companyId: COMPANY });
    expect(again.sha256).toBe(stored.sha256);

    const link = await storage.signedDownloadUrl(key, { expiresInSeconds: 300, filename: 'SL-1048-pack-v2.pdf', contentType: 'application/pdf' });
    expect(link.url).toBeTruthy();
  });

  it("refuses another tenant's keys for the document and for its images", async () => {
    const foreign = StorageService.companyKey(OTHER, 'jobs', 'x', 'cover.png');
    await storage.put(foreign, PNG, { contentType: 'image/png' });
    await expect(pdf.renderToStorage(spec(foreign), StorageService.companyKey(COMPANY, 'reports', 'x.pdf'), { companyId: COMPANY })).rejects.toMatchObject({
      code: 'TENANT_KEY_MISMATCH',
    });
    await expect(
      pdf.renderToStorage(spec(StorageService.companyKey(COMPANY, 'jobs', 'sl-1048', 'cover.png')), StorageService.companyKey(OTHER, 'reports', 'x.pdf'), { companyId: COMPANY }),
    ).rejects.toMatchObject({ code: 'TENANT_KEY_MISMATCH' });
    expect(await storage.head(StorageService.companyKey(OTHER, 'reports', 'x.pdf'))).toBeNull();
  });
});
