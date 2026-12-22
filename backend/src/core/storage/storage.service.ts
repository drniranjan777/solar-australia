import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { config } from '../../config/env';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { sha256Hex } from '../../common/utils/crypto';
import { contentTypeMatches, normaliseContentType, SNIFF_BYTES, sniffContentType } from './content-type';
import { LocalStorageDriver } from './local-storage.driver';
import { type LocalLinkPayload, type LocalUploadPayload, verifyLocalToken } from './local-tokens';
import { S3StorageDriver } from './s3-storage.driver';
import type {
  CompletedPart,
  DownloadUrlOptions,
  ObjectInfo,
  PresignedRequest,
  PutOptions,
  StorageDriver,
  StoredPart,
} from './storage.types';

export type {
  CompletedPart,
  DownloadUrlOptions,
  ObjectInfo,
  PresignedRequest,
  PresignPartOptions,
  PresignPutOptions,
  PutOptions,
  StorageDriver,
  StoredPart,
} from './storage.types';
export type { LocalLinkPayload, LocalUploadPayload } from './local-tokens';

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,511}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Longest signed URL the service issues (S3 SigV4 allows at most seven days). */
export const MAX_SIGNED_URL_SECONDS = 7 * 24 * 3600;
/** Multipart limits of the object store (S3): 1-10,000 parts, every part but the last at least 5 MiB. */
export const MAX_PARTS = 10_000;
export const MIN_PART_BYTES = 5 * 1024 * 1024;
export const MAX_PART_BYTES = 5 * 1024 * 1024 * 1024;

export function assertSafeKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.includes('..') || key.includes('//')) throw new Error(`Unsafe storage key: ${key}`);
}

/** Result of reading a stored object back: what is actually there, never what the client claimed. */
export interface ObjectInspection {
  size: number;
  sha256: string;
  /** Type detected from the first bytes (content-type.ts), or null when not a supported type. */
  detectedContentType: string | null;
}

export interface VerifyExpectations {
  expectedBytes: number;
  expectedSha256: string;
  declaredContentType: string;
  /** Types allowed for the purpose (setting lists); empty or omitted = only the declared type. */
  allowedContentTypes?: readonly string[];
}

export type VerifyFailure = 'SIZE_MISMATCH' | 'CHECKSUM_MISMATCH' | 'CONTENT_TYPE_REJECTED' | 'PART_MISSING';

export type VerifyResult = ({ ok: true } | { ok: false; errorCode: VerifyFailure; message: string }) & { inspection: ObjectInspection | null };

/**
 * Object storage for evidence, signatures, documents and generated packs (BRD p13: private storage,
 * short-lived signed links, tenant-prefixed keys). Keys always start with the tenant: companies/{id}/...
 *
 * Direct uploads: presignPut (one request) or createMultipartUpload + presignPart + completeMultipart
 * (resumable); then verifyObject reads the object back and checks size, SHA-256 and magic-byte type.
 * Upload sessions (upload_sessions rows) are handled by UploadSessionsService. See README.md.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private driverInstance?: StorageDriver;

  /** Key builder keeping every tenant's files under its own prefix. */
  static companyKey(companyId: string, ...parts: string[]): string {
    const key = ['companies', companyId, ...parts].join('/');
    assertSafeKey(key);
    return key;
  }

  static platformKey(...parts: string[]): string {
    const key = ['platform', ...parts].join('/');
    assertSafeKey(key);
    return key;
  }

  /** Refuses a key outside the tenant's prefix (defence in depth before signing or reading). */
  static assertTenantKey(companyId: string, key: string): void {
    assertSafeKey(key);
    if (!key.startsWith(`companies/${companyId}/`)) throw new ForbiddenError('This file belongs to another company.', 'TENANT_KEY_MISMATCH');
  }

  get driver(): StorageDriver {
    if (!this.driverInstance) {
      const cfg = config();
      this.driverInstance = cfg.STORAGE_DRIVER === 's3' ? new S3StorageDriver() : new LocalStorageDriver();
      this.logger.log(`Storage driver: ${this.driverInstance.name}`);
    }
    return this.driverInstance;
  }

  /** Replaces the driver (tests of the S3 contract with an injected client). */
  useDriver(driver: StorageDriver): void {
    this.driverInstance = driver;
  }

  /** Stores bytes and returns their SHA-256 (hex) and size. */
  async put(key: string, body: Buffer, options: PutOptions): Promise<{ sha256: string; size: number }> {
    assertSafeKey(key);
    await this.driver.put(key, body, options);
    return { sha256: sha256Hex(body), size: body.length };
  }

  async getBuffer(key: string): Promise<Buffer> {
    assertSafeKey(key);
    return this.driver.getBuffer(key);
  }

  async getStream(key: string): Promise<Readable> {
    assertSafeKey(key);
    return this.driver.getStream(key);
  }

  async head(key: string): Promise<ObjectInfo | null> {
    assertSafeKey(key);
    return this.driver.head(key);
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.driver.delete(key);
  }

  /** Short-lived download link; callers must check access and log it in file_access_log first. */
  async signedDownloadUrl(key: string, options: DownloadUrlOptions = {}): Promise<{ url: string; expiresAt: Date }> {
    assertSafeKey(key);
    const expiresInSeconds = clampTtl(options.expiresInSeconds ?? config().SIGNED_URL_TTL_SECONDS);
    const url = await this.driver.signedDownloadUrl(key, { ...options, expiresInSeconds, disposition: options.disposition ?? 'attachment' });
    return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) };
  }

  // ------------------------------------------------------------------ direct uploads

  /**
   * Signed single-request upload. The client sends the bytes with the returned method, URL and headers;
   * storage rejects a different size, type or (when given) SHA-256.
   */
  async presignPut(key: string, options: { contentType: string; contentLength: number; sha256Hex?: string; expiresInSeconds: number }): Promise<PresignedRequest> {
    assertSafeKey(key);
    if (!Number.isSafeInteger(options.contentLength) || options.contentLength <= 0) throw new Error('contentLength must be a positive integer');
    if (options.sha256Hex !== undefined && !SHA256_HEX.test(options.sha256Hex)) throw new Error('sha256Hex must be 64 lower-case hex characters');
    return this.driver.presignPut(key, { ...options, contentType: normaliseContentType(options.contentType), expiresInSeconds: clampTtl(options.expiresInSeconds) });
  }

  async createMultipartUpload(key: string, options: PutOptions): Promise<string> {
    assertSafeKey(key);
    return this.driver.createMultipartUpload(key, { ...options, contentType: normaliseContentType(options.contentType) });
  }

  async presignPart(key: string, uploadId: string, partNo: number, options: { maxBytes: number; expiresInSeconds: number }): Promise<PresignedRequest> {
    assertSafeKey(key);
    if (!Number.isInteger(partNo) || partNo < 1 || partNo > MAX_PARTS) throw new Error(`partNo must be 1-${MAX_PARTS}`);
    return this.driver.presignPart(key, uploadId, partNo, { maxBytes: options.maxBytes, expiresInSeconds: clampTtl(options.expiresInSeconds) });
  }

  async listParts(key: string, uploadId: string): Promise<StoredPart[]> {
    assertSafeKey(key);
    return this.driver.listParts(key, uploadId);
  }

  async completeMultipartUpload(key: string, uploadId: string, parts: CompletedPart[]): Promise<void> {
    assertSafeKey(key);
    const sorted = [...parts].sort((a, b) => a.partNo - b.partNo);
    sorted.forEach((p, i) => {
      if (p.partNo !== i + 1) throw new Error('Parts must be numbered 1..n without gaps');
    });
    await this.driver.completeMultipartUpload(key, uploadId, sorted);
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    assertSafeKey(key);
    await this.driver.abortMultipartUpload(key, uploadId);
  }

  /** Reads the stored object once: size, SHA-256 and the type its first bytes show. Null when missing. */
  async inspectObject(key: string): Promise<ObjectInspection | null> {
    assertSafeKey(key);
    if (!(await this.driver.head(key))) return null;
    const stream = await this.driver.getStream(key);
    const hash = createHash('sha256');
    let size = 0;
    let head = Buffer.alloc(0);
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      if (head.length < SNIFF_BYTES) head = Buffer.concat([head, buf.subarray(0, SNIFF_BYTES - head.length)]);
      hash.update(buf);
      size += buf.length;
    }
    return { size, sha256: hash.digest('hex'), detectedContentType: sniffContentType(head) };
  }

  /**
   * Upload completion check (BRD p8-p9, T05): the stored object must have the declared size, the
   * device's SHA-256 and a magic-byte type equal to the declared type and allowed for the purpose.
   */
  async verifyObject(key: string, expect: VerifyExpectations): Promise<VerifyResult> {
    const inspection = await this.inspectObject(key);
    if (!inspection) return { ok: false, errorCode: 'PART_MISSING', message: 'The file has not been uploaded.', inspection };
    if (inspection.size !== expect.expectedBytes) {
      return { ok: false, errorCode: 'SIZE_MISMATCH', message: `The file is ${inspection.size} bytes; ${expect.expectedBytes} were declared.`, inspection };
    }
    if (inspection.sha256 !== expect.expectedSha256.toLowerCase()) {
      return { ok: false, errorCode: 'CHECKSUM_MISMATCH', message: 'The file does not match the SHA-256 computed on the device.', inspection };
    }
    const allowed = expect.allowedContentTypes?.length ? expect.allowedContentTypes : [expect.declaredContentType];
    if (!contentTypeMatches(expect.declaredContentType, inspection.detectedContentType) || !allowed.some((t) => contentTypeMatches(t, inspection.detectedContentType))) {
      return {
        ok: false,
        errorCode: 'CONTENT_TYPE_REJECTED',
        message: inspection.detectedContentType
          ? `The file content is ${inspection.detectedContentType}, not an accepted ${expect.declaredContentType} file.`
          : 'The file content is not an accepted file type.',
        inspection,
      };
    }
    return { ok: true, inspection };
  }

  // ------------------------------------------------------------------ local driver endpoints

  /** Verifies a local-driver download token (FilesController GET /files/:token). */
  verifyLocalLink(token: string): LocalLinkPayload {
    const payload = verifyLocalToken<LocalLinkPayload>('files', token);
    assertSafeKey(payload.k);
    return payload;
  }

  /** Stores a local-driver direct upload (FilesController PUT /files/direct-uploads/:token). */
  async receiveLocalUpload(token: string, body: Readable | Buffer, contentType: string | undefined): Promise<{ etag: string; size: number }> {
    const driver = this.driver;
    if (!(driver instanceof LocalStorageDriver)) throw new NotFoundError('Link', 'This upload link is not valid.');
    const payload = verifyLocalToken<LocalUploadPayload>('uploads', token);
    assertSafeKey(payload.k);
    return driver.receiveUpload(payload, body, contentType);
  }
}

function clampTtl(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 1) return 1;
  return Math.min(Math.floor(seconds), MAX_SIGNED_URL_SECONDS);
}
