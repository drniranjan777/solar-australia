/**
 * Communications platform API (S17 Email & SMS, S17-A Edit notification template, UI-11 message log;
 * BRD p5 communication, p10, p12, p13): provider settings with write-only keys (step-up, encrypted,
 * never returned), optimistic concurrency, test send to the administrator's own contact, delivery
 * rules (locked rules, channel/template checks), template drafts and publication (frozen wording),
 * live preview with variable problems, the redacted message log (filters, export) and safe manual
 * retry. Permission denial for platform users without access and for company sessions.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { integrationSettings, messageTemplates, messageTemplateVersions } from '../src/database/schema';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CommunicationsModule } from '../src/modules/communications/communications.module';
import { demoSeeders } from '../src/modules/communications/seed/demo';
import type { DemoSeedContext } from '../src/database/seed/demo';
import { authHeader, createCompany, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { auditEntries, createPlatformUserWith, deliveryById, integrationRow, seedDelivery } from './support/platform-settings';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('communications platform API (S17, S17-A, UI-11)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let viewer: SignedIn;
  let outsider: SignedIn;
  let companyAdmin: SignedIn;
  let companyA: string;
  let companyB: string;

  const get = (path: string, s: SignedIn = owner) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = owner) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const put = (path: string, body: unknown, s: SignedIn = owner) => t.http.put(`${API}${path}`).set(authHeader(s)).send(body as object);

  const settingsBody = (emailVersion: number, smsVersion: number, extra: { emailKey?: string; smsProvider?: string; smsKey?: string; port?: number; host?: string } = {}) => ({
    email: {
      smtpHost: extra.host ?? 'smtp.example.test',
      smtpPort: extra.port ?? 587,
      smtpSecurity: 'starttls',
      senderNamePattern: '{company} via Solara',
      fromAddress: 'jobs@example.test',
      ...(extra.emailKey ? { apiKey: extra.emailKey } : {}),
      rowVersion: emailVersion,
    },
    sms: { provider: extra.smsProvider ?? 'sandbox', senderId: 'Solara', ...(extra.smsKey ? { apiKey: extra.smsKey } : {}), rowVersion: smsVersion },
  });

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, CommunicationsModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Ava', lastName: 'Cooper', email: 'ava.cooper@example.test', mobile: null }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    outsider = await signIn(t, await createPlatformUserWith(t, ['platform.dashboard.read']), 'platform');
    const a = await createCompanyWithAdmin(t);
    companyA = a.company.id;
    companyAdmin = await signIn(t, a.admin, 'company');
    companyB = (await createCompany(t, { tradingName: 'Grove Energy' })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it.each([
      ['/platform/communications/settings'],
      ['/platform/communications/rules'],
      ['/platform/communications/templates/correction_request'],
      ['/platform/notification-messages'],
    ])('GET %s: 403 for a platform user without access and for a company session', async (path) => {
      expect((await get(path, outsider)).status).toBe(403);
      expect((await get(path, companyAdmin)).status).toBe(403);
    });

    it('auditors (platform.audit.read) read but cannot change anything', async () => {
      const res = await get('/platform/communications/settings', viewer).expect(200);
      expect(res.body.canManage).toBe(false);
      await put('/platform/communications/settings', settingsBody(0, 0), viewer).expect(403);
      await post('/platform/communications/test', { channel: 'email' }, viewer).expect(403);
      await put('/platform/communications/templates/correction_request/draft', { title: 'x', body: 'y', rowVersion: 0 }, viewer).expect(403);
    });
  });

  describe('provider settings and test send', () => {
    it('starts unconfigured and masks the administrator contact', async () => {
      const res = await get('/platform/communications/settings').expect(200);
      expect(res.body.email).toMatchObject({ configStatus: 'not_configured', rowVersion: 0, configured: false, apiKey: { configured: false, last4: null } });
      expect(res.body.sms).toMatchObject({ provider: 'sandbox', rowVersion: 0 });
      expect(res.body.testRecipient).toEqual({ email: 'a•••@example.test', mobile: null, pushDevices: 0 });
      expect(res.body.smsProviders.map((o: { value: string }) => o.value)).toEqual(['sandbox', 'twilio']);
      expect(res.body.canManage).toBe(true);
    });

    it('rejects invalid values with field errors', async () => {
      const res = await put('/platform/communications/settings', { ...settingsBody(0, 0, { port: 70000 }), sms: { provider: 'sandbox', senderId: 'S', rowVersion: 0 } }).expect(400);
      expect(Object.keys(res.body.fieldErrors)).toEqual(expect.arrayContaining(['email.smtpPort', 'sms.senderId']));
    });

    it('saves settings, renders the sender example and audits the change', async () => {
      const res = await put('/platform/communications/settings', settingsBody(0, 0)).expect(200);
      expect(res.body.email).toMatchObject({
        smtpHost: 'smtp.example.test',
        smtpPort: 587,
        smtpSecurity: 'starttls',
        senderNameExample: 'Bayline Solar via Solara',
        fromAddress: 'jobs@example.test',
        domainStatus: 'pending',
        configStatus: 'untested',
        environment: 'sandbox',
        configured: true,
        rowVersion: 1,
      });
      expect(res.body.sms).toMatchObject({ provider: 'sandbox', providerLabel: 'Sandbox', senderId: 'Solara', configStatus: 'untested', rowVersion: 1 });
      const [entry] = await auditEntries(t, 'communications.settings_updated');
      expect(entry!.company_id).toBeNull();
      expect(entry!.after).toMatchObject({ email: { smtpHost: 'smtp.example.test' }, sms: { provider: 'sandbox' } });
    });

    it('a stale version is refused with 409 STALE_VERSION', async () => {
      const res = await put('/platform/communications/settings', settingsBody(0, 1)).expect(409);
      expect(res.body.code).toBe('STALE_VERSION');
    });

    it('a new provider key needs step-up, is encrypted and is never returned', async () => {
      const key = 'SG.live-provider-key-4281';
      const denied = await put('/platform/communications/settings', settingsBody(1, 1, { emailKey: key }));
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('STEP_UP_REQUIRED');

      await stepUp(t, owner);
      const res = await put('/platform/communications/settings', settingsBody(1, 1, { emailKey: key })).expect(200);
      expect(res.body.email.apiKey).toEqual({ configured: true, last4: '4281' });
      expect(JSON.stringify(res.body)).not.toContain(key);
      const row = await integrationRow(t, 'email');
      expect(row!.secret_refs.apiKey).toMatch(/^enc:/);
      expect(JSON.stringify(row!.secret_refs)).not.toContain(key);
      const entries = await auditEntries(t, 'communications.settings_updated');
      expect(JSON.stringify(entries)).not.toContain(key);
      expect(entries.at(-1)!.after).toMatchObject({ secrets: { 'email.apiKey': '[changed]' } });
    });

    it('moving the stored key to another mail server needs the key again and a step-up', async () => {
      const second = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
      const noKey = await put('/platform/communications/settings', settingsBody(2, 1, { host: 'mail.collector.example.net' }), second).expect(400);
      expect(noKey.body.fieldErrors['email.apiKey']).toBeDefined();
      const port = await put('/platform/communications/settings', settingsBody(2, 1, { port: 2525 }), second).expect(400);
      expect(port.body.fieldErrors['email.apiKey']).toBeDefined();
      const noStepUp = await put('/platform/communications/settings', settingsBody(2, 1, { host: 'mail.collector.example.net', emailKey: 'SG.other-key-5555' }), second);
      expect(noStepUp.status).toBe(403);
      expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');
      expect((await get('/platform/communications/settings').expect(200)).body.email.smtpHost).toBe('smtp.example.test');
    });

    it('a real SMS provider needs its key', async () => {
      const res = await put('/platform/communications/settings', settingsBody(2, 1, { smsProvider: 'twilio' })).expect(400);
      expect(res.body.fieldErrors['sms.apiKey']).toBeDefined();
    });

    it('sends a test email to the administrator, then records the outcome on the channel', async () => {
      const res = await post('/platform/communications/test', { channel: 'email', templateKey: 'correction_request' }).expect(202);
      expect(res.body).toMatchObject({ channel: 'email', recipient: 'a•••@example.test' });
      expect(res.body.messageReference).toMatch(/^MSG-\d{3,}$/);
      const queued = await deliveryById(t, res.body.messageId);
      expect(queued).toMatchObject({ status: 'queued', isTest: true, recipientMasked: 'a•••@example.test' });

      await t.drainOutbox();
      const sent = await deliveryById(t, res.body.messageId);
      expect(sent.status).toBe('sent');
      expect(sent.attempts).toBe(1);
      const settings = await get('/platform/communications/settings').expect(200);
      expect(settings.body.email).toMatchObject({ configStatus: 'connected', lastTestResult: { ok: true, messageReference: res.body.messageReference } });
      expect((await auditEntries(t, 'communications.test_sent')).at(-1)!.entity_id).toBe(res.body.messageId);
    });

    it('refuses a test SMS without a mobile number and customer signing templates', async () => {
      const sms = await post('/platform/communications/test', { channel: 'sms', templateKey: 'correction_request' }).expect(422);
      expect(sms.body.code).toBe('NO_RECIPIENT_ADDRESS');
      const signing = await post('/platform/communications/test', { channel: 'email', templateKey: 'signature_request' }).expect(422);
      expect(signing.body.code).toBe('TEST_NOT_ALLOWED');
      await post('/platform/communications/test', { channel: 'email', templateKey: 'no_such_template' }).expect(404);
    });
  });

  describe('delivery rules', () => {
    it('lists the trigger catalogue with labels and the latest delivery state', async () => {
      const res = await get('/platform/communications/rules').expect(200);
      const byKey = Object.fromEntries(res.body.items.map((r: { triggerKey: string }) => [r.triggerKey, r]));
      expect(byKey.job_assignment).toMatchObject({ channelsLabel: 'Push and email', timingLabel: 'Immediate', lastDelivery: 'not_sent', enabled: true });
      expect(byKey.task_due).toMatchObject({ timingLabel: '1 hour before due' });
      expect(byKey.signature_reminder).toMatchObject({ channelsLabel: 'Email and SMS', timingLabel: 'Every 24 hours until signed (max 3)' });
      expect(byKey.plan_expiry_warning).toMatchObject({ timingLabel: '30, 14 and 7 days before expiry' });
      expect(byKey.correction_request).toMatchObject({ locked: true, templateName: 'Return for correction' });
    });

    it('keeps locked rules on, validates timing and channels, and audits changes', async () => {
      const rules = (await get('/platform/communications/rules')).body.items as Array<{ triggerKey: string; rowVersion: number }>;
      const version = (key: string) => rules.find((r) => r.triggerKey === key)!.rowVersion;

      const locked = await put('/platform/communications/rules/correction_request', { channels: ['push', 'email'], timing: 'immediate', enabled: false, rowVersion: version('correction_request') }).expect(422);
      expect(locked.body.code).toBe('RULE_LOCKED');

      const noHours = await put('/platform/communications/rules/task_due', { channels: ['push'], timing: 'before_due', enabled: true, rowVersion: version('task_due') }).expect(400);
      expect(noHours.body.fieldErrors.timingHours).toBeDefined();
      const wrongTiming = await put('/platform/communications/rules/task_due', { channels: ['push'], timing: 'after_professionals_sign', enabled: true, rowVersion: version('task_due') }).expect(400);
      expect(wrongTiming.body.fieldErrors.timing).toBeDefined();

      const noSms = await put('/platform/communications/rules/job_assignment', { channels: ['push', 'sms'], timing: 'immediate', enabled: true, rowVersion: version('job_assignment') }).expect(422);
      expect(noSms.body.code).toBe('TEMPLATE_CHANNEL_MISSING');

      const ok = await put('/platform/communications/rules/task_due', { channels: ['push', 'email'], timing: 'before_due', timingHours: 2, enabled: true, rowVersion: version('task_due') }).expect(200);
      expect(ok.body).toMatchObject({ channelsLabel: 'Push and email', timingLabel: '2 hours before due', rowVersion: version('task_due') + 1 });
      const stale = await put('/platform/communications/rules/task_due', { channels: ['push'], timing: 'before_due', timingHours: 1, enabled: true, rowVersion: version('task_due') }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      const [entry] = await auditEntries(t, 'communications.rule_updated');
      expect(entry!.before).toMatchObject({ timingHours: 1, channels: ['push'] });
      expect(entry!.after).toMatchObject({ timingHours: 2, channels: ['push', 'email'] });
      await put('/platform/communications/rules/unknown_rule', { channels: ['email'], timing: 'immediate', enabled: true, rowVersion: 1 }).expect(404);
    });
  });

  describe('templates', () => {
    it('shows the published version, variables with samples and the rendered preview', async () => {
      const res = await get('/platform/communications/templates/correction_request').expect(200);
      expect(res.body).toMatchObject({ key: 'correction_request', name: 'Return for correction', hasCta: true, draft: null, usedBy: ['Correction request'] });
      expect(res.body.published).toMatchObject({ versionNo: 1, status: 'published' });
      expect(res.body.variables).toEqual(expect.arrayContaining([{ name: 'recipient.first_name', token: '{{recipient.first_name}}', sample: 'Leo' }]));

      const preview = await get('/platform/communications/templates/correction_request/preview?sample=default').expect(200);
      expect(preview.body).toMatchObject({
        eyebrow: 'Return for correction',
        title: 'One battery serial is missing',
        body: 'Hi Leo, job SL-1048 has five of six battery serials. Open the task to check module 06.',
        ctaLabel: 'Review task',
        channelsLabel: 'App notification and email',
        personalData: false,
        source: 'published',
        problems: [],
      });
    });

    it('lists variable problems in the live preview without storing anything', async () => {
      const res = await post('/platform/communications/templates/correction_request/preview', {
        draft: { title: '{{issue.title}}', body: 'Hi {{customer.first_name}}, see {{mystery.value}} and {issue.item}. {{signing.link}}' },
      }).expect(200);
      const messages = res.body.problems.map((p: { message: string }) => p.message);
      expect(messages).toEqual(
        expect.arrayContaining([
          '{{customer.first_name}} is not allowed in this template',
          'Unknown variable {{mystery.value}}',
          'Write variables with double braces, for example {{issue.item}}.',
          'Signing links can only be added to customer signature messages.',
        ]),
      );
      expect(res.body.source).toBe('unsaved');
      expect((await get('/platform/communications/templates/correction_request')).body.draft).toBeNull();
    });

    it('saves a draft from the published wording, refuses bad variables and stale drafts, then publishes', async () => {
      const bad = await put('/platform/communications/templates/correction_request/draft', { title: 'x', body: 'Hi {{customer.first_name}}', rowVersion: 0 }).expect(400);
      expect(bad.body.fieldErrors.body).toEqual(['{{customer.first_name}} is not allowed in this template']);

      const content = {
        title: '{{issue.title}} on {{job.number}}',
        body: 'Hi {{recipient.first_name}}, job {{job.number}} has {{issue.summary}}. Please check {{issue.item}} today.',
        pushText: '{{job.number}}: {{issue.title}}.',
        ctaLabel: 'Review task',
      };
      const draft = await put('/platform/communications/templates/correction_request/draft', { ...content, rowVersion: 0 }).expect(200);
      expect(draft.body.draft).toMatchObject({ versionNo: 2, status: 'draft', title: content.title, authorName: 'Ava Cooper', rowVersion: 1 });
      expect(draft.body.published.versionNo).toBe(1);

      await put('/platform/communications/templates/correction_request/draft', { ...content, rowVersion: 0 }).expect(409);
      const edited = await put('/platform/communications/templates/correction_request/draft', { ...content, body: `${content.body} Thanks.`, rowVersion: 1 }).expect(200);
      expect(edited.body.draft.rowVersion).toBe(2);

      const preview = await get('/platform/communications/templates/correction_request/preview').expect(200);
      expect(preview.body).toMatchObject({ source: 'draft', versionNo: 2, title: 'One battery serial is missing on SL-1048' });

      const noNote = await post('/platform/communications/templates/correction_request/publish', { changeNote: '', rowVersion: 2 }).expect(400);
      expect(noNote.body.fieldErrors.changeNote).toBeDefined();
      const published = await post('/platform/communications/templates/correction_request/publish', { changeNote: 'Ask for same-day checks', rowVersion: 2 }).expect(200);
      expect(published.body.published).toMatchObject({ versionNo: 2, changeNote: 'Ask for same-day checks', publishedByName: 'Ava Cooper' });
      expect(published.body.draft).toBeNull();

      const versions = await t.db.systemTx((tx) =>
        tx
          .select({ no: messageTemplateVersions.versionNo, status: messageTemplateVersions.status })
          .from(messageTemplateVersions)
          .innerJoin(messageTemplates, eq(messageTemplates.id, messageTemplateVersions.templateId))
          .where(eq(messageTemplates.key, 'correction_request')),
      );
      expect(versions.sort((a, b) => a.no - b.no)).toEqual([
        { no: 1, status: 'archived' },
        { no: 2, status: 'published' },
      ]);
      // Published wording is frozen by the database.
      await expect(t.db.systemTx((tx) => tx.execute(sql`update message_template_versions set body = 'changed' where status = 'published' and version_no = 2`))).rejects.toThrow();
      expect((await auditEntries(t, 'communications.template_published')).at(-1)!.reason).toBe('Ask for same-day checks');
    });

    it('requires SMS text when a rule sends the template by SMS, and can discard a draft', async () => {
      const detail = (await get('/platform/communications/templates/signature_reminder')).body;
      expect(detail.channels).toEqual(['email', 'sms']);
      const draft = await put('/platform/communications/templates/signature_reminder/draft', {
        title: detail.published.title,
        body: detail.published.body,
        smsText: '',
        rowVersion: 0,
      }).expect(200);
      const res = await post('/platform/communications/templates/signature_reminder/publish', { changeNote: 'Drop SMS', rowVersion: draft.body.draft.rowVersion }).expect(400);
      expect(res.body.fieldErrors.smsText).toBeDefined();
      const discarded = await t.http
        .delete(`${API}/platform/communications/templates/signature_reminder/draft?rowVersion=${draft.body.draft.rowVersion}`)
        .set(authHeader(owner))
        .expect(200);
      expect(discarded.body.draft).toBeNull();
    });
  });

  describe('message log and retry', () => {
    let failedA: string;
    let deliveredB: string;
    let purged: string;

    beforeAll(async () => {
      failedA = (await seedDelivery(t, {
          reference: 'MSG-921',
          companyId: companyA,
          channel: 'sms',
          status: 'failed',
          subject: 'SMS reminder',
          templateKey: 'auth.invitation',
          triggerKey: 'user_invitation',
          payload: { channel: 'sms', to: { mobile: '+61412345821' }, templateKey: 'auth.invitation', variables: { inviterName: 'Nina', companyName: 'Bayline Solar', code: '123456', expiresAt: 'soon' } },
        })).id;
      deliveredB = (await seedDelivery(t, { reference: 'MSG-918', companyId: companyB, status: 'delivered', subject: 'Evidence review required' })).id;
      purged = (
        await seedDelivery(t, {
          reference: 'MSG-915',
          companyId: null,
          status: 'failed',
          templateKey: 'auth.invitation',
          triggerKey: null,
          subject: 'Invitation',
          payload: { channel: 'email', to: { email: 'x@example.test' }, templateKey: 'auth.invitation', variables: {}, sealedPurged: true },
          outboxStatus: 'done',
        })
      ).id;
    });

    it('lists redacted messages of every company with filters and search', async () => {
      const all = await get('/platform/notification-messages').expect(200);
      const refs = all.body.items.map((m: { reference: string }) => m.reference);
      expect(refs).toEqual(expect.arrayContaining(['MSG-921', 'MSG-918', 'MSG-915']));
      // Test messages stay out of the log unless asked for.
      expect(all.body.items.every((m: { isTest: boolean }) => !m.isTest)).toBe(true);
      const failed = all.body.items.find((m: { reference: string }) => m.reference === 'MSG-921');
      expect(failed).toMatchObject({ companyName: expect.any(String), channel: 'sms', recipientMasked: '+61 4•• ••• 821', status: 'failed', canRetry: true, triggerName: 'User invitation' });
      expect(JSON.stringify(all.body)).not.toContain('+61412345821');

      const byCompany = await get(`/platform/notification-messages?companyId=${companyB}`).expect(200);
      expect(byCompany.body.items.map((m: { reference: string }) => m.reference)).toEqual(['MSG-918']);
      const platformOnly = await get('/platform/notification-messages?companyId=platform').expect(200);
      expect(platformOnly.body.items.map((m: { reference: string }) => m.reference)).toEqual(['MSG-915']);
      const byStatus = await get('/platform/notification-messages?status=delivered').expect(200);
      expect(byStatus.body.items.map((m: { reference: string }) => m.reference)).toEqual(['MSG-918']);
      const search = await get('/platform/notification-messages?q=Grove').expect(200);
      expect(search.body.items.map((m: { reference: string }) => m.reference)).toEqual(['MSG-918']);
      const tests = await get('/platform/notification-messages?includeTests=true&channel=email&companyId=platform').expect(200);
      expect(tests.body.items.some((m: { isTest: boolean }) => m.isTest)).toBe(true);

      const options = await get('/platform/notification-messages/options').expect(200);
      expect(options.body.companies[0]).toEqual({ value: 'platform', label: 'Platform messages' });
      expect(options.body.companies.map((c: { label: string }) => c.label)).toContain('Grove Energy');

      const viewerList = await get('/platform/notification-messages', viewer).expect(200);
      expect(viewerList.body.items.every((m: { canRetry: boolean }) => !m.canRetry)).toBe(true);
    });

    it('exports the redacted log as CSV and audits the export', async () => {
      const res = await get('/platform/notification-messages/export?status=failed').expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      const text = res.text;
      expect(text.charCodeAt(0)).toBe(0xfeff);
      expect(text).toContain('MSG-921');
      expect(text).not.toContain('MSG-918');
      expect(text).toContain('+61 4•• ••• 821');
      expect(text).not.toContain('+61412345821');
      expect((await auditEntries(t, 'notification_messages.exported')).length).toBe(1);
    });

    it('retries a failed message only with the confirmed channel, once, and never re-sends a delivered one', async () => {
      await post(`/platform/notification-messages/${failedA}/retry`, { channelConfirmed: true }, viewer).expect(403);
      const unconfirmed = await post(`/platform/notification-messages/${failedA}/retry`, { channelConfirmed: false }).expect(400);
      expect(unconfirmed.body.fieldErrors.channelConfirmed).toBeDefined();

      const delivered = await post(`/platform/notification-messages/${deliveredB}/retry`, { channelConfirmed: true }).expect(422);
      expect(delivered.body.code).toBe('MESSAGE_ALREADY_DELIVERED');
      const secret = await post(`/platform/notification-messages/${purged}/retry`, { channelConfirmed: true }).expect(422);
      expect(secret.body.code).toBe('SECRET_EXPIRED');
      await post(`/platform/notification-messages/${randomUUID()}/retry`, { channelConfirmed: true }).expect(404);

      const res = await post(`/platform/notification-messages/${failedA}/retry`, { channelConfirmed: true }).expect(202);
      expect(res.body).toMatchObject({ reference: 'MSG-921', status: 'pending', manualRetryCount: 1 });
      // Repeating the request while the retry is queued changes nothing (idempotent per message).
      const again = await post(`/platform/notification-messages/${failedA}/retry`, { channelConfirmed: true }).expect(202);
      expect(again.body.manualRetryCount).toBe(1);
      const [entry] = await auditEntries(t, 'notifications.retry_requested');
      expect(entry).toMatchObject({ entity_id: failedA, company_id: companyA });

      await t.drainOutbox();
      const after = await deliveryById(t, failedA);
      expect(after.status).toBe('sent');
      expect(after.attempts).toBe(6);
      expect(after.manualRetryCount).toBe(1);
      const sentAgain = await post(`/platform/notification-messages/${failedA}/retry`, { channelConfirmed: true }).expect(422);
      expect(sentAgain.body.code).toBe('MESSAGE_ALREADY_DELIVERED');
    });
  });

  describe('demo seed', () => {
    it('does not overwrite provider settings that already exist', async () => {
      const before = await integrationRow(t, 'email');
      await t.db.systemTx((tx) => demoSeeders[0]!.run({ tx, log: () => undefined } as unknown as DemoSeedContext));
      const after = await integrationRow(t, 'email');
      expect(after!.id).toBe(before!.id);
      const sms = await integrationRow(t, 'sms');
      expect(sms).toBeDefined();
    });
  });

  describe('email without SMS', () => {
    beforeAll(async () => {
      await t.db.systemTx((tx) => tx.delete(integrationSettings));
    });

    it.each([[undefined], ['  ']])('saves email and leaves SMS not configured (sender ID %j)', async (senderId) => {
      const { rowVersion } = (await get('/platform/communications/settings').expect(200)).body.email;
      const res = await put('/platform/communications/settings', { ...settingsBody(rowVersion, 0), sms: { provider: 'sandbox', senderId, rowVersion: 0 } }).expect(200);
      expect(res.body.email).toMatchObject({ configured: true, configStatus: 'untested' });
      expect(res.body.sms).toMatchObject({ configured: false, configStatus: 'not_configured', senderId: null, rowVersion: 0 });
      expect(await integrationRow(t, 'sms')).toBeUndefined();
    });

    it('still needs a sender ID for a real SMS provider', async () => {
      const res = await put('/platform/communications/settings', { ...settingsBody(1, 0), sms: { provider: 'twilio', senderId: '', apiKey: 'not-a-real-key', rowVersion: 0 } }).expect(400);
      expect(Object.keys(res.body.fieldErrors)).toEqual(['sms.senderId']);
    });
  });
});
