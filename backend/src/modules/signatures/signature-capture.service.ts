import { Injectable } from '@nestjs/common';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { StorageService } from '../../core/storage/storage.service';
import type { Tx } from '../../database/db.types';
import type { SignatureStroke } from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import { decodePng, meetsMinimumInk, type MinInk } from './signature-rules';

/** At most this many points across all strokes (keeps the JSON body under the API's 100 kB limit). */
export const MAX_STROKE_POINTS = 3000;

export interface CapturedSignature {
  strokes: SignatureStroke[];
  png: Buffer;
}

/** Validates a drawn signature (shape, ink, PNG) and stores the image; shared by the field app and the signing page. */
@Injectable()
export class SignatureCaptureService {
  constructor(private readonly storage: StorageService) {}

  async validate(tx: Tx, strokesInput: unknown[], imagePng: string): Promise<CapturedSignature> {
    const strokes = normaliseStrokes(strokesInput);
    if (!strokes) throw ValidationFailedError.field('strokes', 'The signature could not be read. Clear it and sign again.');
    const rule = await readSetting<MinInk>(tx, 'signing.signatureMinInk');
    if (!meetsMinimumInk(strokes, rule)) throw ValidationFailedError.field('strokes', 'Your signature is too short. Sign again using more of the box.');
    const png = decodePng(imagePng);
    if (!png) throw ValidationFailedError.field('imagePng', 'The signature image must be a PNG.');
    return { strokes, png };
  }

  /** Stores the PNG under the tenant prefix; returns the key and SHA-256. */
  async store(companyId: string, jobId: string, signatureId: string, png: Buffer): Promise<{ key: string; sha256: string }> {
    const key = StorageService.companyKey(companyId, 'signatures', jobId, `${signatureId}.png`);
    const { sha256 } = await this.storage.put(key, png, { contentType: 'image/png' });
    return { key, sha256 };
  }
}

/** Checks the stroke array shape ({x, y, t, pressure?} points) and the point cap; null when invalid. */
export function normaliseStrokes(input: unknown[]): SignatureStroke[] | null {
  let points = 0;
  const out: SignatureStroke[] = [];
  for (const stroke of input) {
    if (!Array.isArray(stroke) || stroke.length === 0) return null;
    const pts: SignatureStroke = [];
    for (const p of stroke as unknown[]) {
      if (!p || typeof p !== 'object') return null;
      const { x, y, t, pressure } = p as Record<string, unknown>;
      if (!isNum(x) || !isNum(y) || !isNum(t) || Math.abs(x) > 10000 || Math.abs(y) > 10000 || t < 0) return null;
      if (pressure !== undefined && (!isNum(pressure) || pressure < 0 || pressure > 1)) return null;
      pts.push(pressure === undefined ? { x, y, t } : { x, y, t, pressure });
      points += 1;
      if (points > MAX_STROKE_POINTS) return null;
    }
    out.push(pts);
  }
  return out.length ? out : null;
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
