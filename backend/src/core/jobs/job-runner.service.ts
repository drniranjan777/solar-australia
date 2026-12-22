import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DbService } from '../../database/db.service';
import { jobRuns } from '../../database/schema';

/**
 * Records scheduled maintenance runs (expiry sweeps, reconciliation, purges) in
 * job_runs so operations and support can see what ran and what failed (BRD p13).
 */
@Injectable()
export class JobRunnerService {
  private readonly logger = new Logger(JobRunnerService.name);
  private readonly inFlight = new Set<string>();

  async run(name: string, fn: () => Promise<Record<string, unknown> | void>): Promise<void> {
    if (this.inFlight.has(name)) return;
    this.inFlight.add(name);
    let runId: string | undefined;
    try {
      runId = await this.db.systemTx(async (tx) => {
        const [row] = await tx.insert(jobRuns).values({ name, status: 'running' }).returning({ id: jobRuns.id });
        return row.id;
      });
      const summary = (await fn()) ?? {};
      await this.db.systemTx((tx) => tx.update(jobRuns).set({ status: 'succeeded', finishedAt: new Date(), summary }).where(eq(jobRuns.id, runId!)));
    } catch (err) {
      const message = (err as Error).message ?? String(err);
      this.logger.error(`Scheduled job ${name} failed: ${message}`);
      if (runId) {
        await this.db
          .systemTx((tx) => tx.update(jobRuns).set({ status: 'failed', finishedAt: new Date(), error: message.slice(0, 2000) }).where(eq(jobRuns.id, runId!)))
          .catch(() => undefined);
      }
    } finally {
      this.inFlight.delete(name);
    }
  }

  constructor(private readonly db: DbService) {}
}
