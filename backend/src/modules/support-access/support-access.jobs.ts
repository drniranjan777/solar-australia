import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { eq } from 'drizzle-orm';
import { DEFAULT_TIMEZONE, formatLocalDateTime } from '../../common/utils/dates';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import { companies, supportGrants } from '../../database/schema';
import { SCOPE_LABELS, SUPPORT_DECIDED_TOPIC, sweepSupportGrants } from './support-common';

export const SUPPORT_SWEEP_JOB = 'support_access.sweep';

const OUTCOME_LABELS: Record<string, string> = { granted: 'Granted', declined: 'Declined', revoked: 'Revoked' };

/**
 * Background work of support access: the minute sweep (pending requests lapse after
 * support.requestLapseHours, active grants expire automatically, BRD p5 "auto-revoke on expiry") and
 * the platform-inbox notification of a company decision. A company session cannot write platform
 * inbox items, so the decision is queued in the tenant transaction and delivered here in system scope.
 */
@Injectable()
export class SupportAccessJobs implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobRunnerService,
    private readonly outbox: OutboxService,
    private readonly notifier: NotifierService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<{ grantId: string; outcome: string }>(SUPPORT_DECIDED_TOPIC, (event) => this.notifyDecision(event));
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: SUPPORT_SWEEP_JOB })
  async run(): Promise<void> {
    await this.jobs.run(SUPPORT_SWEEP_JOB, () => this.sweep());
  }

  async sweep(now = new Date()): Promise<{ changed: number }> {
    return { changed: await this.db.systemTx((tx) => sweepSupportGrants(tx, now)) };
  }

  async notifyDecision(event: OutboxEvent<{ grantId: string; outcome: string }>): Promise<void> {
    await this.db.systemTx(async (tx) => {
      const [row] = await tx
        .select({ g: supportGrants, companyName: companies.tradingName })
        .from(supportGrants)
        .innerJoin(companies, eq(companies.id, supportGrants.companyId))
        .where(eq(supportGrants.id, event.payload.grantId))
        .limit(1);
      if (!row) return;
      const outcome = OUTCOME_LABELS[event.payload.outcome] ?? event.payload.outcome;
      await this.notifier.notify(
        {
          userIds: [row.g.requestedBy],
          companyId: null,
          type: `support.${event.payload.outcome}`,
          title: `${row.g.reference} ${outcome.toLowerCase()} by ${row.companyName}`,
          body:
            event.payload.outcome === 'granted'
              ? `${SCOPE_LABELS[row.g.scopeType]} access is open until ${row.g.expiresAt ? formatLocalDateTime(row.g.expiresAt, DEFAULT_TIMEZONE) : 'the end of the grant'}.`
              : `${SCOPE_LABELS[row.g.scopeType]} access is not available.`,
          severity: event.payload.outcome === 'granted' ? 'success' : 'warning',
          link: `/support-access/${row.g.id}`,
          entityType: 'support_grant',
          entityId: row.g.id,
          channels: ['email'],
          templateKey: 'support_access_decision',
          variables: { 'company.name': row.companyName, 'support.reference': row.g.reference, 'decision.outcome': outcome },
        },
        tx,
      );
    });
  }
}
