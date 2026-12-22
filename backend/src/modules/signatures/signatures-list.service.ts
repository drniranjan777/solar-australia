import { Injectable } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError } from '../../common/errors/app-errors';
import { likePattern, offsetOf } from '../../common/http/pagination';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import type { SignatureRequestStatus } from '../../database/schema';
import type { SignatureListQueryDto } from './dto/signatures.dto';
import type { SignatureListCell, SignatureListItem, SignatureListResponse } from './dto/signatures.response';
import { displayStatusOf } from './signature-rules';
import { SignatureStateService } from './signature-state.service';

interface JobAgg {
  id: string;
  job_number: string;
  name: string | null;
  installation_date: string | null;
  customer_name: string | null;
  suburb: string | null;
  awaiting: boolean;
  expiring: boolean;
  expired_declined: boolean;
  complete: boolean;
}

interface ReqRow {
  job_id: string;
  signer_role: string;
  signer_name: string;
  status: SignatureRequestStatus;
  expires_at: Date | string | null;
  signed_at: Date | string | null;
  requested_at: Date | string | null;
  declined_at: Date | string | null;
}

const EXPIRING_HOURS = 24;

/**
 * UI-CA-07 company-wide signatures list: one row per job with current declarations, a status cell
 * per role and the customer link expiry; tabs Awaiting / Links expiring / Expired or declined /
 * Complete / All with counts. Reads PostgreSQL only (declarations and requests are kept current by
 * the lazy sync and the 15-minute sweep).
 */
@Injectable()
export class SignaturesListService {
  constructor(
    private readonly db: DbService,
    private readonly state: SignatureStateService,
  ) {}

  async list(actor: Actor, q: SignatureListQueryDto): Promise<SignatureListResponse> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const tab = q.tab ?? 'awaiting';
      const base = this.baseQuery(actor, q);
      const counts = rowsOf<Record<string, number>>(
        await tx.execute(sql`
          with agg as (${base})
          select count(*) filter (where awaiting)::int as awaiting,
                 count(*) filter (where expiring)::int as expiring,
                 count(*) filter (where expired_declined)::int as expired_declined,
                 count(*) filter (where complete)::int as complete,
                 count(*)::int as "all"
            from agg`),
      )[0] ?? { awaiting: 0, expiring: 0, expired_declined: 0, complete: 0, all: 0 };
      const { limit, offset } = offsetOf(q);
      const rows = rowsOf<JobAgg>(
        await tx.execute(sql`
          with agg as (${base})
          select * from agg where ${tabFilter(tab)}
           order by installation_date desc nulls last, job_number desc
           limit ${limit} offset ${offset}`),
      );
      const company = await this.state.company(tx, actor.companyId!);
      const items = await this.items(tx, rows);
      return {
        items,
        page: q.page ?? 1,
        pageSize: q.pageSize ?? 25,
        total: Number(counts[tab] ?? 0),
        counts: {
          awaiting: Number(counts.awaiting ?? 0),
          expiring: Number(counts.expiring ?? 0),
          expired_declined: Number(counts.expired_declined ?? 0),
          complete: Number(counts.complete ?? 0),
          all: Number(counts.all ?? 0),
        },
        timezone: company.timezone,
      };
    });
  }

  async exportRows(actor: Actor, q: SignatureListQueryDto, limit: number): Promise<{ rows: SignatureListItem[]; timezone: string }> {
    this.state.assertCompany(actor);
    return this.db.tx(async (tx) => {
      const tab = q.tab ?? 'all';
      const rows = rowsOf<JobAgg>(
        await tx.execute(sql`
          with agg as (${this.baseQuery(actor, q)})
          select * from agg where ${tabFilter(tab)}
           order by installation_date desc nulls last, job_number desc
           limit ${limit}`),
      );
      const company = await this.state.company(tx, actor.companyId!);
      return { rows: await this.items(tx, rows), timezone: company.timezone };
    });
  }

  /** One aggregated row per job in scope with current-revision requests. */
  private baseQuery(actor: Actor, q: SignatureListQueryDto): SQL {
    const scope = scopeOf(actor, 'signatures.read');
    if (!scope || !actor.companyId) throw new ForbiddenError('You do not have permission to view signatures.', 'FORBIDDEN');
    const filters: SQL[] = [sql`j.company_id = ${actor.companyId}`];
    if (scope === 'assigned') filters.push(sql`exists (select 1 from job_team st where st.job_id = j.id and st.status <> 'removed' and st.user_id = ${actor.userId})`);
    if (q.q) {
      const like = likePattern(q.q);
      filters.push(sql`(j.job_number ilike ${like} or coalesce(j.name, '') ilike ${like} or coalesce(c.display_name, '') ilike ${like}
        or exists (select 1 from signature_requests x where x.job_id = j.id and x.signer_name ilike ${like}))`);
    }
    if (q.role) filters.push(sql`exists (select 1 from current_req x where x.job_id = j.id and x.signer_role = ${q.role})`);
    if (q.channel) filters.push(sql`exists (select 1 from current_req x where x.job_id = j.id and x.channel = ${q.channel})`);
    if (q.installedFrom) filters.push(sql`j.installation_date >= ${q.installedFrom}::date`);
    if (q.installedTo) filters.push(sql`j.installation_date <= ${q.installedTo}::date`);
    const now = new Date().toISOString();
    const soon = new Date(Date.now() + EXPIRING_HOURS * 3600000).toISOString();
    return sql`
      with current_req as (
        select r.* from signature_requests r
          join job_declarations d on d.id = r.job_declaration_id and d.status = 'current'
         where r.company_id = ${actor.companyId} and r.status not in ('invalidated', 'cancelled', 'not_required')
      )
      select j.id, j.job_number, j.name, j.installation_date::text as installation_date,
             c.display_name as customer_name, s.suburb,
             bool_or(r.status in ('pending', 'requested') or (r.status in ('sent', 'viewed') and r.expires_at > ${now}::timestamptz)) as awaiting,
             bool_or(r.signer_role = 'customer' and r.status in ('sent', 'viewed') and r.expires_at > ${now}::timestamptz and r.expires_at <= ${soon}::timestamptz) as expiring,
             bool_or(r.status in ('expired', 'declined') or (r.status in ('sent', 'viewed') and r.expires_at <= ${now}::timestamptz)) as expired_declined,
             bool_and(r.status = 'signed') as complete
        from jobs j
        join current_req r on r.job_id = j.id
        left join customers c on c.id = j.customer_id
        left join sites s on s.id = j.site_id
       where ${sql.join(filters, sql` and `)}
       group by j.id, j.job_number, j.name, j.installation_date, c.display_name, s.suburb`;
  }

  private async items(tx: Tx, rows: JobAgg[]): Promise<SignatureListItem[]> {
    if (!rows.length) return [];
    const ids = sql.join(
      rows.map((r) => sql`${r.id}::uuid`),
      sql`, `,
    );
    const reqs = rowsOf<ReqRow>(
      await tx.execute(sql`
        select r.job_id, r.signer_role, r.signer_name, r.status, r.expires_at, r.signed_at, r.requested_at, r.declined_at
          from signature_requests r
          join job_declarations d on d.id = r.job_declaration_id and d.status = 'current'
         where r.job_id in (${ids}) and r.status not in ('invalidated', 'cancelled', 'not_required')
         order by r.sequence, r.created_at`),
    );
    const now = new Date();
    return rows.map((j) => {
      const mine = reqs.filter((r) => r.job_id === j.id);
      const cell = (role: string): SignatureListCell => {
        const rs = mine.filter((r) => r.signer_role === role);
        if (!rs.length) return { displayStatus: 'not_required', signerName: null, at: null, count: 0 };
        // Worst state first so an outstanding second installer is not hidden behind a signed one.
        const ranked = rs
          .map((r) => ({ r, d: displayStatusOf(r.status, toDate(r.expires_at), now) }))
          .sort((a, b) => RANK.indexOf(a.d) - RANK.indexOf(b.d));
        const top = ranked[0]!;
        const at = top.r.signed_at ?? top.r.declined_at ?? top.r.requested_at;
        return { displayStatus: top.d, signerName: top.r.signer_name, at: at ? toDate(at)!.toISOString() : null, count: rs.length };
      };
      const customer = mine.find((r) => r.signer_role === 'customer');
      const customerCell = cell('customer');
      const expires = customer && ['sent', 'viewed'].includes(customer.status) ? toDate(customer.expires_at) : null;
      return {
        jobId: j.id,
        jobNumber: j.job_number,
        jobName: j.name,
        customerName: j.customer_name,
        suburb: j.suburb,
        installationDate: j.installation_date,
        installer: cell('installer'),
        designer: cell('designer'),
        electrician: cell('electrician'),
        customer: customerCell,
        linkExpiresAt: expires && expires > now ? expires.toISOString() : null,
        canResend: !!customer && (['expired', 'declined'].includes(customerCell.displayStatus) || j.expiring),
      };
    });
  }
}

/** Worst first: what the office must act on. */
const RANK = ['declined', 'expired', 'invalidated', 'not_requested', 'awaiting', 'signed', 'not_required', 'cancelled'];

function tabFilter(tab: string): SQL {
  switch (tab) {
    case 'awaiting':
      return sql`awaiting`;
    case 'expiring':
      return sql`expiring`;
    case 'expired_declined':
      return sql`expired_declined`;
    case 'complete':
      return sql`complete`;
    default:
      return sql`true`;
  }
}

function toDate(v: Date | string | null): Date | null {
  if (!v) return null;
  return v instanceof Date ? v : new Date(v);
}
