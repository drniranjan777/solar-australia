/**
 * Direct uploads end to end with the local driver (BRD p8-p9, p13; T05): upload sessions are opened,
 * resumed and completed through UploadSessionsService; the bytes go through the signed
 * PUT /files/direct-uploads/:token endpoint exactly as a client would send them to S3; completion verifies
 * size, SHA-256 and magic-byte type against upload_sessions.
 */
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { UPLOAD_SESSION_EXPIRY_JOB, UploadSessionExpiryJob } from '../src/core/storage/upload-session-expiry.job';
import { UploadSessionsModule } from '../src/core/storage/upload-sessions.module';
import { type UploadOwner, UploadSessionsService } from '../src/core/storage/upload-sessions.service';
import { StorageService } from '../src/core/storage/storage.service';
import type { PresignedRequest } from '../src/core/storage/storage.types';
import { rowsOf } from '../src/database/rows';
import { API, createTestApp, type TestApp } from './support/test-app';

const C = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const U = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
const U2 = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';
const MIB = 1024 * 1024;

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const jpeg = (size: number, fill = 7): Buffer => {
  const b = Buffer.alloc(size, fill);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  return b;
};

describe('storage: direct uploads and upload sessions (local driver)', () => {
  let t: TestApp;
  let uploads: UploadSessionsService;
  let storage: StorageService;
  const owner: UploadOwner = { companyId: C, userId: U };

  const inTenant = <T>(fn: (tx: Parameters<Parameters<TestApp['db']['tenantTx']>[1]>[0]) => Promise<T>, userId = U) => t.db.tenantTx(C, fn, userId);

  /** Sends bytes to a signed URL the way a client would (the local URLs point at this API). */
  const send = (req: PresignedRequest, body: Buffer) => {
    const path = new URL(req.url).pathname;
    let r = t.http.put(path);
    for (const [k, v] of Object.entries(req.headers)) r = r.set(k, v);
    if (!req.headers['Content-Type']) r = r.set('Content-Type', 'application/octet-stream');
    return r.send(body);
  };

  beforeAll(async () => {
    t = await createTestApp({ modules: [UploadSessionsModule] });
    uploads = t.app.get(UploadSessionsService);
    storage = t.app.get(StorageService);
    await t.db.systemTx(async (tx) => {
      await tx.execute(sql`insert into companies (id, code, legal_name, trading_name, status, timezone) values (${C}, 'AU-901', 'Upload Pty Ltd', 'Upload', 'active', 'Australia/Brisbane')`);
      await tx.execute(sql`insert into users (id, email, first_name, last_name, status, password_hash) values
        (${U}, 'field@upload.example', 'Fern', 'Field', 'active', 'hash'), (${U2}, 'other@upload.example', 'Olly', 'Other', 'active', 'hash')`);
      await tx.execute(sql`insert into memberships (company_id, user_id, status) values (${C}, ${U}, 'active'), (${C}, ${U2}, 'active')`);
      // Smallest single-PUT threshold, so the multipart path runs with three 5 MiB parts.
      await tx.execute(sql`update platform_settings set value = ${JSON.stringify(5 * MIB)}::jsonb where key = 'uploads.singlePartMaxBytes'`);
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('accepts a single signed PUT, verifies it, links it once and serves it through a signed link', async () => {
    const body = jpeg(4096);
    const key = randomUUID();
    const plan = await inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: key, purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body), fileName: 'roof.jpg' }));
    expect(plan).toMatchObject({ mode: 'single', status: 'open', partCount: 1, resumed: false });
    expect(plan.storageKey.startsWith(`companies/${C}/uploads/evidence/`)).toBe(true);
    const put = await send(plan.single!, body).expect(200);
    expect(put.headers.etag).toMatch(/^"[0-9a-f]{32}"$/);

    const state = await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId, { clientAttemptCount: 2, clientLastErrorCode: 'NETWORK_LOST' }));
    expect(state).toMatchObject({ status: 'verified', verified: true, detectedContentType: 'image/jpeg', errorCode: null });
    expect(state.row).toMatchObject({ computedSha256: sha(body), receivedBytes: 4096, clientAttemptCount: 2, clientLastErrorCode: 'NETWORK_LOST' });

    const again = await inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: key, purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) }));
    expect(again).toMatchObject({ uploadId: plan.uploadId, status: 'verified', resumed: true, single: null });

    const resultId = randomUUID();
    await inTenant((tx) => uploads.consume(tx, owner, plan.uploadId, resultId));
    await expect(inTenant((tx) => uploads.consume(tx, owner, plan.uploadId, randomUUID()))).rejects.toMatchObject({ code: 'UPLOAD_ALREADY_USED' });

    const link = await storage.signedDownloadUrl(plan.storageKey, { filename: 'roof.jpg' });
    const res = await t.http.get(new URL(link.url).pathname).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect((res.body as Buffer).equals(body)).toBe(true);
  });

  it('resumes a multipart upload after a dropped connection and records every part', async () => {
    const body = jpeg(5 * MIB * 2 + 1500, 3);
    const plan = await inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: randomUUID(), purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) }));
    expect(plan).toMatchObject({ mode: 'multipart', partCount: 3, partSize: 5 * MIB });
    expect(plan.parts.map((p) => [p.partNo, p.sizeBytes])).toEqual([
      [1, 5 * MIB],
      [2, 5 * MIB],
      [3, 1500],
    ]);
    const slice = (n: number) => body.subarray((n - 1) * plan.partSize, n * plan.partSize);
    await send(plan.parts[0], slice(1)).expect(200);
    await send(plan.parts[1], slice(2)).expect(200);

    await expect(inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).rejects.toMatchObject({ code: 'UPLOAD_INCOMPLETE', details: { missingParts: [3] } });
    const resumed = await inTenant((tx) => uploads.resume(tx, owner, plan.uploadId));
    expect(resumed.uploadedParts.map((p) => p.partNo)).toEqual([1, 2]);
    expect(resumed.parts.map((p) => p.partNo)).toEqual([3]);
    // A part larger than the session part size is refused.
    await send(resumed.parts[0], jpeg(5 * MIB + 1)).expect(422);
    await send(resumed.parts[0], slice(3)).expect(200);

    const state = await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId, { clientAttemptCount: 4 }));
    expect(state).toMatchObject({ status: 'verified', verified: true });
    const parts = rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select part_no, size_bytes from upload_session_parts where upload_session_id = ${plan.uploadId} order by part_no`)));
    expect(parts.map((p) => [Number(p.part_no), Number(p.size_bytes)])).toEqual([
      [1, 5 * MIB],
      [2, 5 * MIB],
      [3, 1500],
    ]);
    expect((await storage.inspectObject(plan.storageKey))?.sha256).toBe(sha(body));
  });

  it('recovers when storage joined the parts but the verification then threw', async () => {
    const body = jpeg(5 * MIB + 700, 4);
    const input = { idempotencyKey: randomUUID(), purpose: 'evidence' as const, contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) };
    const plan = await inTenant((tx) => uploads.open(tx, owner, input));
    await send(plan.parts[0], body.subarray(0, plan.partSize)).expect(200);
    await send(plan.parts[1], body.subarray(plan.partSize)).expect(200);

    const verify = jest.spyOn(storage, 'verifyObject').mockRejectedValueOnce(new Error('storage read timed out'));
    await expect(inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).rejects.toThrow('storage read timed out');
    verify.mockRestore();
    const status = async () => rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select status from upload_sessions where id = ${plan.uploadId}`)))[0]!.status;
    expect(await status()).toBe('open');

    // The device asks what is left: nothing to send, every part received.
    const resumed = await inTenant((tx) => uploads.resume(tx, owner, plan.uploadId));
    expect(resumed).toMatchObject({ status: 'open', parts: [] });
    expect(resumed.uploadedParts.map((p) => [p.partNo, p.size])).toEqual([
      [1, 5 * MIB],
      [2, 700],
    ]);
    expect(await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).toMatchObject({ status: 'verified', verified: true });
    expect((await storage.inspectObject(plan.storageKey))?.sha256).toBe(sha(body));
  });

  it('fails an upload whose bytes are not the declared type, deletes it, and lets the device start again', async () => {
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 1)]);
    const key = randomUUID();
    const open = () => inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: key, purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: pdf.length, sha256: sha(pdf) }));
    const plan = await open();
    await send(plan.single!, pdf).expect(200);
    const state = await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId));
    expect(state).toMatchObject({ status: 'failed', verified: false, errorCode: 'CONTENT_TYPE_REJECTED', detectedContentType: 'application/pdf' });
    expect(() => uploads.assertVerified(state)).toThrow(/application\/pdf/);
    expect(await storage.head(plan.storageKey)).toBeNull();

    const restarted = await open();
    expect(restarted).toMatchObject({ uploadId: plan.uploadId, status: 'open', resumed: true });
    expect(restarted.single).not.toBeNull();
    const [row] = rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select retry_count, last_error_code from upload_sessions where id = ${plan.uploadId}`)));
    expect(row).toMatchObject({ retry_count: 1, last_error_code: 'CONTENT_TYPE_REJECTED' });
  });

  it('refuses types, sizes, reused keys, foreign sessions and unauthorised recovery uploads', async () => {
    const body = jpeg(100);
    const base = { purpose: 'evidence' as const, contentType: 'image/jpeg', sizeBytes: 100, sha256: sha(body) };
    await expect(inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: randomUUID(), contentType: 'application/pdf' }))).rejects.toMatchObject({ code: 'CONTENT_TYPE_REJECTED' });
    await expect(inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: randomUUID(), sizeBytes: 26_214_401 }))).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: randomUUID(), sha256: 'abc' }))).rejects.toMatchObject({ code: 'CHECKSUM_REQUIRED' });

    const key = randomUUID();
    const plan = await inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: key }));
    await expect(inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: key, sha256: sha(jpeg(100, 9)) }))).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(inTenant((tx) => uploads.complete(tx, { companyId: C, userId: U2 }, plan.uploadId), U2)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).rejects.toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    const aborted = await inTenant((tx) => uploads.abort(tx, owner, plan.uploadId, 'Cancelled on device'));
    expect(aborted).toMatchObject({ status: 'aborted', errorCode: 'ABORTED' });
    await expect(inTenant((tx) => uploads.consume(tx, owner, plan.uploadId, randomUUID()))).rejects.toMatchObject({ code: 'UPLOAD_NOT_VERIFIED' });

    await expect(
      inTenant((tx) => uploads.open(tx, owner, { ...base, idempotencyKey: randomUUID(), recoveryGrantId: randomUUID() })),
    ).rejects.toMatchObject({ code: 'RECOVERY_NOT_AUTHORISED' });
  });

  it('expires open sessions past their lifetime and aborts their parts', async () => {
    const body = jpeg(5 * MIB + 10);
    const plan = await inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: randomUUID(), purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) }));
    await send(plan.parts[0], body.subarray(0, plan.partSize)).expect(200);
    const closed = await t.db.systemTx((tx) => uploads.expireStale(tx, new Date(Date.now() + 48 * 3_600_000)));
    expect(closed).toBeGreaterThanOrEqual(1);
    const [row] = rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select status, last_error_code from upload_sessions where id = ${plan.uploadId}`)));
    expect(row).toEqual({ status: 'expired', last_error_code: 'EXPIRED' });
    const [session] = rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select storage_upload_id from upload_sessions where id = ${plan.uploadId}`)));
    await expect(storage.listParts(plan.storageKey, String(session.storage_upload_id))).rejects.toThrow(/could not be found/);
  });

  describe('a session past its lifetime that the sweep has not closed yet', () => {
    const lapse = (uploadId: string) => t.db.systemTx((tx) => tx.execute(sql`update upload_sessions set expires_at = now() - interval '1 hour' where id = ${uploadId}`));
    const stored = async (uploadId: string) =>
      rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select status, storage_upload_id, received_bytes, retry_count, last_error_code, expires_at > now() as live from upload_sessions where id = ${uploadId}`)))[0];

    it('restarts a multipart upload under the same key, without the old parts', async () => {
      const body = jpeg(5 * MIB + 20, 5);
      const input = { idempotencyKey: randomUUID(), purpose: 'evidence' as const, contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) };
      const plan = await inTenant((tx) => uploads.open(tx, owner, input));
      await send(plan.parts[0], body.subarray(0, plan.partSize)).expect(200);
      await inTenant((tx) => uploads.resume(tx, owner, plan.uploadId));
      const before = await stored(plan.uploadId);
      await lapse(plan.uploadId);
      await expect(inTenant((tx) => uploads.resume(tx, owner, plan.uploadId))).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });
      await expect(inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });

      // Expiry does not open the session to another file or another person.
      await expect(inTenant((tx) => uploads.open(tx, owner, { ...input, sha256: sha(jpeg(9)) }))).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
      await expect(inTenant((tx) => uploads.open(tx, { companyId: C, userId: U2 }, input), U2)).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
      expect(await stored(plan.uploadId)).toMatchObject({ status: 'open', storage_upload_id: before.storage_upload_id });

      const again = await inTenant((tx) => uploads.open(tx, owner, input));
      expect(again).toMatchObject({ uploadId: plan.uploadId, status: 'open', resumed: true, uploadedParts: [] });
      expect(again.parts.map((p) => p.partNo)).toEqual([1, 2]);
      const after = await stored(plan.uploadId);
      expect(after).toMatchObject({ status: 'open', live: true, retry_count: 1, last_error_code: 'EXPIRED' });
      expect(Number(after.received_bytes)).toBe(0);
      expect(after.storage_upload_id).not.toBe(before.storage_upload_id);
      await expect(storage.listParts(plan.storageKey, String(before.storage_upload_id))).rejects.toThrow(/could not be found/);

      await send(again.parts[0], body.subarray(0, plan.partSize)).expect(200);
      await send(again.parts[1], body.subarray(plan.partSize)).expect(200);
      expect(await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId))).toMatchObject({ status: 'verified', verified: true });
    });

    it('restarts a single upload, and keeps a verified one whatever its age', async () => {
      const body = jpeg(300, 6);
      const input = { idempotencyKey: randomUUID(), purpose: 'evidence' as const, contentType: 'image/jpeg', sizeBytes: body.length, sha256: sha(body) };
      const plan = await inTenant((tx) => uploads.open(tx, owner, input));
      await lapse(plan.uploadId);
      const again = await inTenant((tx) => uploads.open(tx, owner, input));
      expect(again).toMatchObject({ uploadId: plan.uploadId, status: 'open', mode: 'single' });
      await send(again.single!, body).expect(200);
      await inTenant((tx) => uploads.complete(tx, owner, plan.uploadId));
      await lapse(plan.uploadId);
      expect(await inTenant((tx) => uploads.open(tx, owner, input))).toMatchObject({ uploadId: plan.uploadId, status: 'verified' });
      expect((await storage.inspectObject(plan.storageKey))?.sha256).toBe(sha(body));
    });

    it('is closed by the hourly job in batches; live sessions stay open', async () => {
      const open = async () => {
        const body = jpeg(200);
        return (await inTenant((tx) => uploads.open(tx, owner, { idempotencyKey: randomUUID(), purpose: 'evidence', contentType: 'image/jpeg', sizeBytes: 200, sha256: sha(body) }))).uploadId;
      };
      const job = t.app.get(UploadSessionExpiryJob);
      const live = await open();
      const old = [await open(), await open(), await open()];
      for (const id of old) await lapse(id);
      expect(await job.expire(new Date(), 2)).toBe(3);
      for (const id of old) expect(await stored(id)).toMatchObject({ status: 'expired', last_error_code: 'EXPIRED' });
      expect(await stored(live)).toMatchObject({ status: 'open' });

      await lapse(live);
      await job.run();
      const [run] = rowsOf(await t.db.systemTx((tx) => tx.execute(sql`select status, summary from job_runs where name = ${UPLOAD_SESSION_EXPIRY_JOB}`)));
      expect(run).toEqual({ status: 'succeeded', summary: { expired: 1 } });
    });
  });

  it('answers 404 for invalid, expired or download tokens on the upload endpoint', async () => {
    await t.http.put(`${API}/files/direct-uploads/not-a-token`).set('Content-Type', 'image/jpeg').send(jpeg(10)).expect(404);
    const link = await storage.signedDownloadUrl(StorageService.companyKey(C, 'x.jpg'));
    await t.http.put(`${API}/files/direct-uploads/${link.url.split('/files/')[1]}`).set('Content-Type', 'image/jpeg').send(jpeg(10)).expect(404);
    await t.http.get(`${API}/files/not-a-token`).expect(404);
  });
});
