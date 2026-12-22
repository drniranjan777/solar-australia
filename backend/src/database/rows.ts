/**
 * Normalises the result of `tx.execute(sql\`...\`)` across drivers: node-postgres
 * and PGlite both return an object with `rows`, but the shared Db type cannot
 * express that, so raw SQL results are typed as unknown.
 */
export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown[] } | null | undefined)?.rows;
  return (rows ?? []) as T[];
}

/** First row of a raw SQL result, or undefined. */
export function firstRow<T = Record<string, unknown>>(result: unknown): T | undefined {
  return rowsOf<T>(result)[0];
}

/** Number of rows written by an INSERT/UPDATE/DELETE without RETURNING (node-postgres: rowCount, PGlite: affectedRows). */
export function affectedRows(result: unknown): number {
  const r = result as { rowCount?: number | null; affectedRows?: number | null } | null | undefined;
  return r?.rowCount ?? r?.affectedRows ?? 0;
}
