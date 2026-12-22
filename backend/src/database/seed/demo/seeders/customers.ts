/**
 * Customers and installation sites of Bayline Solar (company-admin-1/2, field-app-1). Amelia Park's site
 * at 18 Linden Road, Brighton has a confirmed pin (version 1) placed so the sample capture distances in
 * the designs reproduce; the other sites are unconfirmed addresses.
 */
import { and, eq, sql } from 'drizzle-orm';
import { customers, sitePinHistory, sites } from '../../../schema/work';
import type { DemoSeedContext } from '../context';
import { DEMO_CUSTOMERS, DEMO_COMPANIES } from '../data';

export async function seedCustomers(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  let created = 0;
  for (const [companyCode, list] of Object.entries(DEMO_CUSTOMERS)) {
    const companyId = await ctx.companyId(companyCode);
    const company = DEMO_COMPANIES.find((c) => c.code === companyCode)!;
    const creatorId = await ctx.userId(company.members[0].email);
    const creatorMembershipId = await ctx.membershipId(companyCode, company.members[0].email);
    for (const c of list) {
      let [customer] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(
          and(
            eq(customers.companyId, companyId),
            sql`lower(${customers.firstName}) = lower(${c.firstName})`,
            sql`lower(${customers.lastName}) = lower(${c.lastName})`,
            c.email ? eq(customers.email, c.email) : sql`${customers.email} is null`,
          ),
        )
        .limit(1);
      if (!customer) {
        [customer] = await tx
          .insert(customers)
          .values({
            companyId,
            type: 'individual',
            firstName: c.firstName,
            lastName: c.lastName,
            email: c.email ?? null,
            mobile: c.mobile ?? null,
            phone: c.phone ?? null,
            preferredChannel: c.preferredChannel ?? (c.email ? 'email' : null),
            missingChannelReasons: {
              ...(c.mobile ? {} : { mobile: { code: 'no_mobile' as const } }),
              ...(c.phone ? {} : { phone: { code: 'no_landline' as const } }),
              ...(c.email ? {} : { email: { code: 'declined' as const } }),
            },
            createdBy: creatorId,
            updatedBy: creatorId,
          })
          .returning({ id: customers.id });
        created++;
      }

      const s = c.site;
      const [site] = await tx
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.customerId, customer.id), eq(sites.streetNumber, s.streetNumber), sql`lower(${sites.streetName}) = lower(${s.streetName})`))
        .limit(1);
      if (site) continue;
      const formattedAddress = `${s.streetNumber} ${s.streetName} ${s.streetType}, ${s.suburb} ${s.state} ${s.postcode}`;
      const [newSite] = await tx
        .insert(sites)
        .values({
          companyId,
          customerId: customer.id,
          streetNumber: s.streetNumber,
          streetName: s.streetName,
          streetType: s.streetType,
          suburb: s.suburb,
          state: s.state,
          postcode: s.postcode,
          formattedAddress,
          timezone: company.timezone,
          accessNotes: s.accessNotes ?? null,
          createdBy: creatorId,
          updatedBy: creatorId,
        })
        .returning({ id: sites.id });
      if (s.pin) {
        const confirmedAt = new Date('2026-12-16T15:00:00+11:00');
        const [pin] = await tx
          .insert(sitePinHistory)
          .values({
            companyId,
            siteId: newSite.id,
            versionNo: 1,
            latitude: s.pin.latitude,
            longitude: s.pin.longitude,
            source: 'manual',
            reason: 'Pin placed on the roof during job set-up.',
            changedBy: creatorId,
            changedByMembershipId: creatorMembershipId,
          })
          .returning({ id: sitePinHistory.id });
        await tx
          .update(sites)
          .set({
            latitude: s.pin.latitude,
            longitude: s.pin.longitude,
            pinVersion: 1,
            currentPinHistoryId: pin.id,
            pinStatus: 'confirmed',
            pinSource: 'manual',
            pinConfirmedBy: creatorId,
            pinConfirmedAt: confirmedAt,
          })
          .where(eq(sites.id, newSite.id));
      }
    }
  }
  ctx.log(`  customers: ${Object.values(DEMO_CUSTOMERS).reduce((n, l) => n + l.length, 0)} (${created} new)`);
}
