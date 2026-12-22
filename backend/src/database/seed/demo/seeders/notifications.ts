/**
 * Inbox samples (super-admin-2 "Inbox"; company-admin C29; field M23). Each has a dedupe key, so a re-run
 * never adds a second copy (notifications_dedupe_uq).
 */
import { and, eq } from 'drizzle-orm';
import { creditAdjustments } from '../../../schema/commercial';
import { credentials } from '../../../schema/identity';
import { notifications } from '../../../schema/platform';
import type { DemoSeedContext } from '../context';

type NotificationInsert = typeof notifications.$inferInsert;

export async function seedNotifications(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const rows: NotificationInsert[] = [];
  const platformUsers = ['ava@example.test', 'rory@example.test', 'morgan@example.test'];

  const [adjustment] = await tx.select({ id: creditAdjustments.id }).from(creditAdjustments).where(eq(creditAdjustments.reference, 'CS-1834')).limit(1);
  if (adjustment) {
    rows.push({
      userId: await ctx.userId('rory@example.test'),
      type: 'ledger.adjustment_review_requested',
      category: 'approvals',
      title: 'Credit adjustment awaiting your review',
      body: 'CS-1834 • Bayline Solar • +20 units. Reason: Duplicate reservation released after reconciliation.',
      severity: 'warning',
      icon: 'scale',
      reference: 'CS-1834',
      link: `/ledger/adjustments/${adjustment.id}`,
      entityType: 'credit_adjustment',
      entityId: adjustment.id,
      requiresAction: 'approval',
      actionState: 'pending',
      audiencePermission: 'platform.ledger.approve',
      dedupeKey: 'demo:adjustment-review:CS-1834',
      createdAt: new Date('2026-12-17T13:21:00+11:00'),
    });
  }

  const coastalId = await ctx.companyId('AU-040');
  for (const email of platformUsers) {
    rows.push({
      userId: await ctx.userId(email),
      type: 'companies.subscription_expiring',
      category: 'companies',
      title: 'Subscription expiring',
      body: 'Coastal Grid • Starter plan ends on 21 Dec 2026.',
      severity: 'warning',
      icon: 'calendar-clock',
      reference: 'AU-040',
      link: `/companies/${coastalId}`,
      entityType: 'company',
      entityId: coastalId,
      actionState: 'expiring',
      dedupeKey: 'demo:subscription-expiring:AU-040',
      createdAt: new Date('2026-12-17T08:00:00+11:00'),
    });
  }

  const baylineId = await ctx.companyId('AU-042');
  const jackMembership = await ctx.membershipId('AU-042', 'jack@example.test');
  const [jackCredential] = await tx
    .select({ id: credentials.id })
    .from(credentials)
    .where(and(eq(credentials.membershipId, jackMembership), eq(credentials.type, 'electrical_licence')))
    .limit(1);
  rows.push({
    companyId: baylineId,
    userId: await ctx.userId('nina@example.test'),
    type: 'team.credential_expiring',
    category: 'team',
    title: 'Credential expiring',
    body: 'Jack Smith’s electrical licence expires on 05 Jan 2027.',
    severity: 'warning',
    icon: 'id-card',
    link: `/team/${await ctx.userId('jack@example.test')}`,
    entityType: 'credential',
    entityId: jackCredential?.id ?? null,
    actionState: 'expiring',
    dedupeKey: 'demo:credential-expiring:jack',
    createdAt: new Date('2026-12-06T09:00:00+11:00'),
  });
  const leoMembership = await ctx.membershipId('AU-042', 'leo@example.test');
  const [leoCredential] = await tx
    .select({ id: credentials.id })
    .from(credentials)
    .where(and(eq(credentials.membershipId, leoMembership), eq(credentials.type, 'cec_installer')))
    .limit(1);
  rows.push({
    companyId: baylineId,
    userId: await ctx.userId('leo@example.test'),
    type: 'team.credential_verified',
    category: 'team',
    title: 'Accreditation verified',
    body: 'Nina Patel verified your installer accreditation DEMO-0192.',
    severity: 'success',
    icon: 'badge-check',
    entityType: 'credential',
    entityId: leoCredential?.id ?? null,
    dedupeKey: 'demo:credential-verified:leo',
    readAt: new Date('2026-12-15T10:30:00+11:00'),
    createdAt: new Date('2026-12-15T10:05:00+11:00'),
  });

  await tx.insert(notifications).values(rows).onConflictDoNothing();
  ctx.log(`  notifications: ${rows.length}`);
}
