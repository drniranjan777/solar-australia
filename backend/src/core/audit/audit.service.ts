import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { auditLogs, type AuditModule, type AuditResult, type AuditSource } from '../../database/schema';

export type AuditActorType = 'user' | 'system' | 'support' | 'signer' | 'provider';

export interface AuditEntry {
  /** Dotted verb, e.g. "job.created", "evidence.returned", "rule.published". */
  action: string;
  /** Entity kind, e.g. "job", "company", "stc_rule_version". */
  entityType: string;
  entityId?: string | null;
  /** Defaults to the tenant of the current session or signing link; null for platform-wide changes. */
  companyId?: string | null;
  jobId?: string | null;
  /** One human-readable sentence shown in activity logs. */
  summary?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** Reason captured from the user for sensitive actions (BRD p13). */
  reason?: string | null;
  /** Overrides for non-user actors (workers, payment providers, signers). */
  actorType?: AuditActorType;
  /**
   * In company scope the database accepts only the signed-in user (or null): audit_logs_actor_guard
   * rejects entries attributed to anybody else, so workers record on a user's behalf in system scope.
   */
  actorUserId?: string | null;
  actorLabel?: string | null;
  /** S18/C30 module; when omitted the activity views derive it from the action prefix. */
  module?: AuditModule | null;
  /** S18 outcome; when omitted it is derived from the action verb. */
  result?: AuditResult | null;
  /** S18-A source; when omitted it is derived from the session surface or actor type. */
  source?: AuditSource | null;
  /** Reference shown and linked in S18/C30 ("TX-3519", "SUP-081"); enables the ref= filter. */
  referenceDisplay?: string | null;
}

const SURFACE_SOURCES: Record<string, AuditSource> = {
  platform: 'super_admin_web',
  company: 'company_admin_web',
  field: 'field_app',
};

/** Field names never written to the audit trail. */
/**
 * Keys whose values never reach audit before/after snapshots: secrets, secret hashes and one-time codes
 * (users, mfa_enrolments, auth_tokens, sessions, signing_tokens, integration_settings).
 */
const REDACTED_KEYS =
  /^(password|passwordHash|mfaSecret|mfaSecretEnc|mfaRecoveryCodes|secretEnc|refreshTokenHash|previousRefreshTokenHash|tokenHash|codeHash|otpHash|sessionHash|webauthnChallenge|webauthnPublicKey|secret|secretRefs|apiKey|token|code)$/i;

/**
 * Append-only audit trail (BRD p13: "Audit history cannot be edited").
 * Entries are written in the SAME transaction as the change they describe, so
 * a rolled-back change leaves no audit entry and a committed one always has one.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  /** Records an entry on the given transaction, the ambient one, or a new scoped one. */
  async record(entry: AuditEntry, tx?: Tx): Promise<void> {
    const ctx = RequestContext.current();
    const actor = ctx?.actor;
    const signing = ctx?.signing;
    const actorType: AuditActorType = entry.actorType ?? (actor?.supportGrantId ? 'support' : actor ? 'user' : signing ? 'signer' : 'system');
    const source: AuditSource | null =
      entry.source !== undefined
        ? entry.source
        : actor
          ? (SURFACE_SOURCES[actor.surface] ?? null)
          : signing
            ? 'signing_page'
            : actorType === 'provider'
              ? 'provider_webhook'
              : actorType === 'system'
                ? 'worker'
                : null;
    const row = {
      companyId: entry.companyId !== undefined ? entry.companyId : (actor?.companyId ?? signing?.companyId ?? null),
      actorUserId: entry.actorUserId !== undefined ? entry.actorUserId : (actor?.userId ?? null),
      actorType,
      actorLabel: entry.actorLabel ?? actor?.name ?? (signing ? 'Customer signer' : actorType === 'system' ? 'System' : null),
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      jobId: entry.jobId ?? signing?.jobId ?? null,
      summary: entry.summary ?? null,
      before: entry.before ? redact(entry.before) : null,
      after: entry.after ? redact(entry.after) : null,
      reason: entry.reason ?? null,
      module: entry.module ?? null,
      result: entry.result ?? null,
      source,
      referenceDisplay: entry.referenceDisplay ?? deriveReference(entry),
      // Support actions name the grant that authorised them (BRD p5, S20; required by audit_logs_actor_guard).
      supportGrantId: actor?.supportGrantId ?? null,
      correlationId: ctx?.requestId ?? null,
      requestId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    };
    const target = tx ?? this.db.currentTx();
    if (target) {
      await target.insert(auditLogs).values(row);
    } else {
      await this.db.tx((t) => t.insert(auditLogs).values(row));
    }
  }

  /** Convenience for updates: stores only the fields that changed. */
  async recordChange(
    entry: Omit<AuditEntry, 'before' | 'after'>,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    tx?: Tx,
  ): Promise<void> {
    const { before: b, after: a } = diff(before, after);
    if (!Object.keys(a).length && !Object.keys(b).length) return;
    await this.record({ ...entry, before: b, after: a }, tx);
  }
}

/** Human references (TX-3519, CS-1834, EQ-103, SUP-081, MSG-921, AU-042, REC-0001, SL-1048). */
const REFERENCE_IN_TEXT = /\b[A-Z]{2,5}-\d{3,}(?:-\d+)?\b/;
const REFERENCE_VALUE = /^[A-Z]{2,5}-\d[0-9A-Z-]{0,30}$/;

/**
 * Reference shown and linked in S18/C30 when the caller does not pass one: the `reference` recorded in the
 * after/before snapshot, else the first human reference named in the summary ("Approved CS-1834: …").
 */
export function deriveReference(entry: Pick<AuditEntry, 'after' | 'before' | 'summary'>): string | null {
  for (const snapshot of [entry.after, entry.before]) {
    const value = snapshot?.reference;
    if (typeof value === 'string' && REFERENCE_VALUE.test(value)) return value;
  }
  const match = entry.summary ? REFERENCE_IN_TEXT.exec(entry.summary) : null;
  return match ? match[0] : null;
}

/** Keeps only keys whose values differ (shallow, JSON-compared). */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'updatedAt' || key === 'rowVersion') continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}

function redact(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = REDACTED_KEYS.test(k) ? '[redacted]' : redactValue(v);
  }
  return out;
}

/** Applies the same rules inside nested objects and arrays (JSON columns such as provider settings). */
function redactValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(redactValue);
  if (isPlainObject(value)) return redact(value);
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
