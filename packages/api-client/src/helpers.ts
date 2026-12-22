import type { ApiClient } from './client';
import { ApiError, toApiError, isAbortError } from './errors';
import type { Query } from './request';

/**
 * Resolves the `data` of an openapi-fetch call, or throws `ApiError` (network failures included).
 *
 * ```ts
 * const job = await unwrap(client.http.GET('/api/v1/jobs/{jobId}', { params: { path: { jobId } } }));
 * ```
 */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response };
  try {
    result = await p;
  } catch (e) {
    if (isAbortError(e)) throw e;
    throw toApiError(e);
  }
  const { response } = result;
  if (!response.ok) throw ApiError.fromBody(response.status, result.error, response.headers);
  return result.data as T;
}

/** One key per user intent; reuse it when retrying the same intent (CONVENTIONS §2.1). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

function sanitiseFilename(name: string): string | null {
  // Keep the last path segment only and drop control characters.
  const base = name.split(/[\\/]/).pop() ?? '';
  // Control characters are stripped on purpose.
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : null;
}

/** Filename from a `Content-Disposition` header (RFC 6266: `filename*` wins over `filename`). */
export function filenameFromContentDisposition(header: string | null | undefined): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*([^';]*)'[^']*'([^;]+)/i.exec(header);
  if (extended?.[2]) {
    try {
      const decoded = decodeURIComponent(extended[2].trim().replace(/^"(.*)"$/, '$1'));
      const name = sanitiseFilename(decoded);
      if (name) return name;
    } catch {
      // Malformed percent-encoding: fall back to the plain parameter.
    }
  }
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/i.exec(header);
  if (plain) {
    const value = plain[1] !== undefined ? plain[1].replace(/\\(.)/g, '$1') : (plain[2] ?? '').trim();
    return sanitiseFilename(value);
  }
  return null;
}

/** Saves a blob through a temporary object URL and a hidden download link. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Some browsers start the download asynchronously; revoke once it has begun.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Authenticated GET of a CSV/PDF export, saved under the `Content-Disposition` filename
 * (else `fallbackName`, else the last path segment). Throws `ApiError` on failure.
 */
export async function downloadExport(
  client: Pick<ApiClient, 'raw'>,
  path: string,
  query?: Query,
  fallbackName?: string,
): Promise<void> {
  const response = await client.raw(path, { method: 'GET', query, headers: { Accept: '*/*' } });
  if (!response.ok) throw await ApiError.fromResponse(response);
  const blob = await response.blob();
  const lastSegment = path.split('?')[0]?.split('/').filter(Boolean).pop();
  const filename =
    filenameFromContentDisposition(response.headers.get('Content-Disposition')) ??
    (fallbackName ? sanitiseFilename(fallbackName) : null) ??
    (lastSegment ? sanitiseFilename(lastSegment) : null) ??
    'download';
  saveBlob(blob, filename);
}

/** Opens a short-lived signed download URL (`{ url, expiresAt }` responses) in a new tab without an opener. */
export function openSignedUrl(url: string): void {
  const parsed = new URL(url, window.location.href);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ApiError({ status: 0, code: 'INVALID_DOWNLOAD_URL', message: "This download link isn't valid. Try again." });
  }
  const link = document.createElement('a');
  link.href = parsed.toString();
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
