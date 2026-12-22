import PDFDocument from 'pdfkit';
import { sha256Hex } from '../../common/utils/crypto';
import { PDF_COLOURS, PDF_PAGE, PDF_TONES, PDF_TYPE, type PdfFonts, toWinAnsi } from './pdf-brand';
import type {
  PdfAlertBlock,
  PdfBlock,
  PdfDocumentSpec,
  PdfImageBlock,
  PdfKeyValueBlock,
  PdfRenderResult,
  PdfTableBlock,
  PdfTone,
} from './pdf.types';

type Doc = PDFKit.PDFDocument;

/** pdfkit's image probe (not in @types/pdfkit): dimensions of a JPEG or PNG. */
interface OpenedImage {
  width: number;
  height: number;
  /** EXIF orientation of a JPEG (5–8 = rotated a quarter turn: width and height swap on the page). */
  orientation?: number;
}

/** Image bytes resolved before rendering, keyed by block position (see collectImages). */
export type ResolvedImages = Map<PdfImageBlock, Buffer | null>;

const CONTENT_WIDTH = PDF_PAGE.width - PDF_PAGE.marginX * 2;
const BOTTOM = PDF_PAGE.height - PDF_PAGE.marginBottom;
const CELL_PAD_X = 6;
const CELL_PAD_Y = 5;

/** Every image block of a document, including those inside keepTogether groups, in document order. */
export function collectImages(blocks: PdfBlock[], out: PdfImageBlock[] = []): PdfImageBlock[] {
  for (const b of blocks) {
    if (b.type === 'image') out.push(b);
    else if (b.type === 'keepTogether') collectImages(b.blocks, out);
  }
  return out;
}

/** JPEG (FF D8 FF) or PNG (89 50 4E 47) by magic bytes; pdfkit embeds no other format. */
export function isEmbeddableImage(buf: Buffer): boolean {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

/**
 * Lays out a document on A4 pages and returns the bytes. Pure: the same spec, images and fonts always
 * give the same bytes (fixed metadata dates, deterministic file id, no clock or random input).
 */
export function renderPdfDocument(spec: PdfDocumentSpec, fonts: PdfFonts, images: ResolvedImages): Promise<PdfRenderResult> {
  return new Promise((resolvePromise, reject) => {
    const created = new Date(spec.createdAt.getTime());
    if (Number.isNaN(created.getTime())) {
      reject(new Error('PdfDocumentSpec.createdAt must be a valid date'));
      return;
    }
    const doc = new PDFDocument({
      size: PDF_PAGE.size,
      margins: { top: PDF_PAGE.marginTop, bottom: PDF_PAGE.marginBottom, left: PDF_PAGE.marginX, right: PDF_PAGE.marginX },
      bufferPages: true,
      autoFirstPage: true,
      lang: 'en-AU',
      displayTitle: true,
      info: {
        Title: spec.title,
        Author: spec.author ?? spec.brandName ?? 'Solara',
        Subject: spec.subject ?? '',
        Keywords: (spec.keywords ?? []).join(', '),
        Creator: spec.brandName ?? 'Solara',
        Producer: 'Solara PDF renderer',
        CreationDate: created,
        ModDate: created,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => {
      const buffer = Buffer.concat(chunks);
      resolvePromise({ buffer, sha256: sha256Hex(buffer), byteSize: buffer.length, pageCount, fontFamily: fonts.family });
    });

    let pageCount = 0;
    try {
      if (fonts.family === 'Inter' && fonts.regularData && fonts.boldData) {
        doc.registerFont(fonts.regular, fonts.regularData);
        doc.registerFont(fonts.bold, fonts.boldData);
      }
      const r = new Renderer(doc, fonts, images);
      r.blocks(spec.blocks);
      pageCount = r.decorate(spec);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

class Renderer {
  constructor(
    private readonly doc: Doc,
    private readonly fonts: PdfFonts,
    private readonly images: ResolvedImages,
  ) {
    doc.font(fonts.regular).fontSize(PDF_TYPE.body).fillColor(PDF_COLOURS.ink);
  }

  /** Text as the active font can print it. */
  private t(text: string | number | null | undefined): string {
    const s = text === null || text === undefined || text === '' ? '—' : String(text);
    return this.fonts.family === 'Helvetica' ? toWinAnsi(s) : s;
  }

  private get x(): number {
    return PDF_PAGE.marginX;
  }

  /** Starts a new page unless `height` points still fit on this one. */
  private ensure(height: number): void {
    if (this.doc.y + height > BOTTOM && this.doc.y > PDF_PAGE.marginTop + 0.5) this.doc.addPage();
  }

  blocks(blocks: PdfBlock[]): void {
    for (const b of blocks) this.block(b);
  }

  private block(b: PdfBlock): void {
    const doc = this.doc;
    switch (b.type) {
      case 'heading': {
        const size = b.level === 1 ? PDF_TYPE.h1 : b.level === 3 ? PDF_TYPE.h3 : PDF_TYPE.h2;
        doc.font(this.fonts.bold).fontSize(size);
        const h = doc.heightOfString(this.t(b.text), { width: CONTENT_WIDTH });
        // Keep a heading with at least two lines of what follows it.
        this.ensure(h + 30);
        doc.fillColor(PDF_COLOURS.ink).text(this.t(b.text), this.x, doc.y, { width: CONTENT_WIDTH });
        doc.moveDown(0.35);
        break;
      }
      case 'eyebrow': {
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.eyebrow);
        this.ensure(20);
        doc.fillColor(PDF_COLOURS.muted).text(this.t(b.text.toUpperCase()), this.x, doc.y, { width: CONTENT_WIDTH, characterSpacing: 0.6 });
        doc.moveDown(0.25);
        break;
      }
      case 'paragraph': {
        const tone = b.tone ?? 'default';
        const size = tone === 'small' ? PDF_TYPE.small : tone === 'muted' ? PDF_TYPE.muted : PDF_TYPE.body;
        doc.font(this.fonts.regular).fontSize(size);
        this.ensure(Math.min(doc.heightOfString(this.t(b.text), { width: CONTENT_WIDTH }), size * 3));
        doc
          .fillColor(tone === 'default' ? PDF_COLOURS.ink : PDF_COLOURS.muted)
          .text(this.t(b.text), this.x, doc.y, { width: CONTENT_WIDTH, align: b.align ?? 'left', lineGap: 1.5 });
        doc.moveDown(0.5);
        break;
      }
      case 'keyValue':
        this.keyValue(b);
        break;
      case 'table':
        this.table(b);
        break;
      case 'image':
        this.image(b);
        break;
      case 'pill': {
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.small);
        this.ensure(20);
        const y = doc.y;
        this.pill(this.x, y, b.text, b.tone);
        doc.x = this.x;
        doc.y = y + 22;
        break;
      }
      case 'alert':
        this.alert(b);
        break;
      case 'amount': {
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.amount);
        const h = doc.heightOfString(this.t(b.value), { width: CONTENT_WIDTH / 2 });
        this.ensure(h + 8);
        const y = doc.y;
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.h2).fillColor(PDF_COLOURS.ink).text(this.t(b.label), this.x, y + 3, { width: CONTENT_WIDTH / 2 });
        doc
          .font(this.fonts.bold)
          .fontSize(PDF_TYPE.amount)
          .fillColor(PDF_COLOURS.ink)
          .text(this.t(b.value), this.x + CONTENT_WIDTH / 2, y, { width: CONTENT_WIDTH / 2, align: 'right' });
        doc.x = this.x;
        doc.y = y + Math.max(h, 18) + 6;
        break;
      }
      case 'spacer':
        doc.y += b.size ?? 12;
        if (doc.y > BOTTOM) doc.addPage();
        break;
      case 'divider': {
        this.ensure(12);
        const y = doc.y + 4;
        doc.save().moveTo(this.x, y).lineTo(this.x + CONTENT_WIDTH, y).lineWidth(0.75).strokeColor(PDF_COLOURS.divider).stroke().restore();
        doc.y = y + 8;
        break;
      }
      case 'pageBreak':
        doc.addPage();
        break;
      case 'keepTogether': {
        const h = this.measure(b.blocks);
        if (h <= BOTTOM - PDF_PAGE.marginTop) this.ensure(h);
        this.blocks(b.blocks);
        break;
      }
    }
  }

  /** Approximate height of blocks (used only to decide whether a keepTogether group moves to a new page). */
  private measure(blocks: PdfBlock[]): number {
    const doc = this.doc;
    let h = 0;
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
          doc.font(this.fonts.bold).fontSize(b.level === 1 ? PDF_TYPE.h1 : b.level === 3 ? PDF_TYPE.h3 : PDF_TYPE.h2);
          h += doc.heightOfString(this.t(b.text), { width: CONTENT_WIDTH }) + 6;
          break;
        case 'paragraph':
          doc.font(this.fonts.regular).fontSize(b.tone === 'small' ? PDF_TYPE.small : b.tone === 'muted' ? PDF_TYPE.muted : PDF_TYPE.body);
          h += doc.heightOfString(this.t(b.text), { width: CONTENT_WIDTH, lineGap: 1.5 }) + 6;
          break;
        case 'keyValue':
          h += Math.ceil(b.rows.length / (b.columns ?? 1)) * 17 + 6;
          break;
        case 'table':
          h += (b.rows.length + (b.footerRows?.length ?? 0) + 1) * 20 + (b.caption ? 14 : 0) + 8;
          break;
        case 'image':
          h += (b.maxHeight ?? 220) + (b.caption ? 16 : 0) + 8;
          break;
        case 'alert':
          h += 44;
          break;
        case 'amount':
          h += 28;
          break;
        case 'spacer':
          h += b.size ?? 12;
          break;
        case 'keepTogether':
          h += this.measure(b.blocks);
          break;
        default:
          h += 18;
      }
    }
    return h;
  }

  private keyValue(b: PdfKeyValueBlock): void {
    const doc = this.doc;
    const cols = b.columns ?? 1;
    const colWidth = (CONTENT_WIDTH - (cols - 1) * 16) / cols;
    const labelWidth = Math.round(colWidth * 0.4);
    const valueWidth = colWidth - labelWidth - 8;
    for (let i = 0; i < b.rows.length; i += cols) {
      const line = b.rows.slice(i, i + cols);
      let rowHeight = 0;
      for (const kv of line) {
        doc.font(this.fonts.regular).fontSize(PDF_TYPE.muted);
        const lh = doc.heightOfString(this.t(kv.label), { width: labelWidth });
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.body);
        const vh = doc.heightOfString(this.t(kv.value), { width: valueWidth });
        rowHeight = Math.max(rowHeight, lh, vh);
      }
      this.ensure(rowHeight + 6);
      const y = doc.y;
      line.forEach((kv, c) => {
        const cx = this.x + c * (colWidth + 16);
        doc.font(this.fonts.regular).fontSize(PDF_TYPE.muted).fillColor(PDF_COLOURS.muted).text(this.t(kv.label), cx, y + 1, { width: labelWidth });
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.body).fillColor(PDF_COLOURS.ink).text(this.t(kv.value), cx + labelWidth + 8, y, { width: valueWidth });
      });
      doc.x = this.x;
      doc.y = y + rowHeight + 6;
    }
    doc.y += 2;
  }

  private table(b: PdfTableBlock): void {
    const doc = this.doc;
    const total = b.columns.reduce((s, c) => s + (c.width ?? 1), 0);
    const widths = b.columns.map((c) => (CONTENT_WIDTH * (c.width ?? 1)) / total);
    const lefts = widths.map((_, i) => this.x + widths.slice(0, i).reduce((s, w) => s + w, 0));

    const rowHeight = (row: Record<string, string | number | null>, bold: boolean): number => {
      doc.font(bold ? this.fonts.bold : this.fonts.regular).fontSize(PDF_TYPE.muted);
      return (
        Math.max(...b.columns.map((c, i) => doc.heightOfString(this.t(row[c.key] ?? null), { width: widths[i] - CELL_PAD_X * 2 }))) + CELL_PAD_Y * 2
      );
    };
    const headerRow = Object.fromEntries(b.columns.map((c) => [c.key, c.header]));
    const headerHeight = rowHeight(headerRow, true);

    const drawHeader = (): void => {
      const y = doc.y;
      doc.save().rect(this.x, y, CONTENT_WIDTH, headerHeight).fill(PDF_COLOURS.tableHead).restore();
      doc.font(this.fonts.bold).fontSize(PDF_TYPE.small).fillColor(PDF_COLOURS.tableHeadText);
      b.columns.forEach((c, i) =>
        doc.text(this.t(c.header), lefts[i] + CELL_PAD_X, y + CELL_PAD_Y + 0.5, { width: widths[i] - CELL_PAD_X * 2, align: c.align ?? 'left' }),
      );
      doc.y = y + headerHeight;
    };
    const drawRow = (row: Record<string, string | number | null>, bold: boolean): void => {
      const h = rowHeight(row, bold);
      if (doc.y + h > BOTTOM) {
        doc.addPage();
        drawHeader();
      }
      const y = doc.y;
      doc.font(bold ? this.fonts.bold : this.fonts.regular).fontSize(PDF_TYPE.muted).fillColor(PDF_COLOURS.ink);
      b.columns.forEach((c, i) =>
        doc.text(this.t(row[c.key] ?? null), lefts[i] + CELL_PAD_X, y + CELL_PAD_Y, {
          width: widths[i] - CELL_PAD_X * 2,
          align: c.align ?? 'left',
          height: Math.min(h, BOTTOM - y),
          ellipsis: true,
        }),
      );
      const bottom = Math.min(y + h, BOTTOM);
      doc.save().moveTo(this.x, bottom).lineTo(this.x + CONTENT_WIDTH, bottom).lineWidth(0.6).strokeColor(PDF_COLOURS.tableLine).stroke().restore();
      doc.y = bottom;
    };

    this.ensure(headerHeight + 24);
    drawHeader();
    if (b.rows.length === 0) {
      drawRow(Object.fromEntries(b.columns.map((c, i) => [c.key, i === 0 ? (b.emptyText ?? 'No records.') : ''])), false);
    }
    for (const row of b.rows) drawRow(row, false);
    for (const row of b.footerRows ?? []) drawRow(row, true);
    doc.x = this.x;
    if (b.caption) {
      doc.y += 4;
      doc.font(this.fonts.regular).fontSize(PDF_TYPE.small).fillColor(PDF_COLOURS.muted).text(this.t(b.caption), this.x, doc.y, { width: CONTENT_WIDTH });
    }
    doc.y += 8;
  }

  private image(b: PdfImageBlock): void {
    const doc = this.doc;
    const maxHeight = Math.min(b.maxHeight ?? 220, BOTTOM - PDF_PAGE.marginTop - 24);
    const buf = this.images.get(b) ?? null;
    let w = CONTENT_WIDTH;
    let h = maxHeight;
    let opened: OpenedImage | null = null;
    if (buf) {
      opened = (doc as unknown as { openImage(src: Buffer): OpenedImage }).openImage(buf);
      const turned = (opened.orientation ?? 1) > 4;
      const iw = turned ? opened.height : opened.width;
      const ih = turned ? opened.width : opened.height;
      const scale = Math.min(CONTENT_WIDTH / iw, maxHeight / ih, 1);
      w = iw * scale;
      h = ih * scale;
    } else {
      h = Math.min(maxHeight, 120);
    }
    this.ensure(h + (b.caption ? 18 : 6));
    const y = doc.y;
    const x = this.x + (CONTENT_WIDTH - w) / 2;
    if (buf && opened) {
      doc.image(opened as never, x, y, { width: w, height: h });
    } else {
      doc.save().rect(x, y, w, h).fill(PDF_COLOURS.photo).restore();
      doc.font(this.fonts.regular).fontSize(PDF_TYPE.muted).fillColor(PDF_COLOURS.muted).text('Image unavailable', x, y + h / 2 - 5, { width: w, align: 'center' });
    }
    doc.y = y + h + 4;
    if (b.caption) {
      doc.font(this.fonts.regular).fontSize(PDF_TYPE.small).fillColor(PDF_COLOURS.muted).text(this.t(b.caption), this.x, doc.y, { width: CONTENT_WIDTH, align: 'center' });
    }
    doc.x = this.x;
    doc.y += 6;
  }

  /** Tone glyph (vector, so no icon font is needed) + bold text in a rounded pill. Returns its width. */
  private pill(x: number, y: number, text: string, tone: PdfTone): number {
    const doc = this.doc;
    const { fg, bg } = PDF_TONES[tone];
    doc.font(this.fonts.bold).fontSize(PDF_TYPE.small);
    const label = this.t(text);
    const width = doc.widthOfString(label) + 26;
    const height = 15;
    doc.save().roundedRect(x, y, width, height, 7.5).fill(bg).restore();
    this.glyph(x + 9, y + height / 2, tone, fg);
    doc.fillColor(fg).text(label, x + 17, y + 4, { lineBreak: false });
    return width;
  }

  private glyph(cx: number, cy: number, tone: PdfTone, colour: string): void {
    const doc = this.doc;
    doc.save().lineWidth(1.1).strokeColor(colour).fillColor(colour);
    switch (tone) {
      case 'g': // circle-check
        doc.circle(cx, cy, 3.6).stroke();
        doc.moveTo(cx - 1.7, cy).lineTo(cx - 0.4, cy + 1.3).lineTo(cx + 1.8, cy - 1.3).stroke();
        break;
      case 'y': // clock
        doc.circle(cx, cy, 3.6).stroke();
        doc.moveTo(cx, cy - 2).lineTo(cx, cy).lineTo(cx + 1.6, cy + 0.9).stroke();
        break;
      case 'r': // alert-circle
        doc.circle(cx, cy, 3.6).stroke();
        doc.moveTo(cx, cy - 2).lineTo(cx, cy + 0.4).stroke();
        doc.circle(cx, cy + 1.8, 0.45).fill();
        break;
      case 'b': // circle-dot
        doc.circle(cx, cy, 3.6).stroke();
        doc.circle(cx, cy, 1.2).fill();
        break;
      case 'n': // minus
        doc.moveTo(cx - 2.6, cy).lineTo(cx + 2.6, cy).stroke();
        break;
    }
    doc.restore();
  }

  private alert(b: PdfAlertBlock): void {
    const doc = this.doc;
    const { fg, bg } = PDF_TONES[b.tone];
    const textWidth = CONTENT_WIDTH - 40;
    doc.font(this.fonts.bold).fontSize(PDF_TYPE.body);
    const th = doc.heightOfString(this.t(b.title), { width: textWidth });
    doc.font(this.fonts.regular).fontSize(PDF_TYPE.muted);
    const bh = b.text ? doc.heightOfString(this.t(b.text), { width: textWidth }) + 3 : 0;
    const height = th + bh + 18;
    this.ensure(height + 6);
    const y = doc.y;
    doc.save().roundedRect(this.x, y, CONTENT_WIDTH, height, 8).fill(bg).restore();
    this.glyph(this.x + 16, y + 9 + th / 2, b.tone, fg);
    doc.font(this.fonts.bold).fontSize(PDF_TYPE.body).fillColor(fg).text(this.t(b.title), this.x + 30, y + 9, { width: textWidth });
    if (b.text) doc.font(this.fonts.regular).fontSize(PDF_TYPE.muted).fillColor(PDF_COLOURS.ink).text(this.t(b.text), this.x + 30, y + 12 + th, { width: textWidth });
    doc.x = this.x;
    doc.y = y + height + 8;
  }

  /** Header, footer with "Page n of m" and the watermark on every buffered page. Returns the page count. */
  decorate(spec: PdfDocumentSpec): number {
    const doc = this.doc;
    const range = doc.bufferedPageRange();
    const brand = this.t(spec.brandName ?? 'Solara');
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      // Writing inside the margins must not trigger pdfkit's automatic page break.
      const margins = { ...doc.page.margins };
      doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };

      if (spec.watermark) {
        doc.save();
        doc.rotate(-35, { origin: [PDF_PAGE.width / 2, PDF_PAGE.height / 2] });
        doc
          .font(this.fonts.bold)
          .fontSize(96)
          .fillColor(PDF_COLOURS.watermark)
          .fillOpacity(0.16)
          .text(this.t(spec.watermark), 0, PDF_PAGE.height / 2 - 48, { width: PDF_PAGE.width, align: 'center', lineBreak: false });
        doc.restore();
      }

      // Header: brand word in navy, then the title; right-aligned reference; hairline below.
      const hy = PDF_PAGE.headerY;
      doc.font(this.fonts.bold).fontSize(PDF_TYPE.h3).fillColor(PDF_COLOURS.brand).fillOpacity(1);
      doc.text(brand, PDF_PAGE.marginX, hy - 1, { lineBreak: false });
      const brandWidth = doc.widthOfString(brand);
      if (spec.header?.title) {
        doc.font(this.fonts.regular).fontSize(PDF_TYPE.header).fillColor(PDF_COLOURS.muted);
        doc.text(this.t(spec.header.title), PDF_PAGE.marginX + brandWidth + 10, hy + 1, { lineBreak: false });
      }
      if (spec.header?.right) {
        doc.font(this.fonts.bold).fontSize(PDF_TYPE.header).fillColor(PDF_COLOURS.ink);
        doc.text(this.t(spec.header.right), PDF_PAGE.width / 2, hy + 1, { width: PDF_PAGE.width / 2 - PDF_PAGE.marginX, align: 'right', lineBreak: false });
      }
      const ly = hy + 20;
      doc.save().moveTo(PDF_PAGE.marginX, ly).lineTo(PDF_PAGE.width - PDF_PAGE.marginX, ly).lineWidth(0.75).strokeColor(PDF_COLOURS.border).stroke().restore();

      // Footer: hairline, left text, "Page n of m".
      const fy = PDF_PAGE.height - PDF_PAGE.footerOffset;
      doc.save().moveTo(PDF_PAGE.marginX, fy - 8).lineTo(PDF_PAGE.width - PDF_PAGE.marginX, fy - 8).lineWidth(0.75).strokeColor(PDF_COLOURS.border).stroke().restore();
      doc.font(this.fonts.regular).fontSize(PDF_TYPE.footer).fillColor(PDF_COLOURS.muted);
      if (spec.footer?.left) {
        doc.text(this.t(spec.footer.left), PDF_PAGE.marginX, fy, { width: CONTENT_WIDTH - 90, lineBreak: false, ellipsis: true });
      }
      doc.text(`Page ${i - range.start + 1} of ${range.count}`, PDF_PAGE.width - PDF_PAGE.marginX - 90, fy, { width: 90, align: 'right', lineBreak: false });

      doc.page.margins = margins;
    }
    return range.count;
  }
}
