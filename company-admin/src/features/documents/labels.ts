import { isApiError } from '@solara/api-client';
import { formatFileSize } from '@solara/ui';
import type { DocumentGroup, DocumentListGroup, ReviewFilter, ReviewOutcome } from './api';

export const GROUP_LABELS: Record<DocumentGroup, string> = { coes: 'CES form', stc_form: 'STC form', other: 'Other' };

export const LIST_TABS: ReadonlyArray<{ id: DocumentListGroup; label: string }> = [
  { id: 'all', label: 'All files' },
  { id: 'coes', label: 'CES form' },
  { id: 'stc_form', label: 'STC form' },
  { id: 'other', label: 'Other' },
];

export const REVIEW_OUTCOME_LABELS: Record<ReviewOutcome, string> = { pending: 'Pending', accepted: 'Accepted', returned: 'Returned' };

export const REVIEW_FILTER_OPTIONS: ReadonlyArray<{ value: ReviewFilter; label: string }> = [
  { value: 'current', label: 'All review states' },
  { value: 'pending', label: 'Pending' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'returned', label: 'Returned' },
  { value: 'scanning', label: 'Scanning' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'superseded', label: 'Superseded' },
  { value: 'all', label: 'All, including superseded' },
];

/** Panel title of C34 per group. */
export function recordTitle(group: DocumentGroup): string {
  return group === 'coes' ? 'External COES record' : group === 'stc_form' ? 'STC form record' : 'Document record';
}

/** State adjective for the C17 alert ("Victorian" for VIC); null when the site has no state. */
const STATE_ADJECTIVES: Record<string, string> = {
  VIC: 'Victorian',
  NSW: 'New South Wales',
  QLD: 'Queensland',
  SA: 'South Australian',
  WA: 'Western Australian',
  TAS: 'Tasmanian',
  NT: 'Northern Territory',
  ACT: 'ACT',
};
export function stateAdjective(state: string | null): string | null {
  return state ? (STATE_ADJECTIVES[state] ?? state) : null;
}

/** "PDF, JPG or PNG" from MIME types. */
export function describeTypes(mimeTypes: readonly string[]): string {
  const names = mimeTypes.map((m) => (m === 'application/pdf' ? 'PDF' : m === 'image/jpeg' ? 'JPG' : m === 'image/png' ? 'PNG' : m.split('/')[1]?.toUpperCase() ?? m));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

/** Spec copy for upload failures (C17 states). */
export function uploadErrorMessage(e: unknown, limits: { maxBytes: number; allowedMimeTypes: readonly string[] }): string {
  if (isApiError(e)) {
    if (e.code === 'CONTENT_TYPE_REJECTED' || e.code === 'CONTENT_TYPE_MISMATCH') return `Upload a ${describeTypes(limits.allowedMimeTypes)} file.`;
    if (e.code === 'FILE_TOO_LARGE') return `Files must be ${formatFileSize(limits.maxBytes)} or smaller.`;
    if (e.code === 'DUPLICATE_FILE') {
      const d = e.details as { fileName?: string; versionLabel?: string } | undefined;
      return d?.fileName ? `This file is already on the job as ${d.fileName} (${d.versionLabel}).` : e.message;
    }
    if (e.code === 'NETWORK_ERROR') return 'Upload interrupted. Try again.';
    return e.message;
  }
  if (e instanceof Error && e.name === 'UploadInterruptedError') return e.message;
  return 'Upload interrupted. Try again.';
}
