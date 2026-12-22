import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { jobs } from '../../database/schema';
import { HANDOFF_TASK_CODE } from '../field/field-rules';
import { JobsService } from '../jobs/jobs.service';
import type { JobReadinessResponse } from './dto/review.response';
import {
  installationState,
  openItems,
  type CertificateState,
  type EstimateState,
  type ProductVerification,
  type ReadinessInput,
  type ReadinessOpenItem,
} from './review-rules';

type JobRow = typeof jobs.$inferSelect;

/**
 * Extra approval gate contributed by another module (e.g. signatures: declaration version current;
 * documents: certificate reference checked). Runs in the caller's tenant transaction and returns the
 * open items it finds (empty when the gate passes). Register from onModuleInit:
 *
 *   readiness.registerCheck('signatures.declaration', async (tx, job) => [...]);
 */
export type ReadinessCheck = (tx: Tx, job: JobRow) => Promise<ReadinessOpenItem[]>;

/** Evidence types completed in the field (installation verification, C18). */
const FIELD_EVIDENCE = sql`('location', 'photo', 'selfie', 'label_photo', 'checklist')`;

/**
 * Approval gates of a job (BRD p10 Review → Approved; C18 final checks, C45 final approval, C19).
 * Reads job_tasks, serial_records, evidence_assets, signature_requests, job_documents and
 * review_issues directly so the review module does not depend on the signatures or documents
 * modules; those modules may add their own gates through registerCheck().
 */
@Injectable()
export class ReadinessService {
  private readonly logger = new Logger(ReadinessService.name);
  private readonly checks = new Map<string, ReadinessCheck>();

  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
  ) {}

  /** Registers (or replaces) a named approval gate. */
  registerCheck(name: string, check: ReadinessCheck): void {
    this.checks.set(name, check);
  }

  async forJob(actor: Actor, jobId: string): Promise<JobReadinessResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      return this.compute(tx, job);
    });
  }

  async compute(tx: Tx, job: JobRow): Promise<JobReadinessResponse> {
    const serialRows = rowsOf<{ category: string | null; required: number; accepted: number; received: number }>(
      await tx.execute(sql`
        select e.category,
          count(*) filter (where s.applicability = 'required')::int as required,
          count(*) filter (where s.applicability = 'required' and exists (select 1 from serial_records r where r.job_task_id = t.id and r.slot_no = s.slot_no and r.status = 'accepted'))::int as accepted,
          count(*) filter (where exists (select 1 from serial_records r where r.job_task_id = t.id and r.slot_no = s.slot_no and r.status not in ('superseded', 'rejected')))::int as received
        from job_task_slots s
        join job_tasks t on t.id = s.job_task_id
        join job_equipment e on e.id = coalesce(s.job_equipment_id, t.job_equipment_id)
        where t.job_id = ${job.id} and t.evidence_type = 'serial_scan' and t.applicability = 'required' and e.removed_at is null
        group by e.category`),
    );
    const counts = { pv: { accepted: 0, received: 0, required: 0 }, inverter: { accepted: 0, received: 0, required: 0 }, battery: { accepted: 0, received: 0, required: 0 } };
    for (const r of serialRows) {
      const key = r.category === 'panel' ? 'pv' : r.category === 'inverter' ? 'inverter' : r.category === 'battery' ? 'battery' : null;
      if (!key) continue;
      counts[key].required += Number(r.required);
      counts[key].accepted += Math.min(Number(r.accepted), Number(r.required));
      counts[key].received += Number(r.received);
    }

    const tasks = firstRow<{ pending: number; sig_required: number; doc_task: string | null; doc_applicable: boolean }>(
      await tx.execute(sql`
        select
          count(*) filter (where t.evidence_type in ${FIELD_EVIDENCE} and t.applicability = 'required' and t.required_quantity > 0 and t.status <> 'accepted'
            and d.required_before in ('field_submission', 'office_approval')
            -- SYNC-01 (hand-off checklist) is completed by the field submission itself: it has no office review.
            and not (t.code = ${HANDOFF_TASK_CODE} and t.evidence_type = 'checklist' and t.status = 'submitted'))::int as pending,
          coalesce(sum(t.required_quantity) filter (where t.evidence_type = 'signature' and t.applicability = 'required'), 0)::int as sig_required,
          (array_agg(t.id) filter (where t.code = 'DOC-01'))[1] as doc_task,
          coalesce(bool_or(t.code = 'DOC-01' and t.applicability = 'required'), false) as doc_applicable
        from job_tasks t join task_definitions d on d.id = t.task_definition_id where t.job_id = ${job.id}`),
    );
    const signed = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from signature_requests where job_id = ${job.id} and status = 'signed'
        and job_version = ${job.materialVersion} and superseded_by_request_id is null`),
    );
    const gps = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from evidence_assets where job_id = ${job.id} and location_status <> 'ok'
        and not location_exception_accepted and review_status in ('pending', 'flagged')`),
    );
    const issues = firstRow<{ holds: number; others: number }>(
      // A hold assessed as "eligibility unresolved" keeps approval and export blocked (BRD p9, gap BRD-p09-32).
      await tx.execute(sql`select count(*) filter (where kind = 'hold' and (status in ('open', 'under_assessment') or resolution = 'eligibility_unresolved'))::int as holds,
          count(*) filter (where kind <> 'hold' and severity = 'blocker' and status in ('open', 'resubmitted', 'under_assessment'))::int as others
        from review_issues where job_id = ${job.id} and (status in ('open', 'resubmitted', 'under_assessment') or resolution = 'eligibility_unresolved')`),
    );
    const failedLines = firstRow<{ failed: number; lines: number }>(
      await tx.execute(sql`select count(*) filter (where listing_state in ('expired', 'retired', 'not_yet_listed'))::int as failed, count(*)::int as lines
        from job_equipment where job_id = ${job.id} and removed_at is null`),
    );

    let certificates: CertificateState = 'not_required';
    if (job.coesRequired && tasks?.doc_applicable) {
      const doc = firstRow<{ accepted: number; pending: number }>(
        await tx.execute(sql`select count(*) filter (where review_status = 'accepted')::int as accepted, count(*) filter (where review_status = 'pending')::int as pending
          from job_documents where job_id = ${job.id} and doc_type = 'coes' and superseded_at is null`),
      );
      certificates = Number(doc?.accepted ?? 0) > 0 ? 'reviewed' : Number(doc?.pending ?? 0) > 0 ? 'pending' : 'missing';
    }
    const productVerification: ProductVerification = job.productVerified ? 'passed' : Number(failedLines?.failed ?? 0) > 0 ? 'failed' : 'pending';
    // The current estimate must be for this revision (a reconciliation recorded on an older revision is out
    // of date) and must not rest on an example (illustrative) rule version: BRD p11, never rely on unverified formulas.
    const estimateRow = job.estimateStatus === 'current' && job.currentEstimateId
      ? firstRow<{ job_version: number | null; basis: string }>(await tx.execute(sql`select job_version, basis from stc_estimates where id = ${job.currentEstimateId} and job_id = ${job.id}`))
      : undefined;
    const estimateStale = !!estimateRow && Number(estimateRow.job_version ?? 0) !== job.materialVersion;
    const estimateStatus: EstimateState =
      job.estimateStatus === 'current' && !estimateStale ? 'current' : job.estimateStatus === 'invalidated' || estimateStale ? 'invalidated' : 'unavailable';
    const estimateExampleOnly = estimateStatus === 'current' && estimateRow?.basis === 'example_only';
    const sigRequired = Number(tasks?.sig_required ?? 0);
    const pendingTasks = Number(tasks?.pending ?? 0);
    const otherIssues = Number(issues?.others ?? 0);

    const extensions: ReadinessOpenItem[] = [];
    for (const [name, check] of this.checks) {
      try {
        extensions.push(...(await check(tx, job)));
      } catch (err) {
        // A failing gate keeps approval closed rather than silently passing.
        this.logger.error(`Readiness check ${name} failed: ${(err as Error).message}`);
        extensions.push({ code: name, label: 'Approval check unavailable', count: 1 });
      }
    }

    const input: ReadinessInput = {
      productVerification,
      installationVerification: installationState({ pendingTasks, openIssues: otherIssues }),
      serialCounts: counts,
      pendingEvidenceTasks: pendingTasks,
      gpsExceptions: Number(gps?.n ?? 0),
      signatures: { signed: Math.min(Number(signed?.n ?? 0), sigRequired), required: sigRequired },
      certificates,
      holds: Number(issues?.holds ?? 0),
      otherIssues,
      estimateStatus,
      estimateExampleOnly,
      extensions,
    };
    const items = openItems(input);
    const installer = firstRow<{ name: string | null }>(
      await tx.execute(sql`select btrim(u.first_name || ' ' || u.last_name) as name from job_team t join users u on u.id = t.user_id
        where t.job_id = ${job.id} and t.status <> 'removed' and t.job_role in ('installer', 'field_lead') order by t.is_primary desc, t.assigned_at limit 1`),
    );
    return {
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobStatus: job.status,
      rowVersion: job.rowVersion,
      revision: job.materialVersion,
      approvedRevision: job.approvedMaterialVersion ?? null,
      installerName: installer?.name ?? null,
      productVerification,
      installationVerification: input.installationVerification,
      serialCounts: counts,
      pendingEvidenceTasks: pendingTasks,
      gpsExceptions: input.gpsExceptions,
      signatures: input.signatures,
      certificates,
      holds: input.holds,
      otherIssues,
      estimateStatus,
      estimateExampleOnly,
      openItems: items,
      openItemCount: items.reduce((n, i) => n + i.count, 0),
      overall: items.length ? 'blocked' : 'ready',
    };
  }
}
