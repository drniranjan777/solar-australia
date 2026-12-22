import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { NotFoundError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import {
  companies,
  companyStatusHistory,
  companySubscriptions,
  membershipRoles,
  memberships,
  plans,
  planVersions,
  roles,
  users,
  authTokens,
} from '../../database/schema';
import { InvitationsService } from '../auth/invitations.service';
import {
  companySettings,
  daysBetween,
  displayStatusOf,
  platformToday,
  SUSPENSION_REASON_LABELS,
  type CompanyDisplayStatus,
  type CompanySettings,
} from './company-status';
import type { ListCompaniesQueryDto } from './dto/companies.dto';
import type {
  CompanyAdminList,
  CompanyDetail,
  CompanyListItem,
  CompanyPage,
  CompanyUsage,
  PlanOption,
  PlanOptionList,
  StatusHistoryList,
  SuspensionImpact,
} from './dto/companies.response';
import { BILLING_EVENT_LABELS } from '../plans/plans.service';

/** Job statuses that still count as open work (archive is blocked while any remain). */
export const CLOSED_JOB_STATUSES = ['exported', 'cancelled'] as const;

interface CompanyRow {
  id: string;
  code: string;
  legal_name: string;
  trading_name: string;
  abn: string | null;
  state: string | null;
  status: string;
  display_status: CompanyDisplayStatus;
  status_changed_at: Date | string;
  plan_id: string | null;
  plan_name: string | null;
  starts_on: string | null;
  ends_on: string | null;
  paid_units: number | string;
  fee_cents: number | string;
  admin_name: string | null;
  admin_email: string | null;
  total?: number | string;
}

const iso = (v: Date | string | null): string | null => (v === null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const dateOnly = (v: Date | string | null): string | null => (v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/**
 * Read side of the platform company register (S03 list and export, S04 detail, usage and history,
 * S23 impact preview, plan options for S04/S22). Platform scope: every query runs in a platform
 * transaction and never touches tenant-private customer or evidence tables.
 */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: DbService,
    private readonly invitations: InvitationsService,
  ) {}

  settings(tx: Tx): Promise<CompanySettings> {
    return companySettings(tx);
  }

  /** Display status expression over alias c (see displayStatusOf). */
  private displayStatusSql(today: string, expiringDays: number): SQL {
    return sql`case
      when c.status = 'archived' then 'archived'
      when c.status = 'suspended' then 'suspended'
      when c.status = 'expired' or (c.ends_on is not null and c.ends_on < ${today}::date) then 'expired'
      when c.status = 'invited' then 'invited'
      when c.ends_on is not null and c.ends_on - ${today}::date <= ${expiringDays}::int then 'expiring'
      else 'active' end`;
  }

  /** One row per company with plan, month-to-date usage and primary administrator. */
  private baseSql(settings: CompanySettings, today: string): SQL {
    const tz = settings.timezone;
    return sql`select c.id, c.code, c.legal_name, c.trading_name, c.abn, c.state, c.status, c.status_changed_at, c.starts_on, c.ends_on, c.created_at,
        ${this.displayStatusSql(today, settings.expiringStatusDays)} as display_status,
        s.plan_id, p.name as plan_name,
        coalesce(u.paid_units, 0) as paid_units, coalesce(u.fee_cents, 0) as fee_cents,
        adm.name as admin_name, adm.email as admin_email
      from companies c
      left join lateral (
        select cs.plan_id from company_subscriptions cs
        where cs.company_id = c.id and cs.status in ('active', 'scheduled', 'expired')
        order by (cs.status = 'active') desc, cs.ends_on desc limit 1
      ) s on true
      left join plans p on p.id = s.plan_id
      left join lateral (
        select sum(be.paid_units - be.reversed_units)::int as paid_units, sum(be.fee_cents - be.refunded_cents)::int as fee_cents
        from billing_events be
        where be.company_id = c.id and be.paid_at is not null
          and be.paid_at >= (date_trunc('month', now() at time zone ${tz}) at time zone ${tz})
      ) u on true
      left join lateral (
        select trim(us.first_name || ' ' || us.last_name) as name, us.email from users us
        where us.id = coalesce(c.primary_admin_user_id, (
          select t.user_id from auth_tokens t
          where t.company_id = c.id and t.purpose = 'invitation' and t.primary_admin
          order by t.created_at desc limit 1))
      ) adm on true`;
  }

  private filters(query: Pick<ListCompaniesQueryDto, 'q' | 'plan' | 'state' | 'status'>): SQL {
    const parts: SQL[] = [];
    const statuses = query.status?.length ? query.status : null;
    if (statuses) parts.push(sql`x.display_status in (${sql.join(statuses.map((s) => sql`${s}`), sql`, `)})`);
    else parts.push(sql`x.display_status <> 'archived'`);
    if (query.plan?.length) parts.push(sql`x.plan_id in (${sql.join(query.plan.map((p) => sql`${p}::uuid`), sql`, `)})`);
    if (query.state?.length) parts.push(sql`x.state in (${sql.join(query.state.map((s) => sql`${s}`), sql`, `)})`);
    const q = query.q?.trim();
    if (q && q.length >= 2) {
      const pattern = likePattern(q);
      const digits = q.replace(/\D/g, '');
      const ors: SQL[] = [sql`x.legal_name ilike ${pattern}`, sql`x.trading_name ilike ${pattern}`, sql`x.code ilike ${pattern}`];
      if (digits.length >= 2 && digits.length === q.replace(/[\s-]/g, '').length) {
        ors.push(sql`x.abn like ${`%${digits}%`}`);
        ors.push(sql`x.code like ${`%-${digits}`}`);
      }
      parts.push(sql`(${sql.join(ors, sql` or `)})`);
    }
    return sql.join(parts, sql` and `);
  }

  private toItem(r: CompanyRow, today: string): CompanyListItem {
    const endsOn = dateOnly(r.ends_on);
    return {
      id: r.id,
      companyId: r.id,
      code: r.code,
      legalName: r.legal_name,
      tradingName: r.trading_name,
      abnLast3: r.abn ? r.abn.slice(-3) : null,
      state: r.state,
      status: r.display_status,
      displayStatus: r.display_status,
      lifecycleStatus: r.status,
      statusChangedAt: iso(r.status_changed_at)!,
      plan: r.plan_id ? { id: r.plan_id, name: r.plan_name ?? '' } : null,
      validFrom: dateOnly(r.starts_on),
      validUntil: endsOn,
      daysToExpiry: endsOn ? daysBetween(today, endsOn) : null,
      paidStcsMtd: Number(r.paid_units ?? 0),
      serviceFeesMtdCents: Number(r.fee_cents ?? 0),
      primaryAdmin: r.admin_name || r.admin_email ? { name: r.admin_name ?? '', email: r.admin_email } : null,
    };
  }

  async list(query: ListCompaniesQueryDto): Promise<CompanyPage> {
    return this.db.tx(async (tx) => {
      const settings = await this.settings(tx);
      const today = platformToday(settings);
      const base = this.baseSql(settings, today);
      const order = orderByFrom(
        query.sort,
        {
          code: sql`x.code`,
          tradingName: sql`lower(x.trading_name)`,
          legalName: sql`lower(x.legal_name)`,
          validUntil: sql`x.ends_on`,
          paidStcs: sql`x.paid_units`,
          serviceFees: sql`x.fee_cents`,
          status: sql`x.display_status`,
          createdAt: sql`x.created_at`,
        },
        sql`x.code desc`,
      );
      const { limit, offset } = offsetOf(query);
      const rows = rowsOf<CompanyRow>(
        await tx.execute(
          sql`select x.*, count(*) over () as total from (${base}) x where ${this.filters(query)} order by ${order}, x.id limit ${limit} offset ${offset}`,
        ),
      );
      const [counts] = rowsOf<{ active: number | string; companies: number | string }>(
        await tx.execute(
          sql`select count(*) filter (where x.display_status in ('active', 'expiring')) as active, count(*) filter (where x.display_status <> 'archived') as companies from (${base}) x`,
        ),
      );
      let total = rows.length ? Number(rows[0].total) : 0;
      if (!rows.length && offset > 0) {
        const [c] = rowsOf<{ n: number | string }>(await tx.execute(sql`select count(*) as n from (${base}) x where ${this.filters(query)}`));
        total = Number(c?.n ?? 0);
      }
      return {
        ...paged(
          rows.map((r) => this.toItem(r, today)),
          total,
          query,
        ),
        activeCount: Number(counts?.active ?? 0),
        companyCount: Number(counts?.companies ?? 0),
        renewalWarningDays: settings.renewalWarningDays,
      };
    });
  }

  /** Rows for the S03 CSV export (same filters as the list, no paging). */
  async exportRows(query: ListCompaniesQueryDto, limit: number): Promise<{ rows: CompanyListItem[]; timezone: string }> {
    return this.db.tx(async (tx) => {
      const settings = await this.settings(tx);
      const today = platformToday(settings);
      const rows = rowsOf<CompanyRow>(
        await tx.execute(sql`select x.* from (${this.baseSql(settings, today)}) x where ${this.filters(query)} order by x.code desc limit ${limit}`),
      );
      return { rows: rows.map((r) => this.toItem(r, today)), timezone: settings.timezone };
    });
  }

  /** Loads a company or 404. */
  async load(tx: Tx, id: string): Promise<typeof companies.$inferSelect> {
    const [row] = await tx.select().from(companies).where(eq(companies.id, id)).limit(1);
    if (!row) throw new NotFoundError('Company');
    return row;
  }

  /** The subscription shown on S04: the active one, else the latest scheduled or expired. */
  async currentSubscription(tx: Tx, companyId: string) {
    const [row] = await tx
      .select({
        id: companySubscriptions.id,
        planId: companySubscriptions.planId,
        planName: plans.name,
        planVersionId: companySubscriptions.planVersionId,
        status: companySubscriptions.status,
        startsOn: companySubscriptions.startsOn,
        endsOn: companySubscriptions.endsOn,
        seatLimit: companySubscriptions.seatLimit,
        rowVersion: companySubscriptions.rowVersion,
      })
      .from(companySubscriptions)
      .innerJoin(plans, eq(plans.id, companySubscriptions.planId))
      .where(and(eq(companySubscriptions.companyId, companyId), sql`${companySubscriptions.status} in ('active', 'scheduled', 'expired')`))
      .orderBy(sql`(${companySubscriptions.status} = 'active') desc`, desc(companySubscriptions.endsOn))
      .limit(1);
    return row ?? null;
  }

  /** The primary administrator: the activated one, else the invitee of the latest primary-admin invitation. */
  async primaryAdmin(tx: Tx, company: typeof companies.$inferSelect) {
    let userId = company.primaryAdminUserId;
    let membershipId: string | null = null;
    if (!userId) {
      const [token] = await tx
        .select({ userId: authTokens.userId, membershipId: authTokens.membershipId })
        .from(authTokens)
        .where(and(eq(authTokens.companyId, company.id), eq(authTokens.purpose, 'invitation'), eq(authTokens.primaryAdmin, true)))
        .orderBy(desc(authTokens.createdAt))
        .limit(1);
      if (!token) return null;
      userId = token.userId;
      membershipId = token.membershipId;
    }
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return null;
    if (!membershipId) {
      const [m] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.companyId, company.id), eq(memberships.userId, userId)))
        .limit(1);
      membershipId = m?.id ?? null;
    }
    const [membership] = membershipId ? await tx.select().from(memberships).where(eq(memberships.id, membershipId)).limit(1) : [];
    return { user, membership: membership ?? null };
  }

  async openWork(tx: Tx, companyId: string): Promise<{ openJobs: number; pendingPayments: number }> {
    const [row] = rowsOf<{ open_jobs: number | string; pending_payments: number | string }>(
      await tx.execute(sql`select
        (select count(*) from jobs j where j.company_id = ${companyId} and j.status not in ('exported', 'cancelled')) as open_jobs,
        (select count(*) from payments p where p.company_id = ${companyId} and p.status in ('created', 'pending'))
          + (select count(*) from billing_events b where b.company_id = ${companyId} and b.status = 'pending_payment') as pending_payments`),
    );
    return { openJobs: Number(row?.open_jobs ?? 0), pendingPayments: Number(row?.pending_payments ?? 0) };
  }

  async detail(id: string): Promise<CompanyDetail> {
    return this.db.tx(async (tx) => {
      const settings = await this.settings(tx);
      const today = platformToday(settings);
      const company = await this.load(tx, id);
      const status = displayStatusOf(company, today, settings.expiringStatusDays);
      const subscription = await this.currentSubscription(tx, id);
      const admin = await this.primaryAdmin(tx, company);
      const activated = !!admin && admin.membership?.status === 'active' && company.primaryAdminUserId === admin.user.id;
      const invitation = admin?.membership && !activated ? await this.invitations.state({ kind: 'company', membershipId: admin.membership.id }, tx) : null;
      const work = await this.openWork(tx, id);
      const archivable = status === 'suspended' || status === 'expired';
      const blocked = work.openJobs > 0 || work.pendingPayments > 0;
      return {
        id: company.id,
        code: company.code,
        legalName: company.legalName,
        tradingName: company.tradingName,
        abn: company.abn,
        state: company.state ?? null,
        timezone: company.timezone,
        status,
        lifecycleStatus: company.status,
        statusChangedAt: company.statusChangedAt.toISOString(),
        validFrom: company.startsOn,
        validUntil: company.endsOn,
        daysToExpiry: company.endsOn ? daysBetween(today, company.endsOn) : null,
        renewalWarningDays: settings.renewalWarningDays,
        primaryAdmin: admin
          ? {
              userId: admin.user.id,
              membershipId: admin.membership?.id ?? null,
              fullName: `${admin.user.firstName} ${admin.user.lastName}`.trim(),
              email: admin.user.email,
              activated,
              invitation: invitation
                ? {
                    status: invitation.status,
                    sentAt: invitation.sentAt.toISOString(),
                    expiresAt: invitation.expiresAt.toISOString(),
                    resendsLeftToday: invitation.resendsLeftToday,
                  }
                : null,
            }
          : null,
        subscription: subscription
          ? {
              id: subscription.id,
              planId: subscription.planId,
              planName: subscription.planName,
              planVersionId: subscription.planVersionId,
              status: subscription.status,
              validFrom: subscription.startsOn,
              validUntil: subscription.endsOn,
              seatLimit: subscription.seatLimit,
            }
          : null,
        suspension:
          company.status === 'suspended' && company.suspendedAt && company.suspendedReason
            ? {
                reason: company.suspendedReason,
                reasonLabel: SUSPENSION_REASON_LABELS[company.suspendedReason] ?? company.suspendedReason,
                since: company.suspendedAt.toISOString(),
                reviewOn: company.reviewOn,
              }
            : null,
        archivedAt: company.archivedAt?.toISOString() ?? null,
        activatedAt: company.activatedAt?.toISOString() ?? null,
        createdAt: company.createdAt.toISOString(),
        lifecycle: {
          ...work,
          canArchive: archivable && !blocked,
          archiveBlockedReason: !archivable
            ? 'Only suspended or expired companies can be archived.'
            : blocked
              ? 'Close open jobs and pending payments first.'
              : null,
        },
        rowVersion: company.rowVersion,
      };
    });
  }

  async usage(id: string, month?: string): Promise<CompanyUsage> {
    return this.db.tx(async (tx) => {
      const settings = await this.settings(tx);
      await this.load(tx, id);
      const m = month ?? platformToday(settings).slice(0, 7);
      const first = `${m}-01`;
      const tz = settings.timezone;
      const [billed] = rowsOf<{ paid: number | string; fees: number | string }>(
        await tx.execute(sql`select coalesce(sum(be.paid_units - be.reversed_units), 0) as paid, coalesce(sum(be.fee_cents - be.refunded_cents), 0) as fees
          from billing_events be
          where be.company_id = ${id} and be.paid_at is not null
            and be.paid_at >= (${first}::date::timestamp at time zone ${tz})
            and be.paid_at < ((${first}::date + interval '1 month')::timestamp at time zone ${tz})`),
      );
      const [seats] = rowsOf<{ n: number | string }>(
        await tx.execute(sql`select count(*) as n from memberships m where m.company_id = ${id} and m.status = 'active'`),
      );
      const [estimate] = rowsOf<{ stcs: number | string; jobs: number | string }>(
        await tx.execute(sql`select coalesce(sum(j.estimated_stcs), 0) as stcs, count(*) as jobs from jobs j
          where j.company_id = ${id} and j.estimate_status = 'current' and j.estimated_stcs is not null and j.status not in ('exported', 'cancelled')`),
      );
      const sub = await this.currentSubscription(tx, id);
      const [version] = sub?.planVersionId
        ? await tx
            .select({ pv: planVersions.pvRateCents, battery: planVersions.batteryRateCents, userLimit: planVersions.userLimit })
            .from(planVersions)
            .where(eq(planVersions.id, sub.planVersionId))
            .limit(1)
        : [];
      return {
        month: m,
        paidStcs: Number(billed?.paid ?? 0),
        serviceFeesCents: Number(billed?.fees ?? 0),
        usageRate: version ? { pvCents: version.pv, batteryCents: version.battery } : null,
        activeSeats: Number(seats?.n ?? 0),
        userLimit: sub?.seatLimit ?? version?.userLimit ?? null,
        estimatedUnbilledStcs: Number(estimate?.stcs ?? 0),
        estimatedJobs: Number(estimate?.jobs ?? 0),
      };
    });
  }

  async history(id: string): Promise<StatusHistoryList> {
    return this.db.tx(async (tx) => {
      await this.load(tx, id);
      const rows = await tx
        .select({
          h: companyStatusHistory,
          actorFirst: users.firstName,
          actorLast: users.lastName,
        })
        .from(companyStatusHistory)
        .leftJoin(users, eq(users.id, companyStatusHistory.actorUserId))
        .where(eq(companyStatusHistory.companyId, id))
        .orderBy(desc(companyStatusHistory.effectiveAt), desc(companyStatusHistory.createdAt))
        .limit(200);
      return {
        items: rows.map(({ h, actorFirst, actorLast }) => ({
          id: h.id,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          reasonCode: h.reasonCode,
          reason: h.reason,
          internalNote: h.internalNote,
          reviewOn: h.reviewOn,
          sessionsRevoked: h.sessionsRevoked,
          effectiveAt: h.effectiveAt.toISOString(),
          actorType: h.actorType,
          actorName: h.actorType === 'system' ? 'System' : actorFirst ? `${actorFirst} ${actorLast ?? ''}`.trim() : null,
        })),
      };
    });
  }

  /** Company Admin role holders (company_admin system role), primary first. */
  async adminUserIds(tx: Tx, companyId: string, statuses: Array<'active' | 'invited'> = ['active']): Promise<Array<{ userId: string; membershipId: string; status: string }>> {
    return tx
      .select({ userId: memberships.userId, membershipId: memberships.id, status: memberships.status })
      .from(memberships)
      .innerJoin(membershipRoles, eq(membershipRoles.membershipId, memberships.id))
      .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
      .where(
        and(
          eq(memberships.companyId, companyId),
          sql`${memberships.status} in (${sql.join(statuses.map((s) => sql`${s}`), sql`, `)})`,
          eq(roles.code, 'company_admin'),
          isNull(roles.companyId),
          eq(roles.scope, 'company'),
        ),
      );
  }

  async admins(id: string): Promise<CompanyAdminList> {
    return this.db.tx(async (tx) => {
      const company = await this.load(tx, id);
      const rows = await tx
        .select({ m: memberships, u: users })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .innerJoin(membershipRoles, eq(membershipRoles.membershipId, memberships.id))
        .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
        .where(and(eq(memberships.companyId, id), ne(memberships.status, 'removed'), eq(roles.code, 'company_admin'), isNull(roles.companyId)))
        .orderBy(users.firstName, users.lastName);
      const primary = await this.primaryAdmin(tx, company);
      const items = rows.map(({ m, u }) => ({
        membershipId: m.id,
        userId: u.id,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        email: u.email,
        status: m.status,
        primary: primary?.user.id === u.id,
        recoveryContact: company.recoveryContactUserId === u.id,
      }));
      items.sort((a, b) => Number(b.primary) - Number(a.primary));
      return { items };
    });
  }

  async impact(id: string): Promise<SuspensionImpact> {
    return this.db.tx(async (tx) => {
      const settings = await this.settings(tx);
      const company = await this.load(tx, id);
      const counts = await this.impactCounts(tx, id);
      const contactId = company.recoveryContactUserId ?? company.primaryAdminUserId;
      const [contact] = contactId ? await tx.select().from(users).where(eq(users.id, contactId)).limit(1) : [];
      return {
        ...counts,
        recoveryContact: contact ? { id: contact.id, name: `${contact.firstName} ${contact.lastName}`.trim(), email: contact.email } : null,
        currentStatus: displayStatusOf(company, platformToday(settings), settings.expiringStatusDays),
        suspendedAt: company.suspendedAt?.toISOString() ?? null,
        tradingName: company.tradingName,
        code: company.code,
      };
    });
  }

  async impactCounts(tx: Tx, companyId: string): Promise<{ activeUsers: number; openJobs: number; unsyncedDevices: number }> {
    const [row] = rowsOf<{ users: number | string; jobs: number | string; devices: number | string }>(
      await tx.execute(sql`select
        (select count(*) from memberships m where m.company_id = ${companyId} and m.status = 'active') as users,
        (select count(*) from jobs j where j.company_id = ${companyId} and j.status not in ('exported', 'cancelled')) as jobs,
        (select count(*) from devices d where d.company_id = ${companyId} and d.revoked_at is null and d.pending_upload_count > 0) as devices`),
    );
    return { activeUsers: Number(row?.users ?? 0), openJobs: Number(row?.jobs ?? 0), unsyncedDevices: Number(row?.devices ?? 0) };
  }

  /** Plans with the version effective on a date (S04/S22 plan select and preview). */
  async planOptions(on?: string): Promise<PlanOptionList> {
    return this.db.tx(async (tx) => {
      const date = on ?? platformToday(await this.settings(tx));
      return { on: date, items: await this.planOptionsOn(tx, date) };
    });
  }

  async planOptionsOn(tx: Tx, date: string, planId?: string): Promise<PlanOption[]> {
    const rows = await tx
      .select({ p: plans, v: planVersions })
      .from(plans)
      .innerJoin(planVersions, eq(planVersions.planId, plans.id))
      .where(
        and(
          planId ? eq(plans.id, planId) : eq(plans.status, 'active'),
          sql`${planVersions.status} in ('scheduled', 'active', 'archived')`,
          sql`${planVersions.effectiveFrom} is not null and ${planVersions.effectiveFrom} <= ${date}::date`,
          sql`(${planVersions.effectiveTo} is null or ${planVersions.effectiveTo} >= ${date}::date)`,
        ),
      )
      .orderBy(plans.sortOrder, plans.name, desc(planVersions.versionNo));
    const seen = new Set<string>();
    const out: PlanOption[] = [];
    for (const { p, v } of rows) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({
        planId: p.id,
        planCode: p.code,
        planName: p.name,
        versionId: v.id,
        versionNo: v.versionNo,
        validityMonths: v.validityMonths,
        userLimit: v.userLimit,
        billingCycle: v.billingCycle,
        billingTrigger: v.billingTrigger,
        billingTriggerLabel: BILLING_EVENT_LABELS[v.billingTrigger] ?? v.billingTrigger.replace(/_/g, ' '),
        priceCents: v.priceCents,
        pvRateCents: v.pvRateCents,
        batteryRateCents: v.batteryRateCents,
        eligibleJobTypes: (v.eligibleJobTypes as string[] | null) ?? [],
        includedUnits: v.includedUnits,
      });
    }
    return out;
  }
}
