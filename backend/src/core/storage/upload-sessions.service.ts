import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { evidenceRecoveryGrants, platformSettings, uploadSessionParts, uploadSessions, type UploadErrorCode, type UploadPurpose } from '../../database/schema';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';
import { normaliseContentType } from './content-type';
import { MAX_PART_BYTES, MAX_PARTS, MIN_PART_BYTES, StorageService } from './storage.service';
import type { PresignedRequest, StoredPart } from './storage.types';

export type UploadSessionRow = typeof uploadSessions.$inferSelect;

const SHA256_HEX = /^[0-9a-f]{64}$/;
const CLIENT_ERROR = /^[A-Za-z0-9_.:-]{1,64}$/;
const KEY_PART = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** Who owns the upload. userId set = only that user may use the session (field devices). */
export interface UploadOwner {
  companyId: string;
  userId: string;
  deviceId?: string | null;
}

export interface OpenUploadInput {
  /** Client asset id for evidence (offline-safe), otherwise the request's Idempotency-Key. */
  idempotencyKey: string;
  purpose: UploadPurpose;
  fileName?: string | null;
  contentType: string;
  sizeBytes: number;
  /** SHA-256 (hex) the client computed before sending. */
  sha256: string;
  jobId?: string | null;
  jobTaskId?: string | null;
  recoveryGrantId?: string | null;
  /** Device clock when the item entered the offline queue (stored as sent). */
  deviceQueuedAt?: Date | null;
  /**
   * Path under companies/{companyId}/ for the object; the session id is appended. Default
   * ['uploads', purpose]. Each part: letters, digits, '_', '.', '-'.
   */
  keyParts?: string[];
  /** Overrides of the purpose's settings (required for signature and credential uploads). */
  allowedContentTypes?: readonly string[];
  maxBytes?: number;
}

export interface UploadPartTarget extends PresignedRequest {
  partNo: number;
  /** Bytes this part must carry (the last part may be shorter). */
  sizeBytes: number;
}

/** What the client needs to send (or resume) an upload. */
export interface UploadPlan {
  uploadId: string;
  status: UploadSessionRow['status'];
  mode: 'single' | 'multipart';
  storageKey: string;
  partSize: number;
  partCount: number;
  expiresAt: Date;
  /** True when the idempotency key matched an existing session. */
  resumed: boolean;
  /** Single PUT target (mode single, status open). */
  single: PresignedRequest | null;
  /** Signed URLs for the parts storage does not hold yet (mode multipart, status open). */
  parts: UploadPartTarget[];
  /** Parts storage already holds (resume: "4 of 6 parts"). */
  uploadedParts: StoredPart[];
}

export interface CompleteUploadInput {
  /** Parts as the client saw them; storage's own list is authoritative, a different ETag is refused. */
  parts?: Array<{ partNo: number; etag: string }>;
  /** Attempts and last client-side error the device reports (BRD p2 upload retries; S20). */
  clientAttemptCount?: number;
  clientLastErrorCode?: string | null;
}

export interface UploadState {
  uploadId: string;
  status: UploadSessionRow['status'];
  verified: boolean;
  storageKey: string | null;
  sizeBytes: number;
  sha256: string;
  contentType: string;
  detectedContentType: string | null;
  errorCode: UploadErrorCode | null;
  message: string | null;
  resultId: string | null;
  row: UploadSessionRow;
}

/**
 * Lifecycle of upload_sessions / upload_session_parts on top of StorageService (README.md):
 * open (idempotent on the client key; single PUT up to uploads.singlePartMaxBytes, otherwise resumable
 * multipart of uploads.partSizeBytes) → client sends bytes straight to storage → complete (joins parts,
 * reads the object back, checks size, SHA-256 and magic-byte type → verified or failed) → consume (links
 * the verified file to the record created from it, once). Every method runs inside the caller's
 * transaction, so tenant RLS and the caller's audit entry commit together with the session change.
 */
@Injectable()
export class UploadSessionsService {
  constructor(private readonly storage: StorageService) {}

  async open(tx: Tx, owner: UploadOwner, input: OpenUploadInput): Promise<UploadPlan> {
    const contentType = normaliseContentType(input.contentType);
    if (!input.idempotencyKey || input.idempotencyKey.length > 200) throw new BusinessRuleError('IDEMPOTENCY_KEY_REQUIRED', 'An upload key of up to 200 characters is required.');
    if (!SHA256_HEX.test(input.sha256)) throw new BusinessRuleError('CHECKSUM_REQUIRED', 'Send the SHA-256 of the file as 64 lower-case hex characters.', { field: 'sha256' });
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) throw new BusinessRuleError('FILE_EMPTY', 'The file has no content.', { field: 'sizeBytes' });

    const [existing] = await tx
      .select()
      .from(uploadSessions)
      .where(and(eq(uploadSessions.companyId, owner.companyId), eq(uploadSessions.idempotencyKey, input.idempotencyKey)))
      .limit(1)
      // A retry sent twice, or the expiry sweep, must not restart the same session at once.
      .for('update');
    if (existing) return this.reopen(tx, owner, existing, input, contentType);

    const limits = await this.limits(tx, input);
    if (!limits.allowed.some((t) => normaliseContentType(t) === contentType)) {
      throw new BusinessRuleError('CONTENT_TYPE_REJECTED', 'This file type is not accepted here.', { field: 'contentType', allowed: limits.allowed });
    }
    if (input.sizeBytes > limits.maxBytes) throw new BusinessRuleError('FILE_TOO_LARGE', 'The file is larger than the limit.', { field: 'sizeBytes', maxBytes: limits.maxBytes });
    if (input.recoveryGrantId) await this.assertRecoveryGrant(tx, owner, input);

    const id = randomUUID();
    const keyParts = input.keyParts ?? ['uploads', input.purpose];
    for (const part of keyParts) if (!KEY_PART.test(part)) throw new Error(`Unsafe storage key part: ${part}`);
    const storageKey = StorageService.companyKey(owner.companyId, ...keyParts, id);
    const sizing = await this.sizing(tx, input.sizeBytes);
    const ttlHours = await readSetting<number>(tx, 'uploads.sessionTtlHours');
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
    const storageUploadId = sizing.mode === 'multipart' ? await this.storage.createMultipartUpload(storageKey, { contentType, metadata: { sha256: input.sha256, uploadSession: id } }) : null;

    const [row] = await tx
      .insert(uploadSessions)
      .values({
        id,
        companyId: owner.companyId,
        userId: owner.userId,
        deviceId: owner.deviceId ?? null,
        idempotencyKey: input.idempotencyKey,
        purpose: input.purpose,
        jobId: input.jobId ?? null,
        jobTaskId: input.jobTaskId ?? null,
        fileName: input.fileName ?? null,
        contentType,
        expectedBytes: input.sizeBytes,
        expectedSha256: input.sha256,
        partSize: sizing.partSize,
        storageUploadId,
        storageKey,
        recoveryGrantId: input.recoveryGrantId ?? null,
        deviceQueuedAt: input.deviceQueuedAt ?? null,
        expiresAt,
      })
      .returning();
    return this.plan(tx, row, false);
  }

  /** Fresh signed URLs for an open session (after a dropped connection or expired URLs). */
  async resume(tx: Tx, owner: UploadOwner, uploadId: string): Promise<UploadPlan> {
    const row = await this.own(tx, owner, uploadId);
    if (row.status === 'open') this.assertNotExpired(row);
    return this.plan(tx, row, true);
  }

  /**
   * Finishes the upload: joins multipart parts, then reads the object back. Returns the state with
   * status verified, or failed with errorCode (SIZE_MISMATCH, CHECKSUM_MISMATCH, CONTENT_TYPE_REJECTED,
   * PART_MISSING); a failed session is persisted, so callers should not roll back — use
   * assertVerified() to turn the outcome into a 422. Repeating complete on a verified session is a no-op.
   */
  async complete(tx: Tx, owner: UploadOwner, uploadId: string, input: CompleteUploadInput = {}): Promise<UploadState> {
    const row = await this.own(tx, owner, uploadId, true);
    const report = this.clientReport(row, input);
    if (row.status === 'verified' || row.status === 'failed') {
      const [updated] = await tx.update(uploadSessions).set({ ...report, retryCount: sql`${uploadSessions.retryCount} + 1` }).where(eq(uploadSessions.id, row.id)).returning();
      return this.state(updated);
    }
    if (row.status !== 'open' && row.status !== 'completed') throw new ConflictError('UPLOAD_CLOSED', 'This upload has been closed. Start a new upload.', { status: row.status });
    this.assertNotExpired(row);
    const storageKey = row.storageKey!;

    if (row.storageUploadId && row.status === 'open' && !(await this.alreadyJoined(row))) {
      const stored = await this.syncParts(tx, row);
      const partCount = Math.ceil(row.expectedBytes / row.partSize);
      const have = new Map(stored.map((p) => [p.partNo, p]));
      const missing: number[] = [];
      for (let n = 1; n <= partCount; n += 1) if (!have.has(n)) missing.push(n);
      if (missing.length) {
        throw new BusinessRuleError('UPLOAD_INCOMPLETE', `${partCount - missing.length} of ${partCount} parts have been received.`, { missingParts: missing.slice(0, 50), partCount });
      }
      for (const p of input.parts ?? []) {
        const s = have.get(p.partNo);
        if (s && s.etag !== p.etag) throw new ConflictError('PART_CHANGED', `Part ${p.partNo} on the server differs from the one the device sent. Resume the upload.`, { partNo: p.partNo });
      }
      await this.storage.completeMultipartUpload(
        storageKey,
        row.storageUploadId,
        stored.filter((p) => p.partNo <= partCount).map((p) => ({ partNo: p.partNo, etag: p.etag })),
      );
      await tx.update(uploadSessions).set({ status: 'completed', completedAt: new Date(), ...report }).where(eq(uploadSessions.id, row.id));
    }

    const limits = await this.limits(tx, { purpose: row.purpose, contentType: row.contentType });
    const result = await this.storage.verifyObject(storageKey, {
      expectedBytes: row.expectedBytes,
      expectedSha256: row.expectedSha256,
      declaredContentType: row.contentType,
      allowedContentTypes: limits.allowed,
    });
    const now = new Date();
    const common = {
      ...report,
      receivedBytes: result.inspection?.size ?? 0,
      computedSha256: result.inspection?.sha256 ?? null,
      detectedContentType: result.inspection?.detectedContentType ?? null,
      completedAt: row.completedAt ?? now,
    };
    if (!result.ok && result.errorCode === 'PART_MISSING') {
      // Single PUT not received yet: the session stays open for another attempt.
      throw new BusinessRuleError('UPLOAD_INCOMPLETE', 'The file has not been received yet.', { partCount: 1, missingParts: [1] });
    }
    const [updated] = await tx
      .update(uploadSessions)
      .set(
        result.ok
          ? { ...common, status: 'verified', verifiedAt: now, lastErrorCode: null, failureReason: null }
          : { ...common, status: 'failed', failedAt: now, lastErrorCode: result.errorCode, failureReason: result.message },
      )
      .where(eq(uploadSessions.id, row.id))
      .returning();
    // A rejected object is never kept: it is neither evidence nor a file anyone may download.
    if (!result.ok) await this.storage.delete(storageKey).catch(() => undefined);
    return this.state(updated);
  }

  /** Throws the 422 for a session that did not verify (after complete()). */
  assertVerified(state: UploadState): void {
    if (state.verified) return;
    throw new BusinessRuleError(state.errorCode ?? 'UPLOAD_INCOMPLETE', state.message ?? 'The upload could not be verified. Upload the file again.', { uploadId: state.uploadId });
  }

  async get(tx: Tx, owner: UploadOwner, uploadId: string): Promise<UploadState> {
    return this.state(await this.own(tx, owner, uploadId));
  }

  /** Cancels an open upload and discards its parts. */
  async abort(tx: Tx, owner: UploadOwner, uploadId: string, reason?: string): Promise<UploadState> {
    const row = await this.own(tx, owner, uploadId, true);
    if (row.status === 'aborted') return this.state(row);
    if (row.status !== 'open' && row.status !== 'completed' && row.status !== 'failed') throw new ConflictError('UPLOAD_CLOSED', 'This upload can no longer be cancelled.', { status: row.status });
    if (row.storageUploadId && row.status === 'open') await this.storage.abortMultipartUpload(row.storageKey!, row.storageUploadId);
    if (row.status !== 'failed') await this.storage.delete(row.storageKey!).catch(() => undefined);
    const [updated] = await tx
      .update(uploadSessions)
      .set({ status: 'aborted', abortedAt: new Date(), lastErrorCode: 'ABORTED', failureReason: reason?.slice(0, 500) ?? row.failureReason })
      .where(eq(uploadSessions.id, row.id))
      .returning();
    return this.state(updated);
  }

  /**
   * Links a verified upload to the record created from it (evidence asset, document, signature,
   * credential). Once only: a second record cannot claim the same file.
   */
  async consume(tx: Tx, owner: UploadOwner, uploadId: string, resultId: string): Promise<UploadSessionRow> {
    const row = await this.own(tx, owner, uploadId, true);
    if (row.status !== 'verified') throw new ConflictError('UPLOAD_NOT_VERIFIED', 'The file has not been verified yet.', { status: row.status });
    if (row.resultId && row.resultId !== resultId) throw new ConflictError('UPLOAD_ALREADY_USED', 'This file is already attached to another record.');
    if (row.resultId === resultId) return row;
    const [updated] = await tx.update(uploadSessions).set({ resultId }).where(eq(uploadSessions.id, row.id)).returning();
    return updated;
  }

  /**
   * Expiry sweep (worker, system or tenant scope): open sessions past expires_at become expired and their
   * multipart uploads are aborted. Returns the number closed. Configure an S3 lifecycle rule to abort
   * incomplete multipart uploads as a backstop.
   */
  async expireStale(tx: Tx, now = new Date(), limit = 200): Promise<number> {
    const rows = await tx
      .select()
      .from(uploadSessions)
      .where(and(eq(uploadSessions.status, 'open'), lte(uploadSessions.expiresAt, now)))
      .orderBy(uploadSessions.expiresAt)
      .limit(limit)
      .for('update', { skipLocked: true });
    for (const row of rows) await this.expire(tx, row);
    return rows.length;
  }

  // ------------------------------------------------------------------ internals

  /** Closes a session past its lifetime and discards what storage holds of it. The caller has locked the row. */
  private async expire(tx: Tx, row: UploadSessionRow): Promise<void> {
    if (row.storageUploadId && row.status === 'open') await this.storage.abortMultipartUpload(row.storageKey!, row.storageUploadId).catch(() => undefined);
    await this.storage.delete(row.storageKey!).catch(() => undefined);
    await tx.update(uploadSessions).set({ status: 'expired', lastErrorCode: 'EXPIRED', failureReason: 'The upload was not completed in time.' }).where(eq(uploadSessions.id, row.id));
  }

  private async reopen(tx: Tx, owner: UploadOwner, row: UploadSessionRow, input: OpenUploadInput, contentType: string): Promise<UploadPlan> {
    if (row.userId !== owner.userId) throw new ConflictError('IDEMPOTENCY_KEY_REUSED', 'This upload key belongs to another upload.');
    const same =
      row.purpose === input.purpose &&
      row.expectedSha256 === input.sha256 &&
      row.expectedBytes === input.sizeBytes &&
      row.contentType === contentType &&
      (row.jobId ?? null) === (input.jobId ?? null) &&
      (row.recoveryGrantId ?? null) === (input.recoveryGrantId ?? null);
    if (!same) throw new ConflictError('IDEMPOTENCY_KEY_REUSED', 'This upload key was used for a different file.');
    const unfinished = row.status === 'open' || row.status === 'completed';
    if (unfinished && isExpired(row)) {
      // A device can be offline for longer than a session lives: same as after the expiry sweep.
      await this.expire(tx, row);
    } else if (unfinished || row.status === 'verified') {
      const [updated] = await tx.update(uploadSessions).set({ retryCount: sql`${uploadSessions.retryCount} + 1` }).where(eq(uploadSessions.id, row.id)).returning();
      return this.plan(tx, updated, true);
    }
    // failed / aborted / expired: the same file is sent again from the start; the last error stays for support (S20).
    const sizing = await this.sizing(tx, row.expectedBytes);
    const ttlHours = await readSetting<number>(tx, 'uploads.sessionTtlHours');
    const storageUploadId =
      sizing.mode === 'multipart' ? await this.storage.createMultipartUpload(row.storageKey!, { contentType, metadata: { sha256: row.expectedSha256, uploadSession: row.id } }) : null;
    await tx.delete(uploadSessionParts).where(eq(uploadSessionParts.uploadSessionId, row.id));
    const [updated] = await tx
      .update(uploadSessions)
      .set({
        status: 'open',
        partSize: sizing.partSize,
        storageUploadId,
        receivedBytes: 0,
        computedSha256: null,
        detectedContentType: null,
        completedAt: null,
        verifiedAt: null,
        failedAt: null,
        abortedAt: null,
        retryCount: sql`${uploadSessions.retryCount} + 1`,
        expiresAt: new Date(Date.now() + ttlHours * 3_600_000),
      })
      .where(eq(uploadSessions.id, row.id))
      .returning();
    return this.plan(tx, updated, true);
  }

  private async plan(tx: Tx, row: UploadSessionRow, resumed: boolean): Promise<UploadPlan> {
    const mode = row.storageUploadId ? 'multipart' : 'single';
    const partCount = mode === 'multipart' ? Math.ceil(row.expectedBytes / row.partSize) : 1;
    const base: UploadPlan = {
      uploadId: row.id,
      status: row.status,
      mode,
      storageKey: row.storageKey!,
      partSize: row.partSize,
      partCount,
      expiresAt: row.expiresAt,
      resumed,
      single: null,
      parts: [],
      uploadedParts: [],
    };
    if (row.status !== 'open') return base;
    const ttlSeconds = (await readSetting<number>(tx, 'uploads.urlTtlMinutes')) * 60;
    if (mode === 'single') {
      base.single = await this.storage.presignPut(row.storageKey!, { contentType: row.contentType, contentLength: row.expectedBytes, sha256Hex: row.expectedSha256, expiresInSeconds: ttlSeconds });
      return base;
    }
    // Every part is in and joined: nothing is left to send, so the device goes straight to complete.
    if (await this.alreadyJoined(row)) {
      base.uploadedParts = await tx
        .select({ partNo: uploadSessionParts.partNo, size: uploadSessionParts.sizeBytes, etag: uploadSessionParts.etag })
        .from(uploadSessionParts)
        .where(eq(uploadSessionParts.uploadSessionId, row.id))
        .orderBy(uploadSessionParts.partNo);
      if (base.uploadedParts.length < partCount) base.uploadedParts = Array.from({ length: partCount }, (_, i) => ({ partNo: i + 1, size: i + 1 < partCount ? row.partSize : row.expectedBytes - row.partSize * (partCount - 1), etag: '' }));
      return base;
    }
    const stored = await this.syncParts(tx, row);
    base.uploadedParts = stored;
    const have = new Set(stored.map((p) => p.partNo));
    for (let n = 1; n <= partCount; n += 1) {
      if (have.has(n)) continue;
      const sizeBytes = n < partCount ? row.partSize : row.expectedBytes - row.partSize * (partCount - 1);
      const signed = await this.storage.presignPart(row.storageKey!, row.storageUploadId!, n, { maxBytes: row.partSize, expiresInSeconds: ttlSeconds });
      base.parts.push({ ...signed, partNo: n, sizeBytes });
    }
    return base;
  }

  /**
   * True when storage joined the parts of a session that is still open here: the join cannot be rolled
   * back with the transaction, so a failure after it (verification, commit) leaves the two apart. The
   * object then exists and the multipart upload is gone; completion goes on with verification.
   */
  private async alreadyJoined(row: UploadSessionRow): Promise<boolean> {
    if (!(await this.storage.head(row.storageKey!))) return false;
    try {
      await this.storage.listParts(row.storageKey!, row.storageUploadId!);
      return false;
    } catch (err) {
      if (err instanceof NotFoundError) return true;
      throw err;
    }
  }

  /** Mirrors storage's part list into upload_session_parts and received_bytes (S20 "4 of 6 parts"). */
  private async syncParts(tx: Tx, row: UploadSessionRow): Promise<StoredPart[]> {
    const stored = await this.storage.listParts(row.storageKey!, row.storageUploadId!);
    for (const p of stored) {
      if (p.size <= 0) continue;
      await tx
        .insert(uploadSessionParts)
        .values({ companyId: row.companyId, uploadSessionId: row.id, partNo: p.partNo, sizeBytes: p.size, etag: p.etag })
        .onConflictDoUpdate({
          target: [uploadSessionParts.uploadSessionId, uploadSessionParts.partNo],
          set: { sizeBytes: p.size, etag: p.etag, receivedAt: new Date() },
          setWhere: sql`${uploadSessionParts.etag} <> excluded.etag`,
        });
    }
    const received = stored.reduce((sum, p) => sum + p.size, 0);
    await tx.update(uploadSessions).set({ receivedBytes: received }).where(eq(uploadSessions.id, row.id));
    return stored.filter((p) => p.size > 0);
  }

  private clientReport(row: UploadSessionRow, input: CompleteUploadInput): Partial<UploadSessionRow> {
    const out: Partial<UploadSessionRow> = {};
    if (input.clientAttemptCount !== undefined) {
      if (!Number.isInteger(input.clientAttemptCount) || input.clientAttemptCount < 0 || input.clientAttemptCount > 100_000) {
        throw new BusinessRuleError('VALIDATION_FAILED', 'clientAttemptCount must be a whole number from 0.', { field: 'clientAttemptCount' });
      }
      out.clientAttemptCount = Math.max(row.clientAttemptCount, input.clientAttemptCount);
    }
    if (input.clientLastErrorCode !== undefined) {
      if (input.clientLastErrorCode !== null && !CLIENT_ERROR.test(input.clientLastErrorCode)) {
        throw new BusinessRuleError('VALIDATION_FAILED', 'clientLastErrorCode must be a short code (letters, digits, _ . : -).', { field: 'clientLastErrorCode' });
      }
      out.clientLastErrorCode = input.clientLastErrorCode;
    }
    return out;
  }

  private async own(tx: Tx, owner: UploadOwner, uploadId: string, lock = false): Promise<UploadSessionRow> {
    const q = tx.select().from(uploadSessions).where(and(eq(uploadSessions.id, uploadId), eq(uploadSessions.companyId, owner.companyId))).limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row || row.userId !== owner.userId) throw new NotFoundError('Upload');
    return row;
  }

  private assertNotExpired(row: UploadSessionRow): void {
    if (isExpired(row)) throw new ConflictError('UPLOAD_EXPIRED', 'This upload has expired. Start the upload again.');
  }

  private async sizing(tx: Tx, sizeBytes: number): Promise<{ mode: 'single' | 'multipart'; partSize: number }> {
    const singleMax = await readSetting<number>(tx, 'uploads.singlePartMaxBytes');
    if (sizeBytes <= singleMax) return { mode: 'single', partSize: sizeBytes };
    let partSize = Math.min(Math.max(await readSetting<number>(tx, 'uploads.partSizeBytes'), MIN_PART_BYTES), MAX_PART_BYTES);
    // Keep within the store's part count by growing the part size when needed.
    if (Math.ceil(sizeBytes / partSize) > MAX_PARTS) partSize = Math.ceil(sizeBytes / MAX_PARTS);
    return { mode: 'multipart', partSize };
  }

  private async limits(tx: Tx, input: Pick<OpenUploadInput, 'purpose' | 'allowedContentTypes' | 'maxBytes'> & { contentType?: string }): Promise<{ allowed: readonly string[]; maxBytes: number }> {
    if (input.allowedContentTypes?.length && input.maxBytes) return { allowed: input.allowedContentTypes, maxBytes: input.maxBytes };
    switch (input.purpose) {
      case 'evidence':
        return {
          allowed: input.allowedContentTypes ?? (await readSetting<string[]>(tx, 'uploads.evidenceAllowedMimeTypes')),
          maxBytes: input.maxBytes ?? (await readSetting<number>(tx, 'uploads.evidenceMaxBytes')),
        };
      case 'document':
        return {
          allowed: input.allowedContentTypes ?? (await readSetting<string[]>(tx, 'documents.allowedMimeTypes')),
          maxBytes: input.maxBytes ?? (await readSetting<number>(tx, 'documents.maxSizeMb')) * 1024 * 1024,
        };
      default:
        // Completion of a session opened with explicit limits: the declared type is the only one accepted.
        if (input.contentType) return { allowed: [input.contentType], maxBytes: Number.MAX_SAFE_INTEGER };
        throw new Error(`Upload purpose ${input.purpose} needs allowedContentTypes and maxBytes`);
    }
  }

  /** Recovery uploads (BRD p8-39) run only under an active, unexpired grant for this person and device. */
  private async assertRecoveryGrant(tx: Tx, owner: UploadOwner, input: OpenUploadInput): Promise<void> {
    if (input.purpose !== 'evidence') throw new BusinessRuleError('RECOVERY_NOT_ALLOWED', 'Only evidence can be recovered.');
    const [grant] = await tx
      .select()
      .from(evidenceRecoveryGrants)
      .where(and(eq(evidenceRecoveryGrants.id, input.recoveryGrantId!), eq(evidenceRecoveryGrants.companyId, owner.companyId), gt(evidenceRecoveryGrants.expiresAt, new Date())))
      .limit(1);
    if (!grant || grant.status !== 'active') throw new ForbiddenError('There is no active recovery authorisation for this upload.', 'RECOVERY_NOT_AUTHORISED');
    if (grant.userId !== owner.userId || (owner.deviceId && !(await sameDeviceInstallation(tx, grant.deviceId, owner.deviceId)))) {
      throw new ForbiddenError('The recovery authorisation is for another person or device.', 'RECOVERY_NOT_AUTHORISED');
    }
    if (grant.jobId && input.jobId && grant.jobId !== input.jobId) throw new ForbiddenError('The recovery authorisation is for another job.', 'RECOVERY_NOT_AUTHORISED');
    if (grant.maxAssets !== null && grant.uploadedCount >= grant.maxAssets) throw new BusinessRuleError('RECOVERY_LIMIT_REACHED', 'The recovery authorisation has been used for all its files.');
  }

  private state(row: UploadSessionRow): UploadState {
    return {
      uploadId: row.id,
      status: row.status,
      verified: row.status === 'verified',
      storageKey: row.storageKey,
      sizeBytes: row.expectedBytes,
      sha256: row.expectedSha256,
      contentType: row.contentType,
      detectedContentType: row.detectedContentType,
      errorCode: (row.status === 'failed' || row.status === 'aborted' || row.status === 'expired' ? row.lastErrorCode : null) as UploadErrorCode | null,
      message: row.status === 'failed' ? row.failureReason : null,
      resultId: row.resultId,
      row,
    };
  }
}

function isExpired(row: UploadSessionRow): boolean {
  return row.expiresAt.getTime() <= Date.now();
}

async function readSetting<T>(tx: Tx, key: PlatformSettingKey): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  const value = row?.value as T | undefined;
  return value === undefined || value === null ? settingDefault<T>(key) : value;
}

/**
 * True when two device rows are the same app installation of the same person. A device revoked with a
 * recovery authorisation signs back in as a NEW devices row (auth keeps revoked rows final), so a
 * recovery grant issued for the old row must still match the re-registered installation (BRD p8-39).
 */
export async function sameDeviceInstallation(tx: Tx, grantDeviceId: string | null, actorDeviceId: string | null | undefined): Promise<boolean> {
  if (!grantDeviceId || !actorDeviceId) return !grantDeviceId;
  if (grantDeviceId === actorDeviceId) return true;
  const rows = rowsOf(
    await tx.execute(sql`select 1 from devices a join devices b on b.installation_id = a.installation_id and b.user_id = a.user_id
      where a.id = ${grantDeviceId} and b.id = ${actorDeviceId} limit 1`),
  );
  return rows.length > 0;
}
