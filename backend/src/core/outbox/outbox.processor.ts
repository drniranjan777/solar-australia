import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { hostname } from 'node:os';
import { sql } from 'drizzle-orm';
import { config } from '../../config/env';
import { RequestContext } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import { rowsOf } from '../../database/rows';
import { SEALED_PURGED_KEY, SEALED_VARIABLES_KEY } from '../notifications/message-secrets';
import { OutboxEvent, OutboxService } from './outbox.service';

interface ClaimedRow {
  id: string;
  topic: string;
  payload: Record<string, unknown>;
  company_id: string | null;
  attempts: number;
  max_attempts: number;
}

/** Exponential backoff with a ceiling: 30s, 1m, 2m, 4m ... 1h. */
export function backoffSeconds(attempt: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempt - 1));
}

/**
 * Delivers outbox events to their registered handlers. Runs inside the API
 * process when WORKERS_IN_PROCESS=true (development, small deployments) or in
 * the dedicated worker process (dist/worker.js). Several processors can run at
 * once: rows are claimed with FOR UPDATE SKIP LOCKED.
 */
@Injectable()
export class OutboxProcessor implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxProcessor.name);
  private readonly workerId = `${hostname()}:${process.pid}`;
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    private readonly db: DbService,
    private readonly outbox: OutboxService,
  ) {}

  onApplicationBootstrap(): void {
    const cfg = config();
    if (!cfg.WORKERS_IN_PROCESS || cfg.OPENAPI_EXPORT || cfg.NODE_ENV === 'test') return;
    this.schedule(cfg.OUTBOX_POLL_MS);
    this.logger.log(`Outbox processor started (${this.outbox.topics().length} topics)`);
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.drain()
        .catch((err: Error) => this.logger.error(`Outbox poll failed: ${err.message}`))
        .finally(() => this.schedule(config().OUTBOX_POLL_MS));
    }, delay);
    this.timer.unref?.();
  }

  /**
   * Processes due events until none remain (or maxBatches is reached).
   * Tests call this directly to run queued side effects deterministically.
   */
  async drain(maxBatches = 50): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (let i = 0; i < maxBatches; i++) {
        const batch = await this.claim(20);
        if (!batch.length) break;
        for (const row of batch) {
          await this.deliver(row);
          processed++;
        }
      }
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async claim(limit: number): Promise<ClaimedRow[]> {
    return this.db.systemTx(async (tx) => {
      // Release rows stuck in "processing" by a crashed worker.
      await tx.execute(
        sql`update outbox_events set status = 'pending', locked_at = null, locked_by = null where status = 'processing' and locked_at < now() - interval '10 minutes'`,
      );
      const result = await tx.execute(sql`
        update outbox_events set status = 'processing', locked_at = now(), locked_by = ${this.workerId}, attempts = attempts + 1
        where id in (
          select id from outbox_events
          where status = 'pending' and available_at <= now()
          order by available_at, created_at
          limit ${limit}
          for update skip locked
        )
        returning id, topic, payload, company_id, attempts, max_attempts`);
      return rowsOf<ClaimedRow>(result);
    });
  }

  private async deliver(row: ClaimedRow): Promise<void> {
    const handler = this.outbox.handlerFor(row.topic);
    const event: OutboxEvent = {
      id: row.id,
      topic: row.topic,
      payload: row.payload,
      companyId: row.company_id,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
    };
    try {
      if (!handler) throw new Error(`No handler registered for topic "${row.topic}"`);
      const requestId = typeof row.payload.requestId === 'string' ? row.payload.requestId : `outbox:${row.id}`;
      await RequestContext.run({ requestId }, () => handler(event));
      await this.db.systemTx((tx) =>
        // Secret message variables (codes, token links) are dropped once delivered: they are never needed again.
        tx.execute(
          sql`update outbox_events set status = 'done', processed_at = now(), locked_at = null, last_error = null,
            payload = case when payload ? ${SEALED_VARIABLES_KEY} then (payload - ${SEALED_VARIABLES_KEY}) || jsonb_build_object(${SEALED_PURGED_KEY}::text, true) else payload end
            where id = ${row.id}`,
        ),
      );
    } catch (err) {
      const message = (err as Error).message?.slice(0, 2000) ?? String(err);
      const final = row.attempts >= row.max_attempts;
      this.logger.warn(`Outbox ${row.topic} ${row.id} attempt ${row.attempts} failed${final ? ' (giving up)' : ''}: ${message}`);
      await this.db.systemTx((tx) =>
        tx.execute(
          final
            ? sql`update outbox_events set status = 'failed', locked_at = null, last_error = ${message} where id = ${row.id}`
            : sql`update outbox_events set status = 'pending', locked_at = null, last_error = ${message}, available_at = now() + make_interval(secs => ${backoffSeconds(row.attempts)}) where id = ${row.id}`,
        ),
      );
    }
  }

  /** Re-queues a failed event (support "retry" action, BRD p13). */
  async retry(eventId: string): Promise<void> {
    await this.db.systemTx((tx) =>
      tx.execute(sql`update outbox_events set status = 'pending', attempts = 0, available_at = now(), last_error = null where id = ${eventId} and status = 'failed'`),
    );
  }
}
