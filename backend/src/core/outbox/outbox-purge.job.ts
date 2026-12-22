import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { sql } from 'drizzle-orm';
import { config } from '../../config/env';
import { DbService } from '../../database/db.service';
import { affectedRows } from '../../database/rows';
import { JobRunnerService } from '../jobs/job-runner.service';
import { SEALED_PURGED_KEY, SEALED_VARIABLES_KEY } from '../notifications/message-secrets';

export const OUTBOX_PURGE_JOB = 'outbox.purge';

/** Failed events keep their sealed variables this long so support can retry them (every auth code or link has expired by then). */
export const SEALED_RETENTION_HOURS = 72;

/**
 * Hourly outbox housekeeping: deletes delivered events older than OUTBOX_RETENTION_DAYS and removes
 * the sealed secret variables of failed events older than {@link SEALED_RETENTION_HOURS}. Failed
 * events themselves stay visible to support (BRD p13).
 */
@Injectable()
export class OutboxPurgeJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly db: DbService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: OUTBOX_PURGE_JOB })
  async run(): Promise<void> {
    await this.jobs.run(OUTBOX_PURGE_JOB, () => this.purge());
  }

  async purge(now = new Date()): Promise<{ deleted: number; sealedRemoved: number }> {
    const doneBefore = new Date(now.getTime() - config().OUTBOX_RETENTION_DAYS * 86_400_000);
    const sealedBefore = new Date(now.getTime() - SEALED_RETENTION_HOURS * 3_600_000);
    return this.db.systemTx(async (tx) => {
      const deleted = affectedRows(await tx.execute(sql`delete from outbox_events where status = 'done' and processed_at < ${doneBefore}`));
      const sealedRemoved = affectedRows(
        await tx.execute(
          sql`update outbox_events set payload = (payload - ${SEALED_VARIABLES_KEY}) || jsonb_build_object(${SEALED_PURGED_KEY}::text, true)
            where status <> 'done' and payload ? ${SEALED_VARIABLES_KEY} and created_at < ${sealedBefore}`,
        ),
      );
      return { deleted, sealedRemoved };
    });
  }
}
