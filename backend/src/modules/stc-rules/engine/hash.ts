/**
 * Parameters hash of a rule version: SHA-256 (lower-case hex) of the canonical JSON of
 * `stc_rule_versions.parameters` (object keys sorted recursively, array order kept). It is the same
 * function the seeds use, so a seeded version's stored hash and a recomputed one always agree; every
 * estimate and test run stores it (S07, BRD p11).
 */
import { canonicalJson, hashCanonical } from '../../../database/seed/support';
import type { StcRuleParameters } from '../../../database/schema';

export function parametersHash(parameters: StcRuleParameters): string {
  return hashCanonical(parameters ?? {});
}

export { canonicalJson };
