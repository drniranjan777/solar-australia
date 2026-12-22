import PDFDocument from 'pdfkit';
import { formatLongDate } from '../../common/utils/dates';
import type { JobDeclarationSnapshot, SignerRole } from '../../database/schema';
import { coveredSystems, ROLE_LABELS } from './signature-rules';

export interface DeclarationPdfInput {
  role: SignerRole;
  versionNo: number;
  companyName: string;
  documentHash: string;
  snapshot: JobDeclarationSnapshot;
}

/** Job facts of the snapshot, one row each. A capacity nobody entered is said to be missing, never left out. */
export function installationRows(s: JobDeclarationSnapshot): Array<[string, string]> {
  const { hasSolar, hasStorage } = coveredSystems(s);
  const rows: Array<[string, string | null]> = [
    ['Job', `${s.jobName} (${s.jobNumber})`],
    ['Customer', s.customerName || null],
    ['Address', s.addressShort || null],
    ['Solar', hasSolar ? (s.solarKwDc ? `${s.solarKwDc} kW` : 'capacity not entered') : null],
    ['Storage', hasStorage ? (s.storageUsableKwh ? `${s.storageUsableKwh} kWh` : 'capacity not entered') : null],
    ['Installed', s.installationDate ? formatLongDate(s.installationDate) : null],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

/**
 * Renders the frozen declaration (snapshot taken when the declaration was issued) as a PDF. The
 * wording is copied verbatim from the published declaration template; nothing is added except the
 * job facts the snapshot already holds, a "For signing" marking and the document hash.
 */
export function renderDeclarationPdf(input: DeclarationPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `${ROLE_LABELS[input.role]} declaration v${input.versionNo} • ${input.snapshot.jobNumber}`, Author: input.companyName } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const s = input.snapshot;
    doc.fillColor('#9aa3ad').fontSize(9).text('FOR SIGNING', { align: 'right' });
    doc.moveDown(0.5);
    doc.fillColor('#111827').fontSize(18).text(`${ROLE_LABELS[input.role]} declaration`, { continued: false });
    doc.fillColor('#4b5563').fontSize(10).text(`Declaration v${input.versionNo} • ${s.jobNumber} • ${input.companyName}`);
    doc.moveDown();

    doc.fillColor('#111827').fontSize(12).text('Installation');
    doc.moveDown(0.3);
    doc.fontSize(10);
    for (const [label, value] of installationRows(s)) {
      doc.fillColor('#6b7280').text(`${label}: `, { continued: true }).fillColor('#111827').text(value);
    }
    if (s.equipment.length) {
      doc.moveDown(0.5);
      doc.fillColor('#111827').fontSize(12).text('Equipment');
      doc.fontSize(10);
      for (const line of s.equipment) doc.fillColor('#111827').text(`${line.quantity} × ${line.label || line.category}`);
    }

    doc.moveDown();
    doc.fillColor('#111827').fontSize(12).text(`Declaration (wording ${s.wordingCode} v${s.wordingVersion})`);
    doc.moveDown(0.3);
    doc.fontSize(10).text(s.declarationText, { align: 'left' });
    doc.moveDown();
    doc.fontSize(12).text(`Consent (v${s.consentVersion})`);
    doc.moveDown(0.3);
    doc.fontSize(10).text(s.consentText);

    doc.moveDown(2);
    doc.fillColor('#6b7280').fontSize(8).text(`Document hash (SHA-256): ${input.documentHash}`);
    doc.end();
  });
}
