import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { ConflictError, NotFoundError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { offsetOf, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { jobs, supportGrants, users } from '../../database/schema';
import type { CompanyListSupportRequestsQueryDto, DecideSupportRequestDto } from './dto/support-access.dto';
import type {
  CompanySupportRequestDetail,
  CompanySupportRequestPage,
  CompanySupportRequestSummary,
  SupportDecisionResult,
} from './dto/support-access.response';
import { accessLog, companyStatusOf, RESULT_LABELS, SCOPE_LABELS, SCOPE_REASON_LABELS, SUPPORT_DECIDED_TOPIC, sweepSupportGrants } from './support-common';

/** Company statuses (C51) → stored grant statuses. */
const COMPANY_STATUS_FILTER: Record<string, string[]> = {
  pending: ['pending'],
  granted: ['active'],
  declined: ['declined'],
  expired: ['expired', 'lapsed'],
  revoked: ['revoked'],
  ended: ['ended'],
  withdrawn: ['withdrawn'],
};

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/**
 * Company side of support access (C51; BRD p4 tenant approval, p5 early revocation). Every query runs
 * in the tenant's RLS scope and additionally filters by the session's company, so another company's
 * requests are never visible (404).
 */
@Injectable()
export class SupportRequestsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  private actor(): Actor & { companyId: string } {
    const actor = RequestContext.requireActor();
    if (!actor.companyId) throw new NotFoundError('Support request');
    return actor as Actor & { companyId: string };
  }

  private toSummary(g: typeof supportGrants.$inferSelect, jobNumber: string | null): CompanySupportRequestSummary {
    return {
      id: g.id,
      number: g.reference,
      status: companyStatusOf(g.status),
      expiredBeforeDecision: g.status === 'lapsed',
      requesterLabel: 'Platform support',
      scopeLabel: SCOPE_LABELS[g.scopeType] ?? g.scopeType,
      job: g.jobId && jobNumber ? { id: g.jobId, number: jobNumber } : null,
      durationMinutes: g.durationMinutes,
      createdAt: g.createdAt.toISOString(),
      requestExpiresAt: g.requestExpiresAt.toISOString(),
      grantedUntil: g.status === 'active' || g.status === 'revoked' || g.status === 'ended' || g.status === 'expired' ? iso(g.expiresAt) : null,
    };
  }

  async list(query: CompanyListSupportRequestsQueryDto): Promise<CompanySupportRequestPage> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const filters: SQL[] = [eq(supportGrants.companyId, actor.companyId)];
      if (query.status) filters.push(inArray(supportGrants.status, COMPANY_STATUS_FILTER[query.status] as Array<(typeof supportGrants.$inferSelect)['status']>));
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select({ g: supportGrants, jobNumber: jobs.jobNumber })
        .from(supportGrants)
        .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
        .where(and(...filters))
        .orderBy(desc(supportGrants.createdAt), desc(supportGrants.id))
        .limit(limit)
        .offset(offset);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(supportGrants).where(and(...filters));
      return paged(
        rows.map((r) => this.toSummary(r.g, r.jobNumber)),
        Number(n),
        query,
      );
    });
  }

  private async load(tx: Tx, companyId: string, id: string) {
    const [row] = await tx
      .select({ g: supportGrants, jobNumber: jobs.jobNumber })
      .from(supportGrants)
      .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
      .where(and(eq(supportGrants.id, id), eq(supportGrants.companyId, companyId)))
      .limit(1);
    if (!row) throw new NotFoundError('Support request');
    return row;
  }

  async detail(id: string): Promise<CompanySupportRequestDetail> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g, jobNumber } = await this.load(tx, actor.companyId, id);
      const [req] = await tx.select({ first: users.firstName, last: users.lastName }).from(users).where(eq(users.id, g.requestedBy)).limit(1);
      const [decider] = g.decidedBy ? await tx.select({ id: users.id, first: users.firstName, last: users.lastName }).from(users).where(eq(users.id, g.decidedBy)).limit(1) : [];
      const [prior] = await tx
        .select()
        .from(supportGrants)
        .where(and(eq(supportGrants.companyId, actor.companyId), ne(supportGrants.id, g.id), sql`${supportGrants.createdAt} < ${g.createdAt}`))
        .orderBy(desc(supportGrants.createdAt))
        .limit(1);
      return {
        ...this.toSummary(g, jobNumber),
        reasonLabel: SCOPE_REASON_LABELS[g.scopeType] ?? 'Support',
        reasonDetail: g.purpose,
        requesterName: req ? `${req.first} ${req.last}`.trim() : 'Platform support',
        evidenceDownloadAllowed: g.downloadAllowed,
        decidedBy: decider ? { id: decider.id, name: `${decider.first} ${decider.last}`.trim() } : null,
        decidedAt: iso(g.decidedAt),
        priorRequest: prior
          ? { number: prior.reference, purpose: SCOPE_LABELS[prior.scopeType] ?? prior.scopeType, durationMinutes: prior.durationMinutes, result: RESULT_LABELS[prior.status] ?? prior.status }
          : null,
        accessLog: await accessLog(tx, g.id),
      };
    });
  }

  private async decided(tx: Tx, g: typeof supportGrants.$inferSelect, outcome: 'granted' | 'declined' | 'revoked'): Promise<void> {
    await this.outbox.enqueue(SUPPORT_DECIDED_TOPIC, { grantId: g.id, outcome }, { dedupeKey: `${SUPPORT_DECIDED_TOPIC}:${g.id}:${outcome}` }, tx);
  }

  async grant(id: string): Promise<SupportDecisionResult> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g } = await this.load(tx, actor.companyId, id);
      if (g.status === 'lapsed' || (g.status === 'pending' && g.requestExpiresAt <= new Date())) {
        throw new ConflictError('REQUEST_EXPIRED', 'This request expired before a decision.');
      }
      if (g.status !== 'pending') throw new ConflictError('NOT_PENDING', `${g.reference} is no longer pending.`);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + g.durationMinutes * 60_000);
      const result = await tx
        .update(supportGrants)
        .set({ status: 'active', decidedBy: actor.userId, decidedAt: now, startsAt: now, expiresAt, updatedAt: now, rowVersion: sql`${supportGrants.rowVersion} + 1` })
        .where(and(eq(supportGrants.id, id), eq(supportGrants.rowVersion, g.rowVersion)));
      assertUpdated(result);
      await this.audit.record(
        {
          action: 'support.access.granted',
          entityType: 'support_grant',
          entityId: id,
          jobId: g.jobId,
          summary: `Granted ${g.reference} (${SCOPE_LABELS[g.scopeType]}) for ${g.durationMinutes} minutes`,
          after: { status: 'active', startsAt: now.toISOString(), expiresAt: expiresAt.toISOString() },
        },
        tx,
      );
      await this.decided(tx, g, 'granted');
      return { id, number: g.reference, status: 'granted', grantedUntil: expiresAt.toISOString(), jobId: g.jobId };
    });
  }

  async decline(id: string, dto: DecideSupportRequestDto): Promise<SupportDecisionResult> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g } = await this.load(tx, actor.companyId, id);
      if (g.status === 'lapsed') throw new ConflictError('REQUEST_EXPIRED', 'This request expired before a decision.');
      if (g.status !== 'pending') throw new ConflictError('NOT_PENDING', `${g.reference} is no longer pending.`);
      const now = new Date();
      const result = await tx
        .update(supportGrants)
        .set({ status: 'declined', decidedBy: actor.userId, decidedAt: now, decisionNote: dto.reason ?? null, updatedAt: now, rowVersion: sql`${supportGrants.rowVersion} + 1` })
        .where(and(eq(supportGrants.id, id), eq(supportGrants.rowVersion, g.rowVersion)));
      assertUpdated(result);
      await this.audit.record(
        { action: 'support.access.declined', entityType: 'support_grant', entityId: id, jobId: g.jobId, summary: `Declined ${g.reference}`, reason: dto.reason ?? null },
        tx,
      );
      await this.decided(tx, g, 'declined');
      return { id, number: g.reference, status: 'declined', grantedUntil: null, jobId: g.jobId };
    });
  }

  async revoke(id: string, dto: DecideSupportRequestDto): Promise<SupportDecisionResult> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g } = await this.load(tx, actor.companyId, id);
      if (g.status !== 'active') throw new ConflictError('NOT_ACTIVE', `${g.reference} is not active.`);
      const now = new Date();
      const result = await tx
        .update(supportGrants)
        .set({ status: 'revoked', revokedBy: actor.userId, revokedAt: now, revokedReason: dto.reason ?? null, updatedAt: now, rowVersion: sql`${supportGrants.rowVersion} + 1` })
        .where(and(eq(supportGrants.id, id), eq(supportGrants.rowVersion, g.rowVersion)));
      assertUpdated(result);
      await this.audit.record(
        { action: 'support.access.revoked', entityType: 'support_grant', entityId: id, jobId: g.jobId, summary: `Revoked ${g.reference} early`, reason: dto.reason ?? null },
        tx,
      );
      await this.decided(tx, g, 'revoked');
      return { id, number: g.reference, status: 'revoked', grantedUntil: iso(g.expiresAt), jobId: g.jobId };
    });
  }
}
