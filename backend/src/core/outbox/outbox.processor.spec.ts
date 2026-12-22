// The processor only talks to the database through systemTx(); keep the real database layer (and its schema) out.
jest.mock('../../database/db.service', () => ({ DbService: class DbService {} }));
jest.mock('../../database/schema', () => ({ outboxEvents: { table: 'outbox_events' } }));

import { Logger } from '@nestjs/common';
import { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { RequestContext } from '../../common/context/request-context';
import type { DbService } from '../../database/db.service';
import { backoffSeconds, OutboxProcessor } from './outbox.processor';
import { OutboxEvent, OutboxService } from './outbox.service';

describe('backoffSeconds', () => {
  it('waits 30 seconds after the first failed attempt and doubles after each further failure', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(backoffSeconds)).toEqual([30, 60, 120, 240, 480, 960, 1920]);
  });

  it('never waits longer than one hour', () => {
    expect(backoffSeconds(8)).toBe(3600); // 3,840 s capped
    for (const attempt of [9, 10, 20, 100, 1000, 5000]) expect(backoffSeconds(attempt)).toBe(3600);
  });

  it('treats attempt 0 or below as the first attempt', () => {
    expect(backoffSeconds(0)).toBe(30);
    expect(backoffSeconds(-3)).toBe(30);
  });

  it('returns whole seconds that never decrease as attempts grow', () => {
    let previous = 0;
    for (let attempt = 1; attempt <= 60; attempt++) {
      const delay = backoffSeconds(attempt);
      expect(Number.isInteger(delay)).toBe(true);
      expect(delay).toBeGreaterThanOrEqual(previous);
      previous = delay;
    }
  });
});

interface ClaimedRow {
  id: string;
  topic: string;
  payload: Record<string, unknown>;
  company_id: string | null;
  attempts: number;
  max_attempts: number;
}

const dialect = new PgDialect();

/** A DbService double: claim queries return the queued batches, every statement is rendered and kept. */
function fakeDb(batches: ClaimedRow[][]) {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  const pending = [...batches];
  const systemTx = jest.fn(async <T>(fn: (tx: { execute: (query: SQL) => Promise<unknown> }) => Promise<T>) =>
    fn({
      execute: async (query: SQL) => {
        const { sql, params } = dialect.sqlToQuery(query);
        statements.push({ sql, params });
        return { rows: sql.includes('returning id, topic') ? (pending.shift() ?? []) : [] };
      },
    }),
  );
  return { db: { systemTx } as unknown as DbService, statements };
}

const row = (id: string, overrides: Partial<ClaimedRow> = {}): ClaimedRow => ({
  id,
  topic: 'email.send',
  payload: { template: 'auth.invitation' },
  company_id: 'company-1',
  attempts: 1,
  max_attempts: 5,
  ...overrides,
});

/** Statements that settle one event (done / pending / failed). */
const settled = (statements: Array<{ sql: string; params: unknown[] }>, id: string) =>
  statements.filter((s) => s.sql.startsWith('update outbox_events set status') && s.params[s.params.length - 1] === id);

describe('OutboxProcessor', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function makeProcessor(batches: ClaimedRow[][]) {
    const { db, statements } = fakeDb(batches);
    const outbox = new OutboxService(db);
    return { processor: new OutboxProcessor(db, outbox), outbox, statements };
  }

  it('delivers due events to their handlers and marks them done', async () => {
    const { processor, outbox, statements } = makeProcessor([[row('event-1'), row('event-2', { company_id: null, attempts: 2 })]]);
    const received: OutboxEvent[] = [];
    outbox.register('email.send', async (event: OutboxEvent) => {
      received.push(event);
    });

    await expect(processor.drain()).resolves.toBe(2);

    expect(received).toEqual([
      { id: 'event-1', topic: 'email.send', payload: { template: 'auth.invitation' }, companyId: 'company-1', attempts: 1, maxAttempts: 5 },
      { id: 'event-2', topic: 'email.send', payload: { template: 'auth.invitation' }, companyId: null, attempts: 2, maxAttempts: 5 },
    ]);
    for (const id of ['event-1', 'event-2']) {
      const [statement] = settled(statements, id);
      expect(statement.sql).toContain("status = 'done'");
      // Sealed message secrets (codes, token links) are dropped once the event is delivered.
      expect(statement.sql).toContain('payload - ');
      expect(statement.params).toEqual(['sealedVariables', 'sealedVariables', 'sealedPurged', id]);
    }
  });

  it('runs each handler inside a request context that carries the originating request id', async () => {
    const { processor, outbox } = makeProcessor([[row('event-1', { payload: { requestId: 'request-77' } }), row('event-2')]]);
    const requestIds: Array<string | undefined> = [];
    outbox.register('email.send', async () => {
      requestIds.push(RequestContext.requestId());
    });
    await processor.drain();
    expect(requestIds).toEqual(['request-77', 'outbox:event-2']);
  });

  it('reschedules a failed attempt with exponential backoff and keeps the error for support', async () => {
    const { processor, outbox, statements } = makeProcessor([[row('event-1', { attempts: 3 })]]);
    outbox.register('email.send', async () => {
      throw new Error('Mail provider unavailable');
    });

    await expect(processor.drain()).resolves.toBe(1);

    const [statement] = settled(statements, 'event-1');
    expect(statement.sql).toContain("status = 'pending'");
    expect(statement.sql).toContain('make_interval(secs =>');
    expect(statement.params).toEqual(['Mail provider unavailable', backoffSeconds(3), 'event-1']);
  });

  it('marks the event failed after its last attempt so support can see and retry it (BRD p13)', async () => {
    const { processor, outbox, statements } = makeProcessor([[row('event-1', { attempts: 5, max_attempts: 5 })]]);
    outbox.register('email.send', async () => {
      throw new Error('Mailbox rejected the message');
    });

    await processor.drain();

    const [statement] = settled(statements, 'event-1');
    expect(statement.sql).toContain("status = 'failed'");
    expect(statement.params).toEqual(['Mailbox rejected the message', 'event-1']);
  });

  it('treats an event without a registered handler as a failed attempt', async () => {
    const { processor, statements } = makeProcessor([[row('event-1', { topic: 'sms.send' })]]);
    await processor.drain();
    const [statement] = settled(statements, 'event-1');
    expect(statement.sql).toContain("status = 'pending'");
    expect(statement.params[0]).toBe('No handler registered for topic "sms.send"');
  });

  it('keeps one failure from blocking the rest of the batch', async () => {
    const { processor, outbox, statements } = makeProcessor([[row('event-1'), row('event-2')]]);
    outbox.register('email.send', async (event) => {
      if (event.id === 'event-1') throw new Error('Temporary failure');
    });
    await expect(processor.drain()).resolves.toBe(2);
    expect(settled(statements, 'event-1')[0].sql).toContain("status = 'pending'");
    expect(settled(statements, 'event-2')[0].sql).toContain("status = 'done'");
  });

  it('truncates very long error messages to 2,000 characters', async () => {
    const { processor, outbox, statements } = makeProcessor([[row('event-1')]]);
    outbox.register('email.send', async () => {
      throw new Error('x'.repeat(5000));
    });
    await processor.drain();
    expect((settled(statements, 'event-1')[0].params[0] as string).length).toBe(2000);
  });

  it('keeps claiming batches until none are due, up to maxBatches', async () => {
    const delivered: string[] = [];
    const all = makeProcessor([[row('event-1')], [row('event-2')], [row('event-3')]]);
    all.outbox.register('email.send', async (event) => {
      delivered.push(event.id);
    });
    await expect(all.processor.drain()).resolves.toBe(3);
    expect(delivered).toEqual(['event-1', 'event-2', 'event-3']);

    const capped = makeProcessor([[row('event-4')], [row('event-5')], [row('event-6')]]);
    capped.outbox.register('email.send', async () => undefined);
    await expect(capped.processor.drain(2)).resolves.toBe(2);
  });

  it('releases rows stuck in processing before claiming', async () => {
    const { processor, statements } = makeProcessor([]);
    await expect(processor.drain()).resolves.toBe(0);
    expect(statements[0].sql).toContain("where status = 'processing' and locked_at < now() - interval '10 minutes'");
    expect(statements[1].sql).toContain('for update skip locked');
  });

  it('does not start a second drain while one is running', async () => {
    const { processor, outbox } = makeProcessor([[row('event-1')]]);
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const handlerStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    outbox.register('email.send', async () => {
      started();
      await blocked;
    });

    const first = processor.drain();
    await handlerStarted;
    await expect(processor.drain()).resolves.toBe(0);
    release();
    await expect(first).resolves.toBe(1);
  });

  it('retry() re-queues a failed event with a fresh attempt count', async () => {
    const { processor, statements } = makeProcessor([]);
    await processor.retry('event-9');
    expect(statements).toHaveLength(1);
    expect(statements[0].sql).toContain("status = 'pending', attempts = 0");
    expect(statements[0].sql).toContain("and status = 'failed'");
    expect(statements[0].params).toEqual(['event-9']);
  });
});
