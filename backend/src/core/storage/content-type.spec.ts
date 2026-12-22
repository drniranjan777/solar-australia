import { contentTypeMatches, normaliseContentType, sniffContentType } from './content-type';

const ftyp = (major: string, ...compatible: string[]): Buffer => {
  const brands = Buffer.from([major, '\0\0\0\0', ...compatible].join(''), 'latin1');
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + brands.length);
  return Buffer.concat([size, Buffer.from('ftyp', 'latin1'), brands, Buffer.alloc(8)]);
};

describe('content type sniffing', () => {
  it.each([
    ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])],
    ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])],
    ['image/webp', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])],
    ['application/pdf', Buffer.from('%PDF-1.7\n')],
    ['image/heic', ftyp('heic', 'mif1', 'heic')],
    ['image/heic', ftyp('mif1', 'mif1', 'heic')],
    ['image/heif', ftyp('mif1', 'mif1')],
  ])('detects %s', (type, bytes) => {
    expect(sniffContentType(bytes)).toBe(type);
  });

  it('returns null for unsupported or truncated content', () => {
    expect(sniffContentType(Buffer.from('<html><script>'))).toBeNull();
    expect(sniffContentType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(sniffContentType(ftyp('isom', 'mp41'))).toBeNull();
  });

  it('compares declared and detected types', () => {
    expect(normaliseContentType('IMAGE/JPG; charset=binary')).toBe('image/jpeg');
    expect(contentTypeMatches('image/jpeg', 'image/jpeg')).toBe(true);
    expect(contentTypeMatches('image/heif', 'image/heic')).toBe(true);
    expect(contentTypeMatches('image/png', 'image/jpeg')).toBe(false);
    expect(contentTypeMatches('image/png', null)).toBe(false);
  });
});
