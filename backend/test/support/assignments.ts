/*
 * Fixtures for the assignments and schedule suites: credentials inserted directly (verified, expired,
 * pending, scoped), company business hours and member availability, and a complete PV draft built
 * through the jobs API up to the team step.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { companies, credentials, memberships, type CredentialScope, type CredentialStatus, type CredentialType, type MembershipAvailability } from '../../src/database/schema';
import type { AuState } from '../../src/common/validation/au';
import { authHeader, type SignedIn, type TestUser } from './auth';
import { API, type TestApp } from './test-app';

export async function addCredential(
  t: TestApp,
  member: TestUser,
  options: { type?: CredentialType; status?: CredentialStatus; scope?: CredentialScope | null; state?: AuState | null; validFrom?: string | null; expiresOn?: string | null; issuer?: string; number?: string; verifiedBy: string },
): Promise<string> {
  const id = randomUUID();
  const status = options.status ?? 'verified';
  const now = new Date();
  await t.db.systemTx((tx) =>
    tx.insert(credentials).values({
      id,
      companyId: member.companyId!,
      membershipId: member.membershipId!,
      userId: member.userId,
      type: options.type ?? 'cec_installer',
      number: options.number ?? `A${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      issuer: options.issuer ?? 'Demo',
      state: options.state ?? null,
      scope: options.scope === undefined ? 'pv_battery' : options.scope,
      validFrom: options.validFrom ?? null,
      expiresOn: options.expiresOn ?? null,
      status,
      verifiedAt: status === 'verified' || status === 'expired' ? now : null,
      verifiedBy: status === 'verified' || status === 'expired' ? options.verifiedBy : null,
    }),
  );
  return id;
}

export async function setBusinessHours(t: TestApp, companyId: string, start: string | null, end: string | null): Promise<void> {
  await t.db.systemTx((tx) =>
    tx
      .update(companies)
      .set({
        settings: start && end ? sql`coalesce(${companies.settings}, '{}'::jsonb) || ${JSON.stringify({ businessHours: { start, end } })}::jsonb` : sql`coalesce(${companies.settings}, '{}'::jsonb) - 'businessHours'`,
      })
      .where(eq(companies.id, companyId)),
  );
}

export async function setAvailability(t: TestApp, membershipId: string, availability: MembershipAvailability | null): Promise<void> {
  await t.db.systemTx((tx) => tx.update(memberships).set({ availability }).where(eq(memberships.id, membershipId)));
}

export async function setCompanyStatus(t: TestApp, companyId: string, status: 'active' | 'suspended'): Promise<void> {
  await t.db.systemTx((tx) =>
    tx
      .update(companies)
      .set({ status, suspendedAt: status === 'suspended' ? new Date() : null, suspendedReason: status === 'suspended' ? 'payment_overdue' : null })
      .where(eq(companies.id, companyId)),
  );
}

export interface DraftRefs {
  partnerId: string;
  retailerId: string;
  panelId: string;
  inverterId: string;
}

export interface Draft {
  id: string;
  jobNumber: string;
  siteId: string;
  version: number;
}

/** A PV draft complete up to the details step (customer, site with a confirmed pin, panel + inverter). */
export async function completePvDraft(
  t: TestApp,
  s: SignedIn,
  refs: DraftRefs,
  options: { installationDate: string; streetNumber?: string; panels?: number },
): Promise<Draft> {
  const req = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: unknown) => {
    const r = t.http[method](`${API}${path}`).set(authHeader(s));
    return body === undefined ? r : r.send(body as object);
  };
  const created = await req('post', '/jobs', { jobType: 'PV', name: 'Linden Road solar' }).set('Idempotency-Key', randomUUID()).expect(201);
  const id = created.body.job.id as string;
  let version = created.body.job.version as number;
  version = (
    await req('patch', `/jobs/${id}`, {
      expectedVersion: version,
      reference: `BL-${randomUUID().slice(0, 6)}`,
      partnerId: refs.partnerId,
      retailerId: refs.retailerId,
      installationDate: options.installationDate,
      clientType: 'individual',
      gridConnection: 'grid_connected',
      nmi: '6305123456',
    }).expect(200)
  ).body.job.version;
  version = (
    await req('put', `/jobs/${id}/customer`, {
      expectedVersion: version,
      customer: { type: 'individual', firstName: 'Amelia', lastName: 'Park', mobile: '0491 570 006', phone: '03 5550 0110', email: `amelia.${randomUUID().slice(0, 6)}@example.test` },
    }).expect(200)
  ).body.job.version;
  const site = await req('put', `/jobs/${id}/site`, {
    expectedVersion: version,
    streetNumber: options.streetNumber ?? String(10 + Math.floor(Math.random() * 900)),
    streetName: 'Linden',
    streetType: 'Road',
    suburb: 'Brighton',
    state: 'VIC',
    postcode: '3186',
    postalSameAsSite: true,
  }).expect(200);
  const siteId = site.body.site.id as string;
  await req('post', `/sites/${siteId}/pin`, { latitude: -37.9091, longitude: 144.9924, source: 'manual', expectedPinVersion: 0 }).expect(200);
  version = (await req('get', `/jobs/${id}`).expect(200)).body.version;
  version = (await req('post', `/jobs/${id}/equipment`, { productId: refs.panelId, quantity: options.panels ?? 20, expectedVersion: version }).expect(201)).body.version;
  version = (await req('post', `/jobs/${id}/equipment`, { productId: refs.inverterId, quantity: 1, expectedVersion: version }).expect(201)).body.version;
  return { id, jobNumber: created.body.job.jobNumber as string, siteId, version };
}
