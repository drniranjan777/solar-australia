/**
 * Demo S17 provider settings. ILLUSTRATIVE: sandbox email and SMS identities so the Email & SMS screen
 * opens with a configured sender ("{company} via Solara", jobs@example.test, sender ID "Solara").
 * The sandbox environment never overrides the deployment mail transport (MAIL_DRIVER / SMTP_HOST), and
 * the stored key is a fake value sealed with ENCRYPTION_KEY so the screen can show "ending 4281".
 * Rows are inserted once and never overwritten.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { encryptSecret } from '../../../common/utils/crypto';
import { integrationSettings, type EmailProviderConfig, type SmsProviderConfig } from '../../../database/schema';
import type { DemoSeeder } from '../../../database/seed/demo';

const DEMO_EMAIL: EmailProviderConfig = {
  smtpHost: 'smtp.example.test',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  fromAddress: 'jobs@example.test',
  senderNamePattern: '{company} via Solara',
  domainStatus: 'pending',
};
const DEMO_SMS: SmsProviderConfig = { senderId: 'Solara' };
const DEMO_FAKE_KEY = 'demo-not-a-real-key-4281';

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'communications.provider_settings',
    order: 1100,
    run: async (ctx) => {
      let added = 0;
      for (const kind of ['email', 'sms'] as const) {
        const [existing] = await ctx.tx.select({ id: integrationSettings.id }).from(integrationSettings).where(and(eq(integrationSettings.kind, kind), eq(integrationSettings.isActive, true))).limit(1);
        if (existing) continue;
        await ctx.tx.insert(integrationSettings).values({
          id: randomUUID(),
          kind,
          mode: 'sandbox',
          provider: 'sandbox',
          enabled: true,
          isActive: true,
          config: (kind === 'email' ? DEMO_EMAIL : DEMO_SMS) as never,
          secretRefs: kind === 'email' ? { apiKey: `enc:${encryptSecret(DEMO_FAKE_KEY)}` } : {},
          secretLast4: kind === 'email' ? { apiKey: DEMO_FAKE_KEY.slice(-4) } : {},
          status: 'untested',
        });
        added += 1;
      }
      ctx.log(`  communications: ${added} sandbox provider settings (illustrative)`);
    },
  },
];
