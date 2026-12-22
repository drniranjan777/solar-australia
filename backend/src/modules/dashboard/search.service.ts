/*
 * Header command palette (company-admin-1 §0.1 "Global search"): jobs and customers matching the text.
 *
 * - Jobs need jobs.read and follow its scope: assigned-scope readers see only jobs they are on (and
 *   therefore never drafts). Matching a job by its customer's name needs customers.read as well, so
 *   a jobs-only reader cannot probe the customer directory through job search.
 * - Customers need customers.read. Email and phone match only for readers allowed to see contact
 *   details (customers.contact_details, company scope or customers of their assigned jobs), as on C32.
 *   "Latest job" is the newest job the reader can see.
 * - The search text is never written to logs, audit entries or history (BRD p14 "redacted logs").
 */
import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { can, scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern } from '../../common/http/pagination';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { phoneSearchDigits } from '../customers/customer-fields';
import { CustomersService } from '../customers/customers.service';
import { JobListService } from '../jobs/job-list.service';
import type { SearchQueryDto } from './dto/dashboard.dto';
import type { SearchCustomerHit, SearchJobHit, SearchResults } from './dto/dashboard.response';

@Injectable()
export class SearchService {
  constructor(private readonly db: DbService) {}

  async search(actor: Actor, q: SearchQueryDto): Promise<SearchResults> {
    const text = q.q.trim();
    if (text.length < 2) throw ValidationFailedError.field('q', 'Type at least two characters to search.');
    const limit = q.limit ?? 5;
    return this.db.tx(async (tx) => {
      const jobs = scopeOf(actor, 'jobs.read') ? await this.jobs(tx, actor, text, limit) : [];
      const customers = can(actor, 'customers.read') ? await this.customers(tx, actor, text, limit) : [];
      return { jobs, customers };
    });
  }

  private async jobs(tx: Tx, actor: Actor, text: string, limit: number): Promise<SearchJobHit[]> {
    const like = likePattern(text);
    // "text%": the escaped pattern without its leading wildcard (exact and prefix job numbers rank first).
    const prefix = like.slice(1);
    const parts: SQL[] = [
      sql`j.job_number ilike ${like}`,
      sql`j.reference ilike ${like}`,
      sql`j.name ilike ${like}`,
      sql`s.suburb ilike ${like}`,
      sql`s.postcode ilike ${like}`,
      sql`s.formatted_address ilike ${like}`,
    ];
    if (can(actor, 'customers.read')) parts.push(sql`c.display_name ilike ${like}`);
    const rows = rowsOf<{ id: string; job_number: string; name: string | null; suburb: string | null; installation_date: string | null; status: string; wizard_step: string }>(
      await tx.execute(sql`
        select j.id, j.job_number, j.name, s.suburb, j.installation_date::text as installation_date, j.status, j.wizard_step
        from jobs j
        left join sites s on s.id = j.site_id
        left join customers c on c.id = j.customer_id
        where ${JobListService.scopeSql(actor)} and j.status <> 'cancelled' and (${sql.join(parts, sql` or `)})
        order by case when lower(j.job_number) = lower(${text}) then 0 when j.job_number ilike ${prefix} then 1 else 2 end,
          j.updated_at desc, j.id
        limit ${limit}`),
    );
    return rows.map((r) => ({
      id: r.id,
      jobNumber: r.job_number,
      name: r.name,
      suburb: r.suburb,
      installationDate: r.installation_date,
      status: r.status,
      wizardStep: r.status === 'draft' ? r.wizard_step : null,
    }));
  }

  private async customers(tx: Tx, actor: Actor, text: string, limit: number): Promise<SearchCustomerHit[]> {
    const like = likePattern(text);
    const digits = phoneSearchDigits(text);
    const access = CustomersService.contactAccess(actor);
    const contactVisible =
      access === 'all'
        ? sql`true`
        : access === 'assigned'
          ? sql`exists (select 1 from jobs aj join job_team jt on jt.job_id = aj.id and jt.status <> 'removed' where aj.customer_id = c.id and jt.user_id = ${actor.userId})`
          : sql`false`;
    const parts: SQL[] = [
      sql`c.display_name ilike ${like}`,
      sql`c.contact_name ilike ${like}`,
      sql`exists (select 1 from sites s where s.customer_id = c.id and (s.suburb ilike ${like} or s.postcode ilike ${like} or s.formatted_address ilike ${like}))`,
      sql`exists (select 1 from jobs jn where jn.customer_id = c.id and (jn.job_number ilike ${like} or jn.reference ilike ${like}))`,
      sql`(${contactVisible} and c.email ilike ${like})`,
    ];
    if (digits) parts.push(sql`(${contactVisible} and (c.mobile like ${`%${digits}%`} or c.phone like ${`%${digits}%`}))`);
    const jobsVisible = scopeOf(actor, 'jobs.read') ? JobListService.scopeSql(actor, 'lj') : sql`false`;
    const rows = rowsOf<{ id: string; display_name: string | null; suburb: string | null; latest_job_number: string | null }>(
      await tx.execute(sql`
        select c.id, c.display_name, ls.suburb, lj.job_number as latest_job_number
        from customers c
        left join lateral (select s.suburb from sites s where s.customer_id = c.id order by s.created_at desc, s.id limit 1) ls on true
        left join lateral (
          select lj.job_number from jobs lj
          where lj.customer_id = c.id and lj.status <> 'cancelled' and ${jobsVisible}
          order by lj.created_at desc, lj.id limit 1
        ) lj on true
        where c.company_id = ${actor.companyId!} and c.archived_at is null and (${sql.join(parts, sql` or `)})
        order by case when c.display_name ilike ${like.slice(1)} then 0 else 1 end, lower(c.display_name) nulls last, c.id
        limit ${limit}`),
    );
    return rows.map((r) => ({ id: r.id, displayName: r.display_name, suburb: r.suburb, latestJobNumber: r.latest_job_number }));
  }
}
