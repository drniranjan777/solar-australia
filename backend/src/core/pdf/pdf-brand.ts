import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PdfTone } from './pdf.types';

/**
 * Brand tokens for generated PDFs, copied from @solara/ui (packages/ui/src/styles/solara.css, which
 * ports docs/design/prototype-style.css). Keep both in step when the design tokens change.
 */
export const PDF_COLOURS = {
  ink: '#01193d',
  brand: '#174080',
  muted: '#4c5a72',
  label: '#3f4d66',
  border: '#dde3ec',
  divider: '#d9e0ea',
  accent: '#fe9110',
  page: '#f3f5f9',
  tableHead: '#f3f5f9',
  tableHeadText: '#4c5a72',
  tableLine: '#e6eaf2',
  photo: '#dbe1eb',
  watermark: '#93a0b5',
} as const;

/** Foreground / background of each tone (`--color-tone-*` tokens). */
export const PDF_TONES: Record<PdfTone, { fg: string; bg: string }> = {
  g: { fg: '#00654b', bg: '#dff5ec' },
  y: { fg: '#805000', bg: '#fff2cd' },
  r: { fg: '#b02731', bg: '#fdebec' },
  b: { fg: '#27579d', bg: '#e6effe' },
  n: { fg: '#4c5a72', bg: '#eef1f6' },
};

/** Type scale in points (Inter 400/700 in the portals; the PDF keeps the same hierarchy). */
export const PDF_TYPE = {
  h1: 18,
  h2: 13,
  h3: 11,
  body: 10,
  muted: 9,
  small: 8,
  eyebrow: 7.5,
  amount: 16,
  header: 9,
  footer: 7.5,
} as const;

/** A4 portrait geometry in points. */
export const PDF_PAGE = {
  size: 'A4' as const,
  width: 595.28,
  height: 841.89,
  marginX: 48,
  marginTop: 84,
  marginBottom: 64,
  headerY: 34,
  footerOffset: 38,
} as const;

export interface PdfFonts {
  family: 'Inter' | 'Helvetica';
  /** Font names or registered aliases passed to doc.font(). */
  regular: string;
  bold: string;
  /** TrueType bytes to register when family = Inter. */
  regularData?: Buffer;
  boldData?: Buffer;
}

const HELVETICA: PdfFonts = { family: 'Helvetica', regular: 'Helvetica', bold: 'Helvetica-Bold' };

/** File names accepted for the bundled Inter faces (Google Fonts and @expo-google-fonts naming). */
const INTER_REGULAR = ['Inter-Regular.ttf', 'Inter_400Regular.ttf'];
const INTER_BOLD = ['Inter-Bold.ttf', 'Inter_700Bold.ttf'];

/** backend/assets/fonts from src/core/pdf or dist/core/pdf, then from the working directory. */
export function fontDirectoryCandidates(): string[] {
  return [resolve(__dirname, '../../../assets/fonts'), resolve(process.cwd(), 'assets/fonts'), resolve(process.cwd(), 'backend/assets/fonts')];
}

/**
 * Inter when both faces are bundled under backend/assets/fonts, otherwise the built-in Helvetica
 * (a PDF standard font, nothing embedded). The result is cached for the process.
 */
export function resolvePdfFonts(directories: string[] = fontDirectoryCandidates()): PdfFonts {
  for (const dir of directories) {
    const regular = INTER_REGULAR.map((f) => resolve(dir, f)).find((p) => existsSync(p));
    const bold = INTER_BOLD.map((f) => resolve(dir, f)).find((p) => existsSync(p));
    if (regular && bold) {
      return { family: 'Inter', regular: 'Inter', bold: 'Inter-Bold', regularData: readFileSync(regular), boldData: readFileSync(bold) };
    }
  }
  return HELVETICA;
}

/**
 * Characters the standard Helvetica font cannot encode (WinAnsi) are replaced so the PDF never shows
 * garbage. Inter (Unicode TrueType) prints text unchanged.
 */
const WIN_ANSI_EXTRA = new Set(
  // Windows-1252 characters above 0x7F that are not in Latin-1.
  '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''),
);
const REPLACEMENTS: Record<string, string> = {
  '≥': '>=',
  '≤': '<=',
  '→': '->',
  '←': '<-',
  '✓': 'v',
  '✔': 'v',
  '✕': 'x',
  '−': '-',
  '‑': '-',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
};

export function toWinAnsi(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code === 0x0a || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff && code !== 0xa0) || WIN_ANSI_EXTRA.has(ch)) out += ch;
    else if (REPLACEMENTS[ch] !== undefined) out += REPLACEMENTS[ch];
    else if (code === 0x09) out += ' ';
    else out += '?';
  }
  return out;
}
