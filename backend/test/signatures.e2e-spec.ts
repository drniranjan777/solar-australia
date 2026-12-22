/*
 * Signatures module (company-admin-2 C16, C43, UI-CA-07; field-app-1 M17–M21; field-app-2 M37–M41, M54):
 * declarations issued from published wording, professionals-first order, field signing with the
 * credential check, customer links (hashed, single use, revoked on resend / use / material change),
 * the public signing flow (OTP with lockout, restricted session cookie, sign, decline, close, renewal),
 * order exceptions, the company-wide list and CSV, tenant isolation, scopes and surfaces.
 */
import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { declarationTemplates, jobTeam, notifications, signatureRequests, signatures, signingTokens } from '../src/database/schema';
import { SignaturesJobs } from '../src/modules/signatures/signatures.jobs';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { SignaturesModule } from '../src/modules/signatures/signatures.module';
import { auditActions, authHeader, createCompanyWithAdmin, createFieldUser, createMember, setPlatformSetting, signIn, stepUp, type SignedIn, type TestUser } from './support/auth';
import { bumpMaterialVersion, insertSigningJob, latestSigningCode, latestSigningToken, signatureBody, signingCookie, tokenRows, type CrewMember, type SigningJob } from './support/signatures';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('signatures', () => {
  let t: TestApp;
  let companyId: string;
  let adminUser: TestUser;
  let admin: SignedIn;
  let admin2: SignedIn;
  let coordinator: SignedIn;
  let noPermission: SignedIn;
  let assignedWeb: SignedIn;
  let assignedWebUser: TestUser;
  let otherAdmin: SignedIn;
  let leoUser: TestUser;
  let zoeUser: TestUser;
  let jackUser: TestUser;
  let outsiderUser: TestUser;
  let leo: SignedIn;
  let zoe: SignedIn;
  let jack: SignedIn;
  let outsider: SignedIn;
  let job: SigningJob;

  const get = (path: string, s: SignedIn = admin) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = admin) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const pub = {
    get: (path: string, cookie?: string) => {
      const r = t.http.get(`${API}${path}`);
      return cookie ? r.set('Cookie', cookie) : r;
    },
    post: (path: string, body: unknown = {}, cookie?: string) => {
      const r = t.http.post(`${API}${path}`);
      return (cookie ? r.set('Cookie', cookie) : r).send(body as object);
    },
  };

  const crew = () => [
    { user: leoUser, jobRole: 'installer' as const, isPrimary: true },
    { user: zoeUser, jobRole: 'designer' as const },
    { user: jackUser, jobRole: 'electrician' as const },
  ];

  async function newJob(extra: Partial<Parameters<typeof insertSigningJob>[3]> = {}, members: CrewMember[] = crew()): Promise<SigningJob> {
    return insertSigningJob(t, companyId, members, { adminUserId: adminUser.userId, ...extra });
  }

  /** Signs every professional declaration of the job through the field API. */
  async function signProfessionals(jobId: string): Promise<void> {
    for (const s of [leo, zoe, jack]) {
      const rows = await get(`/field/jobs/${jobId}/signatures`, s).expect(200);
      const mine = rows.body.signers.find((r: any) => r.isCurrentUser && r.status !== 'signed');
      if (!mine) continue;
      const detail = await get(`/field/signature-requests/${mine.requestId}`, s).expect(200);
      await post(
        `/field/signature-requests/${mine.requestId}/signatures`,
        { clientSignatureId: randomUUID(), consent: true, consentTextVersion: detail.body.consentTextVersion, documentHash: detail.body.documentHash, ...signatureBody() },
        s,
      ).expect(201);
    }
  }

  async function sendLink(jobId: string, email: string): Promise<string> {
    await post(`/jobs/${jobId}/signature-requests`, { role: 'customer', channel: 'email', validForHours: 24, recipient: { name: 'Amelia Park', email, mobile: '0491 570 006' } })
      .set('Idempotency-Key', randomUUID())
      .expect(201);
    return latestSigningToken(t, email);
  }

  async function verifiedCookie(token: string, email: string): Promise<string> {
    await pub.post(`/signing/${token}/verification-code`, { channel: 'email' }).expect(202);
    const code = await latestSigningCode(t, email);
    const res = await pub.post(`/signing/${token}/verify`, { code }).expect(204);
    return signingCookie(res.headers['set-cookie']);
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, SignaturesModule] });
    const a = await createCompanyWithAdmin(t);
    companyId = a.company.id;
    adminUser = a.admin;
    admin = await signIn(t, adminUser, 'company');
    admin2 = await signIn(t, await createMember(t, companyId, ['company_admin']), 'company');
    coordinator = await signIn(t, await createMember(t, companyId, ['operations_coordinator']), 'company');
    noPermission = await signIn(t, await createMember(t, companyId, [{ permissions: ['jobs.read'] }]), 'company');
    assignedWebUser = await createMember(t, companyId, [{ permissions: [['signatures.read', 'assigned'], ['signatures.request', 'assigned']] }], { appAccess: false });
    assignedWeb = await signIn(t, assignedWebUser, 'company');
    leoUser = await createFieldUser(t, companyId, { roles: ['installer'], firstName: 'Leo', lastName: 'Chen' });
    zoeUser = await createFieldUser(t, companyId, { roles: ['designer'], firstName: 'Zoe', lastName: 'Lin' });
    jackUser = await createFieldUser(t, companyId, { roles: ['electrician'], firstName: 'Jack', lastName: 'Smith' });
    outsiderUser = await createFieldUser(t, companyId, { roles: ['installer'] });
    leo = await signIn(t, leoUser, 'field');
    zoe = await signIn(t, zoeUser, 'field');
    jack = await signIn(t, jackUser, 'field');
    outsider = await signIn(t, outsiderUser, 'field');
    const b = await createCompanyWithAdmin(t);
    otherAdmin = await signIn(t, b.admin, 'company');
    job = await newJob();
  });

  afterAll(async () => {
    await t?.close();
  });

  // ------------------------------------------------------------------ C16
  it('issues declarations from published wording and locks the customer behind the professionals', async () => {
    const res = await get(`/jobs/${job.jobId}/signatures`).expect(200);
    expect(res.body.active).toBe(true);
    expect(res.body.declarationVersion).toBe(1);
    expect(res.body.cards.map((c: any) => c.role)).toEqual(['installer', 'designer', 'electrician', 'customer']);
    expect(res.body.cards.every((c: any) => c.wordingConfigured)).toBe(true);
    const customer = res.body.cards.find((c: any) => c.role === 'customer');
    expect(customer).toMatchObject({ displayStatus: 'not_requested', locked: true, signerName: 'Amelia Park', channel: 'email_and_sms' });
    expect(customer.actions.canSendLink).toBe(false);
    expect(res.body.waitingFor).toEqual(['Installer', 'Designer', 'Electrician']);
    expect(res.body.lockReason).toBe('Available after the installer, designer and electrician sign.');
    expect(res.body.exceptionReasons).toEqual([]);
    const actions = (await auditActions(t, { action: 'declaration.issued' })).filter((a) => a.companyId === companyId);
    expect(actions.length).toBeGreaterThanOrEqual(4);
  });

  it('shows draft jobs as inactive and requests nothing', async () => {
    const draft = await newJob({ status: 'draft' });
    const res = await get(`/jobs/${draft.jobId}/signatures`).expect(200);
    expect(res.body.active).toBe(false);
    expect(res.body.inactiveReason).toBe('Signatures open once the job is assigned.');
    await post(`/jobs/${draft.jobId}/signature-requests`, { role: 'installer', channel: 'in_app' }).expect(422);
    // The field app reaches dispatched work only: the crew of a draft job get 404.
    await get(`/field/jobs/${draft.jobId}/signatures`, leo).expect(404);
  });

  it('requests and reminds a professional in the app', async () => {
    const first = await post(`/jobs/${job.jobId}/signature-requests`, { role: 'installer', channel: 'in_app' }).expect(201);
    expect(first.body.outcome).toBe('requested');
    const again = await post(`/jobs/${job.jobId}/signature-requests`, { role: 'installer' }).expect(201);
    expect(again.body.outcome).toBe('reminded');
    const card = (await get(`/jobs/${job.jobId}/signatures`).expect(200)).body.cards.find((c: any) => c.role === 'installer');
    expect(card).toMatchObject({ displayStatus: 'awaiting', reminderCount: 1 });
    const notes = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, leoUser.userId), eq(notifications.type, 'signature.requested'))));
    expect(notes.length).toBe(2);
    await post(`/jobs/${job.jobId}/signature-requests`, { role: 'installer', channel: 'email' }).expect(400);
  });

  it('refuses customer links and handover until the professionals sign', async () => {
    const res = await post(`/jobs/${job.jobId}/signature-requests`, { role: 'customer', channel: 'email', validForHours: 24, recipient: { name: 'Amelia Park', email: job.customerEmail } }).expect(409);
    expect(res.body.code).toBe('PROFESSIONAL_SIGNATURES_OUTSTANDING');
    expect(res.body.details.waitingFor).toEqual(['Installer', 'Designer', 'Electrician']);
    await post(`/jobs/${job.jobId}/signing-sessions`, { role: 'customer', mode: 'in_person' }).expect(409);
    const field = await post(`/field/jobs/${job.jobId}/customer-signing/handover`, {}, leo).expect(409);
    expect(field.body.code).toBe('CUSTOMER_LOCKED');
  });

  // ------------------------------------------------------------------ field signing
  it('lets each professional see and sign only their own declaration', async () => {
    const rows = await get(`/field/jobs/${job.jobId}/signatures`, zoe).expect(200);
    expect(rows.body.requiredCount).toBe(4);
    const mine = rows.body.signers.find((r: any) => r.isCurrentUser);
    const leos = rows.body.signers.find((r: any) => r.role === 'installer');
    expect(mine.role).toBe('designer');
    await get(`/field/signature-requests/${leos.requestId}`, zoe).expect(404);
    const detail = await get(`/field/signature-requests/${mine.requestId}`, zoe).expect(200);
    expect(detail.body).toMatchObject({ role: 'designer', canSign: true, blockedReason: null, declarationVersion: 1, jobId: job.jobId });
    expect(detail.body.timezone).toMatch(/^Australia\//);
    expect(detail.body.minInk).toEqual({ minStrokes: expect.any(Number), minPathPx: expect.any(Number), minBoxWidthPx: expect.any(Number), minBoxHeightPx: expect.any(Number) });
    expect(detail.body.declarationText.length).toBeGreaterThan(10);
    expect(detail.body.credential.status).toBe('verified');

    const base = { consent: true, consentTextVersion: detail.body.consentTextVersion, ...signatureBody() };
    const changed = await post(`/field/signature-requests/${mine.requestId}/signatures`, { ...base, clientSignatureId: randomUUID(), documentHash: 'a'.repeat(64) }, zoe).expect(409);
    expect(changed.body.code).toBe('DOCUMENT_CHANGED');
    const tooShort = await post(
      `/field/signature-requests/${mine.requestId}/signatures`,
      { ...base, clientSignatureId: randomUUID(), documentHash: detail.body.documentHash, strokes: [[{ x: 1, y: 1, t: 0 }, { x: 3, y: 2, t: 5 }]] },
      zoe,
    ).expect(400);
    expect(tooShort.body.code).toBe('VALIDATION_FAILED');
    const notPng = await post(`/field/signature-requests/${mine.requestId}/signatures`, { ...base, clientSignatureId: randomUUID(), documentHash: detail.body.documentHash, imagePng: Buffer.from('GIF89a-nope-nope-nope').toString('base64') }, zoe).expect(400);
    expect(notPng.body.code).toBe('VALIDATION_FAILED');

    const key = randomUUID();
    const signed = await post(`/field/signature-requests/${mine.requestId}/signatures`, { ...base, clientSignatureId: key, documentHash: detail.body.documentHash }, zoe).expect(201);
    expect(signed.body.replayed).toBe(false);
    const replay = await post(`/field/signature-requests/${mine.requestId}/signatures`, { ...base, clientSignatureId: key, documentHash: detail.body.documentHash }, zoe).expect(201);
    expect(replay.body).toMatchObject({ signatureId: signed.body.signatureId, replayed: true });
    const twice = await post(`/field/signature-requests/${mine.requestId}/signatures`, { ...base, clientSignatureId: randomUUID(), documentHash: detail.body.documentHash }, zoe).expect(409);
    expect(twice.body.code).toBe('ALREADY_SIGNED');

    const [row] = await t.db.systemTx((tx) => tx.select().from(signatures).where(eq(signatures.id, signed.body.signatureId)));
    expect(row).toMatchObject({ channel: 'in_app', signerUserId: zoeUser.userId, documentHash: detail.body.documentHash, status: 'valid' });
    expect(row!.imageSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.strokes.length).toBe(2);
  });

  it('blocks a professional whose credential is not valid on the installation date', async () => {
    const expiredJob = await newJob({}, [
      { user: leoUser, jobRole: 'installer', isPrimary: true },
      { user: jackUser, jobRole: 'electrician', credential: 'expired' },
    ]);
    const rows = await get(`/field/jobs/${expiredJob.jobId}/signatures`, jack).expect(200);
    const mine = rows.body.signers.find((r: any) => r.isCurrentUser);
    const detail = await get(`/field/signature-requests/${mine.requestId}`, jack).expect(200);
    expect(detail.body).toMatchObject({ canSign: false, blockedReason: 'Accreditation expired' });
    const res = await post(
      `/field/signature-requests/${mine.requestId}/signatures`,
      { clientSignatureId: randomUUID(), consent: true, consentTextVersion: detail.body.consentTextVersion, documentHash: detail.body.documentHash, ...signatureBody() },
      jack,
    ).expect(403);
    expect(res.body.code).toBe('CREDENTIAL_INVALID');
    // No designer on this job: shown as not required.
    expect(rows.body.signers.find((r: any) => r.role === 'designer')).toMatchObject({ status: 'not_required' });
  });

  // ------------------------------------------------------------------ customer link (C43) and public signing
  it('sends a hashed single-use link once the professionals sign, and a resend revokes the old one', async () => {
    await signProfessionals(job.jobId);
    const c16 = await get(`/jobs/${job.jobId}/signatures`).expect(200);
    expect(c16.body).toMatchObject({ professionalComplete: true, customerUnlocked: true, waitingFor: [] });

    const opts = await get(`/jobs/${job.jobId}/signature-requests/customer/link-options`).expect(200);
    expect(opts.body).toMatchObject({ unlocked: true, defaultChannel: 'email_and_sms', defaultTtlHours: 24, activeLink: null });
    expect(opts.body.ttlOptionsHours).toEqual([24, 48, 72, 168]);
    expect(opts.body.recipient).toMatchObject({ name: 'Amelia Park', email: job.customerEmail, mobileDisplay: '0491 570 006' });

    const preview = await post(`/jobs/${job.jobId}/signature-requests/preview`, { channel: 'email', recipientName: 'Amelia Park', validForHours: 48, includePageLink: true }).expect(200);
    expect(preview.body.templateConfigured).toBe(true);
    expect(preview.body.title).toContain(preview.body.companyName);
    expect(preview.body.body).not.toMatch(/http/);
    expect(preview.body.previewUrl).toMatch(/\?mode=preview$/);

    const bad = await post(`/jobs/${job.jobId}/signature-requests`, { role: 'customer', channel: 'email', validForHours: 5, recipient: { name: 'Amelia Park', email: job.customerEmail } }).expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    const noMobile = await post(`/jobs/${job.jobId}/signature-requests`, { role: 'customer', channel: 'sms', validForHours: 24, recipient: { name: 'Amelia Park', email: job.customerEmail, mobile: '' } }).expect(400);
    expect(Object.keys(noMobile.body.fieldErrors ?? noMobile.body.details?.fieldErrors ?? {})).toContain('recipient.mobile');

    const first = await sendLink(job.jobId, job.customerEmail);
    const req = (await get(`/jobs/${job.jobId}/signatures`).expect(200)).body.cards.find((c: any) => c.role === 'customer');
    expect(req).toMatchObject({ displayStatus: 'awaiting', linkActive: true, sentToEmailMasked: `a•••@example.test` });
    const tokens = await tokenRows(t, req.requestId);
    expect(tokens.find((x) => x.mode === 'remote')!.tokenHash).not.toBe(first);

    const second = await sendLink(job.jobId, job.customerEmail);
    expect(second).not.toBe(first);
    const old = await pub.get(`/signing/${first}`).expect(401);
    expect(old.body.code).toBe('SIGNING_LINK_REVOKED');
    const after = await tokenRows(t, req.requestId);
    expect(after.filter((x) => x.revokedReason === 'resend').length).toBeGreaterThanOrEqual(1);
  });

  it('runs the public flow: verify by code, review, sign once (T08 link reuse fails)', async () => {
    const token = await sendLink(job.jobId, job.customerEmail);
    const before = await pub.get(`/signing/${token}`).expect(200);
    expect(before.body).toMatchObject({ state: 'verify', requiresVerification: true, declaration: null, jobName: null });
    expect(before.body.verificationChannels).toEqual([{ type: 'email', masked: 'a•••@example.test' }]);
    const noSession = await pub.get(`/signing/${token}/document`).expect(401);
    expect(noSession.body.code).toBe('SIGNING_SESSION_REQUIRED');
    await pub.post(`/signing/${token}/verification-code`, { channel: 'sms' }).expect(400);

    await pub.post(`/signing/${token}/verification-code`, { channel: 'email' }).expect(202);
    await pub.post(`/signing/${token}/verification-code`, { channel: 'email' }).expect(429);
    const code = await latestSigningCode(t, job.customerEmail);
    const wrong = await pub.post(`/signing/${token}/verify`, { code: code === '000000' ? '111111' : '000000' }).expect(422);
    expect(wrong.body).toMatchObject({ code: 'INVALID_CODE' });
    expect(wrong.body.details.attemptsLeft).toBe(4);
    const ok = await pub.post(`/signing/${token}/verify`, { code }).expect(204);
    const cookie = signingCookie(ok.headers['set-cookie']);
    expect(ok.headers['set-cookie']!.toString()).toMatch(/HttpOnly/i);

    const ready = await pub.get(`/signing/${token}`, cookie).expect(200);
    expect(ready.body).toMatchObject({ state: 'ready', customerName: 'Amelia Park', addressShort: '18 Linden Rd, Brighton', solarKw: '11', storageKwh: '30', locked: false });
    expect(JSON.stringify(ready.body)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/); // no internal ids
    const pdf = await pub.get(`/signing/${token}/document`, cookie).expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);

    const decl = ready.body.declaration;
    const body = { consent: true, consentTextVersion: decl.consentTextVersion, documentHash: decl.documentHash, clientTimezone: 'Australia/Melbourne', ...signatureBody() };
    await pub.post(`/signing/${token}/signature`, { ...body, consent: false }, cookie).expect(400);
    const done = await pub.post(`/signing/${token}/signature`, body, cookie).set('User-Agent', 'Mozilla/5.0 (iPhone) Test').expect(201);
    expect(done.body).toMatchObject({ reference: job.jobNumber, declarationVersion: 1, signerFirstName: 'Amelia' });

    const reuse = await pub.post(`/signing/${token}/signature`, body, cookie).expect(410);
    expect(reuse.body.code).toBe('LINK_USED');
    const reload = await pub.get(`/signing/${token}`, cookie).expect(200);
    expect(reload.body).toMatchObject({ state: 'signed', customerName: null, declaration: null });
    await pub.post(`/signing/${token}/close`).expect(204);
    await pub.post(`/signing/${token}/close`).expect(204);

    const c16 = await get(`/jobs/${job.jobId}/signatures`).expect(200);
    expect(c16.body.allSigned).toBe(true);
    const card = c16.body.cards.find((c: any) => c.role === 'customer');
    expect(card.signature).toMatchObject({ channel: 'email_link' });
    const [sig] = await t.db.systemTx((tx) => tx.select().from(signatures).where(eq(signatures.signatureRequestId, card.requestId)));
    expect(sig).toMatchObject({ signerRole: 'customer', customerId: job.customerId, consentGiven: true, consentVersion: decl.consentTextVersion });
    expect(sig!.ip).toBeTruthy();
    expect(sig!.userAgent).toBeTruthy();
    const audit = await auditActions(t, { entityId: sig!.id });
    expect(audit.map((a) => a.action)).toContain('signature.signed');
    // Signatures are immutable.
    await expect(t.db.systemTx((tx) => tx.update(signatures).set({ signerName: 'Someone else' }).where(eq(signatures.id, sig!.id)))).rejects.toThrow();
  });

  it('invalidates signatures, revokes links and issues v2 after a material change', async () => {
    const before = await get(`/jobs/${job.jobId}/signatures`).expect(200);
    const signedIds = before.body.cards.map((c: any) => c.signature?.id).filter(Boolean);
    expect(signedIds.length).toBe(4);
    await bumpMaterialVersion(t, job.jobId, adminUser.userId);
    const res = await get(`/jobs/${job.jobId}/signatures`).expect(200);
    expect(res.body).toMatchObject({ declarationVersion: 2, supersededVersion: 1, allSigned: false, customerUnlocked: false });
    expect(res.body.cards.every((c: any) => c.displayStatus === 'not_requested')).toBe(true);
    const old = await t.db.systemTx((tx) => tx.select().from(signatures).where(eq(signatures.jobId, job.jobId)));
    expect(old.every((s) => s.status === 'invalidated')).toBe(true);
    const oldReqs = await t.db.systemTx((tx) => tx.select().from(signatureRequests).where(and(eq(signatureRequests.jobId, job.jobId), eq(signatureRequests.status, 'invalidated'))));
    expect(oldReqs.length).toBe(4);
    expect(oldReqs.every((r) => !!r.supersededByRequestId)).toBe(true);
  });

  it('revokes a live customer link on a material change (409 DOCUMENT_CHANGED or 401 afterwards)', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    const token = await sendLink(j.jobId, j.customerEmail);
    const cookie = await verifiedCookie(token, j.customerEmail);
    const ready = await pub.get(`/signing/${token}`, cookie).expect(200);
    await bumpMaterialVersion(t, j.jobId, adminUser.userId);
    const res = await pub.post(`/signing/${token}/signature`, { consent: true, consentTextVersion: ready.body.declaration.consentTextVersion, documentHash: ready.body.declaration.documentHash, ...signatureBody() }, cookie);
    expect([401, 409]).toContain(res.status);
    const rows = await t.db.systemTx((tx) => tx.select().from(signingTokens).where(eq(signingTokens.tokenHash, createHash('sha256').update(token).digest('hex'))));
    expect(rows[0]!.revokedReason).toBe('material_change');
  });

  it('locks a link after too many wrong codes', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    const token = await sendLink(j.jobId, j.customerEmail);
    await pub.post(`/signing/${token}/verification-code`, { channel: 'email' }).expect(202);
    const code = await latestSigningCode(t, j.customerEmail);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) await pub.post(`/signing/${token}/verify`, { code: wrong }).expect(422);
    const locked = await pub.post(`/signing/${token}/verify`, { code: wrong }).expect(410);
    expect(locked.body.code).toBe('LINK_LOCKED');
    const after = await pub.get(`/signing/${token}`).expect(401);
    expect(after.body.code).toBe('SIGNING_LINK_REVOKED');
    await pub.post(`/signing/${token}/verify`, { code }).expect(401);
  });

  it('records a change request (decline) and notifies the company', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    const token = await sendLink(j.jobId, j.customerEmail);
    await pub.post(`/signing/${token}/decline`, { reasonCode: 'address' }).expect(401); // no session
    const cookie = await verifiedCookie(token, j.customerEmail);
    await pub.post(`/signing/${token}/decline`, { reasonCode: 'other' }, cookie).expect(400);
    await pub.post(`/signing/${token}/decline`, { reasonCode: 'address', comment: 'Unit number is missing' }, cookie).expect(204);
    const card = (await get(`/jobs/${j.jobId}/signatures`).expect(200)).body.cards.find((c: any) => c.role === 'customer');
    expect(card).toMatchObject({ displayStatus: 'declined', declineReasonCode: 'address', declineReasonLabel: 'Address', declineReason: 'Unit number is missing' });
    expect(card.actions.canSendLink).toBe(true);
    const notes = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, leoUser.userId), eq(notifications.type, 'signature.declined'))));
    expect(notes.length).toBeGreaterThanOrEqual(1);
  });

  it('runs an in-person handover without a code, witnessed by the staff member', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    const h = await post(`/field/jobs/${j.jobId}/customer-signing/handover`, {}, leo).expect(201);
    const summary = await pub.get(`/signing/${h.body.signingToken}`).expect(200);
    expect(summary.body).toMatchObject({ state: 'ready', mode: 'handover', requiresVerification: false });
    const decl = summary.body.declaration;
    await pub.post(`/signing/${h.body.signingToken}/signature`, { consent: true, consentTextVersion: decl.consentTextVersion, documentHash: decl.documentHash, ...signatureBody() }).expect(201);
    const card = (await get(`/jobs/${j.jobId}/signatures`).expect(200)).body.cards.find((c: any) => c.role === 'customer');
    expect(card.signature).toMatchObject({ channel: 'in_person', witnessName: 'Leo Chen' });
    const web = await post(`/jobs/${j.jobId}/signing-sessions`, { role: 'customer', mode: 'in_person' }).expect(409);
    expect(web.body.code).toBe('ALREADY_SIGNED');
  });

  it('accepts renewal requests for any token without revealing anything', async () => {
    const unknown = await pub.post(`/signing/${'x'.repeat(43)}/renewal-requests`).expect(202);
    expect(unknown.body).toEqual({});
    await pub.post(`/signing/bad/renewal-requests`).expect(202);
    const j = await newJob();
    await signProfessionals(j.jobId);
    const token = await sendLink(j.jobId, j.customerEmail);
    await sendLink(j.jobId, j.customerEmail); // the first link is now revoked
    await pub.post(`/signing/${token}/renewal-requests`).set('X-Forwarded-For', '203.0.113.9').expect(202);
    const notes = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, leoUser.userId), eq(notifications.type, 'signature.renewal_requested'))));
    expect(notes.length).toBeGreaterThanOrEqual(1);
  });

  it('shows a preview page that cannot sign', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    const preview = await post(`/jobs/${j.jobId}/signature-requests/preview`, { includePageLink: true }).expect(200);
    const token = String(preview.body.previewUrl).split('/').pop()!.split('?')[0]!;
    const s = await pub.get(`/signing/${token}`).expect(200);
    expect(s.body).toMatchObject({ mode: 'preview', state: 'ready' });
    const res = await pub.post(`/signing/${token}/signature`, { consent: true, consentTextVersion: s.body.declaration.consentTextVersion, documentHash: s.body.declaration.documentHash, ...signatureBody() }).expect(409);
    expect(res.body.code).toBe('PREVIEW_ONLY');
  });

  // ------------------------------------------------------------------ order exceptions
  it('handles signing-order exceptions: not configured, request, self-approval refused, approval unlocks', async () => {
    const j = await newJob();
    const none = await post(`/jobs/${j.jobId}/signature-order-exceptions`, { reasonCode: 'customer_travelling', note: 'Customer flies out tonight.' }, coordinator).expect(422);
    expect(none.body.code).toBe('EXCEPTIONS_NOT_CONFIGURED');
    await setPlatformSetting(t, 'signing.orderExceptionReasonCodes', ['customer_travelling']);
    const created = await post(`/jobs/${j.jobId}/signature-order-exceptions`, { reasonCode: 'customer_travelling', note: 'Customer flies out tonight.' }, admin).set('Idempotency-Key', randomUUID()).expect(201);
    expect(created.body).toMatchObject({ status: 'pending', reasonLabel: 'Customer travelling', canWithdraw: true, canDecide: false });
    await stepUp(t, admin);
    const self = await post(`/jobs/${j.jobId}/signature-order-exceptions/${created.body.id}/approve`, {}, admin).expect(403);
    expect(self.body.code).toBe('SELF_APPROVAL');
    await post(`/jobs/${j.jobId}/signature-order-exceptions/${created.body.id}/approve`, {}, coordinator).expect(403);
    const needStepUp = await post(`/jobs/${j.jobId}/signature-order-exceptions/${created.body.id}/approve`, {}, admin2).expect(403);
    expect(needStepUp.body.code).toBe('STEP_UP_REQUIRED');
    await stepUp(t, admin2);
    const approved = await post(`/jobs/${j.jobId}/signature-order-exceptions/${created.body.id}/approve`, { note: 'Approved for travel.' }, admin2).expect(200);
    expect(approved.body.status).toBe('approved');
    const c16 = await get(`/jobs/${j.jobId}/signatures`).expect(200);
    expect(c16.body).toMatchObject({ customerUnlocked: true, professionalComplete: false });
    expect(c16.body.exception.status).toBe('approved');
    await sendLink(j.jobId, j.customerEmail);
    await setPlatformSetting(t, 'signing.orderExceptionReasonCodes', null);
  });

  // ------------------------------------------------------------------ UI-CA-07
  it('lists signatures across jobs with tab counts and exports CSV', async () => {
    const res = await get(`/signatures?tab=all&pageSize=100`).expect(200);
    expect(res.body.counts.all).toBeGreaterThanOrEqual(5);
    const row = res.body.items.find((r: any) => r.jobId === job.jobId);
    expect(row).toMatchObject({ jobNumber: job.jobNumber, customerName: 'Amelia Park', suburb: 'Brighton' });
    expect(row.installer.displayStatus).toBe('not_requested');
    const declined = await get(`/signatures?tab=expired_declined`).expect(200);
    expect(declined.body.items.every((r: any) => r.customer.displayStatus === 'declined' || r.customer.displayStatus === 'expired' || r.installer.displayStatus === 'expired')).toBe(true);
    expect(declined.body.items.length).toBeGreaterThanOrEqual(1);
    const complete = await get(`/signatures?tab=complete`).expect(200);
    expect(complete.body.items.length).toBeGreaterThanOrEqual(1);
    const search = await get(`/signatures?tab=all&q=${encodeURIComponent(job.jobNumber)}`).expect(200);
    expect(search.body.items.map((r: any) => r.jobId)).toEqual([job.jobId]);
    const csv = await get(`/signatures/export?tab=all`).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(job.jobNumber);
    expect(csv.text).not.toContain(job.customerEmail);
  });

  // ------------------------------------------------------------------ isolation, scopes, surfaces
  it('keeps other companies, other scopes and other surfaces out', async () => {
    await get(`/jobs/${job.jobId}/signatures`, otherAdmin).expect(404);
    await post(`/jobs/${job.jobId}/signature-requests`, { role: 'installer' }, otherAdmin).expect(404);
    expect((await get(`/signatures?tab=all`, otherAdmin).expect(200)).body.counts.all).toBe(0);
    const decl = (await get(`/jobs/${job.jobId}/signatures`).expect(200)).body.cards[0].declarationId;
    await get(`/jobs/${job.jobId}/declarations/${decl}`, otherAdmin).expect(404);
    const file = await get(`/jobs/${job.jobId}/declarations/${decl}/file`).expect(200);
    expect(file.body.url).toBeTruthy();

    const denied = await get(`/jobs/${job.jobId}/signatures`, noPermission).expect(403);
    expect(denied.body.code).toBe('FORBIDDEN');
    await get(`/signatures`, noPermission).expect(403);
    await post(`/jobs/${job.jobId}/signature-requests`, { role: 'installer' }, noPermission).expect(403);

    // Assigned scope: only jobs the member is on.
    await get(`/jobs/${job.jobId}/signatures`, assignedWeb).expect(404);
    expect((await get(`/signatures?tab=all`, assignedWeb).expect(200)).body.counts.all).toBe(0);
    await t.db.systemTx((tx) =>
      tx.insert(jobTeam).values({ companyId, jobId: job.jobId, membershipId: assignedWebUser.membershipId!, userId: assignedWebUser.userId, jobRole: 'technician', status: 'planned' }),
    );
    await get(`/jobs/${job.jobId}/signatures`, assignedWeb).expect(200);
    expect((await get(`/signatures?tab=all`, assignedWeb).expect(200)).body.counts.all).toBe(1);

    // Field users not on the job; another company's field user; wrong surfaces.
    await get(`/field/jobs/${job.jobId}/signatures`, outsider).expect(404);
    // A field user only planned onto the job (not dispatched to them yet) is not on it for the app.
    await t.db.systemTx((tx) =>
      tx.insert(jobTeam).values({ companyId, jobId: job.jobId, membershipId: outsiderUser.membershipId!, userId: outsiderUser.userId, jobRole: 'technician', status: 'planned' }),
    );
    await get(`/field/jobs/${job.jobId}/signatures`, outsider).expect(404);
    await post(`/field/jobs/${job.jobId}/customer-signing/links`, { channel: 'email', ttlHours: 24 }, outsider).expect(404);
    const fieldOnCompany = await get(`/jobs/${job.jobId}/signatures`, leo).expect(403);
    expect(fieldOnCompany.body.code).toBe('COMPANY_SESSION_REQUIRED');
    const companyOnField = await get(`/field/jobs/${job.jobId}/signatures`, admin).expect(403);
    expect(companyOnField.body.code).toBe('FIELD_SESSION_REQUIRED');
    // A designer cannot sign the installer's request even with its id.
    const leoReq = (await get(`/field/jobs/${job.jobId}/signatures`, leo).expect(200)).body.signers.find((r: any) => r.isCurrentUser);
    await post(`/field/signature-requests/${leoReq.requestId}/signatures`, { clientSignatureId: randomUUID(), consent: true, consentTextVersion: 1, documentHash: 'a'.repeat(64), ...signatureBody() }, zoe).expect(404);
    await get(`/jobs/not-a-uuid/signatures`).expect(404);
  });

  // ------------------------------------------------------------------ field requests (M18 / M44 / M53 → M30, M25)
  it('lets a signer request a declaration correction or report a design mismatch; the request stays pending', async () => {
    const j = await newJob();
    const mine = async (s: SignedIn) => (await get(`/field/jobs/${j.jobId}/signatures`, s).expect(200)).body.signers.find((r: any) => r.isCurrentUser);
    const leoReq = await mine(leo);
    const zoeReq = await mine(zoe);
    const body = { clientRequestId: randomUUID(), type: 'declaration_issue', reason: 'customer_details', note: 'The customer surname is misspelt on the declaration.' };
    const res = await post(`/field/signature-requests/${leoReq.requestId}/issues`, body, leo).expect(201);
    expect(res.body).toMatchObject({ reference: expect.stringMatching(/^REQ-/), status: 'open', replayed: false });
    expect(['pending', 'requested']).toContain(res.body.requestStatus);
    const replay = await post(`/field/signature-requests/${leoReq.requestId}/issues`, body, leo).expect(201);
    expect(replay.body).toMatchObject({ issueId: res.body.issueId, replayed: true });
    // Still unsigned and signable once the office answers.
    const after = (await get(`/field/signature-requests/${leoReq.requestId}`, leo).expect(200)).body;
    expect(['pending', 'requested']).toContain(after.status);
    expect((await auditActions(t, { entityId: res.body.issueId })).map((a) => a.action)).toContain('signature.issue_reported');

    // Reasons follow the declaration role; a design mismatch is the designer's.
    await post(`/field/signature-requests/${leoReq.requestId}/issues`, { ...body, clientRequestId: randomUUID(), reason: 'design_revision' }, leo).expect(400);
    await post(`/field/signature-requests/${leoReq.requestId}/issues`, { clientRequestId: randomUUID(), type: 'design_mismatch', fields: ['panels'], note: 'Panel count does not match.' }, leo).expect(400);
    await post(`/field/signature-requests/${zoeReq.requestId}/issues`, { clientRequestId: randomUUID(), type: 'design_mismatch', note: 'Nothing selected here.' }, zoe).expect(400);
    const mismatch = await post(`/field/signature-requests/${zoeReq.requestId}/issues`, { clientRequestId: randomUUID(), type: 'design_mismatch', fields: ['panels', 'inverter'], note: 'Inverter model differs from the design.' }, zoe).expect(201);

    // Signer = caller; field sessions on the job only; another company sees nothing.
    await post(`/field/signature-requests/${leoReq.requestId}/issues`, { ...body, clientRequestId: randomUUID() }, zoe).expect(404);
    await post(`/field/signature-requests/${leoReq.requestId}/issues`, { ...body, clientRequestId: randomUUID() }, outsider).expect(404);
    expect((await post(`/field/signature-requests/${leoReq.requestId}/issues`, { ...body, clientRequestId: randomUUID() }, admin)).status).toBe(403);
    expect((await post(`/field/signature-requests/${leoReq.requestId}/issues`, { ...body, clientRequestId: randomUUID() }, otherAdmin)).status).toBe(403);
    await post(`/field/signature-requests/${randomUUID()}/issues`, { ...body, clientRequestId: randomUUID() }, leo).expect(404);
    expect((await post(`/field/signature-requests/${zoeReq.requestId}/issues`, body, zoe)).status).toBe(409); // clientRequestId used for Leo's request

    // The design review screen (M25) for the designer on the job.
    const review = (await get(`/field/jobs/${j.jobId}/design-review`, zoe).expect(200)).body;
    expect(review).toMatchObject({ jobNumber: j.jobNumber, designer: { name: 'Zoe Lin' }, signatureRequestId: zoeReq.requestId, designDocument: null, openMismatchReference: mismatch.body.reference });
    expect(review).toMatchObject({ hasStorage: false, dcKw: null, inverterAcKw: null, batteryUsableKwh: null });
    expect((await get(`/field/jobs/${j.jobId}/design-review`, leo).expect(403)).body.code).toBe('NOT_JOB_DESIGNER');
    await get(`/field/jobs/${j.jobId}/design-review`, outsider).expect(404);
    expect((await get(`/field/jobs/${j.jobId}/design-review`, admin)).status).toBe(403);

    // The office answers (C40): resolved with the reason; the signer is told.
    const detail = (await get(`/jobs/${j.jobId}/issues/${res.body.issueId}`).expect(200)).body;
    expect(detail.allowedActions).toEqual(['resolve_field_request']);
    await get(`/jobs/${j.jobId}/issues/${res.body.issueId}`, otherAdmin).expect(404);
    const resolved = await post(`/jobs/${j.jobId}/issues/${res.body.issueId}/decisions`, { action: 'resolve_field_request', expectedVersion: detail.rowVersion, reason: 'Surname checked against the contract: it is correct.' }).expect(200);
    expect(resolved.body).toMatchObject({ status: 'resolved' });
  });

  it('keeps the designer review in step with the job: issues, supersedes and asks to sign again (M25)', async () => {
    const j = await newJob();
    const review = async () => (await get(`/field/jobs/${j.jobId}/design-review`, zoe).expect(200)).body;
    // Nobody opened Signatures yet: the review issues the declaration itself.
    const first = await review();
    expect(first).toMatchObject({ jobVersion: 1, signatureRequestId: expect.any(String), status: 'pending', reSignRequired: false });

    // Changed before anyone signed: a new request, nothing to sign again.
    await bumpMaterialVersion(t, j.jobId, adminUser.userId);
    const second = await review();
    expect(second).toMatchObject({ jobVersion: 2, status: 'pending', reSignRequired: false });
    expect(second.signatureRequestId).not.toBe(first.signatureRequestId);

    await signProfessionals(j.jobId);
    expect(await review()).toMatchObject({ signatureRequestId: second.signatureRequestId, status: 'signed', reSignRequired: false });

    // Changed after signing, and the designer goes straight to the review: never the old signature.
    await bumpMaterialVersion(t, j.jobId, adminUser.userId);
    const third = await review();
    expect(third).toMatchObject({ jobVersion: 3, status: 'pending', reSignRequired: true });
    expect(third.signatureRequestId).not.toBe(second.signatureRequestId);
    expect((await get(`/field/signature-requests/${third.signatureRequestId}`, zoe).expect(200)).body).toMatchObject({ declarationVersion: 3, canSign: true });

    await signProfessionals(j.jobId);
    expect(await review()).toMatchObject({ status: 'signed', reSignRequired: false });
  });

  // ------------------------------------------------------------------ sweep and unconfigured wording
  it('expires unused links in the background sweep and tells whoever sent them', async () => {
    const j = await newJob();
    await signProfessionals(j.jobId);
    await sendLink(j.jobId, j.customerEmail);
    await t.db.systemTx((tx) =>
      tx.update(signatureRequests).set({ expiresAt: new Date(Date.now() - 60_000) }).where(and(eq(signatureRequests.jobId, j.jobId), eq(signatureRequests.signerRole, 'customer'), eq(signatureRequests.status, 'sent'))),
    );
    const result = await t.app.get(SignaturesJobs).sweep();
    expect(result.failed).toBe(0);
    const card = (await get(`/jobs/${j.jobId}/signatures`).expect(200)).body.cards.find((c: any) => c.role === 'customer');
    expect(card).toMatchObject({ status: 'expired', displayStatus: 'expired' });
    const notes = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, adminUser.userId), eq(notifications.type, 'signature.link_expired'))));
    expect(notes.length).toBeGreaterThanOrEqual(1);
  });

  it('blocks a role whose declaration wording is not published (never invents wording)', async () => {
    const [designerWording] = await t.db.systemTx((tx) => tx.select().from(declarationTemplates).where(and(eq(declarationTemplates.role, 'designer'), eq(declarationTemplates.status, 'published'))));
    await t.db.systemTx((tx) => tx.update(declarationTemplates).set({ status: 'retired', retiredReason: 'Test: wording withdrawn' }).where(eq(declarationTemplates.id, designerWording!.id)));
    try {
      const j = await newJob();
      const res = await get(`/jobs/${j.jobId}/signatures`).expect(200);
      const card = res.body.cards.find((c: any) => c.role === 'designer');
      expect(card).toMatchObject({ requestId: null, wordingConfigured: false, reason: 'Declaration wording not configured' });
      expect(res.body.wording.find((w: any) => w.role === 'designer').configured).toBe(false);
      expect(res.body.waitingFor).toContain('Designer');
      const blocked = await post(`/jobs/${j.jobId}/signature-requests`, { role: 'designer' }).expect(422);
      expect(blocked.body.code).toBe('WORDING_NOT_CONFIGURED');
      const rows = await get(`/field/jobs/${j.jobId}/signatures`, zoe).expect(200);
      expect(rows.body.signers.find((r: any) => r.role === 'designer')).toMatchObject({ status: 'blocked', reason: 'Declaration wording not configured' });
    } finally {
      await t.db.systemTx((tx) => tx.update(declarationTemplates).set({ status: 'published', retiredReason: null }).where(eq(declarationTemplates.id, designerWording!.id)));
    }
  });
});
