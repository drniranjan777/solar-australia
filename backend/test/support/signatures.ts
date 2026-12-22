/*
 * Fixtures for the signatures suites: an assigned job with a customer, a site and an active crew
 * (installer lead, designer, electrician) whose credentials are verified for the job, a small valid
 * signature (strokes + PNG), and helpers that read the signing link and one-time code from the outbox.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { deflateSync } from 'node:zlib';
import { customers, jobs, jobTeam, signingTokens, sites, type JobRole } from '../../src/database/schema';
import { addCredential } from './assignments';
import { queuedMessages, type TestUser } from './auth';
import { forceStatus } from './jobs';
import type { TestApp } from './test-app';

let seq = 0;

export interface CrewMember {
  user: TestUser;
  jobRole: JobRole;
  isPrimary?: boolean;
  /** Credential state for the job (default verified with a valid credential). */
  credential?: 'verified' | 'expired' | 'pending';
}

export interface SigningJob {
  jobId: string;
  jobNumber: string;
  customerId: string;
  siteId: string;
  customerEmail: string;
}

/** Inserts a customer, site and job, puts the crew on it (active, notified, credential-checked) and assigns it. */
export async function insertSigningJob(
  t: TestApp,
  companyId: string,
  crew: CrewMember[],
  options: { adminUserId: string; customer?: Partial<typeof customers.$inferInsert>; installationDate?: string; status?: 'draft' | 'assigned' } ,
): Promise<SigningJob> {
  const n = 8100 + ++seq;
  const jobId = randomUUID();
  const customerId = randomUUID();
  const siteId = randomUUID();
  const customerEmail = `amelia.${n}@example.test`;
  const installationDate = options.installationDate ?? '2026-12-17';
  const credentialIds = new Map<string, string>();
  for (const m of crew) {
    if (m.credential === 'pending') continue;
    const id = await addCredential(t, m.user, {
      type: m.jobRole === 'electrician' ? 'electrical_licence' : m.jobRole === 'designer' ? 'cec_designer' : 'cec_installer',
      status: 'verified',
      expiresOn: m.credential === 'expired' ? '2026-01-01' : '2030-12-31',
      verifiedBy: options.adminUserId,
    });
    credentialIds.set(`${m.user.userId}:${m.jobRole}`, id);
  }
  await t.db.systemTx(async (tx) => {
    await tx.insert(customers).values({
      id: customerId,
      companyId,
      type: 'individual',
      firstName: 'Amelia',
      lastName: 'Park',
      email: customerEmail,
      mobile: '+61491570006',
      ...options.customer,
    });
    await tx.insert(sites).values({
      id: siteId,
      companyId,
      customerId,
      streetNumber: '18',
      streetName: 'Linden',
      streetType: 'Road',
      suburb: 'Brighton',
      state: 'VIC',
      postcode: '3186',
      formattedAddress: '18 Linden Road, Brighton VIC 3186',
      timezone: 'Australia/Melbourne',
      addressLatitude: -37.9091,
      addressLongitude: 144.9924,
      geocodeStatus: 'matched',
      geocodedAt: new Date(),
    });
    await tx.insert(jobs).values({
      id: jobId,
      companyId,
      jobNumber: `SL-${n}`,
      jobSequenceNo: n,
      jobType: 'PVB',
      name: 'Linden Road solar',
      customerId,
      siteId,
      installationDate,
      dcKw: '11.000',
      batteryUsableKwh: '30.000',
      clientType: 'individual',
      gridConnection: 'grid_with_storage',
      nmi: '6305000001',
    });
    const now = new Date();
    for (const m of crew) {
      const credentialId = credentialIds.get(`${m.user.userId}:${m.jobRole}`) ?? null;
      const status = m.credential === 'pending' ? 'pending' : 'verified';
      await tx.insert(jobTeam).values({
        companyId,
        jobId,
        membershipId: m.user.membershipId!,
        userId: m.user.userId,
        jobRole: m.jobRole,
        isPrimary: m.isPrimary ?? false,
        status: 'active',
        notifiedAt: now,
        credentialStatus: status,
        credentialId,
        credentialCheck: { status, credentialId: credentialId ?? undefined, evaluatedFor: { installationDate, jobType: 'PVB', siteState: 'VIC' }, issues: [] },
      });
    }
  });
  if ((options.status ?? 'assigned') === 'assigned') await forceStatus(t, jobId, ['assigned'], options.adminUserId);
  return { jobId, jobNumber: `SL-${n}`, customerId, siteId, customerEmail };
}

/** Simulates a material change (the jobs module bumps materialVersion and records the change). */
export async function bumpMaterialVersion(t: TestApp, jobId: string, changedBy: string): Promise<void> {
  await t.db.systemTx(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    await tx.execute(sql`
      insert into job_material_changes (company_id, job_id, from_version, to_version, fields, summary, reason, changed_by)
      values (${job!.companyId}, ${jobId}, ${job!.materialVersion}, ${job!.materialVersion + 1}, array['dcKw'], 'PV size changed', 'Design revised', ${changedBy})`);
    await tx
      .update(jobs)
      .set({ materialVersion: job!.materialVersion + 1, dcKw: '10.000' })
      .where(eq(jobs.id, jobId));
  });
}

/** A small valid PNG and two strokes that pass the default minimum-ink rule. */
export function signatureBody(): { strokes: Array<Array<{ x: number; y: number; t: number }>>; imagePng: string } {
  const imagePng = tinyPng().toString('base64');
  return {
    strokes: [
      [
        { x: 10, y: 10, t: 0 },
        { x: 120, y: 15, t: 40 },
      ],
      [
        { x: 20, y: 10, t: 60 },
        { x: 30, y: 60, t: 90 },
      ],
    ],
    imagePng,
  };
}

/** The raw token of the newest signing link sent to an address (read from the sealed outbox payload). */
export async function latestSigningToken(t: TestApp, email: string): Promise<string> {
  const [msg] = await queuedMessages(t, { templateKey: 'signature_request', email });
  const link = String(msg?.variables['signing.link'] ?? '');
  const token = link.split('/').pop() ?? '';
  if (!token) throw new Error(`No signing link queued for ${email}`);
  return token;
}

/** The newest one-time code sent to the signer's email. */
export async function latestSigningCode(t: TestApp, email: string): Promise<string> {
  const [msg] = await queuedMessages(t, { templateKey: 'signing.verification_code', email });
  const code = String(msg?.variables.code ?? '');
  if (!/^\d{6}$/.test(code)) throw new Error(`No signing code queued for ${email}`);
  return code;
}

export async function tokenRows(t: TestApp, signatureRequestId: string) {
  return t.db.systemTx((tx) => tx.select().from(signingTokens).where(eq(signingTokens.signatureRequestId, signatureRequestId)));
}

/** Cookie header value of the restricted signing session from a Set-Cookie response. */
export function signingCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const c = list.find((x) => x.startsWith('solara_signing=') && !x.startsWith('solara_signing=;'));
  if (!c) throw new Error('No signing session cookie');
  return c.split(';')[0]!;
}

/** A 4 × 4 transparent PNG built by hand (signature chunk, IHDR, IDAT, IEND with CRC-32). */
export function tinyPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(4 * (1 + 4 * 4));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
