/**
 * Content type detection from the first bytes of a file ("magic numbers"). Uploads are accepted only when
 * the stored bytes are of the declared type and the type is allowed for the purpose (BRD p13, T05); the
 * declared Content-Type alone is never trusted.
 */

/** Bytes needed to recognise every supported type. */
export const SNIFF_BYTES = 32;

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis']);
const HEIF_BRANDS = new Set(['mif1', 'msf1', 'heif']);

/** Detected MIME type, or null when the bytes are not a supported type. */
export function sniffContentType(head: Buffer): string | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (head.length >= 12 && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (head.length >= 5 && head.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  if (head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp') {
    const major = head.toString('latin1', 8, 12);
    if (HEIC_BRANDS.has(major)) return 'image/heic';
    if (HEIF_BRANDS.has(major)) {
      // mif1 files from phones list their codec brand among the compatible brands.
      const box = Math.min(head.readUInt32BE(0), head.length);
      for (let i = 16; i + 4 <= box; i += 4) if (HEIC_BRANDS.has(head.toString('latin1', i, i + 4))) return 'image/heic';
      return 'image/heif';
    }
  }
  return null;
}

/** Lower-cased MIME type without parameters; image/jpg is read as image/jpeg. */
export function normaliseContentType(value: string): string {
  const base = value.split(';')[0].trim().toLowerCase();
  return base === 'image/jpg' || base === 'image/pjpeg' ? 'image/jpeg' : base;
}

/** True when the detected type is the declared one (HEIC and HEIF count as one family). */
export function contentTypeMatches(declared: string, detected: string | null): boolean {
  if (!detected) return false;
  const a = normaliseContentType(declared);
  const b = normaliseContentType(detected);
  if (a === b) return true;
  const heif = new Set(['image/heic', 'image/heif']);
  return heif.has(a) && heif.has(b);
}
