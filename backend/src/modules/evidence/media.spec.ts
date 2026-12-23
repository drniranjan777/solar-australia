import { inflateRawSync } from 'node:zlib';
import sharp from 'sharp';
import { buildZip, compressedCopies, extensionFor, isJpeg, jpegDeliveryCopy } from './media';

/** A minimal JPEG: SOI, APP0 (JFIF), APP1 (Exif with a fake GPS tag), COM, SOF0 (640x480), SOS + data, EOI. */
function sampleJpeg(): Buffer {
  const seg = (marker: number, payload: Buffer) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(payload.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, payload]);
  };
  const sof = Buffer.alloc(15);
  sof[0] = 8;
  sof.writeUInt16BE(480, 1);
  sof.writeUInt16BE(640, 3);
  sof[5] = 3;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.from('Exif\0\0GPS-37.9091,144.9924', 'latin1')),
    seg(0xfe, Buffer.from('camera comment', 'latin1')),
    seg(0xc0, sof),
    seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
    Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

describe('jpegDeliveryCopy', () => {
  it('removes EXIF, IPTC and comments and reads the pixel size', () => {
    const original = sampleJpeg();
    const copy = jpegDeliveryCopy(original)!;
    expect(copy.stripped).toBe(true);
    expect(copy.widthPx).toBe(640);
    expect(copy.heightPx).toBe(480);
    expect(copy.bytes.includes(Buffer.from('Exif'))).toBe(false);
    expect(copy.bytes.includes(Buffer.from('GPS'))).toBe(false);
    expect(copy.bytes.includes(Buffer.from('camera comment'))).toBe(false);
    expect(copy.bytes.includes(Buffer.from('JFIF'))).toBe(true);
    expect(isJpeg(copy.bytes)).toBe(true);
    // Scan data is copied unchanged.
    expect(copy.bytes.subarray(-7)).toEqual(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]));
    // The original buffer is never modified.
    expect(original.includes(Buffer.from('Exif'))).toBe(true);
  });

  it('returns null for anything that is not a JPEG or is truncated', () => {
    expect(jpegDeliveryCopy(Buffer.from('not an image'))).toBeNull();
    expect(jpegDeliveryCopy(sampleJpeg().subarray(0, 12))).toBeNull();
  });
});

describe('compressedCopies', () => {
  it('makes a small upright preview and thumbnail without metadata', async () => {
    const original = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 20 } } })
      .jpeg({ quality: 95 })
      .withExif({ IFD0: { Make: 'Test camera' } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const before = Buffer.from(original);
    const copies = (await compressedCopies(original))!;
    expect(copies).toMatchObject({ widthPx: 3000, heightPx: 4000 });
    const preview = await sharp(copies.preview).metadata();
    const thumbnail = await sharp(copies.thumbnail).metadata();
    expect([preview.width, preview.height]).toEqual([1536, 2048]);
    expect([thumbnail.width, thumbnail.height]).toEqual([750, 1000]);
    expect(preview.exif).toBeUndefined();
    expect(copies.preview.length).toBeLessThan(original.length / 3);
    expect(copies.thumbnail.length).toBeLessThan(copies.preview.length);
    expect(original.equals(before)).toBe(true);
  });

  it('returns null for an image it cannot decode', async () => {
    expect(await compressedCopies(sampleJpeg())).toBeNull();
    expect(await compressedCopies(Buffer.from('not an image'))).toBeNull();
  });
});

describe('buildZip', () => {
  it('writes stored and deflated entries a reader can parse', () => {
    const image = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    const csv = Buffer.from('reference,sha256\nIMG-1048-01,abc\n');
    const zip = buildZip([
      { name: 'originals/IMG-1048-01.jpg', data: image },
      { name: 'metadata.csv', data: csv, compress: true },
    ]);
    // End of central directory: 2 entries.
    const eocd = zip.subarray(zip.length - 22);
    expect(eocd.readUInt32LE(0)).toBe(0x06054b50);
    expect(eocd.readUInt16LE(10)).toBe(2);
    // First local header: stored image.
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(8)).toBe(0);
    const nameLen = zip.readUInt16LE(26);
    expect(zip.subarray(30, 30 + nameLen).toString()).toBe('originals/IMG-1048-01.jpg');
    expect(zip.subarray(30 + nameLen, 30 + nameLen + image.length)).toEqual(image);
    // Second entry is deflated and inflates back to the CSV.
    const second = 30 + nameLen + image.length;
    expect(zip.readUInt16LE(second + 8)).toBe(8);
    const size = zip.readUInt32LE(second + 18);
    const n2 = zip.readUInt16LE(second + 26);
    expect(inflateRawSync(zip.subarray(second + 30 + n2, second + 30 + n2 + size))).toEqual(csv);
  });

  it('refuses unsafe or duplicate names', () => {
    expect(() => buildZip([{ name: '../x', data: Buffer.from('a') }])).toThrow(/Unsafe/);
    expect(() => buildZip([{ name: 'a', data: Buffer.from('a') }, { name: 'a', data: Buffer.from('b') }])).toThrow(/Duplicate/);
  });

  it('maps content types to extensions', () => {
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('image/heic')).toBe('heic');
    expect(extensionFor('application/x-unknown')).toBe('bin');
  });
});
