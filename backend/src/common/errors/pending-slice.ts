import { ServiceUnavailableError } from './app-errors';

/**
 * Phase 5 scaffolding only: the body of a route whose contract exists but whose slice is still being
 * built. The integrator deletes this file; a remaining import means a slice is incomplete.
 */
export function pendingSlice(slice: string): never {
  throw new ServiceUnavailableError('This action is not available yet.', slice, 'NOT_AVAILABLE_YET');
}
