import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { sql } from 'drizzle-orm';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { DbService } from '../../database/db.service';
import { rowsOf } from '../../database/rows';
import { SIGNING_JOB_STATUSES, SignatureStateService } from './signature-state.service';

export const SIGNATURES_SYNC_JOB = 'signatures.sync';

/** Jobs handled per run; the rest are picked up by the next run (every 15 minutes). */
const BATCH = 200;

/**
 * Background sweep (BRD p10 "notify each request, expiry and decision"; T08):
 * - customer links past their expiry become "expired" and whoever sent them is notified;
 * - declarations of jobs whose material version moved on are superseded and their signatures
 *   invalidated (the jobs module does not publish material changes yet; see README);
 * - newly assigned jobs get their declarations and requests, so UI-CA-07 lists them before anyone
 *   opens the job.
 * Each job runs in its own tenant transaction so one failure does not block the others.
 */
@Injectable()
export class SignaturesJobs {
  private readonly log = new Logger(SignaturesJobs.name);

  constructor(
    private readonly db: DbService,
    private readonly runner: JobRunnerService,
    private readonly state: SignatureStateService,
  ) {}

  @Cron('*/15 * * * *', { name: SIGNATURES_SYNC_JOB, timeZone: 'Australia/Sydney' })
  async run(): Promise<void> {
    await this.runner.run(SIGNATURES_SYNC_JOB, () => this.sweep());
  }

  async sweep(now = new Date()): Promise<{ jobs: number; failed: number }> {
    const statuses = sql.join(
      SIGNING_JOB_STATUSES.map((s) => sql`${s}`),
      sql`, `,
    );
    const due = await this.db.systemTx(async (tx) =>
      rowsOf<{ id: string; company_id: string }>(
        await tx.execute(sql`
          select j.id, j.company_id from jobs j
           where j.status in (${statuses})
             and (
               (not exists (select 1 from job_declarations d where d.job_id = j.id and d.status = 'current')
                 and (j.customer_id is not null or exists (select 1 from job_team t where t.job_id = j.id and t.status = 'active')))
               or exists (select 1 from job_declarations d where d.job_id = j.id and d.status = 'current' and d.job_version < j.material_version)
               or exists (select 1 from signature_requests r where r.job_id = j.id and r.status in ('sent', 'viewed') and r.expires_at <= ${now.toISOString()}::timestamptz)
             )
           order by j.updated_at
           limit ${BATCH}`),
      ),
    );
    let failed = 0;
    for (const row of due) {
      try {
        await this.db.tenantTx(row.company_id, async (tx) => {
          const job = await this.state.loadJobById(tx, row.company_id, row.id);
          await this.state.sync(tx, job, null, now);
        });
      } catch (err) {
        failed += 1;
        this.log.warn(`Signature sync failed for job ${row.id}: ${(err as Error).message}`);
      }
    }
    return { jobs: due.length, failed };
  }
}
