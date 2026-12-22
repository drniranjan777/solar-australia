import { sha256Hex } from '../../common/utils/crypto';
import { manifestSha256, PdfService, resolvePdfFonts } from '../../core/pdf';
import type { StorageService } from '../../core/storage/storage.service';
import type { PackData } from './pack-data';
import { buildContents, buildCover, buildSections, countWords, packManifest, packSpec, signaturesDocsStatus, systemLabel } from './pack-document';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const COMPANY = '11111111-1111-4111-8111-111111111111';
const THUMB = `companies/${COMPANY}/evidence/thumb-1.png`;
const CREATED = new Date('2026-12-17T03:13:00Z');

function data(overrides: Partial<PackData> = {}): PackData {
  return {
    job: {
      id: 'job-1',
      companyId: COMPANY,
      jobNumber: 'SL-1048',
      name: 'Linden Road solar',
      jobType: 'PVB',
      status: 'approved',
      materialVersion: 2,
      approvedMaterialVersion: 2,
      approvedAt: '2026-12-17T03:00:00.000Z',
      approvedBy: 'user-1',
      approvedByName: 'Nina Park',
      installationDate: '2026-12-17',
      gridConnection: 'grid_with_storage',
      dcKw: '11',
      acKw: '10',
      batteryNominalKwh: '32',
      batteryUsableKwh: '30',
      panelCount: 22,
      inverterCount: 1,
      batteryModuleCount: 6,
      currentEstimateId: 'est-1',
      exportedAt: null,
    },
    company: { tradingName: 'Bayline Solar', timezone: 'Australia/Melbourne' },
    customer: { displayName: 'Ava Thompson', type: 'individual', abn: null },
    site: { address: '18 Linden Road, Brighton VIC 3186', suburb: 'Brighton', state: 'VIC', postcode: '3186', latitude: -37.9, longitude: 145.0, pinVersion: 1, pinStatus: 'confirmed' },
    team: [
      { name: 'Leo Chen', role: 'installer', isPrimary: true, credentialStatus: 'verified', credentialLabel: 'CEC installer', credentialNumber: 'A1234567', credentialExpiresOn: '2027-06-30' },
      { name: 'Zoe Lin', role: 'designer', isPrimary: false, credentialStatus: 'verified', credentialLabel: 'CEC designer', credentialNumber: 'D7654321', credentialExpiresOn: '2027-06-30' },
    ],
    equipment: [{ lineNo: 1, category: 'panel', brand: 'Brand', model: 'Model 440', quantity: 22, listingId: 'L-1', listingState: 'listed' }],
    serials: [{ lineNo: 1, category: 'panel', serial: 'PNL0001', captureMethod: 'barcode', capturedAt: '2026-12-17T01:00:00.000Z' }],
    estimate: {
      id: 'est-1',
      basis: 'verified_rule',
      pvStcs: 65,
      batteryStcs: 154,
      totalStcs: 219,
      pvRuleLabel: 'PV • v3',
      batteryRuleLabel: 'Battery • v1',
      ruleVersionIds: ['r1', 'r2'],
      calculatedAt: '2026-12-16T03:00:00.000Z',
      components: [{ component: 'pv', status: 'calculated', quantity: 65, ruleLabel: 'PV • v3', ruleVersionId: 'r1', illustrative: false }],
    },
    evidence: [
      {
        id: 'asset-1',
        reference: 'EV-1',
        taskLabel: 'Site overview',
        stage: 'arrival',
        slotNo: 1,
        kind: 'photo',
        caption: null,
        sha256: 'a'.repeat(64),
        capturedAt: '2026-12-17T00:30:00.000Z',
        deviceLocalTime: '11:30',
        serverReceivedAt: '2026-12-17T00:31:00.000Z',
        latitude: -37.9001,
        longitude: 145.0001,
        accuracyM: 6,
        distanceM: 12,
        radiusPolicyM: 150,
        locationStatus: 'ok',
        locationExceptionAccepted: false,
        qualityFlags: [],
        imageKey: THUMB,
      },
    ],
    signatures: [
      { id: 's1', signerRole: 'installer', signerName: 'Leo Chen', signedAt: '2026-12-17T02:00:00.000Z', channel: 'field_app', documentHash: 'b'.repeat(64), imageSha256: null, signedRecordSha256: null },
    ],
    documents: [
      { id: 'd1', docType: 'coes', title: 'COES', fileName: 'coes.pdf', versionNo: 1, sha256: 'c'.repeat(64), reviewStatus: 'accepted', reviewedAt: null, uploadedAt: '2026-12-17T02:10:00.000Z' },
    ],
    decisions: [{ decision: 'approve_job', count: 1 }],
    history: [{ fromStatus: 'in_review', toStatus: 'approved', revision: 2, reason: 'Approved version v2', actorName: 'Nina Park', at: '2026-12-17T03:00:00.000Z' }],
    readiness: {
      serialCounts: { pv: { accepted: 22, received: 22, required: 22 }, inverter: { accepted: 1, received: 1, required: 1 }, battery: { accepted: 6, received: 6, required: 6 } },
      signatures: { signed: 4, required: 4 },
      certificates: 'reviewed',
      installerName: 'Leo Chen',
      pendingEvidenceTasks: 0,
      estimateStatus: 'current',
      estimateExampleOnly: false,
    },
    ...overrides,
  };
}

function pdfService() {
  const storage = {
    put: jest.fn(async (_key: string, body: Buffer) => ({ sha256: sha256Hex(body), size: body.length })),
    getBuffer: jest.fn(async (key: string) => {
      if (key === THUMB) return PNG;
      throw new Error(`NoSuchKey ${key}`);
    }),
  };
  const svc = new PdfService(storage as unknown as StorageService);
  svc.useFonts(resolvePdfFonts([]));
  return svc;
}

describe('evidence pack content', () => {
  it('builds the C19/C48 cover from the frozen data', () => {
    expect(buildCover(data())).toEqual({
      jobNumber: 'SL-1048',
      jobName: 'Linden Road solar',
      siteAddress: '18 Linden Road, Brighton VIC 3186',
      leadInstallerName: 'Leo Chen',
      systemLabel: '11 kW PV + 30 kWh storage',
      dcKw: '11',
      usableKwh: '30',
      serialsAccepted: 29,
      serialsRequired: 29,
      signaturesDocsStatus: 'reviewed',
      indicativeStcs: 219,
      coverAssetId: 'asset-1',
    });
  });

  it('never shows an example-rule estimate as indicative STCs (BRD p11)', () => {
    const d = data();
    expect(buildCover({ ...d, estimate: { ...d.estimate!, basis: 'example_only' } }).indicativeStcs).toBeNull();
    expect(buildCover({ ...d, estimate: null }).indicativeStcs).toBeNull();
  });

  it('names equipment whose capacity is not entered instead of leaving it out', () => {
    expect(systemLabel({ ...data().job, batteryUsableKwh: null })).toBe('11 kW PV + storage capacity not entered');
    expect(systemLabel({ ...data().job, dcKw: null })).toBe('PV capacity not entered + 30 kWh storage');
  });

  it('labels PV-only systems and signature/COES states', () => {
    expect(systemLabel({ ...data().job, jobType: 'PV', batteryUsableKwh: null, batteryModuleCount: 0, dcKw: '6.6' })).toBe('6.6 kW PV');
    const r = data().readiness;
    expect(signaturesDocsStatus({ ...r, signatures: { signed: 3, required: 4 } })).toBe('pending');
    expect(signaturesDocsStatus({ ...r, certificates: 'missing' })).toBe('missing');
    expect(signaturesDocsStatus({ ...r, signatures: { signed: 0, required: 0 }, certificates: 'not_required' })).toBe('not_required');
    expect(countWords(4)).toBe('Four');
  });

  it('lists pack contents with their state and the six index sections', () => {
    const contents = buildContents(data());
    expect(contents.map((c) => [c.key, c.state])).toEqual([
      ['customer_site_team', 'ready'],
      ['evidence_serials', 'ready'],
      ['declarations', 'ready'],
      ['documents', 'ready'],
      ['estimate', 'ready'],
    ]);
    expect(contents[2]!.subtitle).toBe('Four signers');
    const pending = buildContents(data({ readiness: { ...data().readiness, pendingEvidenceTasks: 2, certificates: 'missing', estimateStatus: 'unavailable' } }));
    expect(pending.find((c) => c.key === 'evidence_serials')!.state).toBe('pending');
    expect(pending.find((c) => c.key === 'documents')!.state).toBe('missing');
    expect(pending.find((c) => c.key === 'estimate')!.state).toBe('missing');
    expect(buildSections().map((s) => s.target)).toEqual(['overview', 'team', 'equipment', 'photos', 'documents', 'estimate']);
  });

  it('hashes the frozen inputs only: status, export time and storage keys do not change the manifest', () => {
    const base = manifestSha256(packManifest(data(), { kind: 'evidence_pack', versionNo: 2, revision: 2 }));
    const exported = data();
    exported.job = { ...exported.job, status: 'exported', exportedAt: '2026-12-17T04:00:00.000Z' };
    exported.evidence = [{ ...exported.evidence[0]!, imageKey: 'companies/x/other.png' }];
    expect(manifestSha256(packManifest(exported, { kind: 'evidence_pack', versionNo: 2, revision: 2 }))).toBe(base);
    const changed = data({ serials: [] });
    expect(manifestSha256(packManifest(changed, { kind: 'evidence_pack', versionNo: 2, revision: 2 }))).not.toBe(base);
    expect(manifestSha256(packManifest(data(), { kind: 'evidence_pack', versionNo: 3, revision: 3 }))).not.toBe(base);
  });

  it('watermarks draft previews only', () => {
    const draft = packSpec(data(), { kind: 'draft_preview', versionNo: 1, revision: 2, createdAt: CREATED });
    const final = packSpec(data(), { kind: 'evidence_pack', versionNo: 2, revision: 2, createdAt: CREATED });
    expect(draft.watermark).toBe('DRAFT');
    expect(final.watermark).toBeUndefined();
    expect(final.header?.right).toBe('SL-1048 • Pack v2');
    expect(JSON.stringify(final.blocks)).toContain('Approved');
    expect(JSON.stringify(draft.blocks)).toContain('Draft preview');
  });

  it('renders a reproducible multi-page pack with the evidence thumbnail, coordinates and hashes', async () => {
    const svc = pdfService();
    const spec = packSpec(data(), { kind: 'evidence_pack', versionNo: 2, revision: 2, createdAt: CREATED });
    const first = await svc.render(spec, { companyId: COMPANY });
    const second = await svc.render(spec, { companyId: COMPANY });
    expect(first.sha256).toBe(second.sha256);
    expect(first.pageCount).toBeGreaterThanOrEqual(3);
    expect(first.buffer.subarray(0, 5).toString()).toBe('%PDF-');
    const text = JSON.stringify(spec.blocks);
    expect(text).toContain('-37.900100, 145.000100');
    expect(text).toContain('12 m (radius 150 m)');
    expect(text).toContain('PNL0001');
  });

  it('fails a final pack when an evidence image is missing, so the worker retries', async () => {
    const svc = pdfService();
    const d = data();
    d.evidence = [{ ...d.evidence[0]!, imageKey: `companies/${COMPANY}/evidence/missing.png` }];
    await expect(svc.render(packSpec(d, { kind: 'evidence_pack', versionNo: 2, revision: 2, createdAt: CREATED }), { companyId: COMPANY, onImageError: 'error' })).rejects.toThrow();
  });
});
