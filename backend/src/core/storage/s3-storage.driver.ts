import type { S3Client } from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import { config } from '../../config/env';
import { NotFoundError } from '../../common/errors/app-errors';
import type {
  CompletedPart,
  ObjectInfo,
  PresignedRequest,
  PresignPartOptions,
  PresignPutOptions,
  PutOptions,
  ResolvedDownloadOptions,
  StorageDriver,
  StoredPart,
} from './storage.types';

export interface S3DriverOptions {
  bucket?: string;
  /** Injected client (tests); otherwise built from S3_REGION, S3_ENDPOINT and S3_FORCE_PATH_STYLE. */
  client?: S3Client;
}

/**
 * Private S3 bucket (production). Objects are encrypted at rest (SSE-S3) and only reached through
 * short-lived presigned URLs. Presigned uploads sign Content-Type and, for single PUTs, Content-Length
 * and x-amz-checksum-sha256, so S3 itself refuses bytes other than those declared. The SDK is loaded on
 * first use, so the local driver needs no AWS packages at run time.
 */
export class S3StorageDriver implements StorageDriver {
  readonly name = 's3' as const;
  private clientPromise?: Promise<S3Client>;
  private readonly bucket: string;

  constructor(private readonly options: S3DriverOptions = {}) {
    const bucket = options.bucket ?? config().S3_BUCKET;
    if (!bucket) throw new Error('S3_BUCKET is required when STORAGE_DRIVER=s3');
    this.bucket = bucket;
    if (options.client) this.clientPromise = Promise.resolve(options.client);
  }

  private client(): Promise<S3Client> {
    if (!this.clientPromise) {
      this.clientPromise = import('@aws-sdk/client-s3').then(({ S3Client }) => {
        const cfg = config();
        return new S3Client({
          region: cfg.S3_REGION,
          endpoint: cfg.S3_ENDPOINT || undefined,
          forcePathStyle: cfg.S3_FORCE_PATH_STYLE,
          // Checksums are requested explicitly; default CRC32 headers would break presigned browser uploads.
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED',
        });
      });
    }
    return this.clientPromise;
  }

  private async sign(
    command: import('@aws-sdk/client-s3').GetObjectCommand | import('@aws-sdk/client-s3').PutObjectCommand | import('@aws-sdk/client-s3').UploadPartCommand,
    expiresIn: number,
    unhoistable: string[] = [],
  ): Promise<string> {
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    type Signable = Parameters<typeof getSignedUrl>[1];
    return getSignedUrl(await this.client(), command as unknown as Signable, {
      expiresIn,
      unhoistableHeaders: new Set(unhoistable),
      signableHeaders: new Set(['content-type', 'content-length']),
    });
  }

  async put(key: string, body: Buffer, options: PutOptions): Promise<void> {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (
      await this.client()
    ).send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        Metadata: options.metadata,
        ServerSideEncryption: 'AES256',
        ChecksumAlgorithm: 'SHA256',
      }),
    );
  }

  async getBuffer(key: string): Promise<Buffer> {
    const stream = await this.getStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
  }

  async getStream(key: string): Promise<Readable> {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const out = await (await this.client()).send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return out.Body as Readable;
    } catch (err) {
      if ((err as { name?: string }).name === 'NoSuchKey') throw new NotFoundError('File', 'The file could not be found.');
      throw err;
    }
  }

  async head(key: string): Promise<ObjectInfo | null> {
    const { HeadObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const out = await (await this.client()).send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(out.ContentLength ?? 0), contentType: out.ContentType };
    } catch (err) {
      const name = (err as { name?: string }).name;
      if (name === 'NotFound' || name === 'NoSuchKey') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.client()).send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async signedDownloadUrl(key: string, options: ResolvedDownloadOptions): Promise<string> {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    const disposition = options.filename ? `${options.disposition}; filename="${options.filename.replace(/["\\\r\n]/g, '_')}"` : options.disposition;
    return this.sign(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition, ResponseContentType: options.contentType }),
      options.expiresInSeconds,
    );
  }

  // ------------------------------------------------------------------ direct uploads

  async presignPut(key: string, options: PresignPutOptions): Promise<PresignedRequest> {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    const headers: Record<string, string> = { 'Content-Type': options.contentType, 'x-amz-server-side-encryption': 'AES256' };
    const unhoistable = ['x-amz-server-side-encryption'];
    let checksum: string | undefined;
    if (options.sha256Hex) {
      checksum = Buffer.from(options.sha256Hex, 'hex').toString('base64');
      headers['x-amz-checksum-sha256'] = checksum;
      unhoistable.push('x-amz-checksum-sha256');
    }
    const url = await this.sign(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: options.contentType,
        ContentLength: options.contentLength,
        ServerSideEncryption: 'AES256',
        ChecksumSHA256: checksum,
      }),
      options.expiresInSeconds,
      unhoistable,
    );
    return { method: 'PUT', url, headers, expiresAt: new Date(Date.now() + options.expiresInSeconds * 1000) };
  }

  async createMultipartUpload(key: string, options: PutOptions): Promise<string> {
    const { CreateMultipartUploadCommand } = await import('@aws-sdk/client-s3');
    const out = await (
      await this.client()
    ).send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: options.contentType, Metadata: options.metadata, ServerSideEncryption: 'AES256' }));
    if (!out.UploadId) throw new Error('S3 did not return an upload id');
    return out.UploadId;
  }

  async presignPart(key: string, uploadId: string, partNo: number, options: PresignPartOptions): Promise<PresignedRequest> {
    const { UploadPartCommand } = await import('@aws-sdk/client-s3');
    const url = await this.sign(new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: partNo }), options.expiresInSeconds);
    return { method: 'PUT', url, headers: {}, expiresAt: new Date(Date.now() + options.expiresInSeconds * 1000) };
  }

  async listParts(key: string, uploadId: string): Promise<StoredPart[]> {
    const { ListPartsCommand } = await import('@aws-sdk/client-s3');
    const client = await this.client();
    const parts: StoredPart[] = [];
    let marker: string | undefined;
    try {
      for (;;) {
        const out = await client.send(new ListPartsCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
        for (const p of out.Parts ?? []) if (p.PartNumber && p.ETag) parts.push({ partNo: p.PartNumber, size: Number(p.Size ?? 0), etag: p.ETag });
        if (!out.IsTruncated || !out.NextPartNumberMarker) break;
        marker = out.NextPartNumberMarker;
      }
    } catch (err) {
      if ((err as { name?: string }).name === 'NoSuchUpload') throw new NotFoundError('Upload', 'The upload could not be found or has been closed.');
      throw err;
    }
    return parts.sort((a, b) => a.partNo - b.partNo);
  }

  async completeMultipartUpload(key: string, uploadId: string, parts: CompletedPart[]): Promise<void> {
    const { CompleteMultipartUploadCommand } = await import('@aws-sdk/client-s3');
    await (
      await this.client()
    ).send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNo, ETag: p.etag })) },
      }),
    );
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    const { AbortMultipartUploadCommand } = await import('@aws-sdk/client-s3');
    try {
      await (await this.client()).send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }));
    } catch (err) {
      if ((err as { name?: string }).name !== 'NoSuchUpload') throw err;
    }
  }
}
