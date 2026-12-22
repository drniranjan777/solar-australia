import { formatAbn, formatAuMobile, isValidAbn, isValidAuPostcode, normaliseAuMobile, normaliseAuPhone } from './au';

describe('Australian validators', () => {
  it('validates ABN checksums', () => {
    expect(isValidAbn('51 824 753 556')).toBe(true); // ATO example ABN
    expect(isValidAbn('51824753557')).toBe(false);
    expect(isValidAbn('1234')).toBe(false);
    expect(formatAbn('51824753556')).toBe('51 824 753 556');
  });

  it('validates postcodes', () => {
    expect(isValidAuPostcode('3000')).toBe(true);
    expect(isValidAuPostcode('0800')).toBe(true);
    expect(isValidAuPostcode('300')).toBe(false);
    expect(isValidAuPostcode('0100')).toBe(false);
  });

  it('normalises mobiles to E.164 and back', () => {
    expect(normaliseAuMobile('0412 345 678')).toBe('+61412345678');
    expect(normaliseAuMobile('+61 412 345 678')).toBe('+61412345678');
    expect(normaliseAuMobile('02 9876 5432')).toBeNull();
    expect(formatAuMobile('+61412345678')).toBe('0412 345 678');
    expect(normaliseAuPhone('(03) 9123 4567')).toBe('+61391234567');
  });
});
