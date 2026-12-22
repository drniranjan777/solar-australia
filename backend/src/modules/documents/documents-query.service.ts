import { Injectable } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { can, scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  assertFieldSession,
  companyTimezone,
  type DocumentJob,
  documentLimits,
  documentsLockedReason,
  loadDocumentJob,
} from './document-access';
import { DOCUMENT_GROUP_LABELS, type DocumentGroup, displayStateOf, groupOf, OWN_UPLOAD_MESSAGE, ownUploadConflict, typesOfGroup } from './document-rules';
import { companyRequiresIndependentReview, reviewSettings } from '../review/review-support';
import type { CompanyDocumentsQueryDto, MissingDocumentsQueryDto } from './dto/documents.dto';
import type {
  CompanyDocumentCounts,
  CompanyDocumentRow,
  CompanyDocumentsResponse,
  DocumentJobSummary,
  DocumentRequirement,
  FieldDocumentItem,
  JobDocumentDetailResponse,
  JobDocumentListResponse,
  JobDocumentRow,
  MissingDocumentRow,
  MissingDocumentsResponse,
} from './dto/documents.response';

/** job_documents row with display names, as selected by {@link DOCUMENT_SELECT}. */
export interface DocumentSqlRow {
  id: string;
  company_id: string;
  job_id: string;
  series_id: string;
  doc_type: string;
  title: string;
  issuer_reference: string | null;
  issue_date: string | null;
  version_no: number;
  supersedes_document_id: string | null;
  is_default: boolean;
  storage_key: string;
  file_name: string;
  content_type: string;
  byte_size: number | string;
  sha256: string;
  source: string;
  client_document_id: string | null;
  job_task_id: string | null;
  uploaded_by: string;
  uploaded_at: Date | string;
  uploaded_by_name: string | null;
  submitted_by_user_id: string | null;
  submitted_by_name: string | null;
  submitted_by_external_name: string | null;
  scan_status: string;
  scan_checked_at: Date | string | null;
  scan_detail: string | null;
  review_status: string;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: Date | string | null;
  return_reason: string | null;
  superseded_at: Date | string | null;
  locked_at: Date | string | null;
  locked_for_job_version: number | null;
  row_version: number;
}

const name = (alias: string) => sql.raw(`nullif(btrim(coalesce(${alias}.first_name, '') || ' ' || coalesce(${alias}.last_name, '')), '')`);

/** Columns of a document with uploader, submitter and reviewer names (alias d). */
export const DOCUMENT_SELECT = sql`
  d.id, d.company_id, d.job_id, d.series_id, d.doc_type, d.title, d.issuer_reference, d.issue_date::text as issue_date, d.version_no,
  d.supersedes_document_id, d.is_default, d.storage_key, d.file_name, d.content_type, d.byte_size, d.sha256, d.source, d.client_document_id,
  d.job_task_id, d.uploaded_by, d.uploaded_at, ${name('uu')} as uploaded_by_name, d.submitted_by_user_id, ${name('su')} as submitted_by_name,
  d.submitted_by_external_name, d.scan_status, d.scan_checked_at, d.scan_detail, d.review_status, d.reviewed_by, ${name('ru')} as reviewed_by_name,
  d.reviewed_at, d.return_reason, d.superseded_at, d.locked_at, d.locked_for_job_version, d.row_version`;

export const DOCUMENT_JOINS = sql`
  left join users uu on uu.id = d.uploaded_by
  left join users su on su.id = d.submitted_by_user_id
  left join users ru on ru.id = d.reviewed_by`;

const iso = (v: Date | string | null): string | null => (v === null ? null : new Date(v).toISOString());

export function toDocumentRow(r: DocumentSqlRow): JobDocumentRow {
  const group = groupOf(r.doc_type);
  return {
    id: r.id,
    jobId: r.job_id,
    seriesId: r.series_id,
    group,
    groupLabel: DOCUMENT_GROUP_LABELS[group],
    docType: r.doc_type,
    title: r.title,
    fileName: r.file_name,
    contentType: r.content_type,
    sizeBytes: Number(r.byte_size),
    versionNo: r.version_no,
    versionLabel: `v${r.version_no}`,
    isDefault: r.is_default,
    uploadedAt: iso(r.uploaded_at)!,
    uploadedBy: { userId: r.uploaded_by, name: r.uploaded_by_name },
    source: r.source,
    scanStatus: r.scan_status,
    reviewStatus: r.review_status,
    displayState: displayStateOf({ supersededAt: r.superseded_at, scanStatus: r.scan_status, reviewStatus: r.review_status }),
    certificateReference: r.issuer_reference,
    issueDate: r.issue_date,
    returnReason: r.return_reason,
    supersededAt: iso(r.superseded_at),
    rowVersion: r.row_version,
  };
}

export function jobSummary(job: DocumentJob): DocumentJobSummary {
  return {
    id: job.id,
    jobNumber: job.jobNumber,
    name: job.name,
    status: job.status,
    installationDate: job.installationDate,
    siteState: job.siteState,
    siteTimezone: job.siteTimezone,
  };
}

/** SQL condition on alias d for a C17/UI-CA-08 review filter. */
function reviewFilterSql(filter: string): SQL | null {
  switch (filter) {
    case 'all':
      return null;
    case 'superseded':
      return sql`d.superseded_at is not null`;
    case 'scanning':
      return sql`d.superseded_at is null and d.scan_status = 'pending'`;
    case 'blocked':
      return sql`d.superseded_at is null and d.scan_status in ('infected', 'failed')`;
    case 'reviewed':
      return sql`d.superseded_at is null and d.scan_status = 'clean' and d.review_status = 'accepted'`;
    case 'returned':
      return sql`d.superseded_at is null and d.scan_status = 'clean' and d.review_status = 'returned'`;
    case 'pending':
      return sql`d.superseded_at is null and d.scan_status = 'clean' and d.review_status = 'pending'`;
    default:
      return sql`d.superseded_at is null`;
  }
}

function groupSql(group: DocumentGroup): SQL {
  return sql`d.doc_type in (${sql.join(typesOfGroup(group).map((t) => sql`${t}`), sql`, `)})`;
}

function likePattern(q: string): string {
  return `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Jobs the actor may read documents of (alias j). */
function jobScopeSql(actor: Actor): SQL {
  const base = sql`j.company_id = ${actor.companyId!}`;
  return scopeOf(actor, 'documents.read') === 'assigned'
    ? sql`${base} and exists (select 1 from job_team st where st.job_id = j.id and st.user_id = ${actor.userId} and st.status <> 'removed')`
    : base;
}

interface MissingSqlRow {
  job_id: string;
  job_number: string;
  job_name: string | null;
  customer_name: string | null;
  suburb: string | null;
  code: string;
  document_id: string | null;
  state: string;
}

/**
 * Read models of the documents module: C17 job documents, C34 detail with version history, UI-CA-08
 * company list and missing documents, and the field app's M36 document sheet.
 */
@Injectable()
export class DocumentsQueryService {
  constructor(private readonly db: DbService) {}

  // ------------------------------------------------------------------ C17

  async listForJob(actor: Actor, jobId: string, group: 'all' | DocumentGroup = 'all'): Promise<JobDocumentListResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.read');
      const rows = rowsOf<DocumentSqlRow>(
        await tx.execute(sql`
          select ${DOCUMENT_SELECT} from job_documents d ${DOCUMENT_JOINS}
          where d.job_id = ${job.id} and d.company_id = ${job.companyId} ${group === 'all' ? sql`` : sql`and ${groupSql(group)}`}
          order by (d.superseded_at is not null), d.uploaded_at desc, d.version_no desc`),
      );
      const counts = rowsOf<{ doc_type: string; n: number }>(
        await tx.execute(sql`select d.doc_type, count(*)::int as n from job_documents d where d.job_id = ${job.id} group by d.doc_type`),
      );
      const tally = { all: 0, coes: 0, stc_form: 0, other: 0 };
      for (const c of counts) {
        tally.all += c.n;
        tally[groupOf(c.doc_type)] += c.n;
      }
      const limits = await documentLimits(tx);
      const locked = documentsLockedReason(job.status);
      const canUpload = scopeOf(actor, 'documents.upload') !== undefined;
      return {
        job: jobSummary(job),
        items: rows.map(toDocumentRow),
        counts: tally,
        requirements: await this.requirements(tx, job),
        upload: {
          allowed: canUpload && !locked,
          reason: !canUpload ? 'You don’t have permission to upload documents.' : locked,
          maxBytes: limits.maxBytes,
          allowedMimeTypes: limits.allowedMimeTypes,
        },
        canReview: can(actor, 'documents.review'),
      };
    });
  }

  /**
   * DOC-01 (CES form) and DOC-02 (STC form) requirement states. A dispatched job reads the materialised
   * checklist task (required or not required with its reason); before dispatch the job's COES answer applies.
   */
  async requirements(tx: Tx, job: Pick<DocumentJob, 'id' | 'coesRequired'>): Promise<DocumentRequirement[]> {
    const tasks = rowsOf<{ code: string; applicability: string; not_required_reason: string | null }>(
      await tx.execute(sql`select code, applicability, not_required_reason from job_tasks where job_id = ${job.id} and code in ('DOC-01', 'DOC-02')`),
    );
    // Per group: the default version, else the latest live version (pending review or returned).
    const defaults = rowsOf<{ id: string; doc_type: string; scan_status: string; review_status: string; is_default: boolean }>(
      await tx.execute(sql`
        select distinct on (doc_type) id, doc_type, scan_status, review_status, is_default from job_documents
        where job_id = ${job.id} and doc_type in ('coes', 'stc_form') and superseded_at is null and scan_status <> 'infected'
        order by doc_type, is_default desc, uploaded_at desc`),
    );
    const out: DocumentRequirement[] = [];
    for (const [group, code] of [
      ['coes', 'DOC-01'],
      ['stc_form', 'DOC-02'],
    ] as const) {
      const task = tasks.find((t) => t.code === code);
      const required = task ? task.applicability === 'required' : group === 'coes' ? job.coesRequired : false;
      const notRequiredReason = required
        ? null
        : (task?.not_required_reason ?? (group === 'coes' ? 'A certificate of electrical safety is not required for this job.' : 'No STC form is required for this job.'));
      const d = defaults.find((x) => x.doc_type === group);
      const state = !required
        ? 'not_required'
        : !d
          ? 'missing'
          : d.is_default && d.scan_status === 'clean' && d.review_status === 'accepted'
            ? 'reviewed'
            : d.review_status === 'returned'
              ? 'returned'
              : 'pending';
      out.push({ group, required, notRequiredReason, state, defaultDocumentId: d?.is_default ? d.id : null });
    }
    return out;
  }

  // ------------------------------------------------------------------ C34

  async detail(actor: Actor, jobId: string, documentId: string): Promise<JobDocumentDetailResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.read');
      const row = await this.documentRow(tx, job, documentId);
      return this.detailOf(tx, actor, job, row);
    });
  }

  async documentRow(tx: Tx, job: DocumentJob, documentId: string): Promise<DocumentSqlRow> {
    const row = firstRow<DocumentSqlRow>(
      await tx.execute(sql`select ${DOCUMENT_SELECT} from job_documents d ${DOCUMENT_JOINS} where d.id = ${documentId} and d.job_id = ${job.id} and d.company_id = ${job.companyId}`),
    );
    if (!row) throw new NotFoundError('document', 'Document not found.');
    return row;
  }

  async detailOf(tx: Tx, actor: Actor, job: DocumentJob, row: DocumentSqlRow): Promise<JobDocumentDetailResponse> {
    const versions = rowsOf<DocumentSqlRow>(
      await tx.execute(sql`select ${DOCUMENT_SELECT} from job_documents d ${DOCUMENT_JOINS} where d.series_id = ${row.series_id} and d.job_id = ${job.id} order by d.version_no desc`),
    );
    const submitters = rowsOf<{ user_id: string; name: string | null; job_role: string | null }>(
      await tx.execute(sql`
        select distinct on (u.id) u.id as user_id, ${name('u')} as name, t.job_role
        from job_team t join users u on u.id = t.user_id
        where t.job_id = ${job.id} and t.status <> 'removed'
        order by u.id, t.is_primary desc`),
    );
    if (row.uploaded_by && !submitters.some((s) => s.user_id === row.uploaded_by)) {
      submitters.push({ user_id: row.uploaded_by, name: row.uploaded_by_name, job_role: null });
    }
    const lockedReason = this.lockedReason(job, row);
    const scanBlock = this.scanBlockedReason(row.scan_status);
    const canReview = can(actor, 'documents.review');
    const ownBlocked = canReview && (await this.ownUploadBlocked(tx, actor, job, row, row.submitted_by_user_id));
    const reviewBlockedReason = !canReview
      ? 'You don’t have permission to review documents.'
      : (lockedReason ?? (row.superseded_at ? 'Superseded versions are read-only.' : (scanBlock ?? (ownBlocked ? OWN_UPLOAD_MESSAGE : null))));
    return {
      job: jobSummary(job),
      document: toDocumentRow(row),
      scanDetail: row.scan_detail,
      scanCheckedAt: iso(row.scan_checked_at),
      reviewedBy: row.reviewed_by ? { userId: row.reviewed_by, name: row.reviewed_by_name } : null,
      reviewedAt: iso(row.reviewed_at),
      submittedBy: { userId: row.submitted_by_user_id, name: row.submitted_by_name, externalName: row.submitted_by_external_name },
      lockedAt: iso(row.locked_at),
      lockedReason,
      versions: versions.map((v) => ({
        id: v.id,
        versionNo: v.version_no,
        versionLabel: `v${v.version_no}`,
        fileName: v.file_name,
        uploadedAt: iso(v.uploaded_at)!,
        uploadedByName: v.uploaded_by_name,
        displayState: displayStateOf({ supersededAt: v.superseded_at, scanStatus: v.scan_status, reviewStatus: v.review_status }),
        isDefault: v.is_default,
        current: v.id === row.id,
      })),
      submitters: submitters
        .filter((s) => s.name)
        .map((s) => ({ userId: s.user_id, name: s.name!, roleLabel: s.job_role ? JOB_ROLE_LABELS[s.job_role] ?? null : null }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      actions: {
        canReview: reviewBlockedReason === null,
        reviewBlockedReason,
        canOpenFile: row.scan_status === 'clean',
        fileBlockedReason: row.scan_status === 'clean' ? null : scanBlock,
        canUploadNewVersion: scopeOf(actor, 'documents.upload') !== undefined && !documentsLockedReason(job.status),
      },
    };
  }

  /** Whether the actor uploaded or is named as submitter of the version and so may not accept it (ownUploadConflict). */
  async ownUploadBlocked(tx: Tx, actor: Actor, job: Pick<DocumentJob, 'companyId'>, row: Pick<DocumentSqlRow, 'uploaded_by'>, submitterUserId: string | null): Promise<boolean> {
    const isOwn = row.uploaded_by === actor.userId || (!!submitterUserId && submitterUserId === actor.userId);
    if (!isOwn) return false;
    const settings = await reviewSettings(tx);
    return ownUploadConflict(true, settings.pairs, await companyRequiresIndependentReview(tx, job.companyId));
  }

  lockedReason(job: DocumentJob, row: Pick<DocumentSqlRow, 'locked_at' | 'version_no'>): string | null {
    if (row.locked_at) return `Version v${row.version_no} is approved and locked.`;
    if (job.status === 'approved' || job.status === 'exported') return `Version v${row.version_no} is approved and locked.`;
    return documentsLockedReason(job.status);
  }

  scanBlockedReason(scanStatus: string): string | null {
    if (scanStatus === 'pending') return 'Wait for the file safety check to finish.';
    if (scanStatus === 'infected') return 'The file failed the safety check and is blocked.';
    if (scanStatus === 'failed') return 'The file safety check could not finish. Upload the file again.';
    return null;
  }

  // ------------------------------------------------------------------ UI-CA-08

  async companyList(actor: Actor, query: CompanyDocumentsQueryDto): Promise<CompanyDocumentsResponse> {
    return this.db.tx(async (tx) => {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 25;
      const common = this.commonFilters(actor, query);
      const where: SQL[] = [...common];
      if (query.group && query.group !== 'all') where.push(groupSql(query.group));
      const review = reviewFilterSql(query.reviewStatus ?? 'current');
      if (review) where.push(review);
      const whereSql = sql.join(where, sql` and `);
      const total = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from job_documents d join jobs j on j.id = d.job_id where ${whereSql}`))?.n ?? 0;
      const rows = rowsOf<DocumentSqlRow & { job_number: string; job_name: string | null; suburb: string | null }>(
        await tx.execute(sql`
          select ${DOCUMENT_SELECT}, j.job_number, j.name as job_name, s.suburb
          from job_documents d join jobs j on j.id = d.job_id left join sites s on s.id = j.site_id ${DOCUMENT_JOINS}
          where ${whereSql}
          order by (d.superseded_at is not null), d.uploaded_at desc, d.id
          limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      const uploaders = rowsOf<{ user_id: string; name: string | null }>(
        await tx.execute(sql`
          select distinct u.id as user_id, ${name('u')} as name
          from job_documents d join jobs j on j.id = d.job_id join users u on u.id = d.uploaded_by
          where ${jobScopeSql(actor)}
          order by 2`),
      );
      return {
        items: rows.map((r): CompanyDocumentRow => ({ ...toDocumentRow(r), job: { id: r.job_id, jobNumber: r.job_number, name: r.job_name, suburb: r.suburb } })),
        page,
        pageSize,
        total,
        counts: await this.counts(tx, actor, common),
        uploaders: uploaders.map((u) => ({ userId: u.user_id, name: u.name })),
      };
    });
  }

  async missing(actor: Actor, query: MissingDocumentsQueryDto): Promise<MissingDocumentsResponse> {
    return this.db.tx(async (tx) => {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 25;
      const base = this.missingSql(actor, query.q);
      const total = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from (${base}) m`))?.n ?? 0;
      const rows = rowsOf<MissingSqlRow>(
        await tx.execute(sql`select * from (${base}) m order by m.installation_date asc nulls last, m.job_number, m.code limit ${pageSize} offset ${(page - 1) * pageSize}`),
      );
      return {
        items: rows.map((r): MissingDocumentRow => {
          const group: DocumentGroup = r.code === 'DOC-01' ? 'coes' : 'stc_form';
          return {
            jobId: r.job_id,
            jobNumber: r.job_number,
            jobName: r.job_name,
            customerName: r.customer_name,
            suburb: r.suburb,
            group,
            groupLabel: DOCUMENT_GROUP_LABELS[group],
            requiredFor: 'Approval',
            state: r.state,
            documentId: r.document_id,
          };
        }),
        page,
        pageSize,
        total,
        counts: await this.counts(tx, actor, this.commonFilters(actor, {})),
      };
    });
  }

  /**
   * Required DOC-01 / DOC-02 checklist tasks of live jobs without an accepted default version: "Missing"
   * when no usable version exists, otherwise the review state of the default (or latest) version.
   */
  private missingSql(actor: Actor, q?: string): SQL {
    const search = q?.trim()
      ? sql`and (j.job_number ilike ${likePattern(q)} or j.name ilike ${likePattern(q)} or c.display_name ilike ${likePattern(q)} or s.suburb ilike ${likePattern(q)})`
      : sql``;
    return sql`
      select j.id as job_id, j.job_number, j.name as job_name, j.installation_date, c.display_name as customer_name, s.suburb, t.code,
        d.id as document_id,
        case when d.id is null then 'missing' when d.review_status = 'returned' then 'returned' else 'pending_review' end as state
      from job_tasks t
      join jobs j on j.id = t.job_id
      left join customers c on c.id = j.customer_id
      left join sites s on s.id = j.site_id
      left join lateral (
        select x.id, x.scan_status, x.review_status from job_documents x
        where x.job_id = j.id and x.superseded_at is null and x.scan_status <> 'infected'
          and x.doc_type = case t.code when 'DOC-01' then 'coes' else 'stc_form' end
        order by x.is_default desc, x.uploaded_at desc limit 1
      ) d on true
      where ${jobScopeSql(actor)} and t.code in ('DOC-01', 'DOC-02') and t.applicability = 'required'
        and j.status <> 'cancelled'
        and not exists (select 1 from job_documents a where a.job_id = j.id and a.is_default and a.scan_status = 'clean' and a.review_status = 'accepted'
          and a.doc_type = case t.code when 'DOC-01' then 'coes' else 'stc_form' end)
        ${search}`;
  }

  /** Filters shared by the UI-CA-08 tabs (search, uploader, created dates; job scope). */
  private commonFilters(actor: Actor, query: Pick<CompanyDocumentsQueryDto, 'q' | 'uploadedBy' | 'from' | 'to'>): SQL[] {
    const tz = companyTimezone(actor);
    const where: SQL[] = [jobScopeSql(actor)];
    if (query.q?.trim()) {
      const like = likePattern(query.q);
      where.push(sql`(d.file_name ilike ${like} or d.title ilike ${like} or d.issuer_reference ilike ${like} or j.job_number ilike ${like} or j.name ilike ${like})`);
    }
    if (query.uploadedBy) where.push(sql`d.uploaded_by = ${query.uploadedBy}`);
    if (query.from) where.push(sql`(d.uploaded_at at time zone ${tz})::date >= ${query.from}::date`);
    if (query.to) where.push(sql`(d.uploaded_at at time zone ${tz})::date <= ${query.to}::date`);
    return where;
  }

  private async counts(tx: Tx, actor: Actor, common: SQL[]): Promise<CompanyDocumentCounts> {
    const rows = rowsOf<{ doc_type: string; n: number }>(
      await tx.execute(sql`
        select d.doc_type, count(*)::int as n from job_documents d join jobs j on j.id = d.job_id
        where ${sql.join([...common, sql`d.superseded_at is null`], sql` and `)} group by d.doc_type`),
    );
    const out: CompanyDocumentCounts = { all: 0, coes: 0, stc_form: 0, other: 0, missing: 0 };
    for (const r of rows) {
      out.all += r.n;
      out[groupOf(r.doc_type)] += r.n;
    }
    out.missing = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from (${this.missingSql(actor)}) m`))?.n ?? 0;
    return out;
  }

  // ------------------------------------------------------------------ field (M36 sheet)

  async listForField(actor: Actor, jobId: string, group?: DocumentGroup): Promise<FieldDocumentItem[]> {
    assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.read', { field: true });
      const rows = rowsOf<DocumentSqlRow>(
        await tx.execute(sql`
          select ${DOCUMENT_SELECT} from job_documents d ${DOCUMENT_JOINS}
          where d.job_id = ${job.id} and d.superseded_at is null ${group ? sql`and ${groupSql(group)}` : sql``}
          order by d.uploaded_at desc, d.version_no desc`),
      );
      return rows.map((r) => {
        const v = toDocumentRow(r);
        return {
          documentId: v.id,
          group: v.group,
          fileName: v.fileName,
          versionLabel: v.versionLabel,
          sizeBytes: v.sizeBytes,
          uploadedAt: v.uploadedAt,
          uploadedByName: v.uploadedBy.name,
          scanStatus: v.scanStatus,
          reviewStatus: v.reviewStatus,
          displayState: v.displayState,
          returnReason: v.returnReason,
          isDefault: v.isDefault,
        };
      });
    });
  }
}

const JOB_ROLE_LABELS: Record<string, string> = {
  installer: 'Installer',
  designer: 'Designer',
  electrician: 'Electrician',
  technician: 'Technician',
  field_lead: 'Field lead',
};
