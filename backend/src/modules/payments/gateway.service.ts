import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { StepUpService } from '../../common/auth/step-up';
import { BusinessRuleError, ConflictError, ValidationFailedError } from '../../common/errors/app-errors';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { integrationSettings, payments, releaseReadinessItems, type PaymentGatewayConfig } from '../../database/schema';
import { readSetting, userNames } from '../plans/plan-settings';
import type { SaveGatewayDto, LiveModeDto } from './dto/payments.dto';
import type { GatewayConfig, GatewayTestResult, LiveGateCheck, PaymentHealth, ProviderOption } from './dto/payments.response';
import type { PaymentMode, PaymentProvider, PaymentProviderKey, ProviderCredentials } from './providers/payment-provider';
import { ProviderRegistry } from './provider-registry';
import { envSecretRef, last4, resolveSecret, sealSecret, type EnvSecretName } from './secrets';

type IntegrationRow = typeof integrationSettings.$inferSelect;

export const CALLBACK_PATH = '/webhooks/payment';
const MERCHANT = /^[A-Za-z0-9_.-]{3,64}$/;

/** Secrets that may come from the deployment environment when none is typed into S15. */
const ENV_FALLBACK: Record<PaymentProviderKey, { apiKey: EnvSecretName | null; webhookSigningKey: EnvSecretName | null }> = {
  sandbox: { apiKey: null, webhookSigningKey: 'PAYMENTS_SANDBOX_WEBHOOK_SECRET' },
  stripe: { apiKey: 'STRIPE_SECRET_KEY', webhookSigningKey: 'STRIPE_WEBHOOK_SECRET' },
};

/** Evidence BRD p18-36 asks Finance to approve before live payments (release readiness kinds). */
export const LIVE_GATE_KINDS = [
  { kind: 'pricing_table', label: 'Approved pricing table (Finance)' },
  { kind: 'sandbox_reconciliation', label: 'Reconciled sandbox payment (Finance)' },
] as const;

/** Runtime view of one gateway configuration. */
export interface ActiveGateway {
  provider: PaymentProvider;
  mode: PaymentMode;
  credentials: ProviderCredentials;
}

/**
 * S15 payment gateway configuration per environment (integration_settings kind "payments"), connection
 * tests, health, the live-mode switch with its release gate (BRD p2, p18-36) and the credentials other
 * services use at run time. Secrets are write-only (see secrets.ts).
 */
@Injectable()
export class GatewayService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
    private readonly registry: ProviderRegistry,
  ) {}

  providers(): ProviderOption[] {
    return this.registry.available().map((p) => ({ key: p.key, label: p.label, supportsLive: p.supportsLive }));
  }

  async get(environment: PaymentMode): Promise<GatewayConfig> {
    return this.db.tx(async (tx) => this.toConfig(environment, await this.row(tx, environment)));
  }

  async save(environment: PaymentMode, dto: SaveGatewayDto): Promise<GatewayConfig> {
    const actor = RequestContext.requireActor();
    const provider = this.registry.available().find((p) => p.key === dto.providerKey);
    if (!provider) throw ValidationFailedError.field('providerKey', 'Choose a payment provider that is available in this deployment.');
    if (environment === 'live' && !provider.supportsLive) {
      throw new BusinessRuleError('PROVIDER_NOT_LIVE_CAPABLE', `${provider.label} can't process live payments. Choose a live gateway.`);
    }
    const merchantId = dto.merchantId.trim();
    if (!MERCHANT.test(merchantId)) throw ValidationFailedError.field('merchantId', 'Use 3 to 64 letters, numbers, dots, dashes or underscores.');
    const apiKey = dto.apiKey?.trim() || null;
    const webhookKey = dto.webhookSigningKey?.trim() || null;
    // Step-up when a secret changes or the live configuration is edited (S15).
    if (apiKey || webhookKey || environment === 'live') await this.stepUp.assert(actor);

    return this.db.tx(async (tx) => {
      const existing = await this.row(tx, environment);
      if (existing && dto.rowVersion !== existing.rowVersion) throw ConflictError.stale('payment gateway configuration');
      const refs: Record<string, string> = { ...(existing?.secretRefs ?? {}) };
      const tails: Record<string, string> = { ...(existing?.secretLast4 ?? {}) };
      const providerChanged = !!existing && existing.provider !== provider.key;
      const fieldErrors: Record<string, string[]> = {};
      for (const [name, typed] of [
        ['apiKey', apiKey],
        ['webhookSigningKey', webhookKey],
      ] as const) {
        if (typed) {
          if (typed.length < 8 || typed.length > 255) {
            fieldErrors[name] = ['Enter the full key (8 to 255 characters).'];
            continue;
          }
          refs[name] = sealSecret(typed);
          tails[name] = last4(typed);
        } else if (!refs[name] || providerChanged || !resolveSecret(refs[name])) {
          const fallback = ENV_FALLBACK[provider.key][name];
          const value = fallback ? resolveSecret(envSecretRef(fallback)) : null;
          if (fallback && value) {
            refs[name] = envSecretRef(fallback);
            tails[name] = last4(value);
          } else {
            fieldErrors[name] = [name === 'apiKey' ? 'Enter the API key.' : 'Enter the webhook signing key.'];
          }
        }
      }
      if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors, 'Enter the gateway keys before saving.');

      const configValue: PaymentGatewayConfig = { merchantId, currency: 'AUD', callbackPath: CALLBACK_PATH };
      const now = new Date();
      let saved: IntegrationRow;
      if (existing) {
        const [row] = await tx
          .update(integrationSettings)
          .set({
            provider: provider.key,
            enabled: true,
            config: configValue,
            secretRefs: refs,
            secretLast4: tails,
            status: 'untested',
            lastTestResult: null,
            webhookSignatureStatus: existing.provider === provider.key ? existing.webhookSignatureStatus : 'not_received',
            updatedBy: actor.userId,
            updatedAt: now,
            rowVersion: sql`${integrationSettings.rowVersion} + 1`,
          })
          .where(and(eq(integrationSettings.id, existing.id), eq(integrationSettings.rowVersion, existing.rowVersion)))
          .returning();
        if (!row) throw ConflictError.stale('payment gateway configuration');
        saved = row;
      } else {
        // The first sandbox configuration becomes the active environment; live is only ever switched on explicitly.
        const [active] = await tx.select({ id: integrationSettings.id }).from(integrationSettings).where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.isActive, true))).limit(1);
        const [row] = await tx
          .insert(integrationSettings)
          .values({
            kind: 'payments',
            mode: environment,
            provider: provider.key,
            enabled: true,
            isActive: environment === 'sandbox' && !active,
            config: configValue,
            secretRefs: refs,
            secretLast4: tails,
            status: 'untested',
            webhookSignatureStatus: 'not_received',
            updatedBy: actor.userId,
          })
          .returning();
        saved = row;
      }
      const changed = (name: string) => (refs[name] !== existing?.secretRefs?.[name] ? '[changed]' : undefined);
      await this.audit.record(
        {
          action: 'payments.gateway_updated',
          entityType: 'integration_settings',
          entityId: saved.id,
          companyId: null,
          summary: `Saved the ${environment} payment gateway (${provider.label}, merchant ${merchantId}).`,
          before: existing ? { provider: existing.provider, merchantId: (existing.config as PaymentGatewayConfig).merchantId ?? null, status: existing.status } : null,
          after: { provider: provider.key, merchantId, status: 'untested', apiKeyChange: changed('apiKey'), webhookKeyChange: changed('webhookSigningKey') },
        },
        tx,
      );
      return this.toConfig(environment, saved);
    });
  }

  /**
   * S15 "Test connection": authenticated provider check with the saved values, then (when the adapter
   * supports it) a signed test webhook through the real webhook path. Records the result.
   */
  async test(environment: PaymentMode, signedPing: (gateway: ActiveGateway) => Promise<boolean>): Promise<GatewayTestResult> {
    const row = await this.db.tx((tx) => this.row(tx, environment));
    if (!row || row.status === 'not_configured') throw new BusinessRuleError('GATEWAY_NOT_CONFIGURED', 'Save settings before testing.');
    const gateway = this.gatewayFor(row);
    const result = gateway ? await gateway.provider.testConnection(gateway.credentials) : { ok: false, message: 'The saved provider is not available in this deployment.', latencyMs: 0 };
    let webhookVerified: boolean | null = null;
    if (result.ok && gateway && gateway.provider.key === 'sandbox') {
      webhookVerified = await signedPing(gateway).catch(() => false);
      if (!webhookVerified) {
        result.ok = false;
        result.message = 'The connection works, but the signed test webhook was rejected. Check the webhook signing key.';
      }
    }
    const testedAt = new Date();
    const actor = RequestContext.requireActor();
    await this.db.tx(async (tx) => {
      await tx
        .update(integrationSettings)
        .set({
          status: result.ok ? 'connected' : 'error',
          lastTestedAt: testedAt,
          testedBy: actor.userId,
          lastTestResult: { ok: result.ok, message: result.message, latencyMs: result.latencyMs },
          lastErrorRedacted: result.ok ? null : result.message,
          updatedAt: testedAt,
        })
        .where(eq(integrationSettings.id, row.id));
      await this.audit.record(
        {
          action: 'payments.gateway_tested',
          entityType: 'integration_settings',
          entityId: row.id,
          companyId: null,
          summary: `Tested the ${environment} payment gateway: ${result.ok ? 'passed' : 'failed'}.`,
          after: { result: result.ok ? 'passed' : 'failed', message: result.message, webhookVerified },
        },
        tx,
      );
    });
    return { result: result.ok ? 'passed' : 'failed', message: result.message, testedAt: testedAt.toISOString(), webhookVerified };
  }

  async health(): Promise<PaymentHealth> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(integrationSettings).where(eq(integrationSettings.kind, 'payments'));
      const active = rows.find((r) => r.isActive) ?? null;
      const live = rows.find((r) => r.mode === 'live') ?? null;
      const [unmatched] = rowsOf<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from reconciliation_items where status = 'open' and reason in ('unmatched', 'amount_mismatch')`),
      );
      const names = await userNames(tx, [live?.activatedBy]);
      const shown = active ?? rows.find((r) => r.mode === 'sandbox') ?? null;
      return {
        configured: rows.some((r) => r.status !== 'not_configured'),
        activeEnvironment: active?.mode ?? null,
        providerKey: shown?.provider ?? null,
        providerLabel: shown ? (this.registry.get(shown.provider)?.label ?? shown.provider) : null,
        configStatus: shown?.status ?? 'not_configured',
        webhookSignature: shown?.webhookSignatureStatus ?? 'not_received',
        lastWebhookAt: shown?.lastWebhookAt?.toISOString() ?? null,
        lastTestAt: shown?.lastTestedAt?.toISOString() ?? null,
        lastTestResult: shown?.lastTestResult ? { ok: shown.lastTestResult.ok, message: shown.lastTestResult.message } : null,
        unmatchedEvents: Number(unmatched?.n ?? 0),
        liveEnabled: !!live?.isActive,
        liveConfigured: !!live && live.status !== 'not_configured',
        liveConfigTested: live?.status === 'connected',
        liveActivatedAt: live?.isActive ? (live.activatedAt?.toISOString() ?? null) : null,
        liveActivatedBy: live?.isActive && live.activatedBy ? { id: live.activatedBy, name: names.get(live.activatedBy) ?? 'Former user' } : null,
        liveGate: await this.liveGate(tx),
      };
    });
  }

  /** POST /platform/payments/live-mode (step-up checked by the route). */
  async setLiveMode(dto: LiveModeDto): Promise<PaymentHealth> {
    const actor = RequestContext.requireActor();
    await this.db.tx(async (tx) => {
      const rows = await tx.select().from(integrationSettings).where(eq(integrationSettings.kind, 'payments')).for('update');
      const live = rows.find((r) => r.mode === 'live');
      const sandbox = rows.find((r) => r.mode === 'sandbox');
      const now = new Date();
      if (dto.enabled) {
        if (!dto.releaseGateConfirmed) throw ValidationFailedError.field('releaseGateConfirmed', 'Confirm that the release gate is approved.');
        if (!live || live.status !== 'connected') {
          throw new BusinessRuleError('LIVE_CONFIG_NOT_TESTED', 'Save the live configuration and pass a connection test before enabling live payments.');
        }
        if (!this.registry.get(live.provider)?.supportsLive) throw new BusinessRuleError('PROVIDER_NOT_LIVE_CAPABLE', 'The live configuration uses a provider that cannot take real payments.');
        const gate = await this.liveGate(tx);
        if (!gate.satisfied) {
          throw new BusinessRuleError(
            'RELEASE_GATE_NOT_APPROVED',
            `Live payments need approved release readiness items: ${gate.items.filter((i) => !i.satisfied).map((i) => i.label).join('; ')}.`,
            { missing: gate.items.filter((i) => !i.satisfied).map((i) => i.kind) },
          );
        }
        if (live.isActive) throw new ConflictError('LIVE_ALREADY_ENABLED', 'Live payments are already enabled.');
        for (const r of rows.filter((x) => x.isActive)) {
          await tx.update(integrationSettings).set({ isActive: false, deactivatedAt: now, deactivatedBy: actor.userId, deactivationReason: dto.reason, updatedAt: now }).where(eq(integrationSettings.id, r.id));
        }
        await tx
          .update(integrationSettings)
          .set({ isActive: true, activatedAt: now, activatedBy: actor.userId, activationReason: dto.reason, releaseGateConfirmedAt: now, updatedBy: actor.userId, updatedAt: now })
          .where(eq(integrationSettings.id, live.id));
        await this.audit.record(
          { action: 'payments.live_enabled', entityType: 'integration_settings', entityId: live.id, companyId: null, summary: 'Enabled live payments.', before: { activeEnvironment: 'sandbox' }, after: { activeEnvironment: 'live', releaseGateConfirmed: true }, reason: dto.reason },
          tx,
        );
      } else {
        if (!live?.isActive) throw new ConflictError('LIVE_NOT_ENABLED', 'Live payments are not enabled.');
        await tx
          .update(integrationSettings)
          .set({ isActive: false, deactivatedAt: now, deactivatedBy: actor.userId, deactivationReason: dto.reason, updatedBy: actor.userId, updatedAt: now })
          .where(eq(integrationSettings.id, live.id));
        if (sandbox) await tx.update(integrationSettings).set({ isActive: true, activatedAt: now, activatedBy: actor.userId, activationReason: dto.reason, updatedAt: now }).where(eq(integrationSettings.id, sandbox.id));
        await this.audit.record(
          { action: 'payments.live_disabled', entityType: 'integration_settings', entityId: live.id, companyId: null, summary: 'Disabled live payments.', before: { activeEnvironment: 'live' }, after: { activeEnvironment: sandbox ? 'sandbox' : null }, reason: dto.reason },
          tx,
        );
      }
    });
    return this.health();
  }

  // ------------------------------------------------------------------ run-time access (any scope that can read integration_settings)

  /** The environment that processes checkouts now, or null when none is configured and active. */
  async active(): Promise<ActiveGateway | null> {
    const row = await this.db.tx(async (tx) => {
      const [r] = await tx.select().from(integrationSettings).where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.isActive, true))).limit(1);
      return r ?? null;
    });
    return row ? this.gatewayFor(row) : null;
  }

  /** Gateway of a payment's own provider and mode (refunds and look-ups follow the original payment). */
  async forPayment(providerKey: string, mode: PaymentMode): Promise<ActiveGateway | null> {
    const row = await this.db.tx(async (tx) => {
      const [r] = await tx
        .select()
        .from(integrationSettings)
        .where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.mode, mode), eq(integrationSettings.provider, providerKey)))
        .limit(1);
      return r ?? null;
    });
    if (row) return this.gatewayFor(row);
    // A sandbox payment can still be verified with the deployment's sandbox signing key.
    const provider = this.registry.get(providerKey);
    if (!provider || mode !== 'sandbox' || provider.key !== 'sandbox') return null;
    return { provider, mode, credentials: { mode, merchantId: null, apiKey: null, webhookSigningKey: resolveSecret(envSecretRef('PAYMENTS_SANDBOX_WEBHOOK_SECRET')) } };
  }

  /** Signing keys that may have signed a webhook from this provider (each configured environment). */
  async webhookCandidates(providerKey: PaymentProviderKey): Promise<Array<{ mode: PaymentMode; key: string; merchantId: string | null }>> {
    const rows = await this.db.tx((tx) => tx.select().from(integrationSettings).where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.provider, providerKey))));
    const out: Array<{ mode: PaymentMode; key: string; merchantId: string | null }> = [];
    for (const r of rows) {
      const key = resolveSecret(r.secretRefs?.webhookSigningKey);
      if (key) out.push({ mode: r.mode, key, merchantId: (r.config as PaymentGatewayConfig).merchantId ?? null });
    }
    if (!out.length) {
      const fallback = ENV_FALLBACK[providerKey].webhookSigningKey;
      const key = fallback ? resolveSecret(envSecretRef(fallback)) : null;
      if (key) out.push({ mode: 'sandbox', key, merchantId: null });
    }
    return out;
  }

  /** Records the webhook signature health of an environment (S15 "Webhook signature"). */
  async recordSignature(providerKey: string, mode: PaymentMode | null, verified: boolean, tx: Tx): Promise<void> {
    const now = new Date();
    const where = mode
      ? and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.provider, providerKey), eq(integrationSettings.mode, mode))
      : and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.provider, providerKey), eq(integrationSettings.isActive, true));
    await tx
      .update(integrationSettings)
      .set(verified ? { webhookSignatureStatus: 'verified', lastWebhookAt: now } : { webhookSignatureStatus: 'failing', lastWebhookAt: now })
      .where(where);
  }

  // ------------------------------------------------------------------ helpers

  private gatewayFor(row: IntegrationRow): ActiveGateway | null {
    const provider = this.registry.get(row.provider);
    if (!provider) return null;
    return {
      provider,
      mode: row.mode,
      credentials: {
        mode: row.mode,
        merchantId: (row.config as PaymentGatewayConfig).merchantId ?? null,
        apiKey: resolveSecret(row.secretRefs?.apiKey),
        webhookSigningKey: resolveSecret(row.secretRefs?.webhookSigningKey),
      },
    };
  }

  private async row(tx: Tx, environment: PaymentMode): Promise<IntegrationRow | null> {
    const [row] = await tx.select().from(integrationSettings).where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.mode, environment))).limit(1);
    return row ?? null;
  }

  private toConfig(environment: PaymentMode, row: IntegrationRow | null): GatewayConfig {
    const base = `${config().PUBLIC_API_URL.replace(/\/$/, '')}/${config().API_PREFIX.replace(/^\/|\/$/g, '')}`;
    const source = (name: string): 'stored' | 'environment' | null => {
      const ref = row?.secretRefs?.[name];
      return ref ? (ref.startsWith('env:') ? 'environment' : 'stored') : null;
    };
    return {
      environment,
      providerKey: row?.provider ?? null,
      providerLabel: row ? (this.registry.get(row.provider)?.label ?? row.provider) : null,
      merchantId: row ? ((row.config as PaymentGatewayConfig).merchantId ?? null) : null,
      currency: 'AUD',
      apiKeyLast4: row?.secretLast4?.apiKey ?? null,
      apiKeySource: source('apiKey'),
      webhookSecretLast4: row?.secretLast4?.webhookSigningKey ?? null,
      webhookSecretSource: source('webhookSigningKey'),
      callbackPath: CALLBACK_PATH,
      callbackUrl: `${base}${CALLBACK_PATH}`,
      configStatus: row?.status ?? 'not_configured',
      lastTestAt: row?.lastTestedAt?.toISOString() ?? null,
      lastTestResult: row?.lastTestResult ? { ok: row.lastTestResult.ok, message: row.lastTestResult.message } : null,
      webhookSignature: row?.webhookSignatureStatus ?? 'not_received',
      isActive: !!row?.isActive,
      rowVersion: row?.rowVersion ?? 0,
    };
  }

  /** BRD p18-36: approved Finance evidence before live payments, when readiness.enforcedGates lists live_payments. */
  private async liveGate(tx: Tx): Promise<LiveGateCheck> {
    const enforcedSetting = await readSetting<unknown>(tx, 'readiness.enforcedGates');
    const enforced = Array.isArray(enforcedSetting) && enforcedSetting.includes('live_payments');
    const items = await tx
      .select()
      .from(releaseReadinessItems)
      .where(and(eq(releaseReadinessItems.gate, 'live_payments'), eq(releaseReadinessItems.status, 'approved'), inArray(releaseReadinessItems.kind, LIVE_GATE_KINDS.map((k) => k.kind))));
    const checks = [];
    for (const k of LIVE_GATE_KINDS) {
      const candidates = items.filter((i) => i.kind === k.kind);
      let match: (typeof candidates)[number] | undefined;
      for (const item of candidates) {
        if (k.kind !== 'sandbox_reconciliation' || (await this.isSettledSandboxPayment(tx, item))) {
          match = item;
          break;
        }
      }
      checks.push({ kind: k.kind, label: k.label, satisfied: !!match, reference: match?.reference ?? null, subjectLabel: match?.subjectLabel ?? null });
    }
    return { enforced, satisfied: !enforced || checks.every((c) => c.satisfied), items: checks };
  }

  /** The approved sandbox_reconciliation item must name a settled sandbox payment (by id or TX reference). */
  private async isSettledSandboxPayment(tx: Tx, item: typeof releaseReadinessItems.$inferSelect): Promise<boolean> {
    const condition = item.subjectType === 'payment' && item.subjectId ? eq(payments.id, item.subjectId) : item.subjectLabel ? eq(payments.reference, item.subjectLabel.trim()) : null;
    if (!condition) return false;
    const [p] = await tx.select({ mode: payments.mode, status: payments.status }).from(payments).where(condition).limit(1);
    return !!p && p.mode === 'sandbox' && ['succeeded', 'refunded', 'partially_refunded'].includes(p.status);
  }
}
