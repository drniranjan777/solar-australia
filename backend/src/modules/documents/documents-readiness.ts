import { Injectable, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import type { jobs } from '../../database/schema';
import { ReadinessService } from '../review/readiness.service';
import type { ReadinessOpenItem } from '../review/review-rules';
import { DocumentsQueryService } from './documents-query.service';

type JobRow = typeof jobs.$inferSelect;

/**
 * Approval gate contributed to the review module (ReadinessService.registerCheck). The review module
 * already blocks on a missing or unreviewed CES form (any accepted live COES counts). This gate adds the
 * document rules only this module applies (DocumentsQueryService.requirements):
 *  - DOC-02 STC form, when the checklist requires it, must have a reviewed default version;
 *  - an accepted CES form counts only when it is the default version and its file safety check is clean.
 */
@Injectable()
export class DocumentsReadinessGate implements OnModuleInit {
  constructor(
    private readonly readiness: ReadinessService,
    private readonly documents: DocumentsQueryService,
  ) {}

  onModuleInit(): void {
    this.readiness.registerCheck('documents.requirements', (tx, job) => this.check(tx, job));
  }

  async check(tx: Tx, job: JobRow): Promise<ReadinessOpenItem[]> {
    const requirements = await this.documents.requirements(tx, { id: job.id, coesRequired: job.coesRequired });
    const items: ReadinessOpenItem[] = [];
    const stcForm = requirements.find((r) => r.group === 'stc_form');
    if (stcForm?.required && stcForm.state !== 'reviewed') {
      items.push({ code: 'documents.stc_form', label: stcForm.state === 'missing' ? 'STC form missing' : stcForm.state === 'returned' ? 'STC form returned' : 'STC form pending review', count: 1 });
    }
    const coes = requirements.find((r) => r.group === 'coes');
    if (coes?.required && coes.state !== 'reviewed') {
      // The review module reports a CES form with no accepted version; report only the case it passes.
      const accepted = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from job_documents where job_id = ${job.id} and doc_type = 'coes' and superseded_at is null and review_status = 'accepted'`),
      );
      if (Number(accepted?.n ?? 0) > 0) items.push({ code: 'documents.coes', label: 'Certificate default version or file check incomplete', count: 1 });
    }
    return items;
  }
}
