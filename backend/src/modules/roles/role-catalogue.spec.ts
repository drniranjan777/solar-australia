import { settingDefault } from '../../database/seed/reference/platform-settings';
import type { JobRoleCredentialRequirements } from '../../database/schema';
import {
  accessScopeOf,
  combinationProblem,
  effectiveGroups,
  grantsBeyond,
  normaliseGrants,
  removesAccess,
  roleRequiredCredentialTypes,
  rolesRequiredCredentialTypes,
  type RoleCombinationSettings,
} from './role-catalogue';

const settings: RoleCombinationSettings = {
  maxRolesPerMember: 3,
  permittedCombinations: [
    ['installer', 'designer', 'electrician'],
    ['operations_coordinator', 'finance'],
  ],
  separationOfDutiesPairs: [{ first: 'evidence.capture', second: 'evidence.review', reason: 'Capture and review stay apart.' }],
};
const requirements = settingDefault<JobRoleCredentialRequirements>('team.jobRoleCredentialRequirements');
const sys = (code: string, permissions: string[] = []) => ({ id: code, name: code, kind: 'system' as const, code, permissions });
const custom = (name: string, permissions: string[]) => ({ id: name, name, kind: 'custom' as const, code: null, permissions });

describe('normaliseGrants', () => {
  it('derives scopes from the access scope and keeps single-scope permissions', () => {
    const { grants, problems } = normaliseGrants(
      [
        { permission: 'jobs.read', web: true, app: true },
        { permission: 'evidence.capture', web: false, app: true },
        { permission: 'catalogue.read', web: true, app: false },
      ],
      { accessScope: 'assigned', webAccess: true, appAccess: true },
    );
    expect(problems).toEqual([]);
    expect(grants).toEqual([
      { permission: 'jobs.read', scope: 'assigned', web: true, app: true },
      { permission: 'evidence.capture', scope: 'assigned', web: false, app: true },
      { permission: 'catalogue.read', scope: 'company', web: true, app: false },
    ]);
    expect(accessScopeOf(grants)).toBe('assigned');
  });

  it('lists every rejected key', () => {
    const { problems } = normaliseGrants(
      [
        { permission: 'platform.settings.manage', web: true, app: false },
        { permission: 'nope', web: true, app: false },
        { permission: 'jobs.read', web: false, app: false },
        { permission: 'evidence.review', web: false, app: true },
        { permission: 'jobs.create', web: true, app: false },
        { permission: 'jobs.create', web: true, app: false },
      ],
      { accessScope: 'company', webAccess: false, appAccess: true },
    );
    expect(problems.map((p) => p.code)).toEqual(['PLATFORM_PERMISSION', 'UNKNOWN_PERMISSION', 'NO_CHANNEL', 'UNSUPPORTED_CHANNEL', 'CHANNEL_DISABLED', 'DUPLICATE_PERMISSION']);
  });
});

describe('grant rights', () => {
  it('requires the same or a wider scope', () => {
    const held = new Map([
      ['jobs.read', 'assigned' as const],
      ['team.read', 'company' as const],
    ]);
    expect(grantsBeyond(held, [{ permission: 'jobs.read', scope: 'company' }, { permission: 'team.read', scope: 'company' }, { permission: 'billing.checkout', scope: 'company' }])).toEqual([
      'jobs.read',
      'billing.checkout',
    ]);
    expect(grantsBeyond(held, [{ permission: 'jobs.read', scope: 'assigned' }])).toEqual([]);
  });
});

describe('combinationProblem', () => {
  it('limits the number of roles', () => {
    expect(combinationProblem([sys('installer'), sys('designer'), sys('electrician'), custom('x', [])], settings)?.rule).toBe('max_roles');
  });
  it('allows listed system role sets only', () => {
    expect(combinationProblem([sys('installer'), sys('designer')], settings)).toBeNull();
    expect(combinationProblem([sys('installer'), sys('finance')], settings)?.rule).toBe('permitted_combinations');
    expect(combinationProblem([sys('installer'), custom('Helper', ['jobs.read'])], settings)).toBeNull();
  });
  it('separates duties across roles unless one role grants both', () => {
    expect(combinationProblem([custom('A', ['evidence.capture']), custom('B', ['evidence.review'])], settings)?.rule).toBe('separation_of_duties');
    expect(combinationProblem([custom('A', ['evidence.capture', 'evidence.review'])], settings)).toBeNull();
  });
});

describe('credential requirements', () => {
  it('applies to installer, designer and electrician roles and custom roles that sign', () => {
    expect(roleRequiredCredentialTypes({ kind: 'system', code: 'installer', permissions: [] }, requirements)).toEqual(['cec_installer']);
    expect(roleRequiredCredentialTypes({ kind: 'system', code: 'company_admin', permissions: ['signatures.sign_installer'] }, requirements)).toEqual([]);
    expect(roleRequiredCredentialTypes({ kind: 'custom', code: null, permissions: ['signatures.sign_electrician'] }, requirements)).toEqual(['electrical_licence']);
    expect(
      rolesRequiredCredentialTypes(
        [
          { kind: 'system', code: 'installer', permissions: [] },
          { kind: 'system', code: 'designer', permissions: [] },
        ],
        requirements,
      ),
    ).toEqual(['cec_installer', 'cec_designer']);
  });
});

describe('effective permissions and impact', () => {
  it('groups by module on the chosen channels', () => {
    const grants = [
      { permission: 'jobs.read', scope: 'assigned' as const, web: true, app: true },
      { permission: 'evidence.capture', scope: 'assigned' as const, web: false, app: true },
    ];
    const web = effectiveGroups(grants, { web: true, app: false });
    expect(web.find((g) => g.module === 'Evidence')?.allowed).toBe(false);
    expect(web.find((g) => g.module === 'Jobs')?.summary).toContain('(assigned jobs)');
    expect(effectiveGroups(grants, { web: false, app: true }).find((g) => g.module === 'Evidence')?.allowed).toBe(true);
  });
  it('detects removed permissions, channels and narrowed scope', () => {
    const before = [{ permission: 'jobs.read', scope: 'company' as const, web: true, app: true }];
    expect(removesAccess(before, [{ permission: 'jobs.read', scope: 'company', web: true, app: true }, { permission: 'team.read', scope: 'company', web: true, app: false }])).toBe(false);
    expect(removesAccess(before, [{ permission: 'jobs.read', scope: 'company', web: true, app: false }])).toBe(true);
    expect(removesAccess(before, [{ permission: 'jobs.read', scope: 'assigned', web: true, app: true }])).toBe(true);
    expect(removesAccess(before, [])).toBe(true);
  });
});
