import { Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { decryptSecret } from '../../../common/utils/crypto';
import { config } from '../../../config/env';
import { AuditService } from '../../../core/audit/audit.service';
import { StorageService } from '../../../core/storage/storage.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { auditLogs, type IntegrationKind, integrationSettings } from '../../../database/schema';
import { redactError } from '../../communications/rendering/redaction';
import { iso, LOCAL_SECRET_PREFIX, readSetting, sealSecret, secretChangeSummary, userNames } from '../shared/platform-support';
import type { IntegrationEventsQueryDto, UpdateIntegrationDto } from './dto/integrations.dto';
import type {
  IntegrationDetail,
  IntegrationEnvironmentView,
  IntegrationEvent,
  IntegrationEventList,
  IntegrationList,
  IntegrationSummary,
  IntegrationTestResponse,
} from './dto/integrations.response';
import {
  AU_STORAGE_REGIONS,
  EDITABLE_INTEGRATION_KEYS,
  type EditableIntegrationKey,
  INTEGRATION_KEYS,
  INTEGRATIONS,
  type IntegrationDefinition,
  type IntegrationKey,
  KEY_TO_KIND,
} from './integration-catalogue';
import { isInternalHost, missingForTest, validateIntegrationSettings } from './integration-validation';

export const INTEGRATIONS_MANAGE = 'platform.integrations.manage';
export const INTEGRATIONS_VIEW = [INTEGRATIONS_MANAGE, 'platform.payments.read', 'platform.communications.manage'] as const;

type IntegrationRow = typeof integrationSettings.$inferSelect;
export type DisplayStatus = 'not_connected' | 'sandbox' | 'untested' | 'connected' | 'degraded' | 'outage';

const STATUS_RANK: Record<DisplayStatus, number> = { connected: 0, sandbox: 1, untested: 2, not_connected: 3, degraded: 4, outage: 5 };

/** UI-12 pill for one environment row (derived from configuration, tests and health checks). */
export function displayStatusOf(row: IntegrationRow | undefined): DisplayStatus {
  if (!row || !row.enabled || row.status === 'not_configured' || row.status === 'disabled') return 'not_connected';
  if (row.healthStatus === 'outage') return 'outage';
  if (row.status === 'error' || row.healthStatus === 'degraded') return 'degraded';
  if (row.status === 'untested') return 'untested';
  return row.mode === 'sandbox' ? 'sandbox' : 'connected';
}

const EVENT_LABELS: Record<string, string> = {
  'integrations.updated': 'Settings saved',
  'integrations.tested': 'Connection test',
  'integrations.test_failed': 'Connection test',
  'communications.settings_updated': 'Settings saved',
  'communications.test_sent': 'Test message',
  'product_data_licence.recorded': 'Licence recorded',
  'product_data_licence.activated': 'Licence activated',
  'product_data_licence.revoked': 'Licence revoked',
};

/**
 * Integrations (UI-12, UI-12-A; BRD p13 integration boundaries). One row per service and environment in
 * integration_settings; saving a row makes its environment the active one and resets it to "untested"
 * until a connection test passes. Secrets are write-only: encrypted with ENCRYPTION_KEY, last four kept
 * for the masked display, never returned or written to the audit trail.
 */
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
    private readonly storage: StorageService,
  ) {}

  list(): Promise<IntegrationList> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(integrationSettings);
      const items = INTEGRATION_KEYS.map((key) => this.summaryOf(INTEGRATIONS[key], rows));
      return { items, connectedCount: items.filter((i) => i.status === 'connected' || i.status === 'sandbox').length };
    });
  }

  get(key: string, actor: Actor = RequestContext.requireActor()): Promise<IntegrationDetail> {
    const editable = this.editableKey(key);
    return this.db.tx((tx) => this.detail(tx, editable, actor));
  }

  async update(key: string, dto: UpdateIntegrationDto, actor: Actor = RequestContext.requireActor()): Promise<IntegrationDetail> {
    const editable = this.editableKey(key);
    const def = INTEGRATIONS[editable];
    const kind = KEY_TO_KIND[editable];
    if (!def.providers.some((p) => p.value === dto.provider)) throw ValidationFailedError.field('provider', 'Choose a provider from the list.');
    const check = validateIntegrationSettings(editable, dto.settings ?? {}, dto.environment);
    if (!check.ok) throw new ValidationFailedError(check.errors);
    const secretInput = Object.entries(dto.secrets ?? {}).filter(([, v]) => typeof v === 'string' && v.trim().length > 0);
    const unknown = secretInput.filter(([name]) => !def.secrets.some((s) => s.name === name));
    if (unknown.length) throw ValidationFailedError.field(`secrets.${unknown[0]![0]}`, 'Unknown secret for this service.');
    for (const [name, value] of secretInput) {
      if (value.trim().length < 8 || value.length > 20000) throw ValidationFailedError.field(`secrets.${name}`, 'This value looks too short or too long.');
    }
    if (secretInput.length) await this.stepUp.assert(actor);

    await this.db.tx(async (tx) => {
      const mode = dto.environment as IntegrationRow['mode'];
      const [existing] = await tx
        .select()
        .from(integrationSettings)
        .where(and(eq(integrationSettings.kind, kind), eq(integrationSettings.mode, mode)))
        .limit(1)
        .for('update');
      if ((existing?.rowVersion ?? 0) !== dto.rowVersion) throw ConflictError.stale('integration settings');
      const secretRefs = { ...(existing?.secretRefs ?? {}) };
      const secretLast4 = { ...(existing?.secretLast4 ?? {}) };
      // Changing where stored secrets are sent (provider, feed host) is as sensitive as typing a new secret:
      // it needs a step-up, and every stored secret must be entered again for the new destination.
      const destinationChanged =
        !!existing && (existing.provider !== dto.provider || secretDestination(editable, existing.config as Record<string, unknown>) !== secretDestination(editable, check.settings));
      if (destinationChanged) {
        const entered = new Set(secretInput.map(([name]) => name));
        const stale = def.secrets.filter((s) => secretRefs[s.name] && !entered.has(s.name));
        if (stale.length) {
          throw new ValidationFailedError(
            Object.fromEntries(stale.map((s) => [`secrets.${s.name}`, [`Enter the ${s.label.toLowerCase()} again: the destination changed.`]])),
            'Enter the stored secrets again: the provider or destination changed.',
          );
        }
        if (!secretInput.length) await this.stepUp.assert(actor);
      }
      for (const [name, value] of secretInput) {
        const sealed = sealSecret(value);
        secretRefs[name] = sealed.ref;
        secretLast4[name] = sealed.last4;
      }
      const missing = def.secrets.filter((s) => s.requiredWhen?.(check.settings, mode, dto.provider) && !secretRefs[s.name]);
      if (missing.length) {
        throw new ValidationFailedError(Object.fromEntries(missing.map((s) => [`secrets.${s.name}`, [`Enter the ${s.label.toLowerCase()}.`]])));
      }
      const enabled = dto.enabled ?? true;
      const now = new Date();
      // The saved environment becomes the active one (one active row per service).
      await tx
        .update(integrationSettings)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(integrationSettings.kind, kind), eq(integrationSettings.isActive, true), sql`${integrationSettings.mode} <> ${mode}`));
      const values = {
        provider: dto.provider,
        enabled,
        isActive: true,
        config: check.settings as never,
        secretRefs,
        secretLast4,
        status: (enabled ? 'untested' : 'disabled') as IntegrationRow['status'],
        updatedBy: actor.userId,
        updatedAt: now,
      };
      let id: string;
      if (existing) {
        id = existing.id;
        const updated = await tx
          .update(integrationSettings)
          .set({ ...values, rowVersion: existing.rowVersion + 1 })
          .where(and(eq(integrationSettings.id, existing.id), eq(integrationSettings.rowVersion, dto.rowVersion)))
          .returning({ id: integrationSettings.id });
        if (!updated.length) throw ConflictError.stale('integration settings');
      } else {
        id = randomUUID();
        await tx.insert(integrationSettings).values({ id, kind, mode, ...values });
      }
      await this.audit.record(
        {
          action: 'integrations.updated',
          entityType: 'integration_setting',
          entityId: id,
          companyId: null,
          summary: `Saved ${def.name} settings (${mode === 'live' ? 'Live' : 'Sandbox'})${secretInput.length ? ' including new secrets' : ''}`,
          before: existing ? { key: editable, provider: existing.provider, enabled: existing.enabled, settings: existing.config, isActive: existing.isActive } : null,
          after: { key: editable, provider: dto.provider, enabled, settings: check.settings, isActive: true, secrets: secretChangeSummary(secretInput.map(([n]) => n)) },
        },
        tx,
      );
    });
    return this.get(editable, actor);
  }

  /** Runs the service's connection test against the active environment and records the result. */
  async test(key: string, actor: Actor = RequestContext.requireActor()): Promise<IntegrationTestResponse> {
    const editable = this.editableKey(key);
    const def = INTEGRATIONS[editable];
    const kind = KEY_TO_KIND[editable];
    const row = await this.db.tx(async (tx) => (await tx.select().from(integrationSettings).where(and(eq(integrationSettings.kind, kind), eq(integrationSettings.isActive, true))).limit(1))[0]);
    if (!row) throw new ConflictError('INTEGRATION_NOT_CONFIGURED', `Save the ${def.name} settings before testing the connection.`);

    const started = Date.now();
    let ok = false;
    let message: string;
    try {
      ({ ok, message } = await this.probe(editable, def, row));
    } catch (e) {
      ok = false;
      message = `Test failed: ${redactError(e instanceof Error ? e.message : String(e))}`;
    }
    const latencyMs = Date.now() - started;
    const testedAt = new Date();

    const status = await this.db.tx(async (tx) => {
      const outageAfter = await readSetting<number>(tx, 'integrations.outageConsecutiveFailures');
      const [current] = await tx.select().from(integrationSettings).where(eq(integrationSettings.id, row.id)).limit(1).for('update');
      const failures = ok ? 0 : (current?.consecutiveFailures ?? 0) + 1;
      const health: IntegrationRow['healthStatus'] = ok ? 'healthy' : failures >= (outageAfter || 3) ? 'outage' : 'degraded';
      const [updated] = await tx
        .update(integrationSettings)
        .set({
          status: ok ? 'connected' : 'error',
          lastTestedAt: testedAt,
          testedBy: actor.userId,
          lastTestResult: { ok, message, latencyMs },
          healthStatus: health,
          lastCheckAt: testedAt,
          consecutiveFailures: failures,
          outageSince: health === 'outage' ? (current?.outageSince ?? testedAt) : null,
          lastErrorRedacted: ok ? null : message,
          updatedAt: testedAt,
          rowVersion: (current?.rowVersion ?? row.rowVersion) + 1,
        })
        .where(eq(integrationSettings.id, row.id))
        .returning();
      await this.audit.record(
        {
          action: ok ? 'integrations.tested' : 'integrations.test_failed',
          entityType: 'integration_setting',
          entityId: row.id,
          companyId: null,
          summary: `${def.name} connection test ${ok ? 'passed' : 'failed'} (${row.mode === 'live' ? 'Live' : 'Sandbox'})`,
          after: { key: editable, ok, message, latencyMs },
        },
        tx,
      );
      return displayStatusOf(updated);
    });
    return { ok, message, latencyMs, testedAt: testedAt.toISOString(), status };
  }

  /** Recent audit events of one service (or every service when key is omitted). */
  events(key: string | undefined, query: IntegrationEventsQueryDto): Promise<IntegrationEventList> {
    const limit = Math.min(query.limit ?? 10, 50);
    if (key && !(INTEGRATION_KEYS as readonly string[]).includes(key)) throw new NotFoundError('Integration');
    return this.db.tx(async (tx) => {
      const rows = await tx.select({ id: integrationSettings.id, kind: integrationSettings.kind }).from(integrationSettings);
      const keyOfKind = (kind: IntegrationKind): IntegrationKey | null => INTEGRATION_KEYS.find((k) => INTEGRATIONS[k].kinds.includes(kind)) ?? null;
      const scoped = key ? rows.filter((r) => keyOfKind(r.kind) === key) : rows;
      const ids = scoped.map((r) => r.id);
      const conditions = [];
      if (ids.length) conditions.push(and(eq(auditLogs.entityType, 'integration_setting'), inArray(auditLogs.entityId, ids)));
      if (!key || key === 'equipment-data') conditions.push(eq(auditLogs.entityType, 'product_data_licence'));
      if (!key || key === 'email-sms') conditions.push(eq(auditLogs.action, 'communications.test_sent'));
      if (!conditions.length) return { items: [] };
      const events = await tx
        .select()
        .from(auditLogs)
        .where(sql.join(conditions.map((c) => sql`(${c})`), sql` or `))
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.seq))
        .limit(limit);
      const names = await userNames(
        tx,
        events.map((e) => e.actorUserId),
      );
      const kindOfRow = new Map(rows.map((r) => [r.id, r.kind]));
      const items: IntegrationEvent[] = events.map((e) => {
        const kind = e.entityId ? kindOfRow.get(e.entityId) : undefined;
        const serviceKey: IntegrationKey | null = kind ? keyOfKind(kind) : e.entityType === 'product_data_licence' ? 'equipment-data' : e.action.startsWith('communications.') ? 'email-sms' : null;
        const verb = e.action.split('.').pop() ?? '';
        return {
          id: e.id,
          occurredAt: e.createdAt.toISOString(),
          service: serviceKey ? INTEGRATIONS[serviceKey].name : 'Integration',
          action: e.action,
          event: EVENT_LABELS[e.action] ?? e.summary ?? e.action,
          actorName: e.actorUserId ? (names.get(e.actorUserId) ?? null) : (e.actorLabel ?? null),
          result: e.result ?? (/(failed|errored)$/.test(verb) ? 'failed' : 'processed'),
        };
      });
      return { items };
    });
  }

  // ---------------------------------------------------------------- helpers

  private editableKey(key: string): EditableIntegrationKey {
    if (!(EDITABLE_INTEGRATION_KEYS as readonly string[]).includes(key)) throw new NotFoundError('Integration');
    return key as EditableIntegrationKey;
  }

  private async probe(key: EditableIntegrationKey, def: IntegrationDefinition, row: IntegrationRow): Promise<{ ok: boolean; message: string }> {
    const settings = (row.config ?? {}) as Record<string, unknown>;
    if (!row.enabled) return { ok: false, message: `${def.name} is turned off.` };
    const missingSetting = missingForTest(key, settings);
    if (missingSetting) return { ok: false, message: missingSetting };
    const missingSecret = def.secrets.find((s) => s.requiredWhen?.(settings, row.mode, row.provider) && !row.secretRefs[s.name]);
    if (missingSecret) return { ok: false, message: `The ${missingSecret.label.toLowerCase()} is missing.` };
    // Stored secrets must still decrypt with the current ENCRYPTION_KEY (a rotated key needs them re-entered).
    for (const [name, ref] of Object.entries(row.secretRefs)) {
      if (!ref.startsWith(LOCAL_SECRET_PREFIX)) continue;
      try {
        decryptSecret(ref.slice(LOCAL_SECRET_PREFIX.length));
      } catch {
        return { ok: false, message: `The stored ${def.secrets.find((s) => s.name === name)?.label.toLowerCase() ?? 'secret'} can no longer be read. Enter it again.` };
      }
    }
    switch (key) {
      case 'file-storage':
        return this.probeStorage();
      case 'equipment-data':
        return settings.syncMode === 'scheduled_feed' ? this.probeFeed(String(settings.feedUrl), row) : { ok: true, message: 'Manual CSV import: no feed to reach. Imports run from the catalogue.' };
      case 'maps': {
        const driver = config().GEOCODER;
        return { ok: true, message: `Settings complete. Address lookups run through the server geocoder (${driver}); manual pin confirmation stays available.` };
      }
      case 'push': {
        const driver = config().PUSH_DRIVER;
        return { ok: true, message: `Credentials stored. Push delivery runs through the server push driver (${driver}).` };
      }
    }
  }

  /** Writes, reads back and deletes a probe object through the platform storage driver. */
  private async probeStorage(): Promise<{ ok: boolean; message: string }> {
    const key = StorageService.platformKey('health', `probe-${randomUUID()}.txt`);
    const body = Buffer.from(`solara storage probe ${new Date().toISOString()}`);
    const stored = await this.storage.put(key, body, { contentType: 'text/plain' });
    try {
      const head = await this.storage.head(key);
      const read = await this.storage.getBuffer(key);
      if (!head || !read.equals(body)) return { ok: false, message: 'The probe object could not be read back.' };
      return { ok: true, message: `Wrote, read and deleted a probe object (${stored.size} bytes) using the ${this.storage.driver.name} driver.` };
    } finally {
      await this.storage.delete(key).catch((e: unknown) => this.logger.warn(`Probe cleanup failed: ${String(e)}`));
    }
  }

  /** Fetches the feed header (HEAD, 8 s timeout). */
  private async probeFeed(feedUrl: string, row: IntegrationRow): Promise<{ ok: boolean; message: string }> {
    let target: URL;
    try {
      target = new URL(feedUrl);
    } catch {
      return { ok: false, message: 'The feed address is not valid.' };
    }
    if (target.protocol !== 'https:' || isInternalHost(target.hostname)) return { ok: false, message: 'The feed address must be a public https:// address.' };
    const ref = row.secretRefs.feedCredentials;
    const headers: Record<string, string> = {};
    if (ref?.startsWith(LOCAL_SECRET_PREFIX)) headers.authorization = `Bearer ${decryptSecret(ref.slice(LOCAL_SECRET_PREFIX.length))}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(feedUrl, { method: 'HEAD', headers, signal: controller.signal, redirect: 'error' });
      return res.ok ? { ok: true, message: `Feed reachable (HTTP ${res.status}).` } : { ok: false, message: `Feed answered HTTP ${res.status}.` };
    } finally {
      clearTimeout(timer);
    }
  }

  private summaryOf(def: IntegrationDefinition, rows: IntegrationRow[]): IntegrationSummary {
    const active = rows.filter((r) => def.kinds.includes(r.kind) && r.isActive);
    let status: DisplayStatus;
    if (def.key === 'email-sms') {
      const email = active.find((r) => r.kind === 'email');
      status = email ? [displayStatusOf(email), ...active.filter((r) => r.kind === 'sms' && r.enabled).map(displayStatusOf)].reduce((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a)) : 'not_connected';
    } else {
      status = displayStatusOf(active[0]);
    }
    const primary = def.key === 'email-sms' ? active.find((r) => r.kind === 'email') : active[0];
    const failing = active.find((r) => r.lastErrorRedacted);
    return {
      key: def.key,
      name: def.name,
      description: def.description,
      icon: def.icon,
      target: def.target,
      status,
      environment: primary?.mode ?? null,
      lastCheckAt: iso(active.map((r) => r.lastCheckAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0]),
      lastError: failing?.lastErrorRedacted ?? null,
      outageSince: iso(active.find((r) => r.outageSince)?.outageSince),
      consequence: def.consequence,
    };
  }

  private async detail(tx: Tx, key: EditableIntegrationKey, actor: Actor): Promise<IntegrationDetail> {
    const def = INTEGRATIONS[key];
    const rows = await tx
      .select()
      .from(integrationSettings)
      .where(eq(integrationSettings.kind, KEY_TO_KIND[key]))
      .orderBy(asc(integrationSettings.mode));
    const environments: IntegrationEnvironmentView[] = rows.map((r) => {
      const settings = (r.config ?? {}) as Record<string, unknown>;
      return {
        environment: r.mode,
        provider: r.provider,
        enabled: r.enabled,
        isActive: r.isActive,
        configStatus: r.status,
        settings,
        secrets: def.secrets.map((s) => ({
          name: s.name,
          label: s.label,
          configured: !!r.secretRefs[s.name],
          last4: r.secretLast4[s.name] ?? null,
          required: s.requiredWhen ? s.requiredWhen(settings, r.mode, r.provider) : true,
        })),
        lastTestedAt: iso(r.lastTestedAt),
        lastTestResult: r.lastTestResult ? { ok: r.lastTestResult.ok, message: r.lastTestResult.message, latencyMs: r.lastTestResult.latencyMs ?? null } : null,
        healthStatus: r.healthStatus,
        updatedAt: r.updatedAt.toISOString(),
        rowVersion: r.rowVersion,
      };
    });
    const active = rows.find((r) => r.isActive);
    return {
      ...this.summaryOf(def, rows),
      providers: def.providers,
      secretFields: def.secrets.map((s) => ({ value: s.name, label: s.label })),
      regions: key === 'file-storage' ? AU_STORAGE_REGIONS.map((r) => ({ ...r })) : [],
      environments,
      consecutiveFailures: active?.consecutiveFailures ?? 0,
      canManage: can(actor, INTEGRATIONS_MANAGE),
    };
  }
}

/** Where a service's stored secrets are sent: the feed origin for approved equipment data; '' when the provider alone decides. */
export function secretDestination(key: string, settings: Record<string, unknown>): string {
  if (key === 'equipment-data' && typeof settings.feedUrl === 'string' && settings.feedUrl) {
    try {
      return new URL(settings.feedUrl).origin.toLowerCase();
    } catch {
      return settings.feedUrl;
    }
  }
  return '';
}
