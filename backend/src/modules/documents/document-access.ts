/*
 * Job access for the documents module. Tenant id comes from the session; another company's job is 404
 * (never 403). The "assigned" scope of the route's permission limits the actor to jobs whose team they
 * are on; the field surface (/field/*) requires the caller's membership to be an active member of the team of a
 * job that has left draft (field-access.ts, assigned work only), and company routes refuse field sessions.
 */
import { eq, sql } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { platformSettings } from '../../database/schema';
import { activeFieldMemberSql } from '../field/field-access';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';

export type DocumentPermission = 'documents.read' | 'documents.upload' | 'documents.review';

export interface DocumentJob {
  id: string;
  companyId: string;
  jobNumber: string;
  name: string | null;
  status: string;
  installationDate: string | null;
  materialVersion: number;
  coesRequired: boolean;
  reviewerMembershipId: string | null;
  siteState: string | null;
  siteTimezone: string | null;
  onTeam: boolean;
}

interface JobSqlRow {
  id: string;
  company_id: string;
  job_number: string;
  name: string | null;
  status: string;
  installation_date: string | null;
  material_version: number;
  coes_required: boolean;
  reviewer_membership_id: string | null;
  site_state: string | null;
  site_timezone: string | null;
  on_team: boolean;
}

/** The field surface only: /field/* routes refuse company (web) and platform sessions. */
export function assertFieldSession(actor: Actor): void {
  if (actor.surface !== 'field') throw new ForbiddenError('This action is only available in the field app.', 'FIELD_SESSION_REQUIRED');
}

/** Company document routes refuse field (app) sessions; the app uses /field/jobs/:jobId/documents. */
export function assertCompanySession(actor: Actor): void {
  if (actor.surface === 'field') throw new ForbiddenError('Use the Company Admin portal for this action.', 'COMPANY_SESSION_REQUIRED');
}

/**
 * Loads a job of the actor's company that the actor may reach with `permission` (404 otherwise).
 * `lock` takes a row lock on the job so concurrent uploads number versions one after the other.
 */
export async function loadDocumentJob(tx: Tx, actor: Actor, jobId: string, permission: DocumentPermission, options: { field?: boolean; lock?: boolean } = {}): Promise<DocumentJob> {
  // Company routes are for portal sessions: a field session must use /field/* (whose rules, such as the
  // COES/other upload groups and active-team membership, the company routes do not apply).
  if (!options.field) assertCompanySession(actor);
  const row = firstRow<JobSqlRow>(
    await tx.execute(sql`
      select j.id, j.company_id, j.job_number, j.name, j.status, j.installation_date::text as installation_date, j.material_version,
        j.coes_required, j.reviewer_membership_id, s.state as site_state, s.timezone as site_timezone,
        ${
          options.field
            ? activeFieldMemberSql(actor, sql`j.id`)
            : sql`exists (select 1 from job_team t where t.job_id = j.id and t.user_id = ${actor.userId} and t.status <> 'removed')`
        } as on_team
      from jobs j left join sites s on s.id = j.site_id
      where j.id = ${jobId} and j.company_id = ${actor.companyId!}
      ${options.lock ? sql`for update of j` : sql``}`),
  );
  if (!row) throw new NotFoundError('job', 'Job not found.');
  const restricted = options.field || scopeOf(actor, permission) === 'assigned';
  if (restricted && !row.on_team) throw new NotFoundError('job', 'Job not found.');
  return {
    id: row.id,
    companyId: row.company_id,
    jobNumber: row.job_number,
    name: row.name,
    status: row.status,
    installationDate: row.installation_date,
    materialVersion: row.material_version,
    coesRequired: row.coes_required,
    reviewerMembershipId: row.reviewer_membership_id,
    siteState: row.site_state,
    siteTimezone: row.site_timezone,
    onTeam: row.on_team,
  };
}

/**
 * Why documents of a job can no longer change (C17 "locked → upload disabled with reason"). An approved
 * or exported job locks its documents until a material change reopens review; a cancelled job is closed.
 */
export function documentsLockedReason(status: string): string | null {
  if (status === 'cancelled') return 'This job is cancelled. Its documents can no longer change.';
  if (status === 'approved' || status === 'exported') return 'This job is approved and its documents are locked. A material change reopens it.';
  return null;
}

export function companyTimezone(actor: Actor): string {
  return actor.companyTimezone ?? DEFAULT_TIMEZONE;
}

export async function readDocumentSetting<T>(tx: Tx, key: PlatformSettingKey): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  const value = row?.value as T | undefined;
  return value === undefined || value === null ? settingDefault<T>(key) : value;
}

/** documents.maxSizeMb (bytes) and documents.allowedMimeTypes. */
export async function documentLimits(tx: Tx): Promise<{ maxBytes: number; allowedMimeTypes: string[] }> {
  const maxMb = await readDocumentSetting<number>(tx, 'documents.maxSizeMb');
  const allowed = await readDocumentSetting<string[]>(tx, 'documents.allowedMimeTypes');
  return { maxBytes: maxMb * 1024 * 1024, allowedMimeTypes: allowed };
}
