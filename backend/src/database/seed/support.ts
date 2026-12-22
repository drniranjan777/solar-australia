/**
 * Shared helpers for reference and demo seeders.
 *
 * Seeders are idempotent: they look records up by their natural key (code, key, email, number...) and only
 * create what is missing, so running a seed twice leaves the database unchanged. Records that the platform
 * freezes once published (message templates, declaration wording, checklists, STC rules) are created through
 * their normal lifecycle (draft, then published) and never rewritten by a later run.
 */
import { sha256Hex } from '../../common/utils/crypto';
import type { Tx } from '../db.types';

/**
 * Actor recorded on rows that the platform itself creates at installation time (published reference
 * templates have NOT NULL `published_by`). It is the nil UUID, which never identifies a real user.
 */
export const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

/** Logger used by seeders; the CLI prints, tests stay quiet. */
export type SeedLogger = (message: string) => void;
export const silentLogger: SeedLogger = () => undefined;

/** A named, ordered unit of seed work running inside the caller's system-scope transaction. */
export interface Seeder<C> {
  /** Unique name, e.g. "demo.companies" or "jobs.demo-jobs". */
  name: string;
  /** Lower runs first. Core seeders use 10–900; module seeders default to 1000. */
  order?: number;
  run(ctx: C): Promise<void>;
}

/** Stable order: by `order`, then by registration order. Throws on duplicate names. */
export function orderSeeders<S extends { name: string; order?: number }>(seeders: readonly S[]): S[] {
  const seen = new Set<string>();
  for (const s of seeders) {
    if (seen.has(s.name)) throw new Error(`Duplicate seeder name "${s.name}"`);
    seen.add(s.name);
  }
  return seeders
    .map((s, index) => ({ s, index }))
    .sort((a, b) => (a.s.order ?? 1000) - (b.s.order ?? 1000) || a.index - b.index)
    .map((x) => x.s);
}

/** JSON with object keys sorted recursively, so hashes do not depend on property order. */
export function canonicalJson(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => [k, norm((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(norm(value));
}

/** sha256 of the canonical JSON of a value (parameter hashes of rule versions). */
export function hashCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

/** Instant at a local Australian date and time, e.g. at('2026-12-17', '14:12') in AEDT (UTC+11). */
export function aedt(date: string, time = '00:00'): Date {
  return new Date(`${date}T${time}:00+11:00`);
}

/** Instant in AEST (UTC+10), used for winter dates in Victoria/NSW and all year in Queensland. */
export function aest(date: string, time = '00:00'): Date {
  return new Date(`${date}T${time}:00+10:00`);
}

/** Convenience type for seeders that only need the transaction. */
export type TxSeeder = (tx: Tx) => Promise<void>;
