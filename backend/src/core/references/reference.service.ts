import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';

/**
 * Human-facing sequential references such as TX-10482, SUP-081 or INV-2026-0042.
 * Counters live in reference_counters and are incremented inside the caller's
 * transaction, so a rolled-back operation releases its number and references
 * stay gap-free (PostgreSQL sequences would leave gaps after rollbacks).
 *
 * reference_counters is platform-only under row-level security; every scope increments through the
 * SECURITY DEFINER function next_reference(), which lets a tenant use platform-wide counters and
 * its own per-tenant counters (name ending in ":<companyId>", see {@link tenantCounter}) only.
 */
@Injectable()
export class ReferenceService {
  constructor(private readonly db: DbService) {}

  /**
   * Returns the next reference for a counter, e.g. next('payment', 'TX', 5) → "TX-10001"
   * when the counter starts at 10001. `start` applies only when the counter is created.
   */
  async next(name: string, prefix: string, options: { pad?: number; start?: number } = {}, tx?: Tx): Promise<string> {
    const pad = options.pad ?? 3;
    const start = options.start ?? 1;
    const run = async (t: Tx) => {
      const result = await t.execute(sql`select next_reference(${name}, ${prefix}, ${start}::integer) as value`);
      const value = Number(rowsOf<{ value: number | string }>(result)[0]?.value);
      return `${prefix}-${String(value).padStart(pad, '0')}`;
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.systemTx(run);
  }
}

/** Name of a per-tenant counter, e.g. tenantCounter('issue.aud', companyId) → "issue.aud:<companyId>". */
export function tenantCounter(name: string, companyId: string): string {
  return `${name}:${companyId}`;
}
