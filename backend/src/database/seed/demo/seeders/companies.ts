/**
 * Companies (S03/S04 and company-admin seeds) with status history, subscriptions, partners, members, roles
 * and credentials. Bayline Solar (AU-042) carries the full company-admin and field-app cast (Nina Patel,
 * Leo Chen, Eli Walsh, Zoe Lin, Jack Smith ...); the other companies have one company admin each.
 */
import { and, eq, sql } from 'drizzle-orm';
import { companySubscriptions } from '../../../schema/commercial';
import { companies, companyPartners, companyStatusHistory, credentials, membershipRoles, memberships } from '../../../schema/identity';
import type { DemoSeedContext } from '../context';
import { type DemoCompany, type DemoMember, DEMO_COMPANIES, syntheticAbn } from '../data';
import { planVersionOn } from './plans';
import { ensureDemoUser } from './users';

const ADMIN = 'ava@example.test';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function ensureCompany(ctx: DemoSeedContext, c: DemoCompany): Promise<{ id: string; created: boolean }> {
  const { tx } = ctx;
  const [existing] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.code, c.code)).limit(1);
  if (existing) return { id: existing.id, created: false };
  const avaId = await ctx.userId(ADMIN);
  const activatedAt = c.plan ? new Date(`${c.plan.startsOn}T09:00:00+10:00`) : null;
  const [row] = await tx
    .insert(companies)
    .values({
      code: c.code,
      legalName: c.legalName,
      tradingName: c.tradingName,
      abn: syntheticAbn(c.abnSuffix),
      status: c.status,
      statusChangedAt: c.suspension ? new Date(c.suspension.at) : (activatedAt ?? new Date()),
      timezone: c.timezone,
      state: c.state,
      addressLine: c.addressLine ?? null,
      suburb: c.suburb ?? null,
      postcode: c.postcode ?? null,
      contactName: c.members[0] ? `${c.members[0].firstName} ${c.members[0].lastName}` : null,
      contactEmail: c.contactEmail ?? null,
      contactPhone: c.contactPhone ?? null,
      billingName: c.legalName,
      billingEmail: c.billingEmail ?? null,
      customerUpdateChannels: 'email_sms',
      startsOn: c.plan?.startsOn ?? null,
      endsOn: c.plan?.endsOn ?? null,
      activatedAt: c.status === 'invited' ? null : activatedAt,
      suspendedAt: c.suspension ? new Date(c.suspension.at) : null,
      suspendedBy: c.suspension ? avaId : null,
      suspendedReason: c.suspension?.reason ?? null,
      settings: c.settings,
      createdBy: avaId,
    })
    .returning({ id: companies.id });

  const history: Array<typeof companyStatusHistory.$inferInsert> = [
    { companyId: row.id, fromStatus: null, toStatus: 'invited', reason: 'Company created and primary administrator invited.', actorType: 'user', actorUserId: avaId, effectiveAt: activatedAt ?? new Date() },
  ];
  if (c.status !== 'invited') {
    history.push({ companyId: row.id, fromStatus: 'invited', toStatus: 'active', reasonCode: 'primary_admin_activated', reason: 'Primary administrator activated the account.', actorType: 'system', effectiveAt: activatedAt ?? new Date() });
  }
  if (c.suspension) {
    history.push({
      companyId: row.id,
      fromStatus: 'active',
      toStatus: 'suspended',
      reasonCode: c.suspension.reason,
      reason: 'Payment overdue',
      internalNote: c.suspension.note,
      sessionsRevoked: true,
      actorType: 'user',
      actorUserId: avaId,
      effectiveAt: new Date(c.suspension.at),
    });
  }
  await tx.insert(companyStatusHistory).values(history);
  return { id: row.id, created: true };
}

async function ensureMember(ctx: DemoSeedContext, companyId: string, c: DemoCompany, m: DemoMember, inviterId: string): Promise<void> {
  const { tx } = ctx;
  const userId = await ensureDemoUser(ctx, m);
  let [membership] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.companyId, companyId), eq(memberships.userId, userId)))
    .limit(1);
  if (!membership) {
    const invitedAt = c.plan ? new Date(`${c.plan.startsOn}T09:00:00+10:00`) : new Date();
    [membership] = await tx
      .insert(memberships)
      .values({
        companyId,
        userId,
        status: 'active',
        jobTitle: m.jobTitle,
        webAccess: m.webAccess,
        appAccess: m.appAccess,
        phone: m.mobile ?? null,
        invitedBy: inviterId,
        invitedAt,
        activatedAt: invitedAt,
      })
      .returning({ id: memberships.id });
  }
  const roleId = await ctx.roleId('company', m.roleCode);
  await tx.insert(membershipRoles).values({ companyId, membershipId: membership.id, roleId, assignedBy: inviterId }).onConflictDoNothing();

  for (const cred of m.credentials ?? []) {
    const [existing] = await tx
      .select({ id: credentials.id })
      .from(credentials)
      .where(and(eq(credentials.membershipId, membership.id), eq(credentials.type, cred.type), sql`lower(${credentials.number}) = lower(${cred.number})`))
      .limit(1);
    if (existing) continue;
    const verifierId = cred.verifiedBy ? await ctx.userId(cred.verifiedBy) : null;
    await tx.insert(credentials).values({
      companyId,
      membershipId: membership.id,
      userId,
      type: cred.type,
      number: cred.number,
      issuer: cred.issuer ?? null,
      state: cred.state ?? null,
      scope: cred.scope ?? null,
      expiresOn: cred.expiresOn ?? null,
      status: cred.status,
      verifiedBy: cred.status === 'verified' ? verifierId : null,
      verifiedAt: cred.status === 'verified' && cred.verifiedOn ? new Date(`${cred.verifiedOn}T10:00:00+11:00`) : null,
      createdBy: inviterId,
    });
  }
}

export async function seedCompanies(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const avaId = await ctx.userId(ADMIN);
  let created = 0;
  let members = 0;
  for (const c of DEMO_COMPANIES) {
    const company = await ensureCompany(ctx, c);
    if (company.created) created++;

    // Members: the first member is the primary admin and invites the others.
    let primaryId: string | null = null;
    for (const m of c.members) {
      await ensureMember(ctx, company.id, c, m, primaryId ?? avaId);
      primaryId ??= await ctx.userId(m.email);
      members++;
    }
    if (primaryId) {
      await tx
        .update(companies)
        .set({ primaryAdminUserId: primaryId, recoveryContactUserId: primaryId })
        .where(and(eq(companies.id, company.id), sql`${companies.primaryAdminUserId} is null`));
    }

    for (const p of c.partners ?? []) {
      const [existing] = await tx
        .select({ id: companyPartners.id })
        .from(companyPartners)
        .where(and(eq(companyPartners.companyId, company.id), eq(companyPartners.kind, p.kind), sql`lower(${companyPartners.name}) = lower(${p.name})`))
        .limit(1);
      if (!existing) await tx.insert(companyPartners).values({ companyId: company.id, kind: p.kind, name: p.name, isDefault: p.isDefault, createdBy: primaryId ?? avaId });
    }

    if (c.plan) {
      const [existing] = await tx
        .select({ id: companySubscriptions.id })
        .from(companySubscriptions)
        .where(and(eq(companySubscriptions.companyId, company.id), eq(companySubscriptions.startsOn, c.plan.startsOn)))
        .limit(1);
      if (!existing) {
        const { planId, planVersionId, userLimit } = await planVersionOn(ctx, c.plan.code, c.plan.startsOn);
        const now = today();
        const status = c.plan.endsOn < now ? 'expired' : c.plan.startsOn > now ? 'scheduled' : 'active';
        const startedAt = new Date(`${c.plan.startsOn}T00:00:00+10:00`);
        await tx.insert(companySubscriptions).values({
          companyId: company.id,
          planId,
          planVersionId,
          status,
          startsOn: c.plan.startsOn,
          endsOn: c.plan.endsOn,
          seatLimit: userLimit,
          changeReasonCode: 'new_company',
          activatedAt: status === 'scheduled' ? null : startedAt,
          endedAt: status === 'expired' ? new Date(`${c.plan.endsOn}T23:59:59+10:00`) : null,
          createdBy: avaId,
          updatedBy: avaId,
        });
      }
    }
  }
  ctx.log(`  companies: ${DEMO_COMPANIES.length} (${created} new), members: ${members}`);
}
