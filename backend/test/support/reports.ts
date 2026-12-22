/**
 * Report and export fixtures (wave 3c; C19, C48): settle a job's export with prepaid credits through the
 * real billing endpoints (so the BillingGateService settled hook queues the pack), and read pack rows.
 */
import { and, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { reportExports } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { grantCredits } from './ledger';
import { API, type TestApp } from './test-app';

export type PackRow = typeof reportExports.$inferSelect;

/**
 * C19 "Review payment" → quote → credits checkout. The session must hold billing.checkout and a recent
 * step-up. Grants `units` credits (default 1000) before quoting unless `grant` is false.
 */
export async function payExportWithCredits(t: TestApp, session: SignedIn, companyId: string, jobId: string, options: { grant?: boolean; units?: number } = {}): Promise<{ billingEventId: string; paymentId: string }> {
  const gate = await t.http.post(`${API}/jobs/${jobId}/billing-events`).set(authHeader(session)).set('Idempotency-Key', randomUUID()).send({});
  if (gate.status !== 200) throw new Error(`billing-events failed: ${gate.status} ${JSON.stringify(gate.body)}`);
  const eventId = gate.body.billingEventId as string;
  // Credits are granted before quoting: a balance change after the quote invalidates it (CREDITS_CHANGED).
  if (options.grant !== false) await grantCredits(t, companyId, options.units ?? 1000);
  const quoted = await t.http.post(`${API}/billing/events/${eventId}/quotes`).set(authHeader(session)).set('Idempotency-Key', randomUUID()).send({});
  if (quoted.status !== 201) throw new Error(`quote failed: ${quoted.status} ${JSON.stringify(quoted.body)}`);
  const res = await t.http
    .post(`${API}/billing/events/${eventId}/checkout`)
    .set(authHeader(session))
    .set('Idempotency-Key', randomUUID())
    .send({ quoteId: quoted.body.quote.id, method: 'credits', billingName: 'Report Test Pty Ltd', receiptEmail: 'accounts@example.test' });
  if (res.status !== 201) throw new Error(`checkout failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { billingEventId: eventId, paymentId: res.body.paymentId };
}

/** Evidence packs of a job, newest version first (system scope). */
export async function packRows(t: TestApp, jobId: string, kind: 'evidence_pack' | 'draft_preview' = 'evidence_pack'): Promise<PackRow[]> {
  return t.db.systemTx((tx) =>
    tx
      .select()
      .from(reportExports)
      .where(and(eq(reportExports.jobId, jobId), eq(reportExports.kind, kind)))
      .orderBy(desc(reportExports.versionNo)),
  );
}
