/**
 * Helpers for the stc-rules e2e suites. Parameter values here are TEST DATA chosen for easy
 * arithmetic; they are not regulatory values.
 */
import type { StcRuleParameters, StcValidInputs } from '../../src/database/schema';
import { authHeader, type SignedIn } from './auth';
import { API, type TestApp } from './test-app';

export const RULES = `${API}/platform/stc-rules`;

/** Test battery parameters: 0–10 kWh at 100 %, 10–20 kWh at 50 %, factor 2.5 per kWh from `from`. */
export function testBatteryParameters(from: string): StcRuleParameters {
  return {
    capacityBands: [
      { ordinal: 1, lowerKwh: '0', lowerInclusive: true, upperKwh: '10', factorShare: '1.0000' },
      { ordinal: 2, lowerKwh: '10', lowerInclusive: false, upperKwh: '20', factorShare: '0.5000' },
    ],
    dateBands: [{ ordinal: 1, installedFrom: from, installedTo: null, factor: '2.5000', factorUnit: 'STCs per kWh' }],
  };
}

export const TEST_BATTERY_VALID_INPUTS: StcValidInputs = { minUsableKwh: '0', maxUsableKwh: '20', configurations: ['ac_coupled', 'dc_coupled'] };

/** Fixtures matching testBatteryParameters (floor rounding): 5 kWh → 12, 10 kWh → 25, 20 kWh → 37. */
export function testBatteryFixtures(date: string): Array<{ name: string; inputs: Record<string, unknown>; expectedStcs: number }> {
  return [
    { name: `Usable 5 kWh • ${date}`, inputs: { installationDate: date, usableKwh: '5', configuration: 'ac_coupled' }, expectedStcs: 12 },
    { name: `Usable 10 kWh • ${date}`, inputs: { installationDate: date, usableKwh: '10', configuration: 'ac_coupled' }, expectedStcs: 25 },
    { name: `Usable 20 kWh • ${date}`, inputs: { installationDate: date, usableKwh: '20', configuration: 'dc_coupled' }, expectedStcs: 37 },
  ];
}

/** Thin request wrapper bound to one session. */
export function rulesApi(t: TestApp, session: SignedIn) {
  const auth = authHeader(session);
  return {
    get: (path: string) => t.http.get(`${RULES}${path}`).set(auth),
    post: (path: string, body: unknown = {}, headers: Record<string, string> = {}) => t.http.post(`${RULES}${path}`).set(auth).set(headers).send(body as object),
    patch: (path: string, body: unknown) => t.http.patch(`${RULES}${path}`).set(auth).send(body as object),
    delete: (path: string) => t.http.delete(`${RULES}${path}`).set(auth),
  };
}

export type RulesApi = ReturnType<typeof rulesApi>;

/**
 * Drafts a battery version ready for review: reference source, parameters, rounding confirmed,
 * fixtures matching on every band, and a passing test run. Returns the detail after the run.
 */
export async function prepareBatteryDraft(
  api: RulesApi,
  options: { effectiveFrom: string; referenceSourceId: string; basedOnVersionId?: string; regions?: string[] },
): Promise<Record<string, any>> {
  const created = await api.post('/versions', { technology: 'battery', revisionReason: 'factor_change', basedOnVersionId: options.basedOnVersionId });
  if (created.status !== 201) throw new Error(`create failed: ${created.status} ${JSON.stringify(created.body)}`);
  const id = created.body.id as string;
  // Copied fixtures belong to the earlier period: replace them.
  for (const f of (await api.get(`/versions/${id}/fixtures`)).body.items as Array<{ id: string }>) {
    await api.delete(`/versions/${id}/fixtures/${f.id}`).expect(204);
  }
  const saved = await api.patch(`/versions/${id}`, {
    rowVersion: created.body.rowVersion,
    effectiveFrom: options.effectiveFrom,
    regions: options.regions ?? [],
    referenceSourceId: options.referenceSourceId,
    sourceReference: 'Test reference capture',
    roundingMode: 'floor',
    roundingConfirmed: true,
    parameters: testBatteryParameters(options.effectiveFrom),
    validInputs: TEST_BATTERY_VALID_INPUTS,
  });
  if (saved.status !== 200) throw new Error(`save failed: ${saved.status} ${JSON.stringify(saved.body)}`);
  for (const f of testBatteryFixtures(options.effectiveFrom)) await api.post(`/versions/${id}/fixtures`, f).expect(201);
  const run = await api.post(`/versions/${id}/test-runs`);
  if (run.status !== 201 || run.body.status !== 'passed') throw new Error(`test run failed: ${run.status} ${JSON.stringify(run.body)}`);
  return (await api.get(`/versions/${id}`).expect(200)).body;
}
