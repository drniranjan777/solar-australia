/**
 * Team fixtures for e2e suites: invitation bodies (C25), credential document files (valid PDF, EICAR,
 * mismatched type), the upload flow through /files/uploads, open assignments on a job and row lookups.
 */
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { credentials, jobs, jobTeam, memberships } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { API, type TestApp } from './test-app';

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(++seq).toString(36)}`;

/** A random AU mobile in E.164 under 0491 5xx xxx (ACMA's drama range block). */
export function testMobile(): string {
  return `+614915${String(Math.floor(Math.random() * 90000) + 10000)}`;
}

export function inviteBody(roleIds: string[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = unique();
  return {
    firstName: 'Test',
    lastName: `Invitee${id.replace(/[0-9]/g, '')}`,
    email: `invitee.${id}@example.test`,
    roleIds,
    loginAccess: 'web',
    jobTitle: 'Coordinator',
    ...overrides,
  };
}

export function inFuture(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A small valid PDF (no active content). */
export function pdfFile(): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF ${unique()}\n`,
    'latin1',
  );
}

/** The EICAR anti-virus test string inside a PDF wrapper (must be rejected). */
export function eicarPdf(): Buffer {
  return Buffer.from(`%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF\n`, 'latin1');
}

export function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

/** Runs the full upload flow and returns the final state body (status 'verified' when clean). */
export async function uploadDocument(
  t: TestApp,
  session: SignedIn,
  file: Buffer = pdfFile(),
  options: { contentType?: string; fileName?: string } = {},
): Promise<{ fileId: string; status: string; scanStatus: string; failureReason: string | null }> {
  const contentType = options.contentType ?? 'application/pdf';
  const created = await t.http
    .post(`${API}/files/uploads`)
    .set(authHeader(session))
    .send({ purpose: 'credential_document', fileName: options.fileName ?? 'licence.pdf', contentType, sizeBytes: file.length, sha256: sha256(file) })
    .expect(201);
  await t.http
    .put(`${API}${created.body.uploadPath}`)
    .set(authHeader(session))
    .attach('file', file, { filename: options.fileName ?? 'licence.pdf', contentType })
    .expect(200);
  const done = await t.http.post(`${API}/files/uploads/${created.body.fileId}/complete`).set(authHeader(session)).expect(200);
  return { fileId: created.body.fileId, ...done.body };
}

/** A job of the company with the member on its crew (an open assignment). */
export async function assignToOpenJob(t: TestApp, companyId: string, member: { membershipId?: string; userId: string }): Promise<{ jobId: string; jobNumber: string }> {
  const jobId = randomUUID();
  const n = 7000 + ++seq;
  const jobNumber = `SL-${n}`;
  await t.db.systemTx(async (tx) => {
    await tx.insert(jobs).values({ id: jobId, companyId, jobNumber, jobSequenceNo: n, jobType: 'PVB' });
    await tx.insert(jobTeam).values({ companyId, jobId, membershipId: member.membershipId!, userId: member.userId, jobRole: 'installer', status: 'planned' });
  });
  return { jobId, jobNumber };
}

export async function closeAssignments(t: TestApp, membershipId: string): Promise<void> {
  await t.db.systemTx((tx) => tx.update(jobTeam).set({ status: 'removed', removedAt: new Date(), removalReason: 'test' }).where(eq(jobTeam.membershipId, membershipId)));
}

export async function membershipRow(t: TestApp, membershipId: string) {
  const [row] = await t.db.systemTx((tx) => tx.select().from(memberships).where(eq(memberships.id, membershipId)).limit(1));
  return row;
}

export async function credentialRows(t: TestApp, membershipId: string) {
  return t.db.systemTx((tx) => tx.select().from(credentials).where(eq(credentials.membershipId, membershipId)));
}
