import {
  canonicalJson,
  coveredSystems,
  decodePng,
  defaultCustomerChannel,
  displayMobile,
  displayStatusOf,
  documentHashOf,
  humaniseCode,
  joinLabels,
  maskEmail,
  maskMobile,
  meetsMinimumInk,
  renderPlaceholders,
  shortAddress,
} from './signature-rules';
import { installationRows } from './declaration-pdf';
import { normaliseStrokes } from './signature-capture.service';
import type { JobDeclarationSnapshot } from '../../database/schema';

const INK = { minStrokes: 2, minPathPx: 150, minBoxWidthPx: 40, minBoxHeightPx: 20 };

describe('signature rules', () => {
  it('maps request statuses to C16 card states, expiring sent links by time', () => {
    const now = new Date('2026-12-17T03:00:00Z');
    expect(displayStatusOf('pending', null, now)).toBe('not_requested');
    expect(displayStatusOf('requested', null, now)).toBe('awaiting');
    expect(displayStatusOf('sent', new Date('2026-12-18T00:00:00Z'), now)).toBe('awaiting');
    expect(displayStatusOf('viewed', new Date('2026-12-17T02:59:59Z'), now)).toBe('expired');
    expect(displayStatusOf('declined', null, now)).toBe('declined');
    expect(displayStatusOf('invalidated', null, now)).toBe('invalidated');
    expect(displayStatusOf('signed', null, now)).toBe('signed');
  });

  it('hashes the declaration snapshot independently of key order', () => {
    const a = { b: 1, a: [{ y: 2, x: 1 }], c: null };
    const b = { c: null, a: [{ x: 1, y: 2 }], b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    const snap = {
      jobNumber: 'SL-1048',
      jobName: 'Linden Road solar',
      jobType: 'PVB',
      installationDate: '2026-12-17',
      customerName: 'Amelia Park',
      addressShort: '18 Linden Rd, Brighton',
      solarKwDc: '11',
      storageUsableKwh: '30',
      equipment: [],
      wordingCode: 'DEC-CUS',
      wordingVersion: 1,
      declarationText: 'text',
      consentText: 'consent',
      consentVersion: 1,
    } as JobDeclarationSnapshot;
    expect(documentHashOf(snap)).toMatch(/^[0-9a-f]{64}$/);
    expect(documentHashOf({ ...snap, solarKwDc: '10' })).not.toBe(documentHashOf(snap));
  });

  it('says a declared capacity is not entered instead of leaving the system out', () => {
    const snap = {
      jobNumber: 'SL-1048', jobName: 'Linden Road solar', jobType: 'PVB', installationDate: '2026-12-17', customerName: 'Amelia Park', addressShort: '',
      solarKwDc: null, storageUsableKwh: '30', equipment: [{ category: 'panel', label: 'Aurora AX-440', quantity: 25 }],
    } as unknown as JobDeclarationSnapshot;
    expect(coveredSystems(snap)).toEqual({ hasSolar: true, hasStorage: true });
    expect(installationRows(snap)).toEqual(expect.arrayContaining([['Solar', 'capacity not entered'], ['Storage', '30 kWh']]));
    const none = { ...snap, storageUsableKwh: null, equipment: [] };
    expect(coveredSystems(none)).toEqual({ hasSolar: false, hasStorage: false });
    expect(installationRows(none).map(([label]) => label)).toEqual(['Job', 'Customer', 'Installed']);
  });

  it('formats the short address and masks contacts', () => {
    expect(shortAddress({ streetNumber: '18', streetName: 'Linden', streetType: 'Road', suburb: 'Brighton' })).toBe('18 Linden Rd, Brighton');
    expect(shortAddress({ unitNumber: '2', streetNumber: '5', streetName: 'High', streetType: 'Street', suburb: 'Kew' })).toBe('2/5 High St, Kew');
    expect(shortAddress(null)).toBe('');
    expect(maskEmail('amelia@example.test')).toBe('a•••@example.test');
    expect(maskEmail(null)).toBeNull();
    expect(maskMobile('+61491570006')).toBe('0491 ••• 006');
    expect(displayMobile('+61491570006')).toBe('0491 570 006');
  });

  it('applies the minimum-ink rule from settings', () => {
    const line = (x0: number, y0: number, x1: number, y1: number) => [
      { x: x0, y: y0, t: 0 },
      { x: x1, y: y1, t: 10 },
    ];
    expect(meetsMinimumInk([line(0, 0, 100, 0), line(0, 0, 0, 40)], INK)).toBe(true);
    expect(meetsMinimumInk([line(0, 0, 10, 5)], INK)).toBe(false);
    expect(meetsMinimumInk([line(0, 0, 200, 30)], INK)).toBe(true);
    expect(meetsMinimumInk([line(0, 0, 200, 5)], INK)).toBe(false);
    expect(meetsMinimumInk([], INK)).toBe(false);
  });

  it('accepts PNG data only', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
    expect(decodePng(png.toString('base64'))?.length).toBe(png.length);
    expect(decodePng(`data:image/png;base64,${png.toString('base64')}`)).not.toBeNull();
    expect(decodePng(Buffer.from('GIF89a-not-a-png-at-all').toString('base64'))).toBeNull();
    expect(decodePng('not base64 !!')).toBeNull();
  });

  it('validates stroke shapes and caps points', () => {
    expect(normaliseStrokes([[{ x: 1, y: 2, t: 0, pressure: 0.5 }]])).toEqual([[{ x: 1, y: 2, t: 0, pressure: 0.5 }]]);
    expect(normaliseStrokes([[{ x: 1, y: 'a', t: 0 }]])).toBeNull();
    expect(normaliseStrokes([[]])).toBeNull();
    expect(normaliseStrokes([Array.from({ length: 3001 }, (_, i) => ({ x: i % 100, y: 1, t: i }))])).toBeNull();
  });

  it('labels, channels and placeholders', () => {
    expect(humaniseCode('remote_customer')).toBe('Remote customer');
    expect(joinLabels(['Designer'])).toBe('Designer');
    expect(joinLabels(['Installer', 'Designer', 'Electrician'])).toBe('Installer, Designer and Electrician');
    expect(defaultCustomerChannel('a@b.test', '+61491570006')).toBe('email_and_sms');
    expect(defaultCustomerChannel(null, '+61491570006')).toBe('sms');
    expect(defaultCustomerChannel(null, null)).toBeNull();
    expect(renderPlaceholders('Hi {{customer.first_name}} {{ unknown }}', { 'customer.first_name': 'Amelia' })).toBe('Hi Amelia ');
  });
});
