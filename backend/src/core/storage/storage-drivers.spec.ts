import { S3Client } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { overrideConfig } from '../../config/env';
import { LocalStorageDriver } from './local-storage.driver';
import { S3StorageDriver } from './s3-storage.driver';
import { StorageService } from './storage.service';
import type { PresignedRequest, StorageDriver } from './storage.types';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const md5 = (b: Buffer): string => `"${createHash('md5').update(b).digest('hex')}"`;
/** A JPEG header followed by filler: passes magic-byte detection. */
const jpeg = (size: number): Buffer => {
  const b = Buffer.alloc(size, 7);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  return b;
};

/** In-memory S3 behind a real S3Client (so presigning runs the real SigV4 code, offline). */
class FakeS3 {
  readonly objects = new Map<string, { body: Buffer; contentType?: string }>();
  readonly uploads = new Map<string, { key: string; contentType?: string; parts: Map<number, Buffer> }>();
  readonly client = new S3Client({ region: 'ap-southeast-2', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-example' } });

  constructor() {
    (this.client as unknown as { send: (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => Promise<unknown> }).send = async (cmd) =>
      this.handle(cmd.constructor.name, cmd.input);
  }

  private notFound(name: string): Error {
    return Object.assign(new Error(name), { name });
  }

  private async handle(command: string, input: Record<string, unknown>): Promise<unknown> {
    const key = input.Key as string;
    switch (command) {
      case 'PutObjectCommand':
        this.objects.set(key, { body: input.Body as Buffer, contentType: input.ContentType as string });
        return {};
      case 'HeadObjectCommand': {
        const o = this.objects.get(key);
        if (!o) throw this.notFound('NotFound');
        return { ContentLength: o.body.length, ContentType: o.contentType };
      }
      case 'GetObjectCommand': {
        const o = this.objects.get(key);
        if (!o) throw this.notFound('NoSuchKey');
        return { Body: Readable.from([o.body.subarray(0, 3), o.body.subarray(3)]) };
      }
      case 'DeleteObjectCommand':
        this.objects.delete(key);
        return {};
      case 'CreateMultipartUploadCommand': {
        const id = randomUUID();
        this.uploads.set(id, { key, contentType: input.ContentType as string, parts: new Map() });
        return { UploadId: id };
      }
      case 'ListPartsCommand': {
        const u = this.uploads.get(input.UploadId as string);
        if (!u) throw this.notFound('NoSuchUpload');
        return { Parts: [...u.parts].map(([n, b]) => ({ PartNumber: n, ETag: md5(b), Size: b.length })), IsTruncated: false };
      }
      case 'CompleteMultipartUploadCommand': {
        const u = this.uploads.get(input.UploadId as string);
        if (!u) throw this.notFound('NoSuchUpload');
        const parts = (input.MultipartUpload as { Parts: Array<{ PartNumber: number; ETag: string }> }).Parts;
        const body = Buffer.concat(
          parts.map((p) => {
            const b = u.parts.get(p.PartNumber);
            if (!b || md5(b) !== p.ETag) throw this.notFound('InvalidPart');
            return b;
          }),
        );
        this.objects.set(u.key, { body, contentType: u.contentType });
        this.uploads.delete(input.UploadId as string);
        return {};
      }
      case 'AbortMultipartUploadCommand':
        if (!this.uploads.delete(input.UploadId as string)) throw this.notFound('NoSuchUpload');
        return {};
      default:
        throw new Error(`FakeS3: ${command} not implemented`);
    }
  }

  /** What S3 does when a client sends a presigned PUT (single object or one part). */
  receive(req: PresignedRequest, body: Buffer): string {
    const url = new URL(req.url);
    const key = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const uploadId = url.searchParams.get('uploadId');
    if (uploadId) {
      const u = this.uploads.get(uploadId);
      if (!u) throw new Error('NoSuchUpload');
      u.parts.set(Number(url.searchParams.get('partNumber')), body);
    } else {
      const expected = req.headers['x-amz-checksum-sha256'];
      if (expected && expected !== createHash('sha256').update(body).digest('base64')) throw new Error('BadDigest');
      this.objects.set(key, { body, contentType: req.headers['Content-Type'] });
    }
    return md5(body);
  }
}

interface Harness {
  name: string;
  service: StorageService;
  driver: StorageDriver;
  send(req: PresignedRequest, body: Buffer): Promise<string>;
  cleanup(): void;
}

function localHarness(): Harness {
  const dir = mkdtempSync(join(tmpdir(), 'solara-storage-'));
  const driver = new LocalStorageDriver(dir);
  const service = new StorageService();
  service.useDriver(driver);
  return {
    name: 'local',
    service,
    driver,
    async send(req, body) {
      const token = req.url.split('/files/direct-uploads/')[1];
      return (await service.receiveLocalUpload(token, Readable.from([body]), req.headers['Content-Type'])).etag;
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function s3Harness(): Harness & { fake: FakeS3 } {
  const fake = new FakeS3();
  const driver = new S3StorageDriver({ bucket: 'solara-test', client: fake.client });
  const service = new StorageService();
  service.useDriver(driver);
  return { name: 's3', service, driver, fake, send: async (req, body) => fake.receive(req, body), cleanup: () => undefined };
}

beforeAll(() => {
  overrideConfig({ NODE_ENV: 'test', APP_ENV: 'test', PUBLIC_API_URL: 'http://api.test', API_PREFIX: 'api/v1' });
});

describe.each([['local', localHarness], ['s3', s3Harness]] as const)('storage driver contract: %s', (_name, make) => {
  let h: Harness;
  beforeEach(() => {
    h = make();
  });
  afterEach(() => h.cleanup());

  it('stores, reads, inspects and deletes an object', async () => {
    const key = StorageService.companyKey(COMPANY, 'docs', 'a.jpg');
    const body = jpeg(1000);
    expect(await h.service.put(key, body, { contentType: 'image/jpeg' })).toEqual({ sha256: sha(body), size: 1000 });
    expect(await h.service.head(key)).toMatchObject({ size: 1000 });
    expect((await h.service.getBuffer(key)).equals(body)).toBe(true);
    expect(await h.service.inspectObject(key)).toEqual({ size: 1000, sha256: sha(body), detectedContentType: 'image/jpeg' });
    await h.service.delete(key);
    expect(await h.service.head(key)).toBeNull();
    expect(await h.service.inspectObject(key)).toBeNull();
  });

  it('accepts a single signed PUT and verifies size, SHA-256 and magic bytes', async () => {
    const key = StorageService.companyKey(COMPANY, 'uploads', 'evidence', randomUUID());
    const body = jpeg(4096);
    const req = await h.service.presignPut(key, { contentType: 'image/jpeg', contentLength: body.length, sha256Hex: sha(body), expiresInSeconds: 900 });
    expect(req.method).toBe('PUT');
    expect(req.headers['Content-Type']).toBe('image/jpeg');
    expect(req.expiresAt.getTime()).toBeGreaterThan(Date.now() + 800_000);
    await h.send(req, body);
    const ok = await h.service.verifyObject(key, { expectedBytes: body.length, expectedSha256: sha(body), declaredContentType: 'image/jpeg', allowedContentTypes: ['image/jpeg', 'image/heic'] });
    expect(ok).toMatchObject({ ok: true, inspection: { size: 4096, detectedContentType: 'image/jpeg' } });

    const wrongType = await h.service.verifyObject(key, { expectedBytes: body.length, expectedSha256: sha(body), declaredContentType: 'image/png' });
    expect(wrongType).toMatchObject({ ok: false, errorCode: 'CONTENT_TYPE_REJECTED' });
    const notAllowed = await h.service.verifyObject(key, { expectedBytes: body.length, expectedSha256: sha(body), declaredContentType: 'image/jpeg', allowedContentTypes: ['image/png'] });
    expect(notAllowed).toMatchObject({ ok: false, errorCode: 'CONTENT_TYPE_REJECTED' });
    const wrongHash = await h.service.verifyObject(key, { expectedBytes: body.length, expectedSha256: '0'.repeat(64), declaredContentType: 'image/jpeg' });
    expect(wrongHash).toMatchObject({ ok: false, errorCode: 'CHECKSUM_MISMATCH' });
    const wrongSize = await h.service.verifyObject(key, { expectedBytes: 1, expectedSha256: sha(body), declaredContentType: 'image/jpeg' });
    expect(wrongSize).toMatchObject({ ok: false, errorCode: 'SIZE_MISMATCH' });
    const missing = await h.service.verifyObject(`${key}-missing`, { expectedBytes: 1, expectedSha256: sha(body), declaredContentType: 'image/jpeg' });
    expect(missing).toMatchObject({ ok: false, errorCode: 'PART_MISSING' });
  });

  it('refuses a single PUT whose bytes differ from the declared SHA-256', async () => {
    const key = StorageService.companyKey(COMPANY, 'uploads', 'evidence', randomUUID());
    const body = jpeg(512);
    const req = await h.service.presignPut(key, { contentType: 'image/jpeg', contentLength: body.length, sha256Hex: sha(body), expiresInSeconds: 60 });
    const tampered = Buffer.from(body);
    tampered[100] = 1;
    await expect(h.send(req, tampered)).rejects.toThrow(/BadDigest|SHA-256/);
    expect(await h.service.head(key)).toBeNull();
  });

  it('runs a resumable multipart upload: parts, resume listing, completion, abort', async () => {
    const key = StorageService.companyKey(COMPANY, 'uploads', 'evidence', randomUUID());
    const part = 5 * 1024 * 1024;
    const body = jpeg(part * 2 + 1234);
    const uploadId = await h.service.createMultipartUpload(key, { contentType: 'image/jpeg' });
    const p1 = await h.service.presignPart(key, uploadId, 1, { maxBytes: part, expiresInSeconds: 900 });
    const p2 = await h.service.presignPart(key, uploadId, 2, { maxBytes: part, expiresInSeconds: 900 });
    const e1 = await h.send(p1, body.subarray(0, part));
    await h.send(p2, body.subarray(part, part * 2));
    // A dropped connection: the client asks which parts storage holds and sends only the rest.
    const listed = await h.service.listParts(key, uploadId);
    expect(listed.map((p) => [p.partNo, p.size])).toEqual([
      [1, part],
      [2, part],
    ]);
    expect(listed[0].etag).toBe(e1);
    const p3 = await h.service.presignPart(key, uploadId, 3, { maxBytes: part, expiresInSeconds: 900 });
    await h.send(p3, body.subarray(part * 2));
    const parts = (await h.service.listParts(key, uploadId)).map((p) => ({ partNo: p.partNo, etag: p.etag }));
    await expect(h.service.completeMultipartUpload(key, uploadId, [parts[0], parts[2]])).rejects.toThrow(/without gaps/);
    await h.service.completeMultipartUpload(key, uploadId, parts);
    expect(await h.service.verifyObject(key, { expectedBytes: body.length, expectedSha256: sha(body), declaredContentType: 'image/jpeg' })).toMatchObject({ ok: true });

    const other = StorageService.companyKey(COMPANY, 'uploads', 'evidence', randomUUID());
    const abortId = await h.service.createMultipartUpload(other, { contentType: 'image/jpeg' });
    await h.send(await h.service.presignPart(other, abortId, 1, { maxBytes: part, expiresInSeconds: 60 }), jpeg(100));
    await h.service.abortMultipartUpload(other, abortId);
    await expect(h.service.listParts(other, abortId)).rejects.toThrow(/could not be found/);
    await h.service.abortMultipartUpload(other, abortId);
  });

  it('issues short-lived download links and refuses unsafe or foreign keys', async () => {
    const key = StorageService.companyKey(COMPANY, 'docs', 'b.pdf');
    await h.service.put(key, Buffer.from('%PDF-1.7'), { contentType: 'application/pdf' });
    const link = await h.service.signedDownloadUrl(key, { expiresInSeconds: 30 * 24 * 3600, filename: 'b.pdf' });
    expect(link.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 7 * 24 * 3600 * 1000 + 1000);
    expect(link.url).toMatch(/^http/);
    expect(() => StorageService.assertTenantKey('22222222-2222-4222-8222-222222222222', key)).toThrow(/another company/);
    expect(() => StorageService.companyKey(COMPANY, '..', 'x')).toThrow(/Unsafe/);
    await expect(h.service.presignPut('companies/../x', { contentType: 'image/jpeg', contentLength: 1, expiresInSeconds: 60 })).rejects.toThrow(/Unsafe/);
    await expect(h.service.presignPart(key, 'u', 10_001, { maxBytes: 1, expiresInSeconds: 60 })).rejects.toThrow(/partNo/);
  });
});

describe('S3 presigned requests', () => {
  it('signs Content-Type, Content-Length and the SHA-256 checksum header of a single PUT', async () => {
    const { service } = s3Harness();
    const body = jpeg(2048);
    const req = await service.presignPut(StorageService.companyKey(COMPANY, 'uploads', 'evidence', 'x'), {
      contentType: 'image/jpeg',
      contentLength: body.length,
      sha256Hex: sha(body),
      expiresInSeconds: 900,
    });
    const url = new URL(req.url);
    expect(url.hostname).toBe('solara-test.s3.ap-southeast-2.amazonaws.com');
    expect(url.pathname).toBe(`/companies/${COMPANY}/uploads/evidence/x`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    const signed = (url.searchParams.get('X-Amz-SignedHeaders') ?? '').split(';');
    expect(signed).toEqual(expect.arrayContaining(['content-type', 'content-length', 'host', 'x-amz-checksum-sha256', 'x-amz-server-side-encryption']));
    expect(req.headers).toEqual({
      'Content-Type': 'image/jpeg',
      'x-amz-server-side-encryption': 'AES256',
      'x-amz-checksum-sha256': createHash('sha256').update(body).digest('base64'),
    });
  });

  it('signs part uploads against the upload id and part number', async () => {
    const { service } = s3Harness();
    const req = await service.presignPart(`companies/${COMPANY}/k`, 'UPLOAD-1', 3, { maxBytes: 5 * 1024 * 1024, expiresInSeconds: 600 });
    const url = new URL(req.url);
    expect(url.searchParams.get('uploadId')).toBe('UPLOAD-1');
    expect(url.searchParams.get('partNumber')).toBe('3');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('clamps download links to the S3 maximum of seven days', async () => {
    const { service, fake } = s3Harness();
    fake.objects.set(`companies/${COMPANY}/k`, { body: Buffer.from('x') });
    const link = await service.signedDownloadUrl(`companies/${COMPANY}/k`, { expiresInSeconds: 99 * 24 * 3600, disposition: 'inline' });
    expect(new URL(link.url).searchParams.get('X-Amz-Expires')).toBe(String(7 * 24 * 3600));
  });
});

describe('local direct-upload tokens', () => {
  it('rejects tampered, expired and oversized uploads', async () => {
    const h = localHarness();
    try {
      const key = StorageService.companyKey(COMPANY, 'uploads', 'evidence', randomUUID());
      const body = jpeg(100);
      const req = await h.service.presignPut(key, { contentType: 'image/jpeg', contentLength: 100, expiresInSeconds: 60 });
      const token = req.url.split('/files/direct-uploads/')[1];
      await expect(h.service.receiveLocalUpload(`${token}x`, body, 'image/jpeg')).rejects.toThrow(/not valid/);
      await expect(h.service.receiveLocalUpload(token, jpeg(101), 'image/jpeg')).rejects.toThrow(/larger than declared/);
      await expect(h.service.receiveLocalUpload(token, body, 'image/png')).rejects.toThrow(/Content-Type/);
      await expect(h.service.receiveLocalUpload(token, jpeg(99), 'image/jpeg')).rejects.toThrow(/size does not match/);
      expect(await h.service.head(key)).toBeNull();
      const download = await h.service.signedDownloadUrl(key);
      await expect(h.service.receiveLocalUpload(download.url.split('/files/')[1], body, 'image/jpeg')).rejects.toThrow(/not valid/);
      const expired = await h.service.presignPut(key, { contentType: 'image/jpeg', contentLength: 100, expiresInSeconds: 1 });
      jest.useFakeTimers({ now: Date.now() + 5_000, doNotFake: ['setImmediate', 'nextTick'] });
      await expect(h.service.receiveLocalUpload(expired.url.split('/files/direct-uploads/')[1], body, 'image/jpeg')).rejects.toThrow(/expired/);
    } finally {
      jest.useRealTimers();
      h.cleanup();
    }
  });
});
