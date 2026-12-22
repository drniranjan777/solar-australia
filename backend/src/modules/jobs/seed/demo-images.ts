/*
 * Small generated images for the demo seed: real, decodable PNG files (so the C13 gallery, the evidence
 * viewer and the PDF packs can show them) drawn from simple shapes. No photographs or personal data.
 */
import { crc32, deflateSync } from 'node:zlib';

type Rgb = readonly [number, number, number];

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/** Encodes an RGB pixel function as an 8-bit truecolour PNG. */
export function pngFromPixels(width: number, height: number, pixel: (x: number, y: number) => Rgb): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  const raw = Buffer.alloc(height * (1 + width * 3));
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];

/**
 * A 320 × 240 "roof with panels" illustration. `variant` shifts the sky tone and panel layout so each
 * slot gets distinct bytes (evidence hashes are per file).
 */
export function demoRoofPng(variant: number): Buffer {
  const w = 320;
  const h = 240;
  const skyTop: Rgb = [120 + (variant * 7) % 40, 170, 220];
  const skyBottom: Rgb = [210, 230, 245];
  const roof: Rgb = [150, 80, 60];
  const panel: Rgb = [24, 48, 92];
  const frame: Rgb = [200, 205, 210];
  const cols = 3 + (variant % 3);
  return pngFromPixels(w, h, (x, y) => {
    // Roof: a band whose top edge slopes up to the right.
    const roofTop = 120 - Math.round((x / w) * 30);
    if (y < roofTop) return mix(skyTop, skyBottom, y / roofTop);
    if (y > 220) return [90, 110, 70];
    const px = x - 30;
    const py = y - roofTop - 12;
    const cellW = Math.floor(260 / cols);
    if (px >= 0 && px < cellW * cols && py >= 0 && py < 70) {
      const inCellX = px % cellW;
      const inCellY = py % 35;
      if (inCellX < 2 || inCellY < 2) return frame;
      return mix(panel, [40, 80, 140], inCellY / 35);
    }
    return mix(roof, [110, 60, 45], (y - roofTop) / 100);
  });
}

/** A 240 × 160 "equipment label" illustration (white plate with dark bars). */
export function demoLabelPng(variant: number): Buffer {
  return pngFromPixels(240, 160, (x, y) => {
    if (x < 10 || x > 229 || y < 10 || y > 149) return [180, 185, 190];
    const bar = Math.floor((x - 20) / 4);
    if (y > 100 && y < 135 && x > 20 && x < 220 && (bar * 7 + variant) % 3 !== 0) return [20, 20, 20];
    if (y > 25 && y < 35 && x > 20 && x < 160) return [40, 40, 40];
    if (y > 50 && y < 58 && x > 20 && x < 200 - (variant % 5) * 10) return [90, 90, 90];
    return [250, 250, 248];
  });
}

/** A 200 × 80 signature-like stroke on white. */
export function demoSignaturePng(variant: number): Buffer {
  return pngFromPixels(200, 80, (x, y) => {
    const curve = 40 + Math.round(18 * Math.sin((x + variant * 13) / 14));
    return Math.abs(y - curve) <= 1 && x > 15 && x < 185 ? [20, 30, 60] : [255, 255, 255];
  });
}

/** A minimal one-page PDF with a line of text (demo certificates and forms). */
export function demoPdf(title: string, lines: readonly string[]): Buffer {
  const text = [title, ...lines].map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 60 ${760 - i * 24} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
