import { Injectable, Logger } from '@nestjs/common';
import { sha256Hex } from '../../common/utils/crypto';
import { StorageService } from '../storage/storage.service';
import { type PdfFonts, resolvePdfFonts } from './pdf-brand';
import { collectImages, isEmbeddableImage, renderPdfDocument, type ResolvedImages } from './pdf-renderer';
import type { PdfDocumentSpec, PdfRenderOptions, PdfRenderResult, PdfStoredResult } from './pdf.types';

/** Bumped whenever the layout changes in a way that changes bytes; stored as report_exports.generator_version. */
export const PDF_RENDERER_VERSION = 'solara-pdf/2';

/**
 * JSON with object keys sorted at every level (arrays keep their order; undefined members are dropped),
 * so equal inputs always serialise to the same string.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : sortKeys(v)));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

/**
 * SHA-256 of the canonical JSON of a document's frozen inputs (report_exports.manifest_sha256). Include
 * everything that decides the bytes, and PDF_RENDERER_VERSION, so equal manifests mean equal PDFs.
 */
export function manifestSha256(manifest: unknown): string {
  return sha256Hex(canonicalJson(manifest));
}

/**
 * Renders branded, deterministic PDFs (evidence packs, invoices and receipts) and stores them privately.
 * See README.md in this folder. Rendering is CPU-bound: call it from outbox handlers and workers, not
 * while holding a database transaction open (PGlite has one connection).
 */
@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);
  private fontsCache?: PdfFonts;

  constructor(private readonly storage: StorageService) {}

  /** Fonts in use: Inter when bundled under backend/assets/fonts, otherwise Helvetica (logged once). */
  get fonts(): PdfFonts {
    if (!this.fontsCache) {
      this.fontsCache = resolvePdfFonts();
      if (this.fontsCache.family === 'Helvetica') {
        this.logger.warn('Inter is not bundled under backend/assets/fonts (Inter-Regular.ttf, Inter-Bold.ttf); PDFs use Helvetica.');
      }
    }
    return this.fontsCache;
  }

  /** Replaces the fonts (tests). */
  useFonts(fonts: PdfFonts): void {
    this.fontsCache = fonts;
  }

  /** Renders the document in memory. Images given by storage key are loaded first. */
  async render(spec: PdfDocumentSpec, options: PdfRenderOptions = {}): Promise<PdfRenderResult> {
    const images = await this.loadImages(spec, options);
    return renderPdfDocument(spec, this.fonts, images);
  }

  /**
   * Renders the document and writes it to private storage under `key` (use StorageService.companyKey for
   * tenant documents). With `options.companyId` the key and every image key must belong to that company.
   * Returns the key, content hash, size and page count to store on the owning record.
   */
  async renderToStorage(spec: PdfDocumentSpec, key: string, options: PdfRenderOptions & { metadata?: Record<string, string> } = {}): Promise<PdfStoredResult> {
    if (options.companyId) StorageService.assertTenantKey(options.companyId, key);
    const result = await this.render(spec, options);
    const stored = await this.storage.put(key, result.buffer, {
      contentType: 'application/pdf',
      metadata: { ...(options.metadata ?? {}), sha256: result.sha256, renderer: PDF_RENDERER_VERSION },
    });
    return { key, sha256: stored.sha256, byteSize: stored.size, pageCount: result.pageCount, fontFamily: result.fontFamily };
  }

  private async loadImages(spec: PdfDocumentSpec, options: PdfRenderOptions): Promise<ResolvedImages> {
    const images: ResolvedImages = new Map();
    const onError = options.onImageError ?? 'error';
    for (const block of collectImages(spec.blocks)) {
      let buf: Buffer | null;
      if ('buffer' in block.source) {
        buf = block.source.buffer;
      } else {
        const key = block.source.storageKey;
        if (options.companyId) StorageService.assertTenantKey(options.companyId, key);
        try {
          buf = await this.storage.getBuffer(key);
        } catch (err) {
          if (onError === 'error') throw new Error(`PDF image could not be loaded: ${(err as Error).message}`);
          buf = null;
        }
      }
      if (buf && !isEmbeddableImage(buf)) {
        if (onError === 'error') throw new Error('PDF images must be JPEG or PNG');
        buf = null;
      }
      images.set(block, buf);
    }
    return images;
  }
}
