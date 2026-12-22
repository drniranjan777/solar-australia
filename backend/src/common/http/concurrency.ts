import { ConflictError } from '../errors/app-errors';
import { affectedRows } from '../../database/rows';

/**
 * Optimistic concurrency helper (BRD p.15: stale versions are rejected).
 * Pass the result of an UPDATE ... WHERE id = $1 AND row_version = $2 (no RETURNING)
 * or the returned rows; zero rows means someone else saved first.
 */
export function assertUpdated(result: unknown[] | unknown): void {
  const count = Array.isArray(result) ? result.length : affectedRows(result);
  if (count === 0) throw ConflictError.stale();
}
