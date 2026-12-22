import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { config } from '../../config/env';
import { BusinessRuleError, NotFoundError } from '../../common/errors/app-errors';
import { apiBaseUrl, type LocalLinkPayload, type LocalUploadPayload, signLocalToken } from './local-tokens';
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

const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Files on the local disk under STORAGE_LOCAL_DIR (development, tests, single-server deployments).
 * Signed URLs point at the API: GET /files/:token streams a file, PUT /files/direct-uploads/:token
 * receives an upload or one multipart part (FilesController). Multipart parts wait under
 * .multipart/{uploadId}/ (outside every tenant prefix, since keys never start with a dot) until completion
 * concatenates them.
 */
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;
  private readonly root: string;

  constructor(root = config().STORAGE_LOCAL_DIR) {
    this.root = resolve(process.cwd(), root);
  }

  private path(key: string): string {
    const full = resolve(this.root, ...key.split('/'));
    if (!full.startsWith(this.root + sep)) throw new Error(`Storage key escapes root: ${key}`);
    return full;
  }

  private uploadDir(uploadId: string): string {
    if (!UPLOAD_ID.test(uploadId)) throw new NotFoundError('Upload');
    return resolve(this.root, '.multipart', uploadId);
  }

  async put(key: string, body: Buffer, options: PutOptions): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    await this.writeMeta(key, options);
  }

  private async writeMeta(key: string, options: PutOptions): Promise<void> {
    await writeFile(`${this.path(key)}.meta.json`, JSON.stringify({ contentType: options.contentType, metadata: options.metadata ?? {} }));
  }

  async getBuffer(key: string): Promise<Buffer> {
    try {
      return await readFile(this.path(key));
    } catch {
      throw new NotFoundError('File', 'The file could not be found.');
    }
  }

  async getStream(key: string): Promise<Readable> {
    const info = await this.head(key);
    if (!info) throw new NotFoundError('File', 'The file could not be found.');
    return createReadStream(this.path(key));
  }

  async head(key: string): Promise<ObjectInfo | null> {
    try {
      const s = await stat(this.path(key));
      if (!s.isFile()) return null;
      let contentType: string | undefined;
      try {
        contentType = (JSON.parse(await readFile(`${this.path(key)}.meta.json`, 'utf8')) as { contentType?: string }).contentType;
      } catch {
        contentType = undefined;
      }
      return { size: s.size, contentType };
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
    await rm(`${this.path(key)}.meta.json`, { force: true });
  }

  async signedDownloadUrl(key: string, options: ResolvedDownloadOptions): Promise<string> {
    const payload: LocalLinkPayload = { k: key, e: Math.floor(Date.now() / 1000) + options.expiresInSeconds, d: options.disposition, f: options.filename, t: options.contentType };
    return `${apiBaseUrl()}/files/${signLocalToken('files', payload)}`;
  }

  // ------------------------------------------------------------------ direct uploads

  async presignPut(key: string, options: PresignPutOptions): Promise<PresignedRequest> {
    const e = Math.floor(Date.now() / 1000) + options.expiresInSeconds;
    const payload: LocalUploadPayload = { k: key, e, m: options.contentLength, t: options.contentType, s: options.sha256Hex };
    return {
      method: 'PUT',
      url: `${apiBaseUrl()}/files/direct-uploads/${signLocalToken('uploads', payload)}`,
      headers: { 'Content-Type': options.contentType },
      expiresAt: new Date(e * 1000),
    };
  }

  async createMultipartUpload(key: string, options: PutOptions): Promise<string> {
    const uploadId = randomUUID();
    const dir = this.uploadDir(uploadId);
    await mkdir(dir, { recursive: true });
    await writeFile(resolve(dir, 'upload.json'), JSON.stringify({ key, contentType: options.contentType, metadata: options.metadata ?? {} }));
    return uploadId;
  }

  async presignPart(key: string, uploadId: string, partNo: number, options: PresignPartOptions): Promise<PresignedRequest> {
    await this.manifest(key, uploadId);
    const e = Math.floor(Date.now() / 1000) + options.expiresInSeconds;
    const payload: LocalUploadPayload = { k: key, e, m: options.maxBytes, u: uploadId, p: partNo };
    return { method: 'PUT', url: `${apiBaseUrl()}/files/direct-uploads/${signLocalToken('uploads', payload)}`, headers: {}, expiresAt: new Date(e * 1000) };
  }

  async listParts(key: string, uploadId: string): Promise<StoredPart[]> {
    await this.manifest(key, uploadId);
    const dir = this.uploadDir(uploadId);
    const parts: StoredPart[] = [];
    for (const name of await readdir(dir)) {
      const m = /^(\d{1,5})\.part$/.exec(name);
      if (!m) continue;
      const partNo = Number(m[1]);
      const s = await stat(resolve(dir, name));
      const etag = await readFile(resolve(dir, `${partNo}.etag`), 'utf8').catch(() => null);
      if (etag) parts.push({ partNo, size: s.size, etag });
    }
    return parts.sort((a, b) => a.partNo - b.partNo);
  }

  async completeMultipartUpload(key: string, uploadId: string, parts: CompletedPart[]): Promise<void> {
    const manifest = await this.manifest(key, uploadId);
    const stored = new Map((await this.listParts(key, uploadId)).map((p) => [p.partNo, p]));
    const dir = this.uploadDir(uploadId);
    const target = this.path(key);
    const temp = `${target}.${uploadId}.tmp`;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(temp, Buffer.alloc(0));
    try {
      for (const part of parts) {
        const have = stored.get(part.partNo);
        if (!have || have.etag !== part.etag) throw new BusinessRuleError('PART_MISSING', `Part ${part.partNo} has not been uploaded.`, { partNo: part.partNo });
        await appendFile(temp, await readFile(resolve(dir, `${part.partNo}.part`)));
      }
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
    await this.writeMeta(key, { contentType: manifest.contentType, metadata: manifest.metadata });
    await rm(dir, { recursive: true, force: true });
  }

  async abortMultipartUpload(_key: string, uploadId: string): Promise<void> {
    if (!UPLOAD_ID.test(uploadId)) return;
    await rm(this.uploadDir(uploadId), { recursive: true, force: true });
  }

  /**
   * Stores the body of a verified upload token (FilesController). Bytes beyond the token's limit, a
   * different Content-Type or a whole-object SHA-256 that does not match are rejected and nothing is kept,
   * mirroring S3's signed Content-Length, Content-Type and x-amz-checksum-sha256. Returns the ETag
   * (quoted MD5 hex, like S3) and size.
   */
  async receiveUpload(token: LocalUploadPayload, body: Readable | Buffer, contentType: string | undefined): Promise<{ etag: string; size: number }> {
    if (token.t && contentType?.split(';')[0].trim().toLowerCase() !== token.t.toLowerCase()) {
      throw new BusinessRuleError('CONTENT_TYPE_REJECTED', 'The upload must be sent with the Content-Type it was opened with.', { contentType: token.t });
    }
    let target: string;
    let manifestType: string | undefined;
    if (token.u) {
      const manifest = await this.manifest(token.k, token.u);
      manifestType = manifest.contentType;
      if (!token.p || token.p < 1 || token.p > 10_000) throw new NotFoundError('Upload part');
      target = resolve(this.uploadDir(token.u), `${token.p}.part`);
    } else {
      target = this.path(token.k);
      await mkdir(dirname(target), { recursive: true });
    }
    const temp = `${target}.${randomUUID()}.tmp`;
    const md5 = createHash('md5');
    const sha = createHash('sha256');
    let size = 0;
    const source: AsyncIterable<Buffer | Uint8Array> | Buffer[] = Buffer.isBuffer(body) ? [body] : body;
    const out = createWriteStream(temp);
    try {
      try {
        for await (const chunk of source) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buf.length;
          if (size > token.m) throw new BusinessRuleError('FILE_TOO_LARGE', 'The upload is larger than declared.', { maxBytes: token.m });
          md5.update(buf);
          sha.update(buf);
          if (!out.write(buf)) await once(out, 'drain');
        }
        out.end();
        await finished(out);
      } catch (err) {
        out.destroy();
        throw err;
      }
      if (size === 0) throw new BusinessRuleError('UPLOAD_EMPTY', 'The upload has no content.');
      if (!token.u && size !== token.m) throw new BusinessRuleError('SIZE_MISMATCH', 'The upload size does not match the declared size.', { expectedBytes: token.m, receivedBytes: size });
      if (token.s && sha.digest('hex') !== token.s) throw new BusinessRuleError('CHECKSUM_MISMATCH', 'The upload does not match the declared SHA-256.');
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
    const etag = `"${md5.digest('hex')}"`;
    if (token.u) await writeFile(resolve(this.uploadDir(token.u), `${token.p}.etag`), etag);
    else await this.writeMeta(token.k, { contentType: token.t ?? manifestType ?? 'application/octet-stream' });
    return { etag, size };
  }

  private async manifest(key: string, uploadId: string): Promise<{ key: string; contentType: string; metadata: Record<string, string> }> {
    try {
      const m = JSON.parse(await readFile(resolve(this.uploadDir(uploadId), 'upload.json'), 'utf8')) as { key: string; contentType: string; metadata: Record<string, string> };
      if (m.key !== key) throw new Error('key mismatch');
      return m;
    } catch {
      throw new NotFoundError('Upload', 'The upload could not be found or has been closed.');
    }
  }
}
