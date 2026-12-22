import { Injectable, Logger } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { affectedRows } from '../../database/rows';
import { outboxEvents } from '../../database/schema';

export interface OutboxEvent<T = Record<string, unknown>> {
  id: string;
  topic: string;
  payload: T;
  companyId: string | null;
  /** 1 on the first delivery attempt. */
  attempts: number;
  maxAttempts: number;
}

export type OutboxHandler<T = Record<string, unknown>> = (event: OutboxEvent<T>) => Promise<void>;

export interface EnqueueOptions {
  /**
   * Tenant the work belongs to; defaults to the current session's company. A tenant-scope transaction
   * can only enqueue for its own company (RLS outbox_write); platform-wide events (null) are enqueued
   * in platform or system scope, because the processor runs handlers in system scope.
   */
  companyId?: string | null;
  /** Idempotency key: a second enqueue with the same key is ignored. */
  dedupeKey?: string;
  delaySeconds?: number;
  maxAttempts?: number;
}

/**
 * Transactional outbox (BRD p13: email, SMS, PDF generation and provider calls
 * are queued and retried; failed jobs are visible to support). Work is written
 * in the same transaction as the change that caused it and processed by
 * {@link OutboxProcessor} after commit, so side effects never fire for a
 * rolled-back change and never get lost for a committed one.
 */
@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private readonly handlers = new Map<string, OutboxHandler<never>>();

  constructor(private readonly db: DbService) {}

  /** Registers the handler for a topic. Call from a module's onModuleInit. */
  register<T>(topic: string, handler: OutboxHandler<T>): void {
    if (this.handlers.has(topic)) throw new Error(`Outbox handler already registered for topic "${topic}"`);
    this.handlers.set(topic, handler as OutboxHandler<never>);
  }

  handlerFor(topic: string): OutboxHandler<Record<string, unknown>> | undefined {
    return this.handlers.get(topic) as OutboxHandler<Record<string, unknown>> | undefined;
  }

  topics(): string[] {
    return [...this.handlers.keys()];
  }

  /** Queues work in the given/ambient transaction (or a new one). Returns false when deduplicated. */
  async enqueue(topic: string, payload: Record<string, unknown>, options: EnqueueOptions = {}, tx?: Tx): Promise<boolean> {
    const ctx = RequestContext.current();
    const companyId = options.companyId !== undefined ? options.companyId : (ctx?.actor?.companyId ?? ctx?.signing?.companyId ?? null);
    const values = {
      topic,
      payload: { ...payload, requestId: ctx?.requestId },
      companyId,
      dedupeKey: options.dedupeKey ?? null,
      maxAttempts: options.maxAttempts ?? 8,
      availableAt: new Date(Date.now() + (options.delaySeconds ?? 0) * 1000),
    };
    // No RETURNING: tenants may write outbox rows but only platform scope may read them (RLS).
    const write = async (t: Tx) => affectedRows(await t.insert(outboxEvents).values(values).onConflictDoNothing()) > 0;
    const target = tx ?? this.db.currentTx();
    const created = target ? await write(target) : await this.db.tx(write);
    if (!created) this.logger.debug(`Outbox event ${topic} deduplicated (${options.dedupeKey})`);
    return created;
  }
}
