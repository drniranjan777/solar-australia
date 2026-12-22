import { Injectable } from '@nestjs/common';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { assertUpdated } from '../../common/http/concurrency';
import { likePattern, offsetOf, paged } from '../../common/http/pagination';
import { BusinessRuleError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { normaliseAuMobile } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { customers } from '../../database/schema';
import { type CustomerFieldsInput, type CustomerRow, hasIdentifyingValue, maskEmail, maskMobile, normaliseCustomer, phoneSearchDigits } from './customer-fields';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { ArchiveCustomerDto, CustomerQueryDto, MatchCustomerDto, UpdateCustomerDto } from './dto/customers.dto';
import type { CustomerDetail, CustomerJobView, CustomerListItem, CustomerMatchList, CustomerPage, CustomerSiteView, CustomerView, MissingChannelReasonsView } from './dto/customers.response';

/** "18 Linden Rd, Brighton" style short address (C02, C32, UI-CA-03). */
export const SHORT_ADDRESS_SQL = (alias: string) =>
  sql.raw(
    `nullif(btrim(concat_ws(', ', nullif(btrim(concat_ws(' ', case when ${alias}.unit_number is not null then ${alias}.unit_number || '/' || coalesce(${alias}.street_number, '') else ${alias}.street_number end, ${alias}.street_name, ${alias}.street_type)), ''), ${alias}.suburb)), '')`,
  );

/** True when the actor is on the active team of a job of customer `c` (customers.contact_details "assigned" scope). */
const assignedToCustomer = (userId: string, customerAlias = 'c') =>
  sql`exists (select 1 from jobs aj join job_team jt on jt.job_id = aj.id and jt.status <> 'removed' where aj.customer_id = ${sql.raw(`${customerAlias}.id`)} and jt.user_id = ${userId})`;

interface ListRow {
  id: string;
  display_name: string | null;
  type: string;
  email: string | null;
  mobile: string | null;
  missing_channel_reasons: Record<string, { code: string } | undefined>;
  archived_at: string | null;
  site_count: number;
  site_suburb: string | null;
  job_count: number;
  latest_job_id: string | null;
  latest_job_number: string | null;
  latest_job_status: string | null;
  latest_job_step: string | null;
  contact_visible: boolean;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Whether contact details of customers are visible: 'all', 'assigned' (only customers of the actor's jobs) or 'none'. */
  static contactAccess(actor: Actor): 'all' | 'assigned' | 'none' {
    const scope = scopeOf(actor, 'customers.contact_details');
    return scope === 'company' ? 'all' : scope === 'assigned' ? 'assigned' : 'none';
  }

  private contactVisibleSql(actor: Actor, alias = 'c'): SQL {
    const access = CustomersService.contactAccess(actor);
    if (access === 'all') return sql`true`;
    if (access === 'none') return sql`false`;
    return assignedToCustomer(actor.userId, alias);
  }

  // ------------------------------------------------------------------ C32 list
  async list(actor: Actor, query: CustomerQueryDto): Promise<CustomerPage> {
    const companyId = actor.companyId!;
    const where: SQL[] = [sql`c.company_id = ${companyId}`];
    if (query.type) where.push(sql`c.type = ${query.type}`);
    if (query.q?.trim()) {
      const like = likePattern(query.q);
      const digits = phoneSearchDigits(query.q);
      const parts: SQL[] = [
        sql`c.display_name ilike ${like}`,
        sql`c.contact_name ilike ${like}`,
        sql`exists (select 1 from sites s where s.customer_id = c.id and (s.suburb ilike ${like} or s.postcode ilike ${like} or s.formatted_address ilike ${like} or s.street_name ilike ${like}))`,
        sql`exists (select 1 from jobs j where j.customer_id = c.id and (j.job_number ilike ${like} or j.reference ilike ${like}))`,
      ];
      // Contact values are searchable only by readers allowed to see them.
      const visible = this.contactVisibleSql(actor);
      parts.push(sql`(${visible} and c.email ilike ${like})`);
      if (digits) parts.push(sql`(${visible} and (c.mobile like ${`%${digits}%`} or c.phone like ${`%${digits}%`}))`);
      where.push(sql`(${sql.join(parts, sql` or `)})`);
    }
    if (query.suburbs?.length) {
      const lowered = query.suburbs.map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (lowered.length) where.push(sql`exists (select 1 from sites s where s.customer_id = c.id and lower(s.suburb) in (${sql.join(lowered.map((s) => sql`${s}`), sql`, `)}))`);
    }
    if (query.recent && query.recent !== 'any') {
      if (query.recent === 'none') where.push(sql`not exists (select 1 from jobs j where j.customer_id = c.id and j.status <> 'cancelled')`);
      else where.push(sql`exists (select 1 from jobs j where j.customer_id = c.id and j.status <> 'cancelled' and j.created_at >= now() - make_interval(days => ${Number(query.recent)}))`);
    }
    const whereSql = sql.join(where, sql` and `);
    const order = this.orderSql(query.sort);
    const { limit, offset } = offsetOf(query);
    return this.db.tx(async (tx) => {
      const rows = rowsOf<ListRow>(
        await tx.execute(sql`
          select c.id, c.display_name, c.type, c.email, c.mobile, c.missing_channel_reasons, c.archived_at,
            (select count(*)::int from sites s where s.customer_id = c.id) as site_count,
            (select s.suburb from sites s where s.customer_id = c.id order by s.created_at desc limit 1) as site_suburb,
            (select count(*)::int from jobs j where j.customer_id = c.id and j.status <> 'cancelled') as job_count,
            lj.id as latest_job_id, lj.job_number as latest_job_number, lj.status as latest_job_status, lj.wizard_step as latest_job_step,
            ${this.contactVisibleSql(actor)} as contact_visible
          from customers c
          left join lateral (select j.id, j.job_number, j.status, j.wizard_step, j.created_at from jobs j where j.customer_id = c.id and j.status <> 'cancelled' order by j.created_at desc limit 1) lj on true
          where ${whereSql}
          order by ${order}, c.id
          limit ${limit} offset ${offset}`),
      );
      const [count] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from customers c where ${whereSql}`));
      const items: CustomerListItem[] = rows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        type: r.type,
        siteSummary: r.site_count > 0 ? { suburb: r.site_suburb, count: r.site_count } : null,
        email: r.contact_visible ? r.email : null,
        mobile: r.contact_visible ? r.mobile : null,
        mobileMissingReason: r.contact_visible && !r.mobile ? (r.missing_channel_reasons?.mobile?.code ?? null) : null,
        latestJob: r.latest_job_id ? { id: r.latest_job_id, jobNumber: r.latest_job_number!, status: r.latest_job_status!, wizardStep: r.latest_job_step! } : null,
        jobCount: r.job_count,
        archived: !!r.archived_at,
      }));
      return { ...paged(items, count?.n ?? 0, query), contactDetailsVisible: CustomersService.contactAccess(actor) !== 'none' };
    });
  }

  private orderSql(sort: string | undefined): SQL {
    if (!sort) return sql`lower(c.display_name) asc nulls last`;
    const [field, dir] = sort.split(':');
    const d = sql.raw(dir === 'desc' ? 'desc' : 'asc');
    switch (field) {
      case 'name':
      case 'displayName':
        return sql`lower(c.display_name) ${d} nulls last`;
      case 'createdAt':
        return sql`c.created_at ${d}`;
      case 'latestJob':
        return sql`lj.created_at ${d} nulls last`;
      case 'jobCount':
        return sql`(select count(*) from jobs j where j.customer_id = c.id and j.status <> 'cancelled') ${d}`;
      default:
        throw ValidationFailedError.field('sort', `Sorting by "${field}" is not supported.`);
    }
  }

  /** Distinct site suburbs of the tenant (C32 suburb filter options). */
  async suburbs(actor: Actor, q?: string): Promise<string[]> {
    return this.db.tx(async (tx) => {
      const like = q?.trim() ? likePattern(q) : '%';
      const rows = rowsOf<{ suburb: string }>(
        await tx.execute(sql`select min(s.suburb) as suburb from sites s where s.company_id = ${actor.companyId!} and s.suburb is not null and s.suburb ilike ${like} group by lower(s.suburb) order by lower(min(s.suburb)) limit 50`),
      );
      return rows.map((r) => r.suburb);
    });
  }

  // ------------------------------------------------------------------ UI-CA-03 detail
  async detail(actor: Actor, customerId: string): Promise<CustomerDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, actor, customerId);
      const customer = await this.view(tx, actor, row);
      const jobScope = scopeOf(actor, 'jobs.read');
      const jobFilter =
        jobScope === 'company'
          ? sql`true`
          : jobScope === 'assigned'
            ? sql`exists (select 1 from job_team jt where jt.job_id = j.id and jt.status <> 'removed' and jt.user_id = ${actor.userId})`
            : sql`false`;
      const siteRows = rowsOf<{
        id: string; formatted_address: string | null; short_address: string | null; suburb: string | null; state: string | null; postcode: string | null;
        pin_status: string; pin_version: number; job_count: number; lj_id: string | null; lj_number: string | null; lj_status: string | null; lj_step: string | null;
      }>(
        await tx.execute(sql`
          select s.id, s.formatted_address, ${SHORT_ADDRESS_SQL('s')} as short_address, s.suburb, s.state, s.postcode, s.pin_status, s.pin_version,
            (select count(*)::int from jobs j where j.site_id = s.id and j.status <> 'cancelled' and ${jobFilter}) as job_count,
            lj.id as lj_id, lj.job_number as lj_number, lj.status as lj_status, lj.wizard_step as lj_step
          from sites s
          left join lateral (select j.id, j.job_number, j.status, j.wizard_step from jobs j where j.site_id = s.id and j.status <> 'cancelled' and ${jobFilter} order by j.created_at desc limit 1) lj on true
          where s.customer_id = ${customerId}
          order by s.created_at desc`),
      );
      const sites: CustomerSiteView[] = siteRows.map((s) => ({
        id: s.id,
        formattedAddress: s.formatted_address,
        shortAddress: s.short_address,
        suburb: s.suburb,
        state: s.state,
        postcode: s.postcode,
        pinStatus: s.pin_status,
        pinVersion: s.pin_version,
        jobCount: s.job_count,
        latestJob: s.lj_id ? { id: s.lj_id, jobNumber: s.lj_number!, status: s.lj_status!, wizardStep: s.lj_step! } : null,
      }));
      const jobRows = rowsOf<{
        id: string; job_number: string; reference: string | null; name: string | null; job_type: string; status: string; wizard_step: string;
        installation_date: string | null; short_address: string | null; dc_kw: string | null;
      }>(
        await tx.execute(sql`
          select j.id, j.job_number, j.reference, j.name, j.job_type, j.status, j.wizard_step, j.installation_date::text as installation_date,
            ${SHORT_ADDRESS_SQL('s')} as short_address, j.dc_kw::text as dc_kw
          from jobs j left join sites s on s.id = j.site_id
          where j.customer_id = ${customerId} and ${jobFilter}
          order by j.created_at desc limit 100`),
      );
      const jobs: CustomerJobView[] = jobRows.map((j) => ({
        id: j.id,
        jobNumber: j.job_number,
        reference: j.reference,
        name: j.name,
        jobType: j.job_type,
        status: j.status,
        wizardStep: j.wizard_step,
        installationDate: j.installation_date,
        siteShortAddress: j.short_address,
        dcKw: j.dc_kw,
      }));
      return { customer, sites, jobs };
    });
  }

  /** Loads a customer of the actor's company (404 for anything else). */
  async load(tx: Tx, actor: Actor, customerId: string): Promise<CustomerRow> {
    const [row] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, customerId), eq(customers.companyId, actor.companyId!)));
    if (!row) throw new NotFoundError('customer', 'Customer not found.');
    return row;
  }

  async canSeeContact(tx: Tx, actor: Actor, customerId: string): Promise<boolean> {
    const access = CustomersService.contactAccess(actor);
    if (access !== 'assigned') return access === 'all';
    const row = firstRow<{ ok: boolean }>(await tx.execute(sql`select ${assignedToCustomer(actor.userId, 'c')} as ok from customers c where c.id = ${customerId}`));
    return !!row?.ok;
  }

  async view(tx: Tx, actor: Actor, row: CustomerRow): Promise<CustomerView> {
    const visible = await this.canSeeContact(tx, actor, row.id);
    const counts = firstRow<{ total: number; non_draft: number }>(
      await tx.execute(sql`select count(*) filter (where status <> 'cancelled')::int as total, count(*) filter (where status not in ('draft', 'cancelled'))::int as non_draft from jobs where customer_id = ${row.id}`),
    );
    return CustomersService.toView(row, visible, counts?.total ?? 0, counts?.non_draft ?? 0);
  }

  static toView(row: CustomerRow, contactVisible: boolean, jobCount: number, nonDraftJobCount: number): CustomerView {
    const reasons = row.missingChannelReasons ?? {};
    const reason = (ch: 'phone' | 'mobile' | 'email'): MissingChannelReasonsView['phone'] => {
      const r = reasons[ch];
      return r && contactVisible ? { code: r.code, note: r.note ?? null } : null;
    };
    return {
      id: row.id,
      type: row.type,
      displayName: row.displayName ?? null,
      firstName: row.firstName,
      lastName: row.lastName,
      organisationName: row.organisationName,
      abn: row.abn,
      contactName: row.contactName,
      email: contactVisible ? row.email : null,
      phone: contactVisible ? row.phone : null,
      mobile: contactVisible ? row.mobile : null,
      missingChannelReasons: { phone: reason('phone'), mobile: reason('mobile'), email: reason('email') },
      preferredChannel: row.preferredChannel,
      notes: row.notes,
      contactDetailsVisible: contactVisible,
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      jobCount,
      nonDraftJobCount,
      rowVersion: row.rowVersion,
    };
  }

  // ------------------------------------------------------------------ edits
  /**
   * Applies customer field changes (UI-CA-03 "Edit details" and C03). Contact fields can only be
   * changed by a reader allowed to see them: a hidden value is never overwritten blindly.
   */
  async applyUpdate(tx: Tx, actor: Actor, existing: CustomerRow, input: CustomerFieldsInput, expectedRowVersion: number | null, fieldPrefix = ''): Promise<CustomerRow> {
    if (existing.archivedAt) throw new BusinessRuleError('CUSTOMER_ARCHIVED', 'This customer is archived and can’t be edited.');
    const visible = await this.canSeeContact(tx, actor, existing.id);
    if (!visible) {
      const touched = (['email', 'phone', 'mobile', 'missingChannelReasons'] as const).filter((k) => input[k] !== undefined);
      if (touched.length) {
        throw new ValidationFailedError(Object.fromEntries(touched.map((k) => [`${fieldPrefix}${k}`, ['You don’t have permission to change contact details.']])));
      }
    }
    const { values, fieldErrors } = normaliseCustomer(input, existing, fieldPrefix);
    if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors);
    if (!hasIdentifyingValue(values)) throw ValidationFailedError.field(`${fieldPrefix}${values.type === 'organisation' ? 'organisationName' : 'firstName'}`, 'Enter a name or at least one contact detail.');
    const before = CustomersService.auditShape(existing);
    const where = expectedRowVersion === null ? eq(customers.id, existing.id) : and(eq(customers.id, existing.id), eq(customers.rowVersion, expectedRowVersion));
    const updated = await tx
      .update(customers)
      .set({ ...values, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${customers.rowVersion} + 1` })
      .where(where)
      .returning();
    assertUpdated(updated);
    const row = updated[0]!;
    const after = CustomersService.auditShape(row);
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
    if (changed.length) {
      await this.audit.record(
        {
          action: 'customer.updated',
          entityType: 'customer',
          entityId: row.id,
          summary: `Updated customer ${row.displayName ?? ''} (${changed.join(', ')})`.trim(),
          before: Object.fromEntries(changed.map((k) => [k, before[k]])),
          after: Object.fromEntries(changed.map((k) => [k, after[k]])),
          module: 'jobs',
        },
        tx,
      );
    }
    return row;
  }

  /** Creates a customer for a draft job (C03 "new customer"). */
  async create(tx: Tx, actor: Actor, input: CustomerFieldsInput, fieldPrefix = ''): Promise<CustomerRow> {
    if (CustomersService.contactAccess(actor) === 'none') {
      const touched = (['email', 'phone', 'mobile', 'missingChannelReasons'] as const).filter((k) => input[k] !== undefined && input[k] !== null);
      if (touched.length) throw new ValidationFailedError(Object.fromEntries(touched.map((k) => [`${fieldPrefix}${k}`, ['You don’t have permission to enter contact details.']])));
    }
    const { values, fieldErrors } = normaliseCustomer(input, null, fieldPrefix);
    if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors);
    if (!hasIdentifyingValue(values)) throw ValidationFailedError.field(`${fieldPrefix}${values.type === 'organisation' ? 'organisationName' : 'firstName'}`, 'Enter a name or at least one contact detail.');
    const [row] = await tx
      .insert(customers)
      .values({ ...values, companyId: actor.companyId!, createdBy: actor.userId, updatedBy: actor.userId })
      .returning();
    await this.audit.record(
      { action: 'customer.created', entityType: 'customer', entityId: row!.id, summary: `Added customer ${row!.displayName ?? ''}`.trim(), after: CustomersService.auditShape(row!), module: 'jobs' },
      tx,
    );
    return row!;
  }

  async update(actor: Actor, customerId: string, dto: UpdateCustomerDto): Promise<CustomerView> {
    return this.db.tx(async (tx) => {
      const existing = await this.load(tx, actor, customerId);
      const { rowVersion, ...input } = dto;
      const row = await this.applyUpdate(tx, actor, existing, input, rowVersion);
      return this.view(tx, actor, row);
    });
  }

  /** Audit shape: contact values are masked so the activity log never shows them in full. */
  static auditShape(row: CustomerRow): Record<string, unknown> {
    return {
      type: row.type,
      firstName: row.firstName,
      lastName: row.lastName,
      organisationName: row.organisationName,
      abn: row.abn,
      contactName: row.contactName,
      email: maskEmail(row.email),
      phone: row.phone ? `•••${row.phone.slice(-3)}` : null,
      mobile: maskMobile(row.mobile),
      missingChannelReasons: Object.fromEntries(Object.entries(row.missingChannelReasons ?? {}).map(([k, v]) => [k, v?.code ?? null])),
      preferredChannel: row.preferredChannel,
      notes: row.notes ? '(changed)' : null,
    };
  }

  // ------------------------------------------------------------------ C03 existing-customer match
  async match(actor: Actor, dto: MatchCustomerDto): Promise<CustomerMatchList> {
    const mobile = dto.mobile ? normaliseAuMobile(dto.mobile) : null;
    const email = dto.email?.trim().toLowerCase() || null;
    if (!mobile && !email) return { matches: [] };
    return this.db.tx(async (tx) => {
      const conds: SQL[] = [];
      if (mobile) conds.push(sql`c.mobile = ${mobile}`);
      if (email) conds.push(sql`c.email = ${email}`);
      const rows = rowsOf<{ id: string; display_name: string | null; mobile: string | null; email: string | null; job_count: number }>(
        await tx.execute(sql`
          select c.id, c.display_name, c.mobile, c.email, (select count(*)::int from jobs j where j.customer_id = c.id and j.status <> 'cancelled') as job_count
          from customers c
          where c.company_id = ${actor.companyId!} and c.archived_at is null and (${sql.join(conds, sql` or `)})
            ${dto.excludeCustomerId ? sql`and c.id <> ${dto.excludeCustomerId}` : sql``}
          order by c.created_at desc limit 5`),
      );
      return {
        matches: rows.map((r) => ({
          id: r.id,
          displayName: r.display_name,
          mobileMasked: maskMobile(r.mobile),
          emailMasked: maskEmail(r.email),
          matchedOn: [...(mobile && r.mobile === mobile ? (['mobile'] as const) : []), ...(email && r.email === email ? (['email'] as const) : [])],
          jobCount: r.job_count,
        })),
      };
    });
  }

  /** C32 archive: contract only until the privacyRecords slice of Phase 5 builds it. */
  archive(_actor: Actor, _customerId: string, _dto: ArchiveCustomerDto): Promise<CustomerView> {
    return pendingSlice('privacyRecords');
  }

  /** C32 restore: contract only until the privacyRecords slice of Phase 5 builds it. */
  restore(_actor: Actor, _customerId: string, _dto: ArchiveCustomerDto): Promise<CustomerView> {
    return pendingSlice('privacyRecords');
  }
}
