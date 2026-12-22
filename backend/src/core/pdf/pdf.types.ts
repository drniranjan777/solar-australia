/**
 * Document model of the PDF renderer (src/core/pdf). Callers describe a document as data — metadata,
 * page header and footer, and a list of blocks — and the renderer lays it out on A4 pages in the
 * Solara brand. Callers format every value themselves (AUD, en-AU dates in the company time zone,
 * units): the renderer prints strings as given and never computes business figures.
 */

/** Pill and alert tones of the design system (prototype-style.css): green, amber, red, blue, neutral. */
export type PdfTone = 'g' | 'y' | 'r' | 'b' | 'n';

export interface PdfHeadingBlock {
  type: 'heading';
  text: string;
  /** 1 = document title (18 pt), 2 = section (13 pt, default), 3 = sub-section (11 pt). */
  level?: 1 | 2 | 3;
}

export interface PdfParagraphBlock {
  type: 'paragraph';
  text: string;
  /** default 10 pt ink; muted 9 pt; small 8 pt muted. */
  tone?: 'default' | 'muted' | 'small';
  align?: 'left' | 'right' | 'center' | 'justify';
}

/** Small upper-case label above a title ("INSTALLATION REPORT / SL-1048"). */
export interface PdfEyebrowBlock {
  type: 'eyebrow';
  text: string;
}

export interface PdfKeyValueRow {
  label: string;
  /** Printed as given; null or '' prints "—". */
  value: string | null;
}

/** Label / value pairs (C35 "Billed to", C48 cover keys). */
export interface PdfKeyValueBlock {
  type: 'keyValue';
  rows: PdfKeyValueRow[];
  /** Pairs per line (default 1). */
  columns?: 1 | 2;
}

export interface PdfTableColumn {
  key: string;
  header: string;
  /** Relative width; columns share the content width in proportion (default 1). */
  width?: number;
  align?: 'left' | 'right' | 'center';
}

/**
 * Table with a shaded header row that repeats on every page the table continues on. Rows never split
 * across pages (a row taller than a page is clipped to one page).
 */
export interface PdfTableBlock {
  type: 'table';
  columns: PdfTableColumn[];
  rows: Array<Record<string, string | number | null>>;
  /** Printed in bold after the rows, e.g. totals. */
  footerRows?: Array<Record<string, string | number | null>>;
  /** Shown in place of rows when there are none (default "No records."). */
  emptyText?: string;
  caption?: string;
}

/** Bytes of an image already in memory, or the private storage key the service loads it from. */
export type PdfImageSource = { storageKey: string } | { buffer: Buffer };

/** JPEG or PNG image scaled to fit the content width and `maxHeight`, centred, with an optional caption. */
export interface PdfImageBlock {
  type: 'image';
  source: PdfImageSource;
  caption?: string;
  /** Points (default 220). */
  maxHeight?: number;
}

/** Status pill: tone glyph + text, never colour alone (BRD p13). */
export interface PdfPillBlock {
  type: 'pill';
  text: string;
  tone: PdfTone;
}

export interface PdfAlertBlock {
  type: 'alert';
  tone: PdfTone;
  title: string;
  text?: string;
}

/** Emphasised total line: label on the left, large value on the right (C35 "Amount received"). */
export interface PdfAmountBlock {
  type: 'amount';
  label: string;
  value: string;
}

export interface PdfSpacerBlock {
  type: 'spacer';
  /** Points (default 12). */
  size?: number;
}

export interface PdfDividerBlock {
  type: 'divider';
}

export interface PdfPageBreakBlock {
  type: 'pageBreak';
}

/** Keeps the listed blocks on one page when they fit (moves them to a new page otherwise). */
export interface PdfKeepTogetherBlock {
  type: 'keepTogether';
  blocks: PdfBlock[];
}

export type PdfBlock =
  | PdfHeadingBlock
  | PdfParagraphBlock
  | PdfEyebrowBlock
  | PdfKeyValueBlock
  | PdfTableBlock
  | PdfImageBlock
  | PdfPillBlock
  | PdfAlertBlock
  | PdfAmountBlock
  | PdfSpacerBlock
  | PdfDividerBlock
  | PdfPageBreakBlock
  | PdfKeepTogetherBlock;

export interface PdfDocumentSpec {
  /** PDF metadata Title and the window title shown by viewers. */
  title: string;
  /** PDF metadata Author (company trading name, or the platform display name for receipts). */
  author?: string;
  subject?: string;
  keywords?: string[];
  /**
   * Fixed creation date written to the metadata (CreationDate and ModDate) and used for the file id.
   * Pass a date from the frozen record (e.g. the pack's approval time or the invoice issue time), never
   * `new Date()`, so the same input always produces the same bytes and the same SHA-256.
   */
  createdAt: Date;
  /** Brand word printed at the top left of every page (default "Solara"; pass platform.displayName). */
  brandName?: string;
  header?: {
    /** Printed after the brand word, e.g. "Installation report". */
    title?: string;
    /** Printed at the top right, e.g. "SL-1048 • Pack v2". */
    right?: string;
  };
  footer?: {
    /** Printed at the bottom left of every page, e.g. "Bayline Solar • Generated 17 Dec 2026 14:13 AEDT". */
    left?: string;
  };
  /** Diagonal watermark on every page, e.g. "DRAFT" for previews (BRD p10). */
  watermark?: string;
  blocks: PdfBlock[];
}

export interface PdfRenderOptions {
  /**
   * When set, every image storage key must sit under `companies/{companyId}/` (defence in depth: a
   * tenant's PDF never embeds another tenant's file).
   */
  companyId?: string;
  /**
   * What to do when an image cannot be loaded or is not JPEG/PNG: `error` (default) throws so the job
   * retries; `placeholder` prints a framed "Image unavailable" box. Placeholders change the bytes, so use
   * them only for documents whose content hash does not need to be reproducible.
   */
  onImageError?: 'error' | 'placeholder';
}

export interface PdfRenderResult {
  buffer: Buffer;
  /** Lower-case hex SHA-256 of `buffer` (the content hash stored with the document). */
  sha256: string;
  byteSize: number;
  pageCount: number;
  /** Font family actually used: Inter when bundled under backend/assets/fonts, otherwise Helvetica. */
  fontFamily: 'Inter' | 'Helvetica';
}

export interface PdfStoredResult extends Omit<PdfRenderResult, 'buffer'> {
  key: string;
}
