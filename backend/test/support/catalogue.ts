import { productDataLicences } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { API, type TestApp } from './test-app';

/** Equipment_template.csv header (S10). */
export const TEMPLATE_HEADER =
  'category,manufacturer,brand,series,model,variant,listing_id,panel_w,nominal_ac_kw,mppt_count,nominal_kwh,usable_kwh,serial_unit,approved_on,expires_on,source,verified_on,status,version';

let unique = 0;
/** A short unique suffix so suites can create distinct models. */
export function uniq(prefix = 'T'): string {
  unique += 1;
  return `${prefix}${Date.now().toString(36).slice(-4)}${unique}`;
}

export function csvFile(rows: string[], header = TEMPLATE_HEADER): Buffer {
  return Buffer.from([header, ...rows].join('\r\n') + '\r\n', 'utf8');
}

/** S09 form body for a product (override any field). */
export function productBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category: 'panel',
    manufacturer: 'Test Works',
    brand: 'Test Works',
    series: 'TW',
    model: uniq('TW-'),
    variant: '',
    panelW: 440,
    serialPattern: '^TW[0-9]{6}$',
    source: 'demo_only',
    publication: 'draft',
    ...overrides,
  };
}

export function uploadCsv(t: TestApp, session: SignedIn, file: Buffer, fileName = 'equipment.csv', supersedesImportId?: string) {
  const req = t.http.post(`${API}/platform/catalogue/imports`).set(authHeader(session)).attach('file', file, { filename: fileName, contentType: 'text/csv' });
  if (supersedesImportId) req.field('supersedesImportId', supersedesImportId);
  return req;
}

/** Records an active product data licence (BRD-p17-12) directly, as the platform-settings module would. */
export async function insertActiveLicence(t: TestApp, recordedBy: string, rights: { usage?: boolean; update?: boolean }, startsOn = '2026-01-01'): Promise<string> {
  return t.db.systemTx(async (tx) => {
    const [row] = await tx
      .insert(productDataLicences)
      .values({
        sourceName: 'Test product register',
        licensor: 'Test Licensor Pty Ltd',
        holder: 'Solara Platform Pty Ltd',
        licenceReference: uniq('LIC-'),
        scope: 'Australian solar product listings',
        usageRights: rights.usage ?? false,
        updateRights: rights.update ?? false,
        startsOn,
        expiresOn: null,
        evidenceReference: 'Signed agreement on file',
        status: 'active',
        recordedBy,
        activatedBy: recordedBy,
        activatedAt: new Date(),
      })
      .returning({ id: productDataLicences.id });
    return row.id;
  });
}
