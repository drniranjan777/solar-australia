/**
 * Job document test helpers: jobs inserted directly (draft, optionally dispatched with DOC-01/DOC-02
 * checklist tasks from the seeded reference template), PDF fixtures and the three-step direct upload
 * (open → signed PUT → register) exactly as the web and field clients send it.
 */
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { customers, jobs, jobTasks, jobTeam, sites, taskDefinitions } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { referenceTemplate } from './checklists';
import { API, type TestApp } from './test-app';

let seq = 0;

export const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** A small valid-looking PDF; `marker` makes each file unique (job_documents_file_uq). */
export function pdf(marker: string = randomUUID(), extra = ''): Buffer {
  return Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% ${marker}\n${extra}\ntrailer << /Root 1 0 R >>\n%%EOF\n`, 'latin1');
}

/** The EICAR anti-malware test string inside a PDF wrapper (the file safety check must block it). */
export function eicarPdf(): Buffer {
  return pdf(randomUUID(), 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
}

export interface DocJob {
  jobId: string;
  jobNumber: string;
  tasks: Record<'DOC-01' | 'DOC-02', string | null>;
}

/**
 * A draft job of the company with the given team. With `dispatch` the job is pinned to the seeded PV
 * reference checklist and gets required DOC-01/DOC-02 tasks (a draft keeps the fixture free of the
 * customer/site/schedule columns an assigned job needs; documents behave the same). With `active` the job
 * is assigned and its team active, which the field routes require (planned members of a draft job are 404).
 */
export async function createDocJob(
  t: TestApp,
  companyId: string,
  options: { team?: Array<{ userId: string; membershipId?: string }>; dispatch?: boolean; coesRequired?: boolean; status?: 'cancelled'; active?: boolean } = {},
): Promise<DocJob> {
  const jobId = randomUUID();
  const n = 8100 + ++seq;
  const jobNumber = `SL-${n}`;
  const tasks: DocJob['tasks'] = { 'DOC-01': null, 'DOC-02': null };
  const template = options.dispatch ? await referenceTemplate(t, 'pv-installation') : null;
  await t.db.systemTx(async (tx) => {
    await tx.insert(jobs).values({
      id: jobId,
      companyId,
      jobNumber,
      jobSequenceNo: n,
      jobType: 'PV',
      name: `Document test ${n}`,
      coesRequired: options.coesRequired ?? true,
      templateVersionId: template?.publishedVersionId ?? null,
    });
    for (const member of options.team ?? []) {
      await tx.insert(jobTeam).values({ companyId, jobId, membershipId: member.membershipId!, userId: member.userId, jobRole: 'installer', status: options.active ? 'active' : 'planned',
        ...(options.active ? { notifiedAt: new Date(), credentialStatus: 'not_required' as const, credentialCheck: { status: 'not_required', issues: [] } as never } : {}),
      });
    }
    if (template) {
      for (const code of ['DOC-01', 'DOC-02'] as const) {
        const [def] = await tx
          .select()
          .from(taskDefinitions)
          .where(and(eq(taskDefinitions.templateVersionId, template.publishedVersionId), eq(taskDefinitions.code, code)))
          .limit(1);
        if (!def) continue;
        const id = randomUUID();
        await tx.insert(jobTasks).values({
          id,
          companyId,
          jobId,
          taskDefinitionId: def.id,
          templateVersionId: template.publishedVersionId,
          code,
          label: def.label,
          stage: def.stage,
          displayOrder: def.displayOrder,
          evidenceType: def.evidenceType,
          requiredQuantity: 1,
        });
        tasks[code] = id;
      }
    }
    if (options.active) {
      // An assigned job (customer, site, grid fields, pinned checklist) whose team is active: what the field app reaches.
      const customerId = randomUUID();
      const siteId = randomUUID();
      await tx.insert(customers).values({ id: customerId, companyId, type: 'individual', firstName: 'Doc', lastName: 'Owner', email: `doc.${n}@example.test` });
      await tx.insert(sites).values({ id: siteId, companyId, customerId, streetNumber: '7', streetName: 'Bay', streetType: 'Street', suburb: 'Brighton', state: 'VIC', postcode: '3186', formattedAddress: '7 Bay Street, Brighton VIC 3186', timezone: 'Australia/Melbourne' });
      await tx.execute(sql`update jobs set customer_id = ${customerId}, site_id = ${siteId}, installation_date = '2026-12-17', client_type = 'individual', grid_connection = 'grid_connected', nmi = '6305000001',
        template_version_id = coalesce(template_version_id, (select tv.id from template_versions tv where tv.status = 'published' order by tv.published_at desc limit 1)),
        assigned_at = now(), status = 'assigned' where id = ${jobId}`);
    }
    if (options.status === 'cancelled') await tx.execute(sql`update jobs set status = 'cancelled', cancelled_at = now(), cancel_reason_code = 'duplicate' where id = ${jobId}`);
  });
  return { jobId, jobNumber, tasks };
}

export interface UploadOptions {
  group?: 'coes' | 'stc_form' | 'other';
  certificateReference?: string;
  issueDate?: string;
  fileName?: string;
  mimeType?: string;
  replacesDocumentId?: string;
}

/** Opens a company upload and sends the bytes to the signed URL. Returns the open response. */
export async function openAndPut(t: TestApp, s: SignedIn, jobId: string, body: Buffer, options: UploadOptions = {}) {
  const open = await t.http
    .post(`${API}/jobs/${jobId}/documents/uploads`)
    .set(authHeader(s))
    .set('Idempotency-Key', randomUUID())
    .send({ fileName: options.fileName ?? 'coes.pdf', mimeType: options.mimeType ?? 'application/pdf', sizeBytes: body.length, sha256: sha256(body), group: options.group ?? 'coes' });
  if (open.status !== 201) return { open, put: null };
  const put = await putTo(t, open.body.putUrl, open.body.headers, body);
  return { open, put };
}

export function putTo(t: TestApp, url: string, headers: Record<string, string>, body: Buffer) {
  let r = t.http.put(new URL(url).pathname);
  for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
  if (!headers['Content-Type']) r = r.set('Content-Type', 'application/octet-stream');
  return r.send(body);
}

/** Full company upload: open, PUT, register (POST /jobs/:jobId/documents). Returns the register response. */
export async function uploadDocument(t: TestApp, s: SignedIn, jobId: string, body: Buffer = pdf(), options: UploadOptions = {}) {
  const group = options.group ?? 'coes';
  const { open } = await openAndPut(t, s, jobId, body, options);
  if (open.status !== 201) throw new Error(`open upload failed: ${open.status} ${JSON.stringify(open.body)}`);
  return t.http
    .post(`${API}/jobs/${jobId}/documents`)
    .set(authHeader(s))
    .set('Idempotency-Key', randomUUID())
    .send({
      uploadId: open.body.uploadId,
      group,
      certificateReference: group === 'coes' ? (options.certificateReference ?? `COES-${randomUUID().slice(0, 6)}`) : options.certificateReference,
      issueDate: group === 'coes' ? (options.issueDate ?? '2026-11-02') : options.issueDate,
      replacesDocumentId: options.replacesDocumentId,
    });
}
