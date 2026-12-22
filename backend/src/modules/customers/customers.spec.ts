import { maskEmail, maskMobile, normaliseCustomer, phoneSearchDigits } from './customer-fields';
import { DatasetGeocoder, NominatimGeocoder, GeocoderUnavailable, splitStreet, toAuState } from './geo/geocoding.provider';
import { externalStatusOptionsOf } from './settings';

describe('customer fields', () => {
  it('normalises contact values and keeps only the selected type’s fields', () => {
    const { values, fieldErrors } = normaliseCustomer(
      { type: 'individual', firstName: '  Amelia ', lastName: 'Park', organisationName: 'Ignored', abn: '123', email: ' Amelia@Example.TEST ', mobile: '0491 570 006', phone: '(03) 5550 0110' },
      null,
    );
    expect(fieldErrors).toEqual({});
    expect(values).toMatchObject({ firstName: 'Amelia', organisationName: null, abn: null, email: 'amelia@example.test', mobile: '+61491570006', phone: '+61355500110' });
  });

  it('reports format errors with the field prefix', () => {
    const { fieldErrors } = normaliseCustomer({ type: 'organisation', organisationName: 'Harbour', abn: '12 345 678 901', mobile: '1234', email: 'x' }, null, 'customer.');
    expect(Object.keys(fieldErrors).sort()).toEqual(['customer.abn', 'customer.email', 'customer.mobile']);
  });

  it('treats undefined keys as unchanged and validates missing-channel reasons', () => {
    const existing = { type: 'individual', firstName: 'Amelia', lastName: 'Park', mobile: '+61491570006', email: null, phone: null, missingChannelReasons: {} } as never;
    const { values } = normaliseCustomer({ firstName: undefined, phone: undefined }, existing);
    expect(values).toMatchObject({ firstName: 'Amelia', mobile: '+61491570006' });
    const bad = normaliseCustomer({ missingChannelReasons: { email: { code: 'other' }, mobile: { code: 'no_landline' } } }, { ...(existing as object), mobile: null } as never);
    expect(Object.keys(bad.fieldErrors).sort()).toEqual(['missingChannelReasons.email', 'missingChannelReasons.mobile']);
    const ok = normaliseCustomer({ missingChannelReasons: { email: { code: 'declined' }, mobile: { code: 'declined' } } }, existing);
    // A channel with a value carries no reason.
    expect(ok.values.missingChannelReasons).toEqual({ email: { code: 'declined' } });
  });

  it('masks values and builds phone search digits', () => {
    expect(maskMobile('+61491570006')).toBe('0491 ••• 006');
    expect(maskEmail('amelia@example.test')).toBe('a•••@example.test');
    expect(phoneSearchDigits('0491 570')).toBe('61491570');
    expect(phoneSearchDigits('ab')).toBeNull();
  });
});

describe('geocoding providers', () => {
  it('splits street types and maps state names', () => {
    expect(splitStreet('Linden Road')).toEqual({ streetName: 'Linden', streetType: 'Road' });
    expect(splitStreet('The Esplanade')).toEqual({ streetName: 'The Esplanade', streetType: null });
    expect(toAuState('Victoria')).toBe('VIC');
    expect(toAuState('nsw')).toBe('NSW');
    expect(toAuState('Ontario')).toBeNull();
  });

  it('dataset provider says "not configured" instead of inventing results', async () => {
    const g = new DatasetGeocoder(undefined);
    expect(await g.suggest('anything')).toMatchObject({ available: false, reason: 'not_configured' });
    expect(await g.details('ds:x')).toBe('not_configured');
  });

  it('maps Nominatim results and reports outages', async () => {
    const fetchOk = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { osm_type: 'node', osm_id: 42, lat: '-37.9091', lon: '144.9924', address: { house_number: '18', road: 'Linden Road', suburb: 'Brighton', state: 'Victoria', postcode: '3186' } },
      ],
    });
    const g = new NominatimGeocoder('https://geo.example.test', fetchOk as unknown as typeof fetch);
    const res = await g.suggest('18 linden');
    expect(res).toEqual({ available: true, suggestions: [{ placeId: 'N42', label: '18 Linden Road, Brighton VIC 3186' }] });
    const url = fetchOk.mock.calls[0][0] as URL;
    expect(url.searchParams.get('countrycodes')).toBe('au');
    expect(await g.details('N42')).toMatchObject({ streetNumber: '18', streetName: 'Linden', streetType: 'Road', state: 'VIC', latitude: -37.9091 });
    expect(await g.details('not-an-id')).toBeNull();
    const down = new NominatimGeocoder('https://geo.example.test', jest.fn().mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch);
    await expect(down.suggest('x')).rejects.toBeInstanceOf(GeocoderUnavailable);
  });
});

describe('job settings', () => {
  it('reads external status options as codes or code/label pairs', () => {
    expect(externalStatusOptionsOf(['not_submitted', { code: 'accepted', label: 'Accepted by registry' }, 'Bad Code', 7])).toEqual([
      { code: 'not_submitted', label: 'Not submitted' },
      { code: 'accepted', label: 'Accepted by registry' },
    ]);
  });
});
