/*
 * Media helpers of the evidence module.
 *
 * - JPEG delivery copies: the original is never changed (it is content-hashed and immutable); reviewers
 *   and the field app are served a copy with the EXIF/XMP/IPTC application segments removed, so camera
 *   serials and embedded GPS tags do not travel with every preview (BRD p14 location minimisation). The
 *   capture metadata the platform relies on is stored in evidence_assets, not read back from EXIF.
 * - ZIP archives for originals exports (C13 "Export originals"): stored entries (JPEG/HEIC/PNG are
 *   already compressed) with CRC-32 from node:zlib, plus a deflated metadata CSV.
 *
 * - Compressed copies (sharp): a preview for the viewer and a thumbnail for packs, turned upright and
 *   without metadata. An image sharp cannot read falls back to the JPEG delivery copy; if that fails too
 *   (e.g. HEIC) the asset gets no copy (variants "failed") and previews fall back to the original for
 *   readers who may see it.
 */
import { crc32, deflateRawSync } from 'node:zlib';

export interface JpegCopy {
  /** The JPEG without APP1 (EXIF/XMP), APP13 (IPTC) and COM segments. */
  bytes: Buffer;
  widthPx: number | null;
  heightPx: number | null;
  /** True when at least one metadata segment was removed. */
  stripped: boolean;
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
/** Start-of-frame markers carrying the pixel size (baseline, progressive, lossless, arithmetic). */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
/** Segments dropped from delivery copies. */
const DROP = new Set([0xe1, 0xed, 0xfe]);

export function isJpeg(bytes: Buffer): boolean {
  return bytes.length > 4 && bytes[0] === 0xff && bytes[1] === SOI && bytes[2] === 0xff;
}

/**
 * Copies a JPEG without its metadata segments. Returns null when the bytes are not a well-formed JPEG
 * header sequence (the caller then serves no delivery copy rather than a damaged one).
 */
export function jpegDeliveryCopy(bytes: Buffer): JpegCopy | null {
  if (!isJpeg(bytes)) return null;
  const out: Buffer[] = [bytes.subarray(0, 2)];
  let pos = 2;
  let width: number | null = null;
  let height: number | null = null;
  let stripped = false;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) return null;
    // Fill bytes before a marker are allowed.
    let markerPos = pos;
    while (markerPos < bytes.length && bytes[markerPos] === 0xff) markerPos += 1;
    if (markerPos >= bytes.length) return null;
    const marker = bytes[markerPos]!;
    const segmentStart = markerPos - 1;
    if (marker === EOI) {
      out.push(bytes.subarray(segmentStart));
      break;
    }
    // Standalone markers (RSTn, TEM) carry no length.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(bytes.subarray(segmentStart, markerPos + 1));
      pos = markerPos + 1;
      continue;
    }
    if (markerPos + 2 >= bytes.length) return null;
    const length = bytes.readUInt16BE(markerPos + 1);
    if (length < 2) return null;
    const end = markerPos + 1 + length;
    if (end > bytes.length) return null;
    if (SOF.has(marker) && length >= 7) {
      height = bytes.readUInt16BE(markerPos + 4);
      width = bytes.readUInt16BE(markerPos + 6);
    }
    if (marker === SOS) {
      // Entropy-coded data runs to the end of the image: copy the rest unchanged.
      out.push(bytes.subarray(segmentStart));
      break;
    }
    if (DROP.has(marker)) stripped = true;
    else out.push(bytes.subarray(segmentStart, end));
    pos = end;
  }
  return { bytes: Buffer.concat(out), widthPx: width || null, heightPx: height || null, stripped };
}

// ------------------------------------------------------------------ compressed copies

export interface CompressedCopies {
  preview: Buffer;
  thumbnail: Buffer;
  /** Pixel size of the original, upright. */
  widthPx: number;
  heightPx: number;
}

/** Longest side: large enough to read a serial label in the viewer. */
const PREVIEW = { side: 2048, quality: 80 };
/** Longest side: photos in evidence packs. */
const THUMBNAIL = { side: 1000, quality: 78 };

/** Returns null when the image cannot be decoded. The original bytes are only read. */
export async function compressedCopies(original: Buffer): Promise<CompressedCopies | null> {
  try {
    const { default: sharp } = await import('sharp');
    const render = (input: Buffer, size: { side: number; quality: number }) =>
      sharp(input)
        .rotate()
        .resize({ width: size.side, height: size.side, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: size.quality, mozjpeg: true })
        .toBuffer();
    const meta = await sharp(original).metadata();
    if (!meta.width || !meta.height) return null;
    const turned = (meta.orientation ?? 1) >= 5;
    const preview = await render(original, PREVIEW);
    return {
      preview,
      thumbnail: await render(preview, THUMBNAIL),
      widthPx: turned ? meta.height : meta.width,
      heightPx: turned ? meta.width : meta.height,
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ ZIP writer

export interface ZipEntry {
  /** Path inside the archive; forward slashes, no leading slash. */
  name: string;
  data: Buffer;
  /** Deflate the entry (text); images are stored as they are. */
  compress?: boolean;
  modifiedAt?: Date;
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getUTCFullYear());
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** Builds a ZIP archive (PKZIP 2.0, UTF-8 names). Archives are capped well below the 4 GiB ZIP32 limit by the caller. */
export function buildZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  const names = new Set<string>();
  for (const entry of entries) {
    if (!entry.name || entry.name.startsWith('/') || entry.name.includes('..')) throw new Error(`Unsafe archive entry name: ${entry.name}`);
    if (names.has(entry.name)) throw new Error(`Duplicate archive entry: ${entry.name}`);
    names.add(entry.name);
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data) >>> 0;
    const body = entry.compress ? deflateRawSync(entry.data) : entry.data;
    const method = entry.compress ? 8 : 0;
    const { time, date } = dosDateTime(entry.modifiedAt ?? new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** File extension for an evidence content type. */
export function extensionFor(contentType: string): string {
  const t = contentType.toLowerCase();
  if (t === 'image/jpeg' || t === 'image/jpg') return 'jpg';
  if (t === 'image/png') return 'png';
  if (t === 'image/heic' || t === 'image/heif') return 'heic';
  if (t === 'image/webp') return 'webp';
  if (t === 'application/pdf') return 'pdf';
  return 'bin';
}
