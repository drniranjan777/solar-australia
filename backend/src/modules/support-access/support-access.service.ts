import { Injectable } from '@nestjs/common';
import { aliasedTable, and, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { formatAud } from '../../common/utils/money';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, jobs, platformSettings, supportAccessEvents, supportGrants, users } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import type { CreateSupportRequestDto, EndSupportAccessDto, ListSupportRequestsQueryDto } from './dto/support-access.dto';
import type {
  ScopedResource,
  SupportRequestDetail,
  SupportCompanySummary,
  SupportRequestOptions,
  SupportRequestPage,
  SupportRequestSummary,
} from './dto/support-access.response';
import { accessLog, approverLabelOf, approverRoles, approverUserIds, durationLabel, JOB_SCOPES, SCOPE_LABELS, sweepSupportGrants } from './support-common';

const requester = aliasedTable(users, 'requester');

export interface SupportSettings {
  durationOptions: number[];
  maxDurationMinutes: number;
  requestLapseHours: number;
}

export async function supportSettings(tx: Tx): Promise<SupportSettings> {
  const keys = ['support.durationOptionsMinutes', 'support.maxDurationMinutes', 'support.requestLapseHours'] as const;
  const rows = await tx.select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(inArray(platformSettings.key, [...keys]));
  const value = (key: (typeof keys)[number]) => rows.find((r) => r.key === key)?.value ?? settingDefault(key);
  const max = Number(value('support.maxDurationMinutes'));
  const options = (Array.isArray(value('support.durationOptionsMinutes')) ? (value('support.durationOptionsMinutes') as unknown[]) : [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n <= max)
    .sort((a, b) => a - b);
  return { durationOptions: options, maxDurationMinutes: max, requestLapseHours: Number(value('support.requestLapseHours')) };
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/**
 * Platform side of temporary support access (S20, S20-A; BRD p4 "no routine access to customer
 * evidence", p5 "record the request, scope, tenant approval, expiry and every file access").
 * Requests are created in platform scope; scoped reads run in the tenant's own RLS scope under the
 * active grant and every attempt is logged in support_access_events.
 */
@Injectable()
export class SupportAccessService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  private actor(): Actor {
    return RequestContext.requireActor();
  }

  private summarySelect() {
    return {
      g: supportGrants,
      companyCode: companies.code,
      companyName: companies.tradingName,
      jobNumber: jobs.jobNumber,
      requesterFirst: requester.firstName,
      requesterLast: requester.lastName,
    };
  }

  private toSummary(r: {
    g: typeof supportGrants.$inferSelect;
    companyCode: string;
    companyName: string;
    jobNumber: string | null;
    requesterFirst: string | null;
    requesterLast: string | null;
  }): SupportRequestSummary {
    const g = r.g;
    return {
      id: g.id,
      reference: g.reference,
      company: { id: g.companyId, code: r.companyCode, tradingName: r.companyName },
      scopeType: g.scopeType,
      scopeLabel: SCOPE_LABELS[g.scopeType] ?? g.scopeType,
      job: g.jobId && r.jobNumber ? { id: g.jobId, number: r.jobNumber } : null,
      durationMinutes: g.durationMinutes,
      status: g.status,
      requestedBy: { id: g.requestedBy, name: `${r.requesterFirst ?? ''} ${r.requesterLast ?? ''}`.trim() || 'Platform support' },
      createdAt: g.createdAt.toISOString(),
      requestExpiresAt: g.requestExpiresAt.toISOString(),
      startsAt: iso(g.startsAt),
      expiresAt: iso(g.expiresAt),
    };
  }

  async options(): Promise<SupportRequestOptions> {
    return this.db.tx(async (tx) => {
      const s = await supportSettings(tx);
      const list = await tx
        .select({ id: companies.id, code: companies.code, tradingName: companies.tradingName })
        .from(companies)
        .where(inArray(companies.status, ['active', 'suspended']))
        .orderBy(companies.tradingName);
      return {
        durations: s.durationOptions.map((minutes) => ({ minutes, label: durationLabel(minutes) })),
        maxDurationMinutes: s.maxDurationMinutes,
        requestLapseHours: s.requestLapseHours,
        scopes: Object.entries(SCOPE_LABELS).map(([value, label]) => ({ value, label, requiresJob: JOB_SCOPES.has(value) })),
        companies: list,
      };
    });
  }

  /** S20 Access limits for the chosen company: approver roles, the open request and the lapse window. */
  async companySummary(companyId: string): Promise<SupportCompanySummary> {
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId)).limit(1);
      if (!company) throw new NotFoundError('Company');
      const s = await supportSettings(tx);
      const roles = await approverRoles(tx, companyId);
      const [open] = await tx
        .select(this.summarySelect())
        .from(supportGrants)
        .innerJoin(companies, eq(companies.id, supportGrants.companyId))
        .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
        .leftJoin(requester, eq(requester.id, supportGrants.requestedBy))
        .where(and(eq(supportGrants.companyId, companyId), inArray(supportGrants.status, ['pending', 'active'])))
        .orderBy(sql`case when ${supportGrants.status} = 'active' then 0 else 1 end`, desc(supportGrants.createdAt))
        .limit(1);
      return {
        companyId,
        approverRoles: roles.names,
        approverLabel: approverLabelOf(roles.names),
        approverCount: roles.approverCount,
        current: open ? this.toSummary(open) : null,
        requestLapseHours: s.requestLapseHours,
      };
    });
  }

  async list(query: ListSupportRequestsQueryDto): Promise<SupportRequestPage> {
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const filters: SQL[] = [];
      if (query.status) filters.push(eq(supportGrants.status, query.status));
      if (query.companyId) filters.push(eq(supportGrants.companyId, query.companyId));
      if (query.q?.trim()) {
        const p = likePattern(query.q);
        filters.push(or(ilike(supportGrants.reference, p), ilike(companies.tradingName, p), ilike(companies.code, p), ilike(jobs.jobNumber, p))!);
      }
      const where = filters.length ? and(...filters) : undefined;
      const order = orderByFrom(
        query.sort,
        { createdAt: supportGrants.createdAt, reference: supportGrants.reference, status: supportGrants.status, company: companies.tradingName },
        desc(supportGrants.createdAt),
      );
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select(this.summarySelect())
        .from(supportGrants)
        .innerJoin(companies, eq(companies.id, supportGrants.companyId))
        .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
        .leftJoin(requester, eq(requester.id, supportGrants.requestedBy))
        .where(where)
        .orderBy(order, desc(supportGrants.id))
        .limit(limit)
        .offset(offset);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(supportGrants)
        .innerJoin(companies, eq(companies.id, supportGrants.companyId))
        .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
        .where(where);
      return paged(
        rows.map((r) => this.toSummary(r)),
        Number(n),
        query,
      );
    });
  }

  private async loadGrant(tx: Tx, id: string) {
    const [row] = await tx
      .select(this.summarySelect())
      .from(supportGrants)
      .innerJoin(companies, eq(companies.id, supportGrants.companyId))
      .leftJoin(jobs, eq(jobs.id, supportGrants.jobId))
      .leftJoin(requester, eq(requester.id, supportGrants.requestedBy))
      .where(eq(supportGrants.id, id))
      .limit(1);
    if (!row) throw new NotFoundError('Support request');
    return row;
  }

  async detail(id: string): Promise<SupportRequestDetail> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const row = await this.loadGrant(tx, id);
      const g = row.g;
      const [decider] = g.decidedBy ? await tx.select({ id: users.id, first: users.firstName, last: users.lastName }).from(users).where(eq(users.id, g.decidedBy)).limit(1) : [];
      return {
        ...this.toSummary(row),
        purpose: g.purpose,
        uploadRef: g.uploadRef,
        downloadAllowed: g.downloadAllowed,
        approverLabel: approverLabelOf((await approverRoles(tx, g.companyId)).names),
        decidedBy: decider ? { id: decider.id, name: `${decider.first} ${decider.last}`.trim() } : null,
        decidedAt: iso(g.decidedAt),
        decisionNote: g.decisionNote,
        withdrawnAt: iso(g.withdrawnAt),
        revokedAt: iso(g.revokedAt),
        revokedReason: g.revokedReason,
        endedAt: iso(g.endedAt),
        endReason: g.endReason,
        canOpen: g.status === 'active' && g.requestedBy === actor.userId && !!g.expiresAt && g.expiresAt > new Date(),
        accessLog: await accessLog(tx, g.id),
        rowVersion: g.rowVersion,
      };
    });
  }

  async create(dto: CreateSupportRequestDto): Promise<SupportRequestSummary> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const s = await supportSettings(tx);
      if (!s.durationOptions.includes(dto.durationMinutes) || dto.durationMinutes > s.maxDurationMinutes) {
        throw ValidationFailedError.field('durationMinutes', `Choose a duration of ${s.durationOptions.join(', ')} minutes.`);
      }
      const [company] = await tx.select().from(companies).where(eq(companies.id, dto.companyId)).limit(1);
      if (!company) throw ValidationFailedError.field('companyId', 'Choose a company.');
      if (company.status !== 'active' && company.status !== 'suspended') {
        throw new BusinessRuleError('COMPANY_NOT_ELIGIBLE', `${company.tradingName} is ${company.status}; support access needs an active or suspended company.`);
      }
      let jobId: string | null = null;
      if (JOB_SCOPES.has(dto.scopeType)) {
        if (!dto.jobRef) throw ValidationFailedError.field('jobRef', 'Enter the job number.');
        const [job] = await tx
          .select({ id: jobs.id })
          .from(jobs)
          .where(and(eq(jobs.companyId, company.id), sql`upper(${jobs.jobNumber}) = upper(${dto.jobRef})`))
          .limit(1);
        if (!job) throw ValidationFailedError.field('jobRef', `No job with this number in ${company.tradingName}.`);
        jobId = job.id;
      }
      if (dto.uploadRef && dto.scopeType !== 'upload_event') throw ValidationFailedError.field('uploadRef', 'An upload reference applies only to One upload event.');

      const [ticket] = await tx.select({ id: supportGrants.id }).from(supportGrants).where(eq(supportGrants.reference, dto.ticket)).limit(1);
      if (ticket) throw new ConflictError('TICKET_IN_USE', `${dto.ticket} is already used by another support request.`, { field: 'ticket' });
      const [open] = await tx
        .select({ reference: supportGrants.reference, status: supportGrants.status })
        .from(supportGrants)
        .where(
          and(
            eq(supportGrants.companyId, company.id),
            eq(supportGrants.scopeType, dto.scopeType),
            jobId ? eq(supportGrants.jobId, jobId) : sql`${supportGrants.jobId} is null`,
            inArray(supportGrants.status, ['pending', 'active']),
          ),
        )
        .limit(1);
      if (open) {
        throw new ConflictError(
          'DUPLICATE_SUPPORT_REQUEST',
          `${open.reference} is already ${open.status === 'active' ? 'active' : 'pending'} for this ${jobId ? 'job' : 'scope'}.`,
          { reference: open.reference },
        );
      }

      const requestExpiresAt = new Date(Date.now() + s.requestLapseHours * 3_600_000);
      const [created] = await tx
        .insert(supportGrants)
        .values({
          reference: dto.ticket,
          companyId: company.id,
          requestedBy: actor.userId,
          scopeType: dto.scopeType,
          jobId,
          uploadRef: dto.scopeType === 'upload_event' ? (dto.uploadRef ?? null) : null,
          purpose: dto.reason,
          durationMinutes: dto.durationMinutes,
          downloadAllowed: false,
          status: 'pending',
          requestExpiresAt,
        })
        .returning({ id: supportGrants.id });

      await this.audit.record(
        {
          action: 'support.requested',
          entityType: 'support_grant',
          entityId: created.id,
          companyId: company.id,
          jobId,
          summary: `Requested ${SCOPE_LABELS[dto.scopeType]} access to ${company.tradingName} for ${dto.durationMinutes} minutes (${dto.ticket})`,
          after: { reference: dto.ticket, scopeType: dto.scopeType, jobRef: dto.jobRef ?? null, uploadRef: dto.uploadRef ?? null, durationMinutes: dto.durationMinutes },
          reason: dto.reason,
        },
        tx,
      );
      const approvers = await approverUserIds(tx, company.id);
      await this.notifier.notify(
        {
          userIds: approvers,
          companyId: company.id,
          type: 'support.access_requested',
          title: `Support access request ${dto.ticket}`,
          body: `Platform support asks for ${SCOPE_LABELS[dto.scopeType].toLowerCase()} access for ${dto.durationMinutes} minutes.`,
          severity: 'warning',
          link: `/support/${created.id}`,
          entityType: 'support_grant',
          entityId: created.id,
          jobId: jobId ?? undefined,
          requiresAction: 'approval',
          channels: ['email'],
          templateKey: 'support_access_request',
          variables: {
            'company.name': company.tradingName,
            'support.reference': dto.ticket,
            'support.reason': dto.reason,
            'support.duration_minutes': dto.durationMinutes,
          },
        },
        tx,
      );
      return this.toSummary(await this.loadGrant(tx, created.id));
    });
  }

  async withdraw(id: string): Promise<SupportRequestSummary> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g, companyName } = await this.loadGrant(tx, id);
      if (g.status !== 'pending') throw new ConflictError('NOT_PENDING', `${g.reference} is no longer pending.`);
      const now = new Date();
      const result = await tx
        .update(supportGrants)
        .set({ status: 'withdrawn', withdrawnBy: actor.userId, withdrawnAt: now, updatedAt: now, rowVersion: sql`${supportGrants.rowVersion} + 1` })
        .where(and(eq(supportGrants.id, id), eq(supportGrants.rowVersion, g.rowVersion)));
      assertUpdated(result);
      await this.audit.record(
        { action: 'support.withdrawn', entityType: 'support_grant', entityId: id, companyId: g.companyId, jobId: g.jobId, summary: `Withdrew ${g.reference} (${companyName})` },
        tx,
      );
      const approvers = await approverUserIds(tx, g.companyId);
      await this.notifier.notify(
        {
          userIds: approvers,
          companyId: g.companyId,
          type: 'support.request_withdrawn',
          title: `Support request ${g.reference} withdrawn`,
          body: 'Platform support no longer needs access. No action is needed.',
          link: `/support/${id}`,
          entityType: 'support_grant',
          entityId: id,
        },
        tx,
      );
      return this.toSummary(await this.loadGrant(tx, id));
    });
  }

  async end(id: string, dto: EndSupportAccessDto): Promise<SupportRequestSummary> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const { g, companyName } = await this.loadGrant(tx, id);
      if (g.status !== 'active') throw new ConflictError('NOT_ACTIVE', `${g.reference} is not active.`);
      const now = new Date();
      const result = await tx
        .update(supportGrants)
        .set({ status: 'ended', endedBy: actor.userId, endedAt: now, endReason: dto.reason ?? null, updatedAt: now, rowVersion: sql`${supportGrants.rowVersion} + 1` })
        .where(and(eq(supportGrants.id, id), eq(supportGrants.rowVersion, g.rowVersion)));
      assertUpdated(result);
      await this.audit.record(
        {
          action: 'support.ended',
          entityType: 'support_grant',
          entityId: id,
          companyId: g.companyId,
          jobId: g.jobId,
          summary: `Ended ${g.reference} access to ${companyName} early`,
          reason: dto.reason ?? null,
        },
        tx,
      );
      const approvers = await approverUserIds(tx, g.companyId);
      await this.notifier.notify(
        {
          userIds: approvers,
          companyId: g.companyId,
          type: 'support.access_ended',
          title: `Support access ${g.reference} ended`,
          body: 'Platform support ended its access early.',
          link: `/support/${id}`,
          entityType: 'support_grant',
          entityId: id,
        },
        tx,
      );
      return this.toSummary(await this.loadGrant(tx, id));
    });
  }

  /**
   * S20-A scoped view. Only the requester may use an active grant; reads run in the tenant's RLS
   * scope, never return images or files, and every attempt (allowed or denied) is logged.
   */
  async resource(id: string): Promise<ScopedResource> {
    const actor = this.actor();
    const grant = await this.db.tx(async (tx) => {
      await sweepSupportGrants(tx);
      const [g] = await tx.select().from(supportGrants).where(eq(supportGrants.id, id)).limit(1);
      if (!g) throw new NotFoundError('Support request');
      return g;
    });
    const objectId = grant.jobId ?? null;
    const denial =
      grant.requestedBy !== actor.userId
        ? { code: 'GRANT_NOT_YOURS', message: 'Only the person who requested this access can use it.' }
        : grant.status !== 'active' || !grant.expiresAt || grant.expiresAt <= new Date()
          ? { code: 'GRANT_NOT_ACTIVE', message: 'This support access is not active. Request access again if you still need it.' }
          : null;
    const ctx = RequestContext.current();
    const supportCtx = { ...ctx, actor: { ...actor, supportGrantId: grant.id } };

    if (denial) {
      await RequestContext.run(supportCtx, () =>
        this.db.tenantTx(
          grant.companyId,
          async (tx) => {
            await tx.insert(supportAccessEvents).values({
              companyId: grant.companyId,
              supportGrantId: grant.id,
              actorUserId: actor.userId,
              action: 'resource_viewed',
              objectType: grant.scopeType,
              objectId,
              result: 'denied',
              denialCode: denial.code,
              correlationId: ctx?.requestId ?? null,
              ip: ctx?.ip ?? null,
              userAgent: ctx?.userAgent ?? null,
            });
          },
          actor.userId,
        ),
      );
      throw new ForbiddenError(denial.message, denial.code);
    }

    return RequestContext.run(supportCtx, () =>
      this.db.tenantTx(
        grant.companyId,
        async (tx) => {
          const view = await this.buildView(tx, grant);
          await tx.insert(supportAccessEvents).values({
            companyId: grant.companyId,
            supportGrantId: grant.id,
            actorUserId: actor.userId,
            action: 'resource_viewed',
            objectType: grant.scopeType,
            objectId: view.objectId,
            result: 'allowed',
            correlationId: ctx?.requestId ?? null,
            ip: ctx?.ip ?? null,
            userAgent: ctx?.userAgent ?? null,
          });
          await this.audit.record(
            {
              action: 'support.resource_viewed',
              entityType: 'support_grant',
              entityId: grant.id,
              companyId: grant.companyId,
              jobId: grant.jobId,
              summary: `Viewed ${SCOPE_LABELS[grant.scopeType]} under ${grant.reference}`,
              after: { scopeType: grant.scopeType, objectId: view.objectId },
            },
            tx,
          );
          return {
            grantId: grant.id,
            reference: grant.reference,
            scopeType: grant.scopeType,
            title: view.title,
            expiresAt: grant.expiresAt!.toISOString(),
            fields: view.fields,
            table: view.table,
            downloadsAllowed: false,
          };
        },
        actor.userId,
      ),
    );
  }

  /** Read-only, file-free view of the granted scope (tenant RLS scope). */
  private async buildView(
    tx: Tx,
    grant: typeof supportGrants.$inferSelect,
  ): Promise<{ title: string; objectId: string | null; fields: Array<{ label: string; value: string | null }>; table: ScopedResource['table'] }> {
    const dt = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
    switch (grant.scopeType) {
      case 'job_record': {
        const [job] = rowsOf<Record<string, unknown>>(
          await tx.execute(sql`select j.id, j.job_number, j.job_type, j.status, j.status_changed_at, j.installation_date, j.material_version, j.package_version,
              j.estimate_status, j.estimated_stcs, j.created_at,
              (select count(*) from job_tasks t where t.job_id = j.id) as task_count
            from jobs j where j.id = ${grant.jobId} and j.company_id = ${grant.companyId}`),
        );
        if (!job) throw new NotFoundError('Job');
        return {
          title: `Job ${job.job_number as string}`,
          objectId: job.id as string,
          fields: [
            { label: 'Job', value: job.job_number as string },
            { label: 'Job type', value: job.job_type as string },
            { label: 'Status', value: job.status as string },
            { label: 'Status since', value: dt(job.status_changed_at) },
            { label: 'Installation date', value: (job.installation_date as string | null) ?? null },
            { label: 'Job version', value: String(job.material_version) },
            { label: 'Package version', value: String(job.package_version) },
            { label: 'Estimate', value: job.estimate_status === 'current' ? `${job.estimated_stcs as number} STCs` : String(job.estimate_status) },
            { label: 'Tasks', value: String(job.task_count) },
            { label: 'Created', value: dt(job.created_at) },
          ],
          table: null,
        };
      }
      case 'upload_event': {
        const [upload] = rowsOf<Record<string, unknown>>(
          await tx.execute(sql`select u.id, u.status, u.purpose, u.content_type, u.expected_bytes, u.received_bytes, u.retry_count, u.last_error_code, u.failure_reason,
              u.device_queued_at, u.created_at, u.completed_at, u.verified_at, u.failed_at, j.job_number, t.label as task_label
            from upload_sessions u
            left join jobs j on j.id = u.job_id
            left join job_tasks t on t.id = u.job_task_id
            where u.company_id = ${grant.companyId} and u.job_id = ${grant.jobId}
              ${grant.uploadRef ? sql`and (u.id::text = ${grant.uploadRef} or u.idempotency_key = ${grant.uploadRef})` : sql``}
            order by (u.status = 'failed') desc, u.created_at desc limit 1`),
        );
        if (!upload) {
          return { title: 'Upload event', objectId: null, fields: [{ label: 'Result', value: 'No upload matches this request.' }], table: null };
        }
        return {
          title: `Upload event for ${(upload.job_number as string) ?? 'job'}`,
          objectId: upload.id as string,
          fields: [
            { label: 'Job', value: (upload.job_number as string) ?? null },
            { label: 'Task', value: (upload.task_label as string) ?? null },
            { label: 'Upload status', value: upload.status as string },
            { label: 'Purpose', value: upload.purpose as string },
            { label: 'Content type', value: upload.content_type as string },
            { label: 'Bytes received', value: `${upload.received_bytes as number} of ${upload.expected_bytes as number}` },
            { label: 'Retries', value: String(upload.retry_count) },
            { label: 'Last error code', value: (upload.last_error_code as string) ?? null },
            { label: 'Failure detail', value: (upload.failure_reason as string) ?? null },
            { label: 'Device time', value: dt(upload.device_queued_at) },
            { label: 'Started', value: dt(upload.created_at) },
            { label: 'Completed', value: dt(upload.completed_at) },
            { label: 'Failed', value: dt(upload.failed_at) },
          ],
          table: null,
        };
      }
      case 'delivery_log': {
        const rows = rowsOf<Record<string, unknown>>(
          await tx.execute(sql`select reference, channel, template_key, status, recipient_masked, attempts, last_error_code, queued_at
            from message_deliveries where company_id = ${grant.companyId} and not is_test order by queued_at desc limit 50`),
        );
        return {
          title: 'Delivery log (latest 50)',
          objectId: null,
          fields: [{ label: 'Messages shown', value: String(rows.length) }],
          table: {
            columns: [
              { key: 'reference', label: 'Message' },
              { key: 'queuedAt', label: 'Queued' },
              { key: 'channel', label: 'Channel' },
              { key: 'template', label: 'Template' },
              { key: 'recipient', label: 'Recipient' },
              { key: 'status', label: 'Status' },
              { key: 'attempts', label: 'Attempts' },
              { key: 'error', label: 'Last error' },
            ],
            rows: rows.map((r) => ({
              reference: r.reference as string,
              queuedAt: dt(r.queued_at),
              channel: r.channel as string,
              template: r.template_key as string,
              recipient: r.recipient_masked as string,
              status: r.status as string,
              attempts: String(r.attempts),
              error: (r.last_error_code as string) ?? null,
            })),
          },
        };
      }
      case 'invoice_check': {
        const rows = rowsOf<Record<string, unknown>>(
          await tx.execute(sql`select number, kind, status, issued_on, total_cents, amount_received_cents, refunded_cents, pdf_status
            from invoices where company_id = ${grant.companyId} order by issued_at desc limit 50`),
        );
        return {
          title: 'Invoices (latest 50)',
          objectId: null,
          fields: [{ label: 'Invoices shown', value: String(rows.length) }],
          table: {
            columns: [
              { key: 'number', label: 'Invoice' },
              { key: 'issuedOn', label: 'Issued' },
              { key: 'kind', label: 'Kind' },
              { key: 'status', label: 'Status' },
              { key: 'total', label: 'Total' },
              { key: 'received', label: 'Received' },
              { key: 'refunded', label: 'Refunded' },
              { key: 'pdf', label: 'PDF' },
            ],
            rows: rows.map((r) => ({
              number: r.number as string,
              issuedOn: String(r.issued_on).slice(0, 10),
              kind: r.kind as string,
              status: r.status as string,
              total: formatAud(Number(r.total_cents)),
              received: formatAud(Number(r.amount_received_cents)),
              refunded: formatAud(Number(r.refunded_cents)),
              pdf: r.pdf_status as string,
            })),
          },
        };
      }
      case 'user_access': {
        const rows = rowsOf<Record<string, unknown>>(
          await tx.execute(sql`select u.first_name, u.last_name, u.email, m.status, m.web_access, m.app_access,
              (select string_agg(r.name, ', ' order by r.name) from membership_roles mr join roles r on r.id = mr.role_id where mr.membership_id = m.id) as roles
            from memberships m join users u on u.id = m.user_id
            where m.company_id = ${grant.companyId} and m.status <> 'removed' order by u.first_name, u.last_name limit 200`),
        );
        return {
          title: 'User access',
          objectId: null,
          fields: [{ label: 'Members shown', value: String(rows.length) }],
          table: {
            columns: [
              { key: 'name', label: 'Name' },
              { key: 'email', label: 'Email' },
              { key: 'status', label: 'Status' },
              { key: 'access', label: 'Access' },
              { key: 'roles', label: 'Roles' },
            ],
            rows: rows.map((r) => ({
              name: `${r.first_name as string} ${r.last_name as string}`.trim(),
              email: (r.email as string) ?? null,
              status: r.status as string,
              access: [r.web_access ? 'Web' : null, r.app_access ? 'App' : null].filter(Boolean).join(' + '),
              roles: (r.roles as string) ?? null,
            })),
          },
        };
      }
      default:
        throw new ForbiddenError('This scope cannot be opened.', 'GRANT_NOT_ACTIVE');
    }
  }
}
