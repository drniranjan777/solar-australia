/*
 * Pure helpers over the permission catalogue (backend/src/common/auth/permissions.ts) used by the roles
 * and team modules: which channels a company permission supports, which grants a role may hold, the
 * credential a regulated permission needs, and the effective-permission groups shown on C25 and C26.
 * No database access here, so the rules are unit-tested in role-catalogue.spec.ts.
 */
import { COMPANY_PERMISSIONS, isPlatformPermission, PERMISSION_INDEX, type PermissionDef, type PermissionScopeOption } from '../../common/auth/permissions';
import type { CredentialType, JobRoleCredentialRequirements } from '../../database/schema';

export type GrantScope = PermissionScopeOption;

/** One stored grant of a role (role_permissions row). */
export interface RoleGrant {
  permission: string;
  scope: GrantScope;
  web: boolean;
  app: boolean;
}

/** A requested grant: the permission and the channels it applies on. */
export interface GrantRequest {
  permission: string;
  web: boolean;
  app: boolean;
}

/** A permission the actor holds, with its widest scope (any channel). */
export type HeldPermissions = Map<string, GrantScope>;

/**
 * Regulated permissions and the job role whose credential requirement applies
 * (setting team.jobRoleCredentialRequirements). The credential type itself always comes from the
 * setting, never from the role name (BRD p4).
 */
export const REGULATED_PERMISSIONS: Record<string, 'installer' | 'designer' | 'electrician'> = {
  'signatures.sign_installer': 'installer',
  'signatures.sign_designer': 'designer',
  'signatures.sign_electrician': 'electrician',
};

export function isRegulated(code: string): boolean {
  return code in REGULATED_PERMISSIONS;
}

export function supportsWeb(def: PermissionDef): boolean {
  return def.surface === 'web' || def.surface === 'both';
}

export function supportsApp(def: PermissionDef): boolean {
  return def.surface === 'app' || def.surface === 'both';
}

/** Company permission definition, or undefined for unknown and platform codes. */
export function companyPermission(code: string): PermissionDef | undefined {
  const def = PERMISSION_INDEX.get(code);
  return def && def.surface !== 'platform' && !isPlatformPermission(code) ? def : undefined;
}

/**
 * Scope stored for a grant: permissions with a single allowed scope always use it (jobs.create is
 * company-wide, evidence.capture is assigned-only); the others follow the role's access scope (C26
 * "Access scope": Assigned jobs | All company jobs).
 */
export function grantScopeFor(def: PermissionDef, accessScope: GrantScope): GrantScope {
  if (def.scopes.length === 1) return def.scopes[0];
  return def.scopes.includes(accessScope) ? accessScope : def.scopes[0];
}

/**
 * Access scope shown for a role: "assigned" when any permission that can be either scope is granted
 * for assigned jobs only; "company" otherwise (also for roles without such permissions).
 */
export function accessScopeOf(grants: Pick<RoleGrant, 'permission' | 'scope'>[]): GrantScope {
  for (const g of grants) {
    const def = PERMISSION_INDEX.get(g.permission);
    if (def && def.scopes.length > 1 && g.scope === 'assigned') return 'assigned';
  }
  return 'company';
}

/** Scope `held` covers `wanted` when it is the same or wider (company covers assigned). */
export function scopeCovers(held: GrantScope | undefined, wanted: GrantScope): boolean {
  if (!held) return false;
  return held === 'company' || wanted === 'assigned';
}

export interface GrantProblem {
  permission: string;
  code: 'UNKNOWN_PERMISSION' | 'PLATFORM_PERMISSION' | 'UNSUPPORTED_CHANNEL' | 'CHANNEL_DISABLED' | 'NO_CHANNEL' | 'DUPLICATE_PERMISSION';
  message: string;
}

/**
 * Validates requested grants against the catalogue and the role's enabled channels and turns them into
 * stored grants. Problems are returned, not thrown, so the API can list every rejected key at once
 * (C50 "Some permissions can’t be granted").
 */
export function normaliseGrants(
  requests: GrantRequest[],
  role: { accessScope: GrantScope; webAccess: boolean; appAccess: boolean },
): { grants: RoleGrant[]; problems: GrantProblem[] } {
  const grants: RoleGrant[] = [];
  const problems: GrantProblem[] = [];
  const seen = new Set<string>();
  for (const r of requests) {
    if (seen.has(r.permission)) {
      problems.push({ permission: r.permission, code: 'DUPLICATE_PERMISSION', message: 'This permission is listed more than once.' });
      continue;
    }
    seen.add(r.permission);
    if (isPlatformPermission(r.permission)) {
      problems.push({ permission: r.permission, code: 'PLATFORM_PERMISSION', message: 'Platform permissions are reserved for Solara and can’t be granted to company roles.' });
      continue;
    }
    const def = companyPermission(r.permission);
    if (!def) {
      problems.push({ permission: r.permission, code: 'UNKNOWN_PERMISSION', message: 'This permission does not exist.' });
      continue;
    }
    if (!r.web && !r.app) {
      problems.push({ permission: r.permission, code: 'NO_CHANNEL', message: 'Allow the permission on the web portal, the field app or both.' });
      continue;
    }
    if ((r.web && !supportsWeb(def)) || (r.app && !supportsApp(def))) {
      problems.push({
        permission: r.permission,
        code: 'UNSUPPORTED_CHANNEL',
        message: supportsApp(def) ? 'This action is only available in the field app.' : 'This action is only available in the web portal.',
      });
      continue;
    }
    if ((r.web && !role.webAccess) || (r.app && !role.appAccess)) {
      problems.push({ permission: r.permission, code: 'CHANNEL_DISABLED', message: 'Enable the channel on the role before granting permissions on it.' });
      continue;
    }
    grants.push({ permission: def.code, scope: grantScopeFor(def, role.accessScope), web: r.web, app: r.app });
  }
  return { grants, problems };
}

/** Grants the actor may not give: they must hold the permission at the same or a wider scope (BRD p4). */
export function grantsBeyond(held: HeldPermissions, grants: Pick<RoleGrant, 'permission' | 'scope'>[]): string[] {
  return grants.filter((g) => !scopeCovers(held.get(g.permission), g.scope)).map((g) => g.permission);
}

/** Credential types required by a set of grants (setting team.jobRoleCredentialRequirements). */
export function requiredCredentialTypes(permissions: Iterable<string>, requirements: JobRoleCredentialRequirements): CredentialType[] {
  const out: CredentialType[] = [];
  for (const code of permissions) {
    const jobRole = REGULATED_PERMISSIONS[code];
    if (!jobRole) continue;
    const type = requirements[jobRole]?.types?.[0];
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}

/**
 * Credential types a role requires its holders to keep (C24/C25 credential status, invite checks).
 * System roles: the installer, designer and electrician roles require their job role's credential.
 * Other system roles (e.g. Company Admin) may hold signing permissions but need the credential only
 * when actually assigned to sign, which the assignment and signature checks enforce. Custom roles:
 * every regulated signing permission they grant requires its credential.
 */
export function roleRequiredCredentialTypes(
  role: { kind: 'system' | 'custom'; code: string | null; permissions: Iterable<string> },
  requirements: JobRoleCredentialRequirements,
): CredentialType[] {
  if (role.kind === 'system') {
    const jobRole = Object.values(REGULATED_PERMISSIONS).find((r) => r === role.code);
    const type = jobRole ? requirements[jobRole]?.types?.[0] : undefined;
    return type ? [type] : [];
  }
  return requiredCredentialTypes(role.permissions, requirements);
}

/** Credential types required by any of the roles. */
export function rolesRequiredCredentialTypes(
  roles: Array<{ kind: 'system' | 'custom'; code: string | null; permissions: Iterable<string> }>,
  requirements: JobRoleCredentialRequirements,
): CredentialType[] {
  const out: CredentialType[] = [];
  for (const r of roles) for (const t of roleRequiredCredentialTypes(r, requirements)) if (!out.includes(t)) out.push(t);
  return out;
}

/** Job role → credential types for display (types the requirement accepts). */
export function credentialTypesForPermission(code: string, requirements: JobRoleCredentialRequirements): CredentialType[] {
  const jobRole = REGULATED_PERMISSIONS[code];
  return jobRole ? [...(requirements[jobRole]?.types ?? [])] : [];
}

/** Catalogue module order (as listed in permissions.ts). */
export const COMPANY_MODULES: string[] = [...new Set(COMPANY_PERMISSIONS.map((p) => p.module))];

export interface EffectiveGroup {
  module: string;
  allowed: boolean;
  summary: string;
  permissions: Array<{ code: string; label: string; scope: GrantScope; web: boolean; app: boolean }>;
}

/**
 * Merges grants of several roles (widest scope, union of channels) limited to the member's login
 * channels, then groups them by catalogue module (C25 "Effective permissions").
 */
export function effectiveGroups(grants: RoleGrant[], channels: { web: boolean; app: boolean }): EffectiveGroup[] {
  const merged = new Map<string, RoleGrant>();
  for (const g of grants) {
    const def = companyPermission(g.permission);
    if (!def) continue;
    const web = g.web && channels.web && supportsWeb(def);
    const app = g.app && channels.app && supportsApp(def);
    if (!web && !app) continue;
    const current = merged.get(g.permission);
    if (!current) merged.set(g.permission, { permission: g.permission, scope: g.scope, web, app });
    else merged.set(g.permission, { permission: g.permission, scope: current.scope === 'company' || g.scope === 'company' ? 'company' : 'assigned', web: current.web || web, app: current.app || app });
  }
  return COMPANY_MODULES.map((module) => {
    const permissions = COMPANY_PERMISSIONS.filter((p) => p.module === module && merged.has(p.code)).map((p) => {
      const g = merged.get(p.code)!;
      return { code: p.code, label: p.label, scope: g.scope, web: g.web, app: g.app };
    });
    const allowed = permissions.length > 0;
    let summary = 'Not granted';
    if (allowed) {
      const labels = permissions.map((p) => p.label);
      const scope = permissions.some((p) => p.scope === 'assigned') && permissions.every((p) => p.scope === 'assigned') ? ' (assigned jobs)' : '';
      summary = (labels.length > 2 ? `${labels.slice(0, 2).join(', ')} and ${labels.length - 2} more` : labels.join(' and ')) + scope;
    }
    return { module, allowed, summary, permissions };
  });
}

/** True when the grants changed in a way that removes access (a permission, a channel or company scope dropped). */
export function removesAccess(before: RoleGrant[], after: RoleGrant[]): boolean {
  const next = new Map(after.map((g) => [g.permission, g]));
  for (const b of before) {
    const a = next.get(b.permission);
    if (!a) return true;
    if ((b.web && !a.web) || (b.app && !a.app)) return true;
    if (b.scope === 'company' && a.scope === 'assigned') return true;
  }
  return false;
}

// ------------------------------------------------------------------ role combinations (BRD p4-06)

export interface RoleCombinationSettings {
  maxRolesPerMember: number;
  permittedCombinations: string[][];
  separationOfDutiesPairs: Array<{ first: string; second: string; reason: string }>;
}

export interface CombinationRole {
  id: string;
  name: string;
  kind: 'system' | 'custom';
  code: string | null;
  permissions: string[];
}

export interface CombinationProblem {
  rule: 'max_roles' | 'permitted_combinations' | 'separation_of_duties';
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Checks one member's set of roles against the platform settings:
 * - at most roles.maxRolesPerMember roles;
 * - with more than one system role, all system role codes appear together in one
 *   roles.permittedCombinations set;
 * - no roles.separationOfDutiesPairs pair is granted across roles while no single role grants both.
 */
export function combinationProblem(roles: CombinationRole[], settings: RoleCombinationSettings): CombinationProblem | null {
  if (roles.length > settings.maxRolesPerMember) {
    return {
      rule: 'max_roles',
      message: `A team member can hold at most ${settings.maxRolesPerMember} role${settings.maxRolesPerMember === 1 ? '' : 's'}.`,
      details: { maxRolesPerMember: settings.maxRolesPerMember },
    };
  }
  const systemCodes = roles.filter((r) => r.kind === 'system' && r.code).map((r) => r.code!);
  if (systemCodes.length > 1 && !settings.permittedCombinations.some((set) => systemCodes.every((c) => set.includes(c)))) {
    const names = roles.filter((r) => r.kind === 'system').map((r) => r.name);
    return {
      rule: 'permitted_combinations',
      message: `${names.join(' and ')} can’t be held together. Choose roles from one permitted combination.`,
      details: { roles: names },
    };
  }
  for (const pair of settings.separationOfDutiesPairs) {
    const grantsFirst = roles.some((r) => r.permissions.includes(pair.first));
    const grantsSecond = roles.some((r) => r.permissions.includes(pair.second));
    const single = roles.some((r) => r.permissions.includes(pair.first) && r.permissions.includes(pair.second));
    if (grantsFirst && grantsSecond && !single) {
      const first = PERMISSION_INDEX.get(pair.first)?.label ?? pair.first;
      const second = PERMISSION_INDEX.get(pair.second)?.label ?? pair.second;
      return {
        rule: 'separation_of_duties',
        message: `“${first}” and “${second}” can’t be combined across roles. ${pair.reason}`.trim(),
        details: { first: pair.first, second: pair.second },
      };
    }
  }
  return null;
}
