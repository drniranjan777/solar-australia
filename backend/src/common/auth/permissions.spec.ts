import {
  ALL_PERMISSIONS,
  COMPANY_PERMISSIONS,
  COMPANY_SYSTEM_ROLES,
  isKnownPermission,
  isPlatformPermission,
  PERMISSION_INDEX,
  PermissionDef,
  PLATFORM_PERMISSIONS,
  PLATFORM_SYSTEM_ROLES,
  RESTRICTED_COMPANY_STATUSES,
  RESTRICTED_MODE_BLOCKED,
} from './permissions';

const duplicates = (values: string[]) => values.filter((value, index) => values.indexOf(value) !== index);
const def = (code: string): PermissionDef => {
  const found = PERMISSION_INDEX.get(code);
  if (!found) throw new Error(`Unknown permission ${code}`);
  return found;
};

describe('permission catalogue (BRD p4)', () => {
  describe('definitions', () => {
    it('has unique codes, all reachable through the index', () => {
      const codes = ALL_PERMISSIONS.map((d) => d.code);
      expect(duplicates(codes)).toEqual([]);
      expect(PERMISSION_INDEX.size).toBe(ALL_PERMISSIONS.length);
      for (const d of ALL_PERMISSIONS) expect(PERMISSION_INDEX.get(d.code)).toBe(d);
    });

    it('combines exactly the company and platform catalogues', () => {
      expect(ALL_PERMISSIONS).toEqual([...COMPANY_PERMISSIONS, ...PLATFORM_PERMISSIONS]);
    });

    it('uses lower-case dotted codes', () => {
      for (const d of ALL_PERMISSIONS) expect(d.code).toMatch(/^[a-z]+(\.[a-z_]+)+$/);
    });

    it('describes every permission for the role editor', () => {
      for (const d of ALL_PERMISSIONS) {
        expect(d.module.trim()).not.toBe('');
        expect(d.label.trim()).not.toBe('');
        expect(d.description.trim()).not.toBe('');
        expect(['platform', 'web', 'app', 'both']).toContain(d.surface);
        expect(typeof d.sensitive).toBe('boolean');
      }
    });

    it('offers at least one scope per permission, without repeats, from company/assigned only', () => {
      for (const d of ALL_PERMISSIONS) {
        expect(d.scopes.length).toBeGreaterThan(0);
        expect(duplicates(d.scopes)).toEqual([]);
        for (const scope of d.scopes) expect(['company', 'assigned']).toContain(scope);
      }
    });

    it('keeps company permissions off the platform surface and out of the platform.* namespace', () => {
      for (const d of COMPANY_PERMISSIONS) {
        expect(d.code.startsWith('platform.')).toBe(false);
        expect(d.surface).not.toBe('platform');
      }
    });

    it('puts every platform permission in the platform.* namespace on the platform surface with company scope only', () => {
      for (const d of PLATFORM_PERMISSIONS) {
        expect(d.code.startsWith('platform.')).toBe(true);
        expect(d.surface).toBe('platform');
        expect(d.scopes).toEqual(['company']);
      }
    });

    it('restricts field capture to assigned work (BRD p9)', () => {
      for (const code of ['evidence.capture', 'evidence.correct', 'signatures.sign_installer']) {
        expect(def(code).surface).toBe('app');
        expect(def(code).scopes).toEqual(['assigned']);
      }
    });
  });

  describe('helpers', () => {
    it('recognises platform permissions by prefix', () => {
      expect(isPlatformPermission('platform.companies.read')).toBe(true);
      expect(isPlatformPermission('jobs.read')).toBe(false);
      expect(isPlatformPermission('platformish.read')).toBe(false);
    });

    it('recognises only catalogue codes as known', () => {
      for (const d of ALL_PERMISSIONS) expect(isKnownPermission(d.code)).toBe(true);
      expect(isKnownPermission('jobs.delete')).toBe(false);
      expect(isKnownPermission('platform.everything')).toBe(false);
      expect(isKnownPermission('')).toBe(false);
      expect(isKnownPermission('JOBS.READ')).toBe(false);
    });
  });

  describe('company system roles', () => {
    it('have unique codes that do not clash with platform roles', () => {
      const companyCodes = COMPANY_SYSTEM_ROLES.map((r) => r.code);
      const platformCodes = PLATFORM_SYSTEM_ROLES.map((r) => r.code);
      expect(duplicates(companyCodes)).toEqual([]);
      expect(companyCodes.filter((c) => platformCodes.includes(c))).toEqual([]);
    });

    it.each(COMPANY_SYSTEM_ROLES.map((r) => [r.code, r] as const))('%s grants only known company permissions with an allowed scope', (_code, role) => {
      expect(role.name.trim()).not.toBe('');
      expect(role.grants.length).toBeGreaterThan(0);
      expect(duplicates(role.grants.map(([code]) => code))).toEqual([]);
      for (const [code, scope] of role.grants) {
        expect(isKnownPermission(code)).toBe(true);
        expect(isPlatformPermission(code)).toBe(false);
        expect(def(code).scopes).toContain(scope);
      }
    });

    it.each(COMPANY_SYSTEM_ROLES.map((r) => [r.code, r] as const))('%s only holds grants it can use on the surfaces it can reach', (_code, role) => {
      expect(role.webAccess || role.appAccess).toBe(true);
      for (const [code] of role.grants) {
        const { surface } = def(code);
        if (surface === 'web') expect(role.webAccess).toBe(true);
        if (surface === 'app') expect(role.appAccess).toBe(true);
      }
    });

    it('gives the company admin every company permission exactly once', () => {
      const admin = COMPANY_SYSTEM_ROLES.find((r) => r.code === 'company_admin');
      expect(admin).toBeDefined();
      const granted = admin!.grants.map(([code]) => code);
      expect(duplicates(granted)).toEqual([]);
      expect([...granted].sort()).toEqual(COMPANY_PERMISSIONS.map((d) => d.code).sort());
    });

    it('limits field-only roles to their assigned jobs', () => {
      for (const role of COMPANY_SYSTEM_ROLES.filter((r) => !r.webAccess)) {
        expect(role.grants).toContainEqual(['jobs.read', 'assigned']);
        expect(role.grants).not.toContainEqual(['jobs.read', 'company']);
      }
    });
  });

  describe('platform system roles', () => {
    it('have unique codes', () => {
      expect(duplicates(PLATFORM_SYSTEM_ROLES.map((r) => r.code))).toEqual([]);
    });

    it.each(PLATFORM_SYSTEM_ROLES.map((r) => [r.code, r] as const))('%s grants only known platform permissions', (_code, role) => {
      expect(role.name.trim()).not.toBe('');
      expect(role.grants.length).toBeGreaterThan(0);
      expect(duplicates(role.grants)).toEqual([]);
      for (const code of role.grants) {
        expect(isKnownPermission(code)).toBe(true);
        expect(isPlatformPermission(code)).toBe(true);
      }
    });

    it('gives the platform owner every platform permission', () => {
      const owner = PLATFORM_SYSTEM_ROLES.find((r) => r.code === 'platform_owner');
      expect([...owner!.grants].sort()).toEqual(PLATFORM_PERMISSIONS.map((d) => d.code).sort());
    });

    it('withholds administrator access, adjustment approval and rule publication from platform administrators', () => {
      const admin = PLATFORM_SYSTEM_ROLES.find((r) => r.code === 'platform_admin');
      expect(admin!.grants).not.toContain('platform.users.manage');
      expect(admin!.grants).not.toContain('platform.ledger.approve');
      expect(admin!.grants).not.toContain('platform.rules.publish');
      expect(admin!.grants).not.toContain('platform.declarations.publish');
    });

    it('keeps the read-only role free of manage, adjust, approve, publish, refund and access permissions', () => {
      const viewer = PLATFORM_SYSTEM_ROLES.find((r) => r.code === 'platform_viewer');
      for (const code of viewer!.grants) expect(code).toMatch(/\.read$/);
    });
  });

  describe('restricted mode (BRD p5)', () => {
    it('applies to suspended and expired companies', () => {
      expect([...RESTRICTED_COMPANY_STATUSES].sort()).toEqual(['expired', 'suspended']);
    });

    it('blocks only known company permissions', () => {
      expect(RESTRICTED_MODE_BLOCKED.size).toBeGreaterThan(0);
      for (const code of RESTRICTED_MODE_BLOCKED) {
        expect(isKnownPermission(code)).toBe(true);
        expect(isPlatformPermission(code)).toBe(false);
      }
    });

    it('blocks new assignments, payments, credit purchases and evidence pack generation, but not invitations (C24)', () => {
      expect([...RESTRICTED_MODE_BLOCKED].sort()).toEqual(['billing.checkout', 'billing.credits', 'jobs.assign', 'reports.generate']);
    });

    it('never blocks field capture, so pending field work can be recovered', () => {
      for (const d of COMPANY_PERMISSIONS.filter((p) => p.surface === 'app')) {
        expect(RESTRICTED_MODE_BLOCKED.has(d.code)).toBe(false);
      }
      expect(RESTRICTED_MODE_BLOCKED.has('jobs.read')).toBe(false);
    });
  });
});
