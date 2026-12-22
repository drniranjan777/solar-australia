/*
 * Fixtures for the evidence suites: a dispatched PV job with a crew, JPEG originals with an EXIF segment,
 * the field upload pipeline (start → PUT → complete) and asset registration as the field app sends it.
 */
import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { jobTaskSlots, jobTasks } from '../../src/database/schema';
import { addCredential, setBusinessHours, type DraftRefs } from './assignments';
import { authHeader, createCompanyWithAdmin, createFieldUser, createMember, createPlatformAdmin, signIn, type SignedIn, type TestUser } from './auth';
import { insertPartners, publishProduct } from './jobs';
import { addDays, createActivePlan, platformToday, subscribe } from './plans';
import { dispatchJob } from './schedule';
import { API, type TestApp } from './test-app';

/** The confirmed pin completePvDraft sets. */
export const SITE_PIN = { lat: -37.9091, lng: 144.9924 };
/** About 11 m from the pin. */
export const NEAR_FIX = { lat: -37.909, lng: 144.9924, accuracyM: 6, fixAgeS: 2, provider: 'gps' as const };
/** About 1.1 km from the pin. */
export const FAR_FIX = { lat: -37.8991, lng: 144.9924, accuracyM: 6, fixAgeS: 2, provider: 'gps' as const };

export const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** A small, structurally valid JPEG with an EXIF (APP1) segment carrying a GPS-like marker. */
export function jpegWithExif(seed = randomUUID()): Buffer {
  const seg = (marker: number, payload: Buffer) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(payload.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, payload]);
  };
  const sof = Buffer.alloc(15);
  sof[0] = 8;
  sof.writeUInt16BE(480, 1);
  sof.writeUInt16BE(640, 3);
  sof[5] = 3;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.from(`Exif\0\0GPS-37.9090,144.9924 ${seed}`, 'latin1')),
    seg(0xc0, sof),
    seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])),
    Buffer.from(seed, 'latin1'),
    Buffer.from([0xff, 0xd9]),
  ]);
}

export interface EvidenceWorld {
  companyId: string;
  admin: SignedIn;
  adminUser: TestUser;
  reviewer: SignedIn;
  /** Company member with jobs.read only (no evidence permission). */
  readerOnly: SignedIn;
  /** Company member with evidence.review but jobs.read at assigned scope (not on the job). */
  assignedReviewer: SignedIn;
  leo: TestUser;
  leoField: SignedIn;
  maya: TestUser;
  mayaField: SignedIn;
  /** Field user of the company who is not on the job. */
  outsider: SignedIn;
  adminB: SignedIn;
  refs: DraftRefs;
  zoe: TestUser;
  jack: TestUser;
}

/** Company A with a crew (Leo installer + panel/inverter assignee, Maya second installer), company B. */
export async function evidenceWorld(t: TestApp): Promise<EvidenceWorld> {
  const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
  const a = await createCompanyWithAdmin(t);
  const companyId = a.company.id;
  const admin = await signIn(t, a.admin, 'company');
  const reviewer = await signIn(t, await createMember(t, companyId, ['reviewer'], { webAccess: true }), 'company');
  const readerOnly = await signIn(t, await createMember(t, companyId, [{ permissions: [['jobs.read', 'company']] }], { webAccess: true }), 'company');
  const assignedReviewer = await signIn(
    t,
    await createMember(t, companyId, [{ permissions: [['jobs.read', 'assigned'], ['evidence.review', 'company'], ['evidence.view_original', 'assigned']] }], { webAccess: true }),
    'company',
  );
  const b = await createCompanyWithAdmin(t);
  const adminB = await signIn(t, b.admin, 'company');
  const plan = await createActivePlan(t, { pvRateCents: 40, batteryRateCents: 30 });
  await subscribe(t, companyId, plan);
  const refs = { ...(await insertPartners(t, companyId)), panelId: await publishProduct(t, owner, 'panel'), inverterId: await publishProduct(t, owner, 'inverter') };
  await setBusinessHours(t, companyId, '08:00', '16:00');
  const future = addDays(platformToday(), 400);
  const leo = await createFieldUser(t, companyId, { firstName: 'Leo', lastName: 'Chen' });
  await addCredential(t, leo, { expiresOn: future, verifiedBy: a.admin.userId });
  const maya = await createFieldUser(t, companyId, { firstName: 'Maya', lastName: 'Ross' });
  await addCredential(t, maya, { expiresOn: future, verifiedBy: a.admin.userId });
  const zoe = await createMember(t, companyId, ['designer'], { firstName: 'Zoe', lastName: 'Lin', webAccess: true });
  await addCredential(t, zoe, { type: 'cec_designer', scope: null, expiresOn: future, verifiedBy: a.admin.userId });
  const jack = await createFieldUser(t, companyId, { firstName: 'Jack', lastName: 'Smith', roles: ['electrician'] });
  await addCredential(t, jack, { type: 'electrical_licence', scope: null, state: 'VIC', expiresOn: future, verifiedBy: a.admin.userId });
  const outsiderUser = await createFieldUser(t, companyId, { firstName: 'Olly', lastName: 'Out' });
  return {
    companyId,
    admin,
    adminUser: a.admin,
    reviewer,
    readerOnly,
    assignedReviewer,
    leo,
    leoField: await signIn(t, leo, 'field'),
    maya,
    mayaField: await signIn(t, maya, 'field'),
    outsider: await signIn(t, outsiderUser, 'field'),
    adminB,
    refs,
    zoe,
    jack,
  };
}

let dayOffset = 10;

/** A job dispatched to the world's crew; panel and inverter scans go to Leo. */
export async function dispatchedJob(t: TestApp, w: EvidenceWorld): Promise<{ id: string; jobNumber: string }> {
  return dispatchJob(t, w.admin, w.refs, {
    installationDate: addDays(platformToday(), (dayOffset += 3)),
    team: [
      { memberId: w.leo.membershipId!, jobRole: 'installer', isPrimary: true },
      { memberId: w.maya.membershipId!, jobRole: 'installer', isPrimary: false },
      { memberId: w.zoe.membershipId!, jobRole: 'designer', isPrimary: false },
      { memberId: w.jack.membershipId!, jobRole: 'electrician', isPrimary: false },
    ],
    groups: [{ code: 'panel_inverter', assigneeMemberId: w.leo.membershipId!, dueAt: null }],
  });
}

/** A task of the job by code with its slots. */
export async function taskByCode(t: TestApp, jobId: string, code: string) {
  const [task] = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(and(eq(jobTasks.jobId, jobId), eq(jobTasks.code, code))));
  if (!task) throw new Error(`No task ${code} on job ${jobId}`);
  const slots = await t.db.systemTx((tx) => tx.select().from(jobTaskSlots).where(eq(jobTaskSlots.jobTaskId, task.id)).orderBy(jobTaskSlots.slotNo));
  return { task, slots };
}

/** Sends bytes to a signed URL the way the app does (local driver URLs point at this API). */
export function sendToSignedUrl(t: TestApp, req: { url: string; headers: Record<string, string> }, body: Buffer) {
  let r = t.http.put(new URL(req.url).pathname);
  for (const [k, v] of Object.entries(req.headers)) r = r.set(k, v);
  if (!req.headers['Content-Type']) r = r.set('Content-Type', 'application/octet-stream');
  return r.send(body);
}

/** start → PUT → complete; returns the upload id. */
export async function uploadOriginal(t: TestApp, field: SignedIn, opts: { taskId?: string; bytes?: Buffer; clientAssetId?: string; recoveryGrantId?: string } = {}) {
  const bytes = opts.bytes ?? jpegWithExif();
  const clientAssetId = opts.clientAssetId ?? randomUUID();
  const start = await t.http
    .post(`${API}/field/uploads`)
    .set(authHeader(field))
    .send({ clientAssetId, sha256: sha256(bytes), sizeBytes: bytes.length, mimeType: 'image/jpeg', ...(opts.taskId ? { taskId: opts.taskId } : {}), ...(opts.recoveryGrantId ? { recoveryGrantId: opts.recoveryGrantId } : {}) })
    .expect(200);
  await sendToSignedUrl(t, start.body.single, bytes).expect((r) => {
    if (r.status >= 300) throw new Error(`PUT failed ${r.status}`);
  });
  const done = await t.http.post(`${API}/field/uploads/${start.body.uploadId}/complete`).set(authHeader(field)).send({}).expect(200);
  return { uploadId: start.body.uploadId as string, clientAssetId, bytes, sha: sha256(bytes), complete: done.body };
}

/** Field asset registration body (in-app camera, online, near the pin unless overridden). */
export function assetBody(input: { clientAssetId: string; clientAttemptId: string; slotId: string; uploadId: string; sha: string; kind?: string }, overrides: Record<string, unknown> = {}) {
  return {
    clientAssetId: input.clientAssetId,
    clientAttemptId: input.clientAttemptId,
    slotId: input.slotId,
    kind: input.kind ?? 'photo',
    uploadId: input.uploadId,
    captureSource: 'in_app_camera',
    sha256: input.sha,
    deviceCapturedAt: new Date(Date.now() - 60_000).toISOString().replace('Z', '+00:00'),
    siteTimezone: 'Australia/Melbourne',
    fix: NEAR_FIX,
    connectivity: 'online',
    networkType: 'wifi',
    cameraFacing: 'rear',
    width: 640,
    height: 480,
    mimeType: 'image/jpeg',
    appVersion: '1.0.0',
    ...overrides,
  };
}

/** Uploads and registers one capture; returns the response and ids. */
export async function capture(
  t: TestApp,
  field: SignedIn,
  taskId: string,
  slotId: string,
  overrides: Record<string, unknown> = {},
  opts: { clientAttemptId?: string; kind?: string; expect?: number } = {},
) {
  const up = await uploadOriginal(t, field, { taskId });
  const clientAttemptId = opts.clientAttemptId ?? randomUUID();
  const res = await t.http
    .post(`${API}/field/tasks/${taskId}/assets`)
    .set(authHeader(field))
    .set('Idempotency-Key', up.clientAssetId)
    .send(assetBody({ clientAssetId: up.clientAssetId, clientAttemptId, slotId, uploadId: up.uploadId, sha: up.sha, kind: opts.kind }, overrides));
  if (opts.expect !== undefined && res.status !== opts.expect) throw new Error(`capture: expected ${opts.expect}, got ${res.status} ${JSON.stringify(res.body)}`);
  return { res, up, clientAttemptId };
}
