import type { Readable } from 'node:stream';

export interface PutOptions {
  contentType: string;
  /** Stored alongside the object where the driver supports it (S3 metadata). */
  metadata?: Record<string, string>;
}

export interface ObjectInfo {
  size: number;
  contentType?: string;
}

export interface DownloadUrlOptions {
  expiresInSeconds?: number;
  /** Suggested file name for the browser. */
  filename?: string;
  disposition?: 'inline' | 'attachment';
  contentType?: string;
}

export type ResolvedDownloadOptions = Required<Pick<DownloadUrlOptions, 'expiresInSeconds' | 'disposition'>> & DownloadUrlOptions;

/** A request the client sends straight to storage (S3) or to the API's local upload endpoint. */
export interface PresignedRequest {
  method: 'PUT';
  url: string;
  /** Headers the client must send exactly as given (they are part of the signature). */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface PresignPutOptions {
  contentType: string;
  /** Exact object size; S3 signs Content-Length, the local endpoint rejects anything larger. */
  contentLength: number;
  /** SHA-256 of the whole object (hex); storage rejects bytes that do not match. */
  sha256Hex?: string;
  expiresInSeconds: number;
}

export interface PresignPartOptions {
  /** Largest accepted part (the session part size). */
  maxBytes: number;
  expiresInSeconds: number;
}

export interface StoredPart {
  partNo: number;
  size: number;
  etag: string;
}

export interface CompletedPart {
  partNo: number;
  etag: string;
}

export interface StorageDriver {
  readonly name: 'local' | 's3';
  put(key: string, body: Buffer, options: PutOptions): Promise<void>;
  getBuffer(key: string): Promise<Buffer>;
  getStream(key: string): Promise<Readable>;
  head(key: string): Promise<ObjectInfo | null>;
  delete(key: string): Promise<void>;
  signedDownloadUrl(key: string, options: ResolvedDownloadOptions): Promise<string>;

  /** Signed single-request upload of a whole object. */
  presignPut(key: string, options: PresignPutOptions): Promise<PresignedRequest>;
  /** Starts a multipart upload; returns the storage upload id. */
  createMultipartUpload(key: string, options: PutOptions): Promise<string>;
  /** Signed upload of one part (1-10000) of a multipart upload. */
  presignPart(key: string, uploadId: string, partNo: number, options: PresignPartOptions): Promise<PresignedRequest>;
  /** Parts storage holds for the upload, ascending by part number (resume after a dropped connection). */
  listParts(key: string, uploadId: string): Promise<StoredPart[]>;
  /** Joins the parts (ascending, contiguous from 1) into the object. */
  completeMultipartUpload(key: string, uploadId: string, parts: CompletedPart[]): Promise<void>;
  /** Discards a multipart upload and its parts. Unknown upload ids are ignored. */
  abortMultipartUpload(key: string, uploadId: string): Promise<void>;
}
