/**
 * Demo payments data (S15, UI-05): the sandbox gateway (merchant demo_au_018, sandbox simulator) and one
 * unmatched provider event waiting in the "Needs attention" queue. The API key is a sandbox-only demo
 * value sealed with ENCRYPTION_KEY; the webhook signing key is a reference to the deployment's
 * PAYMENTS_SANDBOX_WEBHOOK_SECRET. The configuration is left "untested": run "Test connection" in S15.
 * Payments and refunds themselves come from billing (checkout) once demo jobs exist.
 */
import { and, eq, sql } from 'drizzle-orm';
import { integrationSettings, paymentWebhookEvents, reconciliationItems } from '../../../database/schema';
import type { DemoSeeder } from '../../../database/seed/demo';
import { sha256Hex } from '../../../common/utils/crypto';
import { rowsOf } from '../../../database/rows';
import { RECONCILIATION_COUNTER } from '../reconciliation-items';
import { envSecretRef, last4, sealSecret } from '../secrets';

const DEMO_MERCHANT = 'demo_au_018';
/** Sandbox simulator key (not a real credential: the simulator accepts any "sbx_" key). */
const DEMO_SANDBOX_KEY = 'sbx_demo_au_018_5321';
const DEMO_EVENT_ID = 'evt_sbx_demo_unmatched_9832';

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'payments.sandbox_gateway',
    order: 1400,
    run: async (ctx) => {
      const { tx } = ctx;
      const [existing] = await tx
        .select({ id: integrationSettings.id })
        .from(integrationSettings)
        .where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.mode, 'sandbox')))
        .limit(1);
      if (!existing) {
        const signing = process.env.PAYMENTS_SANDBOX_WEBHOOK_SECRET ?? 'sandbox-webhook-secret-change-me';
        const [active] = await tx.select({ id: integrationSettings.id }).from(integrationSettings).where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.isActive, true))).limit(1);
        await tx.insert(integrationSettings).values({
          kind: 'payments',
          mode: 'sandbox',
          provider: 'sandbox',
          enabled: true,
          isActive: !active,
          config: { merchantId: DEMO_MERCHANT, currency: 'AUD', callbackPath: '/webhooks/payment' },
          secretRefs: { apiKey: sealSecret(DEMO_SANDBOX_KEY), webhookSigningKey: envSecretRef('PAYMENTS_SANDBOX_WEBHOOK_SECRET') },
          secretLast4: { apiKey: last4(DEMO_SANDBOX_KEY), webhookSigningKey: last4(signing) },
          status: 'untested',
          webhookSignatureStatus: 'not_received',
          updatedBy: await ctx.userId('ava@example.test'),
        });
      }

      const [event] = await tx.select({ id: paymentWebhookEvents.id }).from(paymentWebhookEvents).where(and(eq(paymentWebhookEvents.provider, 'sandbox'), eq(paymentWebhookEvents.providerEventId, DEMO_EVENT_ID))).limit(1);
      if (!event) {
        const payload = { id: DEMO_EVENT_ID, type: 'checkout.completed', mode: 'sandbox', merchantId: DEMO_MERCHANT, data: { paymentIntentId: 'pi_sbx_demo_9832', amountCents: 2600, currency: 'AUD' } };
        const receivedAt = new Date(Date.now() - 3 * 3_600_000);
        const [row] = await tx
          .insert(paymentWebhookEvents)
          .values({
            provider: 'sandbox',
            mode: 'sandbox',
            providerEventId: DEMO_EVENT_ID,
            eventType: 'checkout.completed',
            signatureValid: true,
            providerCreatedAt: receivedAt,
            payloadSha256: sha256Hex(JSON.stringify(payload)),
            payload,
            providerPaymentId: 'pi_sbx_demo_9832',
            merchantId: DEMO_MERCHANT,
            amountCents: 2600,
            currency: 'AUD',
            status: 'unmatched',
            error: 'No payment matches this provider payment.',
            receivedAt,
            processedAt: receivedAt,
          })
          .returning({ id: paymentWebhookEvents.id });
        const [{ value }] = rowsOf<{ value: number | string }>(await tx.execute(sql`select next_reference(${RECONCILIATION_COUNTER}, 'REC', 1) as value`));
        await tx.insert(reconciliationItems).values({
          reference: `REC-${String(value).padStart(4, '0')}`,
          provider: 'sandbox',
          mode: 'sandbox',
          providerReference: 'pi_sbx_demo_9832',
          reason: 'unmatched',
          webhookEventId: row.id,
          amountCents: 2600,
          currency: 'AUD',
          details: { merchantId: DEMO_MERCHANT, providerStatus: 'checkout.completed', note: 'Demo: a payment from an old checkout link with no matching billing event.' },
        });
      }
      ctx.log(`  payments: sandbox gateway ${DEMO_MERCHANT} (untested), 1 unmatched provider event`);
    },
  },
];
