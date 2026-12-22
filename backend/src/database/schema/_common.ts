import { sql } from 'drizzle-orm';
import { check, integer, type PgColumn, pgTable, type PgTableExtraConfigValue, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Column helpers. Column names are derived from property names using the
 * snake_case casing configured on the drizzle instance (companyId -> company_id).
 * Instants are timestamptz (UTC); date-only business fields use `date` (string mode).
 */
export const pk = () => uuid().primaryKey().defaultRandom();
export const tstz = () => timestamp({ withTimezone: true, mode: 'date' });
export const createdAt = () => tstz().notNull().defaultNow();
export const updatedAt = () =>
  tstz()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
/** Optimistic concurrency token; updates must match the client's version (BRD p15). */
export const rowVersion = () => integer().notNull().default(1);

export const JOB_TYPES = ['PV', 'PVB'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const EQUIPMENT_CATEGORIES = ['panel', 'inverter', 'battery'] as const;
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];

export const JOB_ROLES = ['installer', 'designer', 'electrician', 'technician', 'field_lead'] as const;
export type JobRole = (typeof JOB_ROLES)[number];

export const SIGNER_ROLES = ['installer', 'designer', 'electrician', 'customer'] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];

const toSnake = (key: string) => key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

/**
 * CHECK constraints for every single-value text column declared with `text({ enum: [...] })`, so the
 * database rejects a status, kind or category outside the exported vocabulary (Drizzle enums are
 * TypeScript-only). Named `<table>_<column>_enum`; triggers and partial unique indexes rely on these values.
 */
export function enumChecks(tableName: string, columns: Record<string, unknown>): PgTableExtraConfigValue[] {
  const out: PgTableExtraConfigValue[] = [];
  for (const [key, value] of Object.entries(columns)) {
    // Inside the extra-config callback the values live on the column's builder config.
    const column = value as PgColumn & { enumValues?: readonly string[]; config?: { enumValues?: readonly string[] } };
    const values = column?.enumValues ?? column?.config?.enumValues;
    if (column?.columnType !== 'PgText' || !values?.length) continue;
    const name = `${tableName}_${toSnake(key)}_enum`;
    if (name.length > 63) throw new Error(`Constraint name too long: ${name}`);
    out.push(check(name, sql`${column} in (${sql.raw(values.map(quote).join(', '))})`));
  }
  return out;
}

/**
 * pgTable with the enum CHECK constraints of {@link enumChecks} appended. Every schema table is declared
 * through this function (the schema-enums unit test fails otherwise).
 */
export const table = ((name: string, columns: unknown, extra?: (t: Record<string, unknown>) => PgTableExtraConfigValue[]) =>
  (pgTable as unknown as (n: string, c: unknown, e: (t: Record<string, unknown>) => PgTableExtraConfigValue[]) => unknown)(name, columns, (t) => [
    ...(extra ? extra(t) : []),
    ...enumChecks(name, t),
  ])) as unknown as typeof pgTable;
