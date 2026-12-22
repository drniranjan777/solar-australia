import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { sha256Hex } from '../../common/utils/crypto';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { platformSettings, uploadSessions } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import type { CreateUploadDto } from './dto/team.dto';
import type { UploadSessionResponse, UploadStateResponse } from './dto/team.response';
import { CREDENTIAL_DOCUMENT_MAX_BYTES, CREDENTIAL_DOCUMENT_TYPES, scanCredentialDocument } from './file-scan';

type UploadRow = typeof uploadSessions.$inferSelect;

export interface AttachedFile {
  evidenceKey: string;
  evidenceFileName: string;
  evidenceContentType: string;
  evidenceByteSize: number;
  evidenceUploadedBy: string;
  evidenceUploadedAt: Date;
  evidenceScanStatus: 'clean';
  evidenceScanCheckedAt: Date;
}

/**
 * Uploads of files that belong to a record created afterwards (C25 credential documents, BRD p4
 * "record ... evidence"): POST /files/uploads opens an upload_sessions row (purpose `credential`), the
 * browser sends the bytes to PUT /files/uploads/:fileId/content, POST /files/uploads/:fileId/complete
 * checks the content (file-scan.ts) and the SHA-256 the browser declared, and the credential then
 * references the verified upload by fileId (upload_sessions.result_id points back at the credential).
 * Files are stored privately under companies/{companyId}/credentials/ and only reached through
 * access-checked, logged signed links.
 */
@Injectable()
export class UploadsService {
  constructor(
    private readonly db: DbService,
    private readonly storage: StorageService,
  ) {}

  async create(actor: Actor, dto: CreateUploadDto): Promise<UploadSessionResponse> {
    if (!(CREDENTIAL_DOCUMENT_TYPES as readonly string[]).includes(dto.contentType)) {
      throw new BusinessRuleError('CONTENT_TYPE_REJECTED', 'Upload a PDF, JPG or PNG file.', { field: 'contentType' });
    }
    if (dto.sizeBytes > CREDENTIAL_DOCUMENT_MAX_BYTES) {
      throw new BusinessRuleError('FILE_TOO_LARGE', 'The file is larger than 10 MB.', { maxBytes: CREDENTIAL_DOCUMENT_MAX_BYTES });
    }
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      const id = randomUUID();
      const ttlHours = await this.ttlHours(tx);
      const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
      await tx.insert(uploadSessions).values({
        id,
        companyId,
        userId: actor.userId,
        idempotencyKey: `upload:${id}`,
        purpose: 'credential',
        fileName: dto.fileName,
        contentType: dto.contentType,
        expectedBytes: dto.sizeBytes,
        expectedSha256: dto.sha256,
        partSize: dto.sizeBytes,
        status: 'open',
        storageKey: StorageService.companyKey(companyId, 'credentials', 'uploads', id),
        expiresAt,
      });
      return { fileId: id, uploadPath: `/files/uploads/${id}/content`, method: 'PUT', expiresAt: expiresAt.toISOString(), maxBytes: CREDENTIAL_DOCUMENT_MAX_BYTES };
    });
  }

  /** Stores the bytes. A size or checksum mismatch closes the session as failed (the browser starts again). */
  async content(actor: Actor, fileId: string, file: { buffer: Buffer; size: number } | undefined): Promise<UploadStateResponse> {
    if (!file?.buffer) throw ValidationFailedError.field('file', 'Choose a file to upload.');
    const session = await this.db.tx((tx) => this.own(tx, actor, fileId));
    this.assertOpen(session);
    const now = new Date();
    let failure: { code: 'SIZE_MISMATCH' | 'CHECKSUM_MISMATCH'; reason: string } | null = null;
    const sha = sha256Hex(file.buffer);
    if (file.buffer.length !== session.expectedBytes) failure = { code: 'SIZE_MISMATCH', reason: 'The file size does not match the upload. Try again.' };
    else if (sha !== session.expectedSha256) failure = { code: 'CHECKSUM_MISMATCH', reason: 'The file changed during upload. Try again.' };
    if (!failure) await this.storage.put(session.storageKey!, file.buffer, { contentType: session.contentType, metadata: { sha256: sha } });
    const updated = await this.db.tx(async (tx) => {
      const values = failure
        ? { status: 'failed' as const, failedAt: now, lastErrorCode: failure.code, failureReason: failure.reason, updatedAt: now }
        : { status: 'completed' as const, receivedBytes: file.buffer.length, computedSha256: sha, completedAt: now, updatedAt: now };
      const [row] = await tx
        .update(uploadSessions)
        .set(values)
        .where(and(eq(uploadSessions.id, session.id), eq(uploadSessions.status, 'open')))
        .returning();
      if (!row) throw new ConflictError('UPLOAD_CLOSED', 'This upload has already finished. Start a new upload.');
      return row;
    });
    return state(updated);
  }

  /** Checks the stored file; verified uploads can be attached to a credential. Repeat calls return the result. */
  async complete(actor: Actor, fileId: string): Promise<UploadStateResponse> {
    const session = await this.db.tx((tx) => this.own(tx, actor, fileId));
    if (session.status === 'verified' || session.status === 'failed') return state(session);
    if (session.status !== 'completed') throw new ConflictError('UPLOAD_INCOMPLETE', 'Upload the file before completing it.');
    const buffer = await this.storage.getBuffer(session.storageKey!);
    const scan = scanCredentialDocument(buffer, session.contentType);
    const sha = sha256Hex(buffer);
    const now = new Date();
    const checksumOk = sha === session.expectedSha256;
    const updated = await this.db.tx(async (tx) => {
      const [row] = await tx
        .update(uploadSessions)
        .set(
          scan.clean && checksumOk
            ? { status: 'verified', verifiedAt: now, computedSha256: sha, updatedAt: now }
            : {
                status: 'failed',
                failedAt: now,
                lastErrorCode: checksumOk ? 'CONTENT_TYPE_REJECTED' : 'CHECKSUM_MISMATCH',
                failureReason: checksumOk ? scan.reason : 'The stored file does not match the upload.',
                updatedAt: now,
              },
        )
        .where(and(eq(uploadSessions.id, session.id), eq(uploadSessions.status, 'completed')))
        .returning();
      return row ?? (await this.own(tx, actor, fileId));
    });
    if (updated.status === 'failed') await this.storage.delete(updated.storageKey!).catch(() => undefined);
    return state(updated);
  }

  /**
   * Links a verified credential upload to the credential (in the caller's transaction) and returns the
   * evidence columns to store on it. 422 UPLOAD_NOT_READY when the file is not a clean, unused upload.
   */
  async attach(tx: Tx, actor: Actor, fileId: string, credentialId: string): Promise<AttachedFile> {
    const [row] = await tx
      .select()
      .from(uploadSessions)
      .where(and(eq(uploadSessions.id, fileId), eq(uploadSessions.companyId, actor.companyId!), eq(uploadSessions.purpose, 'credential')))
      .limit(1);
    if (!row || row.status !== 'verified' || (row.resultId && row.resultId !== credentialId)) {
      throw new BusinessRuleError('UPLOAD_NOT_READY', 'Upload the credential document again: it has not passed the security scan or is already used.', { field: 'fileId' });
    }
    if (!row.resultId) await tx.update(uploadSessions).set({ resultId: credentialId, updatedAt: new Date() }).where(eq(uploadSessions.id, row.id));
    return {
      evidenceKey: row.storageKey!,
      evidenceFileName: row.fileName ?? 'credential',
      evidenceContentType: row.contentType,
      evidenceByteSize: row.expectedBytes,
      evidenceUploadedBy: row.userId,
      evidenceUploadedAt: row.completedAt ?? row.createdAt,
      evidenceScanStatus: 'clean',
      evidenceScanCheckedAt: row.verifiedAt ?? new Date(),
    };
  }

  private async own(tx: Tx, actor: Actor, fileId: string): Promise<UploadRow> {
    const [row] = await tx
      .select()
      .from(uploadSessions)
      .where(and(eq(uploadSessions.id, fileId), eq(uploadSessions.companyId, actor.companyId!), eq(uploadSessions.userId, actor.userId), eq(uploadSessions.purpose, 'credential')))
      .limit(1);
    if (!row) throw new NotFoundError('Upload');
    return row;
  }

  private assertOpen(session: UploadRow): void {
    if (session.status !== 'open') throw new ConflictError('UPLOAD_CLOSED', 'This upload has already finished. Start a new upload.');
    if (session.expiresAt <= new Date()) throw new ConflictError('UPLOAD_EXPIRED', 'This upload link has expired. Start a new upload.');
  }

  private async ttlHours(tx: Tx): Promise<number> {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'uploads.sessionTtlHours')).limit(1);
    return typeof row?.value === 'number' && row.value > 0 ? row.value : settingDefault<number>('uploads.sessionTtlHours');
  }
}

function state(row: UploadRow): UploadStateResponse {
  const scanStatus = row.status === 'verified' ? 'clean' : row.status === 'failed' ? 'rejected' : row.status === 'completed' ? 'scanning' : 'pending';
  return {
    fileId: row.id,
    status: row.status,
    scanStatus,
    fileName: row.fileName ?? '',
    contentType: row.contentType,
    sizeBytes: row.expectedBytes,
    failureReason: row.failureReason ?? null,
  };
}
