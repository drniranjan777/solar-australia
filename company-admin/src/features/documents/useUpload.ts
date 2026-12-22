import { useRef, useState } from 'react';
import { newIdempotencyKey, useUploadDocument, type JobDocumentDetailResponse, type UploadDocumentInput } from './api';
import { uploadErrorMessage } from './labels';

export interface UploadProgress {
  sent: number;
  total: number;
}

/**
 * One upload intent with progress and error copy. A retry after "Upload interrupted" reuses the same
 * idempotency key, so the server resumes the same upload session instead of starting over.
 */
export function useDocumentUpload(jobId: string, limits: { maxBytes: number; allowedMimeTypes: readonly string[] }) {
  const mutation = useUploadDocument(jobId);
  const key = useRef<{ file: File; key: string } | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (input: UploadDocumentInput): Promise<JobDocumentDetailResponse | null> => {
    if (!key.current || key.current.file !== input.file) key.current = { file: input.file, key: newIdempotencyKey() };
    setError(null);
    setProgress({ sent: 0, total: input.file.size });
    try {
      const result = await mutation.mutateAsync({ input, idempotencyKey: key.current.key, onProgress: (sent, total) => setProgress({ sent, total }) });
      key.current = null;
      return result;
    } catch (e) {
      setError(uploadErrorMessage(e, limits));
      return null;
    } finally {
      setProgress(null);
    }
  };

  return { start, progress, error, setError, pending: mutation.isPending };
}
