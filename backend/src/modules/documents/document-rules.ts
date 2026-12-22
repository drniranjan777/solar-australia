/*
 * Pure rules of the documents module (company-admin-2 C17, C34, UI-CA-08; field-app-2 M52):
 * group mapping, the display state shown in tables and pills, the certificate reference format,
 * and the built-in file safety check run on every uploaded version (BRD p13 "scan documents").
 */
import type { DocumentReviewStatus, DocumentScanStatus, DocumentType } from '../../database/schema';

/** C17 sub-tabs and UI-CA-08 tabs. "other" covers every type that is not a CES or STC form. */
export const DOCUMENT_GROUPS = ['coes', 'stc_form', 'other'] as const;
export type DocumentGroup = (typeof DOCUMENT_GROUPS)[number];

export const DOCUMENT_GROUP_LABELS: Record<DocumentGroup, string> = { coes: 'CES form', stc_form: 'STC form', other: 'Other' };

/** Groups the field app may upload (M52); STC forms are prepared by the office. */
export const FIELD_UPLOAD_GROUPS: readonly DocumentGroup[] = ['coes', 'other'];

export function groupOf(docType: DocumentType | string): DocumentGroup {
  return docType === 'coes' || docType === 'stc_form' ? docType : 'other';
}

/** Document types that belong to a group (for SQL filters). */
export function typesOfGroup(group: DocumentGroup): DocumentType[] {
  if (group === 'coes') return ['coes'];
  if (group === 'stc_form') return ['stc_form'];
  return ['design', 'site_plan', 'compliance', 'other'];
}

/**
 * C17 "Review" column: superseded versions first, then the file safety check, then the review
 * outcome. reviewed = accepted by a reviewer.
 */
export const DOCUMENT_DISPLAY_STATES = ['reviewed', 'pending', 'returned', 'superseded', 'scanning', 'blocked'] as const;
export type DocumentDisplayState = (typeof DOCUMENT_DISPLAY_STATES)[number];

export function displayStateOf(doc: { supersededAt: Date | string | null; scanStatus: DocumentScanStatus | string; reviewStatus: DocumentReviewStatus | string }): DocumentDisplayState {
  if (doc.supersededAt) return 'superseded';
  if (doc.scanStatus === 'pending') return 'scanning';
  if (doc.scanStatus === 'infected' || doc.scanStatus === 'failed') return 'blocked';
  if (doc.reviewStatus === 'accepted') return 'reviewed';
  if (doc.reviewStatus === 'returned') return 'returned';
  return 'pending';
}

/**
 * C34 independent review: the person who uploaded a version, or who is named as its submitter, may not
 * accept it when the company requires independent review (companies.settings.independentReviewRequired,
 * default on) or a roles.separationOfDutiesPairs pair joins documents.upload with documents.review.
 * Mirrors the evidence OWN_CAPTURE rule; returning a document stays open to everyone with documents.review.
 */
export function ownUploadConflict(isOwn: boolean, pairs: ReadonlyArray<{ first: string; second: string }>, companyRequires: boolean): boolean {
  if (!isOwn) return false;
  if (companyRequires) return true;
  return pairs.some((p) => (p.first === 'documents.upload' && p.second === 'documents.review') || (p.first === 'documents.review' && p.second === 'documents.upload'));
}

export const OWN_UPLOAD_MESSAGE = 'You uploaded or submitted this document, so someone else must accept it.';

/** C34 "Certificate reference": 3–60 characters, letters, digits, spaces, hyphens and slashes. */
export const CERTIFICATE_REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 /-]{1,58}[A-Za-z0-9]$/;

/** "COES-1048.pdf" → "COES-1048.pdf" with control characters, path separators and excess length removed. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'document').slice(0, 200);
}

// ------------------------------------------------------------------ file safety check

export interface ScanResult {
  clean: boolean;
  /** Redacted verdict stored on the version (job_documents.scan_detail). */
  detail: string | null;
}

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const PDF_ACTIVE = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/EmbeddedFile\b/, /\/RichMedia\b/];

/**
 * Built-in content check for job documents. The upload session has already verified the size, the
 * SHA-256 and that the magic bytes match an accepted type (UploadSessionsService.complete); this check
 * rejects the EICAR anti-virus test signature and PDFs carrying active content (JavaScript, launch
 * actions, embedded files). A full anti-virus engine is a Phase 5 integration and sits in front of it.
 */
export function scanDocument(buf: Buffer, contentType: string): ScanResult {
  const text = buf.toString('latin1');
  if (text.includes(EICAR)) return { clean: false, detail: 'Rejected by the file safety check (test signature).' };
  if (contentType === 'application/pdf' && PDF_ACTIVE.some((re) => re.test(text))) {
    return { clean: false, detail: 'PDFs with scripts, actions or embedded files are not accepted.' };
  }
  return { clean: true, detail: null };
}
