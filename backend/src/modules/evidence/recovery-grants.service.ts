import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../common/context/request-context';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { evidenceRecoveryGrants } from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import type { CreateRecoveryGrantDto, RevokeRecoveryGrantDto } from './dto/evidence.dto';
import type { RecoveryGrantList, RecoveryGrantResponse } from './dto/evidence.response';
import { userNames } from './evidence-support';

type GrantRow = typeof evidenceRecoveryGrants.$inferSelect;

/**
 * Authorised recovery of originals still held on a device (BRD p8-39, field-app-1 Q26): a holder of
 * evidence.recover (with step-up) issues a time-limited grant for a named person and device; uploads
 * under it go to restricted review. The grantor is never the person recovering (separation of duties).
 */
@Injectable()
export class RecoveryGrantsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  private async view(tx: Tx, rows: GrantRow[]): Promise<RecoveryGrantResponse[]> {
    const names = await userNames(tx, rows.map((r) => r.userId));
    const now = Date.now();
    return rows.map((r) => ({
      grantId: r.id,
      memberId: r.membershipId,
      memberName: names.get(r.userId) ?? null,
      deviceId: r.deviceId,
      jobId: r.jobId,
      reason: r.reason,
      status: r.status === 'active' && r.expiresAt.getTime() <= now ? 'expired' : r.status,
      expiresAt: r.expiresAt.toISOString(),
      maxAssets: r.maxAssets,
      uploadedCount: r.uploadedCount,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async create(actor: Actor, dto: CreateRecoveryGrantDto, idempotencyKey?: string): Promise<RecoveryGrantResponse> {
    return this.db.tx(async (tx) => {
      const member = firstRow<{ user_id: string }>(await tx.execute(sql`select user_id from memberships where id = ${dto.memberId} and company_id = ${actor.companyId!}`));
      if (!member) throw new NotFoundError('member', 'Team member not found.');
      if (member.user_id === actor.userId) throw new ForbiddenError('You can’t authorise recovery of your own uploads; ask another manager.', 'SELF_GRANT');
      const device = firstRow<{ id: string }>(await tx.execute(sql`select id from devices where id = ${dto.deviceId} and user_id = ${member.user_id} and company_id = ${actor.companyId!}`));
      if (!device) throw new NotFoundError('device', 'This device is not registered to the team member.');
      if (dto.jobId && !firstRow(await tx.execute(sql`select 1 from jobs where id = ${dto.jobId} and company_id = ${actor.companyId!}`))) throw new NotFoundError('job', 'Job not found.');
      const active = firstRow(
        await tx.execute(sql`select 1 from evidence_recovery_grants where user_id = ${member.user_id} and device_id = ${dto.deviceId} and status = 'active' and expires_at > now()
          and job_id is not distinct from ${dto.jobId ?? null}::uuid limit 1`),
      );
      if (active) throw new ConflictError('GRANT_EXISTS', 'An active recovery authorisation already covers this person and device.');
      const hours = Number(await readSetting<number>(tx, 'evidence.recoveryGrantHours')) || 24;
      const [row] = await tx
        .insert(evidenceRecoveryGrants)
        .values({
          companyId: actor.companyId!,
          userId: member.user_id,
          membershipId: dto.memberId,
          deviceId: dto.deviceId,
          jobId: dto.jobId ?? null,
          reason: dto.reason.trim(),
          status: 'active',
          expiresAt: new Date(Date.now() + hours * 3600_000),
          maxAssets: dto.maxAssets ?? null,
          grantedBy: actor.userId,
          grantedByMembershipId: actor.membershipId!,
          idempotencyKey: idempotencyKey ?? randomUUID(),
        })
        .returning();
      // A revoked device may sign back in only with a recovery authorisation (auth registers it as a new
      // device row for the same installation, which the grant still matches).
      await tx.execute(sql`update devices set recovery_authorised_at = now(), recovery_authorised_by = ${actor.userId}
        where id = ${dto.deviceId} and revoked_at is not null and recovery_authorised_at is null`);
      await this.audit.record(
        {
          action: 'evidence.recovery_granted',
          entityType: 'evidence_recovery_grant',
          entityId: row!.id,
          jobId: dto.jobId ?? null,
          summary: `Authorised recovery of original evidence for ${hours} hours`,
          after: { memberId: dto.memberId, deviceId: dto.deviceId, jobId: dto.jobId ?? null, maxAssets: dto.maxAssets ?? null },
          reason: dto.reason.trim(),
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [member.user_id],
          type: 'evidence.recovery_granted',
          title: 'Upload your saved evidence',
          body: `You can upload the original photos still saved on your device for the next ${hours} hours. They will be checked by the office before they count.`,
          entityType: 'evidence_recovery_grant',
          entityId: row!.id,
          ...(dto.jobId ? { jobId: dto.jobId } : {}),
        },
        tx,
      );
      return (await this.view(tx, [row!]))[0]!;
    });
  }

  async list(actor: Actor, status?: string): Promise<RecoveryGrantList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select()
        .from(evidenceRecoveryGrants)
        .where(and(eq(evidenceRecoveryGrants.companyId, actor.companyId!), status === 'active' ? eq(evidenceRecoveryGrants.status, 'active') : undefined))
        .orderBy(desc(evidenceRecoveryGrants.createdAt))
        .limit(100);
      return { items: await this.view(tx, rows) };
    });
  }

  async revoke(actor: Actor, grantId: string, dto: RevokeRecoveryGrantDto): Promise<RecoveryGrantResponse> {
    return this.db.tx(async (tx) => {
      const [row] = await tx.select().from(evidenceRecoveryGrants).where(and(eq(evidenceRecoveryGrants.id, grantId), eq(evidenceRecoveryGrants.companyId, actor.companyId!))).for('update');
      if (!row) throw new NotFoundError('grant', 'Recovery authorisation not found.');
      if (row.status !== 'active') throw new ConflictError('GRANT_CLOSED', `This authorisation is already ${row.status}.`);
      const now = new Date();
      const [updated] = await tx
        .update(evidenceRecoveryGrants)
        .set({ status: 'revoked', revokedAt: now, revokedBy: actor.userId, revokedReason: dto.reason.trim(), updatedAt: now })
        .where(eq(evidenceRecoveryGrants.id, row.id))
        .returning();
      await this.audit.record(
        { action: 'evidence.recovery_revoked', entityType: 'evidence_recovery_grant', entityId: row.id, jobId: row.jobId, summary: 'Revoked a recovery authorisation', reason: dto.reason.trim() },
        tx,
      );
      return (await this.view(tx, [updated!]))[0]!;
    });
  }

  /** The field user's own active grants (the app shows the recovery upload when one exists). */
  async mine(actor: Actor): Promise<RecoveryGrantList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select()
        .from(evidenceRecoveryGrants)
        .where(and(eq(evidenceRecoveryGrants.companyId, actor.companyId!), eq(evidenceRecoveryGrants.userId, actor.userId), eq(evidenceRecoveryGrants.status, 'active'), sql`${evidenceRecoveryGrants.expiresAt} > now()`))
        .orderBy(desc(evidenceRecoveryGrants.createdAt));
      return { items: await this.view(tx, rows) };
    });
  }
}
