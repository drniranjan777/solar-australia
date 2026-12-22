import { Injectable } from '@nestjs/common';
import { inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ForbiddenError } from '../../common/errors/app-errors';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { platformSettings, type JobRoleCredentialRequirements } from '../../database/schema';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';
import {
  combinationProblem,
  type CombinationRole,
  grantsBeyond,
  type GrantScope,
  type HeldPermissions,
  type RoleCombinationSettings,
  type RoleGrant,
} from './role-catalogue';

/** A company role visible to the tenant (system roles and its own custom roles). */
export interface CompanyRoleRow {
  id: string;
  companyId: string | null;
  kind: 'system' | 'custom';
  code: string | null;
  name: string;
  description: string | null;
  icon: string | null;
  webAccess: boolean;
  appAccess: boolean;
  rowVersion: number;
  createdAt: Date;
  updatedAt: Date;
  grants: RoleGrant[];
}

const SETTING_KEYS = [
  'roles.maxRolesPerMember',
  'roles.permittedCombinations',
  'roles.separationOfDutiesPairs',
  'team.jobRoleCredentialRequirements',
  'team.credentialExpiringSoonDays',
] as const satisfies readonly PlatformSettingKey[];

export interface TeamRoleSettings extends RoleCombinationSettings {
  credentialRequirements: JobRoleCredentialRequirements;
  credentialExpiringSoonDays: number;
}

const toDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

/**
 * Database-backed role rules shared by the roles and team modules (exported by RolesModule):
 * - the tenant's roles with their grants;
 * - what the signed-in member holds, across all their roles and channels (grant rights, BRD p4:
 *   "check against the administrator's own grant rights");
 * - the role-combination settings (BRD p4-06) and their check (422 ROLE_COMBINATION_NOT_ALLOWED).
 * Every method runs on the caller's transaction (company scope, RLS applies).
 */
@Injectable()
export class RoleRulesService {
  /** Settings with registry defaults as fallback (invalid stored values fall back too). */
  async settings(tx: Tx): Promise<TeamRoleSettings> {
    const rows = await tx.select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(inArray(platformSettings.key, [...SETTING_KEYS]));
    const value = <T>(key: (typeof SETTING_KEYS)[number], ok: (v: unknown) => boolean): T => {
      const row = rows.find((r) => r.key === key);
      return row && ok(row.value) ? (row.value as T) : settingDefault<T>(key);
    };
    const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
    const positive = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;
    const combos = value<{ combinations?: unknown }>('roles.permittedCombinations', (v) => isObject(v) && Array.isArray((v as { combinations?: unknown }).combinations));
    const pairs = value<{ pairs?: unknown }>('roles.separationOfDutiesPairs', (v) => isObject(v) && Array.isArray((v as { pairs?: unknown }).pairs));
    return {
      maxRolesPerMember: value<number>('roles.maxRolesPerMember', positive),
      permittedCombinations: ((combos.combinations as unknown[]) ?? []).filter((c): c is string[] => Array.isArray(c) && c.every((x) => typeof x === 'string')),
      separationOfDutiesPairs: ((pairs.pairs as unknown[]) ?? []).filter(
        (p): p is { first: string; second: string; reason: string } =>
          !!p && typeof (p as { first?: unknown }).first === 'string' && typeof (p as { second?: unknown }).second === 'string',
      ).map((p) => ({ first: p.first, second: p.second, reason: typeof p.reason === 'string' ? p.reason : '' })),
      credentialRequirements: value<JobRoleCredentialRequirements>('team.jobRoleCredentialRequirements', isObject),
      credentialExpiringSoonDays: value<number>('team.credentialExpiringSoonDays', positive),
    };
  }

  /** Active company roles visible to the tenant with their grants: system roles first, then by name. */
  async companyRoles(tx: Tx, companyId: string, ids?: string[]): Promise<CompanyRoleRow[]> {
    if (ids && !ids.length) return [];
    const filter = ids ? sql`and r.id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``;
    const rows = rowsOf<{
      id: string;
      company_id: string | null;
      kind: 'system' | 'custom';
      code: string | null;
      name: string;
      description: string | null;
      icon: string | null;
      web_access: boolean;
      app_access: boolean;
      row_version: number;
      created_at: string | Date;
      updated_at: string | Date;
      grants: Array<{ permission: string; scope: GrantScope; web: boolean; app: boolean }> | null;
    }>(
      await tx.execute(sql`
        select r.id, r.company_id, r.kind, r.code, r.name, r.description, r.icon, r.web_access, r.app_access, r.row_version, r.created_at, r.updated_at,
          coalesce((select json_agg(json_build_object('permission', rp.permission, 'scope', rp.scope, 'web', rp.web_access, 'app', rp.app_access) order by rp.permission)
                    from role_permissions rp where rp.role_id = r.id), '[]'::json) as grants
        from roles r
        where r.scope = 'company' and r.archived_at is null
          and (r.company_id is null or r.company_id = ${companyId}::uuid) ${filter}
        order by (r.kind = 'system') desc, lower(r.name), r.id`),
    );
    return rows.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      kind: r.kind,
      code: r.code,
      name: r.name,
      description: r.description,
      icon: r.icon,
      webAccess: Boolean(r.web_access),
      appAccess: Boolean(r.app_access),
      rowVersion: Number(r.row_version),
      createdAt: toDate(r.created_at),
      updatedAt: toDate(r.updated_at),
      grants: (typeof r.grants === 'string' ? JSON.parse(r.grants) : (r.grants ?? [])) as RoleGrant[],
    }));
  }

  /**
   * Everything the signed-in member holds through their roles, on any channel, with the widest scope.
   * The session's own permissions are channel-filtered (a web session lacks app-only grants), so grant
   * rights are read from the roles directly.
   */
  async heldPermissions(tx: Tx, actor: Actor): Promise<HeldPermissions> {
    const held: HeldPermissions = new Map();
    if (!actor.membershipId) return held;
    const rows = rowsOf<{ permission: string; scope: GrantScope }>(
      await tx.execute(sql`
        select rp.permission, rp.scope
        from membership_roles mr
        join memberships m on m.id = mr.membership_id and m.status = 'active'
        join roles r on r.id = mr.role_id and r.scope = 'company' and r.archived_at is null
        join role_permissions rp on rp.role_id = r.id
        where mr.membership_id = ${actor.membershipId}::uuid`),
    );
    for (const r of rows) {
      if (r.permission.startsWith('platform.')) continue;
      if (held.get(r.permission) !== 'company') held.set(r.permission, r.scope);
    }
    return held;
  }

  /** 403 GRANT_EXCEEDS_OWN when the grants include a permission (or scope) the actor does not hold. */
  async assertGrantable(tx: Tx, actor: Actor, grants: Pick<RoleGrant, 'permission' | 'scope'>[], held?: HeldPermissions): Promise<void> {
    const beyond = grantsBeyond(held ?? (await this.heldPermissions(tx, actor)), grants);
    if (beyond.length) {
      throw new ForbiddenError('You can’t grant permissions you don’t hold.', 'GRANT_EXCEEDS_OWN', { permissions: beyond });
    }
  }

  /** 422 ROLE_COMBINATION_NOT_ALLOWED when the roles break a combination rule (BRD p4-06). */
  assertCombination(roles: CompanyRoleRow[], settings: RoleCombinationSettings, memberName?: string): void {
    const input: CombinationRole[] = roles.map((r) => ({ id: r.id, name: r.name, kind: r.kind, code: r.code, permissions: r.grants.map((g) => g.permission) }));
    const problem = combinationProblem(input, settings);
    if (problem) {
      const message = memberName ? `${memberName}: ${problem.message}` : problem.message;
      throw new BusinessRuleError('ROLE_COMBINATION_NOT_ALLOWED', message, { rule: problem.rule, ...problem.details, ...(memberName ? { member: memberName } : {}) });
    }
  }
}
