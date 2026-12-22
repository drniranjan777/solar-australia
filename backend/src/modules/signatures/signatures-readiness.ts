import { Injectable, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import type { jobs } from '../../database/schema';
import { ReadinessService } from '../review/readiness.service';
import type { ReadinessOpenItem } from '../review/review-rules';
import { ROLE_LABELS } from './signature-rules';
import { SignatureStateService } from './signature-state.service';

type JobRow = typeof jobs.$inferSelect;

/**
 * Approval gate contributed to the review module (ReadinessService.registerCheck). The review module
 * counts signed requests of the current job revision against the checklist's signature tasks; this
 * gate adds what only the signatures module knows:
 *  - it runs the lazy material-change sync first, so a declaration issued for an older revision is
 *    superseded (and its signatures invalidated) before approval rather than up to 15 minutes later;
 *  - a signer role without published declaration wording blocks approval ("Declaration wording not
 *    configured"), because that role can never sign.
 * Jobs whose checklist needs no signature get no items.
 */
@Injectable()
export class SignaturesReadinessGate implements OnModuleInit {
  constructor(
    private readonly readiness: ReadinessService,
    private readonly state: SignatureStateService,
  ) {}

  onModuleInit(): void {
    this.readiness.registerCheck('signatures.declarations', (tx, job) => this.check(tx, job));
  }

  async check(tx: Tx, job: JobRow): Promise<ReadinessOpenItem[]> {
    const needed = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from job_tasks where job_id = ${job.id} and evidence_type = 'signature' and applicability = 'required'`),
    );
    if (!Number(needed?.n ?? 0)) return [];
    const state = await this.state.sync(tx, job, null);
    if (!state.active || !state.missingWording.length) return [];
    return [
      {
        code: 'signatures.wording',
        label: `Declaration wording not configured (${state.missingWording.map((r) => ROLE_LABELS[r] ?? r).join(', ')})`,
        count: state.missingWording.length,
      },
    ];
  }
}
