/**
 * Message delivery (outbox topic "message.send"; BRD p12 notifications, p13 queued and retried; S17,
 * UI-11 message log): renders the published template version, escapes values in email HTML, allows
 * links only to the configured apps, sends through the file/console/log drivers, keeps a redacted
 * message_deliveries record and retries temporary failures through the outbox back-off.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { NotifierService } from '../src/core/notifications/notifier.service';
import { companies, devices, memberships, messageDeliveries, messageTemplates, messageTemplateVersions, notifications, outboxEvents, sessions, users } from '../src/database/schema';
import { CommunicationsModule } from '../src/modules/communications/communications.module';
import { DeliveryError, MAIL_TRANSPORT, type MailDriver } from '../src/modules/communications/drivers/driver.types';
import { createTestApp, TestApp } from './support/test-app';

const mailDir = mkdtempSync(join(tmpdir(), 'solara-mail-'));

async function addTemplate(
  t: TestApp,
  key: string,
  version: { title: string; body: string; smsText?: string | null; pushText?: string | null; ctaLabel?: string | null },
  published = true,
): Promise<void> {
  const templateId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.insert(messageTemplates).values({ id: templateId, key, name: key, audience: 'company_staff', allowedVariables: [] });
    await tx.insert(messageTemplateVersions).values({
      templateId,
      versionNo: 1,
      status: published ? 'published' : 'draft',
      ...version,
      changeNote: published ? 'Initial version' : null,
      publishedAt: published ? new Date() : null,
      publishedBy: published ? randomUUID() : null,
    });
  });
}

describe('communications: message.send delivery', () => {
  let t: TestApp;
  let notifier: NotifierService;
  let companyId: string;
  let avaId: string;
  let noMobileId: string;

  const deliveries = () => t.db.systemTx((tx) => tx.select().from(messageDeliveries).orderBy(messageDeliveries.queuedAt));
  const lastDelivery = async () => (await deliveries()).at(-1)!;
  const send = (input: Parameters<NotifierService['message']>[0]) => t.db.systemTx((tx) => notifier.message(input, tx));

  beforeAll(async () => {
    t = await createTestApp({ modules: [CommunicationsModule], env: { MAIL_DRIVER: 'file', MAIL_FILE_DIR: mailDir } });
    notifier = t.app.get(NotifierService);
    companyId = randomUUID();
    avaId = randomUUID();
    noMobileId = randomUUID();
    await t.db.systemTx(async (tx) => {
      await tx.insert(companies).values({ id: companyId, code: 'T-COMMS', legalName: 'Bayline Solar Pty Ltd', tradingName: 'Bayline Solar', status: 'active' });
      await tx.insert(users).values([
        { id: avaId, email: 'ava.cooper@example.test', mobile: '+61412345821', firstName: 'Ava', lastName: 'Cooper', status: 'active' },
        { id: noMobileId, email: 'no.mobile@example.test', firstName: 'Nia', lastName: 'Lee', status: 'active' },
      ]);
      const membershipId = randomUUID();
      await tx.insert(memberships).values({ id: membershipId, companyId, userId: avaId, status: 'active', webAccess: true, appAccess: true });
      const [device] = await tx
        .insert(devices)
        .values({ userId: avaId, companyId, membershipId, installationId: 'install-1', platform: 'android', pushToken: 'push-token-1' })
        .returning({ id: devices.id });
      await tx.insert(sessions).values({
        userId: avaId,
        surface: 'field',
        client: 'android',
        companyId,
        membershipId,
        deviceId: device!.id,
        refreshTokenHash: 'push-test-session',
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    });
    await addTemplate(t, 'test.invitation', {
      title: '{{inviterName}} invited you to {{companyName}}',
      body: 'Hi {{firstName}},\n\n{{inviterName}} invited you to join {{companyName}}. Your code is {{code}}.\n\nOpen {{webUrl}} to accept.',
      smsText: '{{companyName}} invitation code: {{code}}',
      pushText: 'New assignment for {{companyName}}',
      ctaLabel: 'Accept invitation',
    });
    await addTemplate(t, 'test.draft_only', { title: 'Draft', body: 'Draft body' }, false);
  });

  afterAll(async () => {
    await t?.close();
    rmSync(mailDir, { recursive: true, force: true });
  });

  it('renders the published version into .eml and .html files and logs a redacted delivery', async () => {
    await send({
      channel: 'email',
      to: { userId: avaId },
      templateKey: 'test.invitation',
      companyId,
      variables: { inviterName: 'Lena <b>Ng</b>', companyName: 'Bayline Solar', code: '481220', webUrl: 'http://localhost:5173/invitations/tok123' },
      relatedEntityType: 'invitation',
      relatedEntityId: randomUUID(),
    });
    await t.drainOutbox();

    const d = await lastDelivery();
    expect(d).toMatchObject({
      reference: expect.stringMatching(/^MSG-\d{3,}$/),
      companyId,
      channel: 'email',
      status: 'sent',
      provider: 'file',
      recipientType: 'company_user',
      recipientUserId: avaId,
      recipientMasked: 'a•••@example.test',
      templateKey: 'test.invitation',
      attempts: 1,
      relatedEntityType: 'invitation',
    });
    expect(d.recipientHash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.sentAt).toBeInstanceOf(Date);
    // The logged subject keeps the company but not the inviter's name.
    expect(d.subject).toBe('••• invited you to Bayline Solar');
    expect(JSON.stringify(d)).not.toContain('ava.cooper@example.test');
    expect(JSON.stringify(d)).not.toContain('481220');

    const files = readdirSync(mailDir).filter((f) => f.includes(d.reference));
    expect(files.sort()).toEqual([expect.stringMatching(/\.eml$/), expect.stringMatching(/\.html$/)]);
    const html = readFileSync(join(mailDir, files.find((f) => f.endsWith('.html'))!), 'utf8');
    expect(html).toContain('Lena &lt;b&gt;Ng&lt;/b&gt; invited you to join Bayline Solar. Your code is 481220.');
    expect(html).not.toContain('<b>Ng</b>');
    expect(html).toContain('<a href="http://localhost:5173/invitations/tok123"');
    expect(html).toContain('Accept invitation</a>');
    const eml = readFileSync(join(mailDir, files.find((f) => f.endsWith('.eml'))!), 'utf8');
    expect(eml).toMatch(/^To: Ava Cooper <ava\.cooper@example\.test>/m);
    expect(eml).toContain(`X-Solara-Reference: ${d.reference}`);
  });

  it('never sends a link outside the configured app URLs', async () => {
    const before = readdirSync(mailDir).length;
    await send({ channel: 'email', to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar', webUrl: 'https://phish.example/invite' } });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ status: 'failed', lastErrorCode: 'LINK_NOT_ALLOWED', failedAt: expect.any(Date) });
    expect(readdirSync(mailDir)).toHaveLength(before);
  });

  it('fails without a published template version and cancels when the person has no address for the channel', async () => {
    await send({ channel: 'email', to: { userId: avaId }, templateKey: 'test.draft_only', companyId, variables: {} });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ status: 'failed', lastErrorCode: 'TEMPLATE_UNAVAILABLE' });

    await send({ channel: 'sms', to: { userId: noMobileId }, templateKey: 'test.invitation', companyId: null, variables: { code: '1' } });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({
      status: 'cancelled',
      lastErrorCode: 'NO_RECIPIENT_ADDRESS',
      recipientType: 'platform_user',
      recipientMasked: 'No mobile number',
      cancelReason: expect.stringContaining('no mobile number'),
    });
  });

  it('sends no push to a phone whose user has signed out', async () => {
    const push = { channel: 'push' as const, to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar', inviterName: 'Nina', code: '1' } };
    const revoke = (values: { revokedAt: Date | null; revokedReason: 'sign_out' | null }) =>
      t.db.systemTx((tx) => tx.update(sessions).set(values).where(eq(sessions.refreshTokenHash, 'push-test-session')));
    await revoke({ revokedAt: new Date(), revokedReason: 'sign_out' });
    await send(push);
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ channel: 'push', recipientMasked: 'No registered device' });
    expect((await lastDelivery()).status).not.toBe('sent');
    await revoke({ revokedAt: null, revokedReason: null });
  });

  it('sends SMS and push through the console and log drivers', async () => {
    await send({ channel: 'sms', to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar', code: '481220' } });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ channel: 'sms', status: 'sent', provider: 'console', recipientMasked: '+61 4•• ••• 821' });

    await send({ channel: 'push', to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar' } });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ channel: 'push', status: 'sent', provider: 'log', recipientType: 'field_user', recipientMasked: '1 device' });
  });

  it('delivers to an external address (customer) without a user account', async () => {
    await send({ channel: 'email', to: { email: 'Amelia.Park@Example.test', name: 'Amelia Park' }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar' } });
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ status: 'sent', recipientType: 'external', recipientUserId: null, recipientMasked: 'a•••@example.test' });
  });

  it('retries a temporary failure with the outbox back-off and never resends a sent message', async () => {
    const mail = t.app.get<MailDriver>(MAIL_TRANSPORT);
    const spy = jest.spyOn(mail, 'send').mockRejectedValueOnce(new DeliveryError('SMTP_ECONNREFUSED', 'connect ECONNREFUSED 10.0.0.1:587 for ava.cooper@example.test'));
    await send({ channel: 'email', to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: { companyName: 'Bayline Solar' }, dedupeKey: 'retry-test' });
    await t.drainOutbox();

    const failed = await lastDelivery();
    expect(failed).toMatchObject({ status: 'retry', attempts: 1, lastErrorCode: 'SMTP_ECONNREFUSED', nextAttemptAt: expect.any(Date) });
    expect(failed.lastError).not.toContain('ava.cooper@example.test');
    const [event] = await t.db.systemTx((tx) => tx.select().from(outboxEvents).where(eq(outboxEvents.dedupeKey, 'retry-test')));
    expect(event.status).toBe('pending');
    expect(event.availableAt.getTime()).toBeGreaterThan(Date.now() + 20_000);

    // The back-off has elapsed.
    await t.db.systemTx((tx) => tx.update(outboxEvents).set({ availableAt: new Date(Date.now() - 1000) }).where(eq(outboxEvents.id, event.id)));
    await t.drainOutbox();
    const sent = (await deliveries()).find((d) => d.id === failed.id)!;
    expect(sent).toMatchObject({ status: 'sent', attempts: 2, reference: failed.reference, lastErrorCode: null });
    expect(spy).toHaveBeenCalledTimes(2);

    // A re-delivered event for a sent message does not send again.
    await t.db.systemTx((tx) => tx.update(outboxEvents).set({ status: 'pending', availableAt: new Date(Date.now() - 1000) }).where(eq(outboxEvents.id, event.id)));
    await t.drainOutbox();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('marks the delivery failed after the last attempt', async () => {
    const mail = t.app.get<MailDriver>(MAIL_TRANSPORT);
    const spy = jest.spyOn(mail, 'send').mockRejectedValue(new DeliveryError('SMTP_ETIMEDOUT', 'timeout'));
    await t.db.systemTx((tx) =>
      t.app.get(NotifierService).message({ channel: 'email', to: { userId: avaId }, templateKey: 'test.invitation', companyId, variables: {}, dedupeKey: 'final-test' }, tx),
    );
    await t.db.systemTx((tx) => tx.update(outboxEvents).set({ maxAttempts: 1 }).where(eq(outboxEvents.dedupeKey, 'final-test')));
    await t.drainOutbox();
    expect(await lastDelivery()).toMatchObject({ status: 'failed', lastErrorCode: 'SMTP_ETIMEDOUT', failedAt: expect.any(Date), nextAttemptAt: null });
    const [event] = await t.db.systemTx((tx) => tx.select().from(outboxEvents).where(eq(outboxEvents.dedupeKey, 'final-test')));
    expect(event.status).toBe('failed');
    spy.mockRestore();
  });

  it('delivers the channels requested by NotifierService.notify() alongside the in-app item', async () => {
    await t.db.systemTx((tx) =>
      notifier.notify(
        {
          userIds: [avaId],
          companyId,
          type: 'invitation.accepted',
          title: 'Invitation accepted',
          body: 'Bayline Solar',
          channels: ['email', 'push'],
          templateKey: 'test.invitation',
          variables: { companyName: 'Bayline Solar' },
        },
        tx,
      ),
    );
    await t.drainOutbox();
    const [{ n }] = await t.db.systemTx((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(notifications).where(eq(notifications.userId, avaId)));
    expect(Number(n)).toBe(1);
    const recent = (await deliveries()).slice(-2);
    expect(recent.map((d) => [d.channel, d.status])).toEqual([
      ['email', 'sent'],
      ['push', 'sent'],
    ]);
  });

  it('keeps delivery records out of other tenants’ reach (RLS)', async () => {
    const other = randomUUID();
    await t.db.systemTx((tx) => tx.insert(companies).values({ id: other, code: 'T-COMMS2', legalName: 'Grove Energy Pty Ltd', tradingName: 'Grove Energy', status: 'active' }));
    expect(await t.db.tenantTx(other, (tx) => tx.select().from(messageDeliveries))).toHaveLength(0);
    expect((await t.db.tenantTx(companyId, (tx) => tx.select().from(messageDeliveries))).length).toBeGreaterThan(0);
  });
});
