import { parseAbrBody } from './abn-lookup.service';
import { parseBusinessAddress } from './business-address';

describe('parseBusinessAddress', () => {
  it.each([
    ['12 Smith St, Richmond VIC 3121', { addressLine: '12 Smith St', suburb: 'Richmond', state: 'VIC', postcode: '3121' }],
    ['Unit 4, 8 Port Road, Port Adelaide, sa 5015', { addressLine: 'Unit 4, 8 Port Road', suburb: 'Port Adelaide', state: 'SA', postcode: '5015' }],
    ['1 The Mall,  Darwin City  NT 0800', { addressLine: '1 The Mall', suburb: 'Darwin City', state: 'NT', postcode: '0800' }],
  ])('reads %s', (input, expected) => expect(parseBusinessAddress(input)).toEqual(expected));

  it.each(['12 Smith St', '12 Smith St, Richmond', '12 Smith St, Richmond 3121', '12 Smith St Richmond VIC 3121', ''])('refuses %p', (input) =>
    expect(parseBusinessAddress(input)).toBeNull(),
  );
});

describe('parseAbrBody', () => {
  it('unwraps the JSONP callback', () => expect(parseAbrBody('callback({"Abn":"1","EntityName":"A (B) PTY"})')).toEqual({ Abn: '1', EntityName: 'A (B) PTY' }));
  it('returns null for anything else', () => {
    expect(parseAbrBody('<html>')).toBeNull();
    expect(parseAbrBody('callback([1])')).toBeNull();
  });
});
