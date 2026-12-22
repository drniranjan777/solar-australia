/*
 * Built-in content check for uploaded credential documents (C25 "The server scans the file"). It
 * accepts only real PDF, JPEG and PNG files whose bytes match the declared type, and rejects the EICAR
 * anti-virus test signature and PDFs with active content (JavaScript, launch actions, embedded files).
 * A full anti-virus engine (e.g. ClamAV or the S3 malware-scanning service) is a Phase 5 integration;
 * this check stays in front of it either way.
 */

export const CREDENTIAL_DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type CredentialDocumentType = (typeof CREDENTIAL_DOCUMENT_TYPES)[number];

/** C25 drop zone: "Max 10 MB". */
export const CREDENTIAL_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export interface ScanResult {
  clean: boolean;
  reason: string | null;
}

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const PDF_ACTIVE = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/EmbeddedFile\b/, /\/RichMedia\b/];

function startsWith(buf: Buffer, bytes: number[]): boolean {
  return buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b);
}

export function sniffType(buf: Buffer): CredentialDocumentType | null {
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  return null;
}

export function scanCredentialDocument(buf: Buffer, declaredType: string): ScanResult {
  const actual = sniffType(buf);
  if (!actual) return { clean: false, reason: 'The file is not a PDF, JPG or PNG.' };
  if (actual !== declaredType) return { clean: false, reason: 'The file contents do not match its type.' };
  const text = buf.toString('latin1');
  if (text.includes(EICAR)) return { clean: false, reason: 'This file was rejected by the security scan.' };
  if (actual === 'application/pdf' && PDF_ACTIVE.some((re) => re.test(text))) {
    return { clean: false, reason: 'PDFs with scripts, actions or embedded files are not accepted.' };
  }
  return { clean: true, reason: null };
}
