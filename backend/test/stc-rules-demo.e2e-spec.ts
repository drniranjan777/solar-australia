/**
 * The illustrative demo rules: the BRD worked example (65 PV + 154 battery = 219 STCs) is reproduced
 * only when illustrative rules are explicitly allowed outside production; without that permission the
 * engine answers "unavailable". The module's demo seeder adds a battery draft whose fixtures pass.
 */
import { seedDemo } from '../src/database/seed/demo';
import { BRD_WORKED_EXAMPLE } from '../src/database/seed/demo/stc-data';
import { hashCanonical } from '../src/database/seed/support';
import { AuthModule } from '../src/modules/auth/auth.module';
import type { StcCalculationResult } from '../src/modules/stc-rules/engine/types';
import { StcEngineService } from '../src/modules/stc-rules/stc-engine.service';
import { StcRulesModule } from '../src/modules/stc-rules/stc-rules.module';
import { createCompanyWithAdmin, createPlatformAdmin, signIn, type SignedIn } from './support/auth';
import { rulesApi, type RulesApi } from './support/stc-rules';
import { createTestApp, type TestApp } from './support/test-app';

describe('STC rules: illustrative demo data', () => {
  let t: TestApp;
  let companyId: string;
  let api: RulesApi;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [AuthModule, StcRulesModule],
      seed: (db) => seedDemo(db, { env: { NODE_ENV: 'test', APP_ENV: 'test' }, only: ['demo.platform-users', 'demo.stc-rules', 'stc-rules.battery-draft'] }),
    });
    companyId = (await createCompanyWithAdmin(t)).company.id;
    const viewer: SignedIn = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    api = rulesApi(t, viewer);
  });

  afterAll(async () => {
    await t?.close();
  });

  const inputs = {
    postcode: BRD_WORKED_EXAMPLE.postcode,
    pv: { capacityKw: BRD_WORKED_EXAMPLE.pvCapacityKw },
    battery: { usableKwh: BRD_WORKED_EXAMPLE.batteryUsableKwh, configuration: 'ac_coupled' },
  };

  it('reproduces the BRD worked example from data when illustrative rules are allowed', async () => {
    const engine = t.app.get(StcEngineService);
    const result = (await t.db.tenantTx(companyId, () => engine.calculate(inputs, BRD_WORKED_EXAMPLE.installationDate, { allowIllustrative: true }))) as StcCalculationResult;
    expect(result.unavailable).toBe(false);
    expect(result.totalStcs).toBe(BRD_WORKED_EXAMPLE.totalStcs);
    expect(result.components.map((c) => [c.technology, c.stcs, c.isIllustrative])).toEqual([
      ['pv', BRD_WORKED_EXAMPLE.pvStcs, true],
      ['battery', BRD_WORKED_EXAMPLE.batteryStcs, true],
    ]);
    expect(result.illustrative).toBe(true);
    expect(result.warnings.map((w) => w.code)).toContain('illustrative_rule');
  });

  it('refuses illustrative rules unless explicitly allowed', async () => {
    const engine = t.app.get(StcEngineService);
    const result = await t.db.tenantTx(companyId, () => engine.calculate(inputs, BRD_WORKED_EXAMPLE.installationDate));
    expect(result).toMatchObject({ unavailable: true, reason: 'illustrative_not_permitted' });
  });

  it('stores the canonical parameters hash on the seeded versions', async () => {
    const list = await api.get('/versions').expect(200);
    expect(list.body.illustrativeOnly.sort()).toEqual(['battery', 'pv']);
    for (const summary of list.body.items as Array<{ id: string }>) {
      const detail = (await api.get(`/versions/${summary.id}`).expect(200)).body;
      expect(detail.parametersHash).toBe(hashCanonical(detail.parameters));
      expect(detail.isIllustrative).toBe(true);
    }
  });

  it('seeds a battery draft (Date change) whose fixtures are not run yet, read-only for a viewer', async () => {
    const list = await api.get('/versions?technology=battery&status=draft').expect(200);
    expect(list.body.items).toHaveLength(1);
    const draft = (await api.get(`/versions/${list.body.items[0].id}`).expect(200)).body;
    expect(draft).toMatchObject({ versionNo: 2, revisionReason: 'date_change', isIllustrative: true, fixturesSummary: { total: 3, notRun: 3 } });
    expect(draft.validationIssues).toEqual([]);
    expect(draft.lockReasons.map((l: { code: string }) => l.code)).toEqual(expect.arrayContaining(['rounding_not_confirmed', 'fixtures_not_matched']));
    expect(draft.actions).toMatchObject({ canEdit: false, canSubmit: false, canRunTests: false, canCreateVersion: false });
    await api.post(`/versions/${draft.id}/test-runs`).expect(403);
  });
});
