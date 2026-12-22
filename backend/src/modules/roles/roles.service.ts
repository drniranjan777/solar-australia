import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { COMPANY_PERMISSIONS } from '../../common/auth/permissions';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { rolePermissions, roles } from '../../database/schema';
import { openWork } from '../team/open-work';
import type { CreateRoleDto, EffectivePermissionsQueryDto, UpdateRoleDto } from './dto/roles.dto';
import type { EffectivePermissionsResponse, PermissionCatalogueItem, RoleDetail, RoleSummary } from './dto/roles.response';
import {
  accessScopeOf,
  combinationProblem,
  credentialTypesForPermission,
  effectiveGroups,
  type GrantProblem,
  isRegulated,
  normaliseGrants,
  removesAccess,
  rolesRequiredCredentialTypes,
  type RoleGrant,
  scopeCovers,
  supportsApp,
  supportsWeb,
} from './role-catalogue';
import { type CompanyRoleRow, RoleRulesService } from './role-rules.service';

const MANAGE = 'roles.manage';

/**
 * Company roles and permissions (C26, C50; BRD p4). System roles are read-only for companies; custom
 * roles are created and edited from the company-grantable catalogue only, never beyond the editor's own
 * grants, never with platform permissions (also enforced by role_permissions_scope_guard), and every
 * member holding an edited role must still satisfy the role-combination settings (BRD p4-06).
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly rules: RoleRulesService,
  ) {}

  // ------------------------------------------------------------------ reads

  async list(actor: Actor): Promise<RoleSummary[]> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      const all = await this.rules.companyRoles(tx, companyId);
      const counts = await this.memberCounts(tx, companyId);
      return all.map((r) => this.summary(r, counts.get(r.id) ?? 0));
    });
  }

  async detail(actor: Actor, roleId: string): Promise<RoleDetail> {
    return this.db.tx((tx) => this.detailIn(tx, actor, roleId));
  }

  private async detailIn(tx: Tx, actor: Actor, roleId: string): Promise<RoleDetail> {
    const role = await this.role(tx, actor.companyId!, roleId);
    const count = (await this.memberCounts(tx, actor.companyId!, roleId)).get(role.id) ?? 0;
    const editable = role.kind === 'custom' && can(actor, MANAGE);
    return {
      ...this.summary(role, count),
      grants: role.grants.map((g) => ({ permission: g.permission, scope: g.scope, web: g.web, app: g.app })),
      canEdit: editable,
      canDelete: editable && count === 0,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    };
  }

  /** GET /permissions: the company catalogue with the caller's grant rights. */
  async permissions(actor: Actor): Promise<PermissionCatalogueItem[]> {
    return this.db.tx(async (tx) => {
      const held = await this.rules.heldPermissions(tx, actor);
      const settings = await this.rules.settings(tx);
      return COMPANY_PERMISSIONS.map((def) => {
        const grantableScopes = def.scopes.filter((s) => scopeCovers(held.get(def.code), s));
        return {
          code: def.code,
          module: def.module,
          label: def.label,
          description: def.description,
          supportsWeb: supportsWeb(def),
          supportsApp: supportsApp(def),
          scopes: [...def.scopes],
          sensitive: !!def.sensitive,
          regulated: isRegulated(def.code),
          credentialTypes: credentialTypesForPermission(def.code, settings.credentialRequirements),
          grantableByMe: grantableScopes.length > 0,
          grantableScopes,
        };
      });
    });
  }

  /** C25 effective permissions of one or more roles on the chosen login channels. */
  async effective(actor: Actor, query: EffectivePermissionsQueryDto): Promise<EffectivePermissionsResponse> {
    return this.db.tx(async (tx) => {
      const ids = [...new Set(query.roleIds)];
      const chosen = await this.rules.companyRoles(tx, actor.companyId!, ids);
      if (chosen.length !== ids.length) throw new NotFoundError('Role');
      const settings = await this.rules.settings(tx);
      const grants = chosen.flatMap((r) => r.grants);
      const problem = combinationProblem(
        chosen.map((r) => ({ id: r.id, name: r.name, kind: r.kind, code: r.code, permissions: r.grants.map((g) => g.permission) })),
        settings,
      );
      const webAvailable = chosen.some((r) => r.webAccess);
      const appAvailable = chosen.some((r) => r.appAccess);
      const channels = { web: (query.web ?? true) && webAvailable, app: (query.app ?? true) && appAvailable };
      const effectiveGrants = effectiveGroups(grants, channels);
      const granted = effectiveGrants.flatMap((g) => g.permissions.map((p) => p.code));
      return {
        groups: effectiveGrants,
        webAvailable,
        appAvailable,
        requiredCredentialTypes: rolesRequiredCredentialTypes(
          chosen.map((r) => ({ kind: r.kind, code: r.code, permissions: r.grants.filter((g) => granted.includes(g.permission)).map((g) => g.permission) })),
          settings.credentialRequirements,
        ),
        combinationProblem: problem?.message ?? null,
      };
    });
  }

  // ------------------------------------------------------------------ writes

  /** C50 "Create role". */
  async create(actor: Actor, dto: CreateRoleDto): Promise<RoleDetail> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      const grants = this.validated(dto);
      await this.assertNameFree(tx, companyId, dto.name);
      await this.rules.assertGrantable(tx, actor, grants);
      const id = randomUUID();
      await tx.insert(roles).values({
        id,
        companyId,
        scope: 'company',
        kind: 'custom',
        name: dto.name,
        description: dto.description || null,
        icon: dto.icon ?? null,
        webAccess: dto.webAccess,
        appAccess: dto.appAccess,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      if (grants.length) await tx.insert(rolePermissions).values(grants.map((g) => ({ roleId: id, permission: g.permission, scope: g.scope, webAccess: g.web, appAccess: g.app })));
      await this.audit.record(
        {
          action: 'role.created',
          entityType: 'role',
          entityId: id,
          summary: `Created the ${dto.name} role with ${grants.length} permission${grants.length === 1 ? '' : 's'}`,
          after: { name: dto.name, accessScope: dto.accessScope, webAccess: dto.webAccess, appAccess: dto.appAccess, grants: auditGrants(grants) },
        },
        tx,
      );
      return this.detailIn(tx, actor, id);
    });
  }

  /** C26 "Save role". */
  async update(actor: Actor, roleId: string, dto: UpdateRoleDto, confirmImpact = false): Promise<RoleDetail> {
    return this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`team.access:${companyId}`}))`);
      const role = await this.role(tx, companyId, roleId);
      if (role.kind === 'system') {
        throw new ConflictError('SYSTEM_ROLE', 'System role permissions are fixed. Create a custom role instead.');
      }
      if (role.rowVersion !== dto.rowVersion) throw ConflictError.stale('role');
      const grants = this.validated(dto);
      if (dto.name.toLowerCase() !== role.name.toLowerCase()) await this.assertNameFree(tx, companyId, dto.name, role.id);

      // Only new or widened grants need the editor's own rights; unchanged grants may stay.
      const before = new Map(role.grants.map((g) => [g.permission, g]));
      const added = grants.filter((g) => {
        const b = before.get(g.permission);
        return !b || (b.scope === 'assigned' && g.scope === 'company');
      });
      await this.rules.assertGrantable(tx, actor, added);

      const holders = await this.holders(tx, companyId, role.id);
      if (holders.length) {
        const settings = await this.rules.settings(tx);
        const updatedRole: CompanyRoleRow = { ...role, name: dto.name, grants };
        const otherRoles = await this.rules.companyRoles(tx, companyId, [...new Set(holders.flatMap((h) => h.roleIds))]);
        for (const h of holders) {
          const set = h.roleIds.map((id) => (id === role.id ? updatedRole : otherRoles.find((r) => r.id === id))).filter((r): r is CompanyRoleRow => !!r);
          this.rules.assertCombination(set, settings, h.name);
        }
        // Members who lose a channel keep their login access; the role simply stops granting on it.
        if (!confirmImpact && removesAccess(role.grants, grants)) {
          const work = await openWork(tx, companyId, holders.map((h) => h.membershipId));
          if (work.length) {
            const members = new Set(work.map((w) => w.membershipId)).size;
            throw new ConflictError(
              'IMPACT_CONFIRMATION_REQUIRED',
              `Apply changes to ${holders.length} ${holders.length === 1 ? 'person' : 'people'}? ${work.length} open assignment${work.length === 1 ? ' uses' : 's use'} these permissions.`,
              { membersAffected: holders.length, membersWithOpenWork: members, openAssignments: work.length },
            );
          }
        }
      }

      const updated = await tx
        .update(roles)
        .set({
          name: dto.name,
          description: dto.description === undefined ? role.description : dto.description || null,
          icon: dto.icon === undefined ? role.icon : dto.icon,
          webAccess: dto.webAccess,
          appAccess: dto.appAccess,
          updatedBy: actor.userId,
          updatedAt: new Date(),
          rowVersion: sql`${roles.rowVersion} + 1`,
        })
        .where(and(eq(roles.id, role.id), eq(roles.rowVersion, dto.rowVersion)))
        .returning({ id: roles.id });
      if (!updated.length) throw ConflictError.stale('role');
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, role.id));
      if (grants.length) await tx.insert(rolePermissions).values(grants.map((g) => ({ roleId: role.id, permission: g.permission, scope: g.scope, webAccess: g.web, appAccess: g.app })));
      await this.audit.record(
        {
          action: 'role.updated',
          entityType: 'role',
          entityId: role.id,
          summary: `Updated the ${dto.name} role (${holders.length} member${holders.length === 1 ? '' : 's'})`,
          before: { name: role.name, accessScope: accessScopeOf(role.grants), webAccess: role.webAccess, appAccess: role.appAccess, grants: auditGrants(role.grants) },
          after: { name: dto.name, accessScope: dto.accessScope, webAccess: dto.webAccess, appAccess: dto.appAccess, grants: auditGrants(grants), impactConfirmed: confirmImpact },
        },
        tx,
      );
      return this.detailIn(tx, actor, role.id);
    });
  }

  /** C26 "Delete role" (custom roles nobody holds). The row is archived so history keeps its name. */
  async remove(actor: Actor, roleId: string, rowVersion: number): Promise<void> {
    await this.db.tx(async (tx) => {
      const companyId = actor.companyId!;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`team.access:${companyId}`}))`);
      const role = await this.role(tx, companyId, roleId);
      if (role.kind === 'system') throw new ConflictError('SYSTEM_ROLE', 'System roles can’t be deleted.');
      if (role.rowVersion !== rowVersion) throw ConflictError.stale('role');
      const count = (await this.memberCounts(tx, companyId, role.id)).get(role.id) ?? 0;
      if (count > 0) {
        throw new ConflictError('ROLE_IN_USE', `${count} ${count === 1 ? 'person holds' : 'people hold'} this role. Change their roles before deleting it.`, { memberCount: count });
      }
      const updated = await tx
        .update(roles)
        .set({ archivedAt: new Date(), archivedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${roles.rowVersion} + 1` })
        .where(and(eq(roles.id, role.id), eq(roles.rowVersion, rowVersion)))
        .returning({ id: roles.id });
      if (!updated.length) throw ConflictError.stale('role');
      await this.audit.record(
        { action: 'role.deleted', entityType: 'role', entityId: role.id, summary: `Deleted the ${role.name} role`, before: { name: role.name, grants: auditGrants(role.grants) } },
        tx,
      );
    });
  }

  // ------------------------------------------------------------------ helpers

  private summary(r: CompanyRoleRow, memberCount: number): RoleSummary {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      icon: r.icon,
      kind: r.kind,
      isSystem: r.kind === 'system',
      memberCount,
      accessScope: accessScopeOf(r.grants),
      webAccess: r.webAccess,
      appAccess: r.appAccess,
      permissionCount: r.grants.filter((g) => !g.permission.startsWith('platform.')).length,
      regulated: r.grants.some((g) => isRegulated(g.permission)),
      rowVersion: r.rowVersion,
    };
  }

  private async role(tx: Tx, companyId: string, roleId: string): Promise<CompanyRoleRow> {
    const [role] = await this.rules.companyRoles(tx, companyId, [roleId]);
    if (!role) throw new NotFoundError('Role');
    return role;
  }

  /** Members (not removed) holding each role, or one role. */
  private async memberCounts(tx: Tx, companyId: string, roleId?: string): Promise<Map<string, number>> {
    const rows = rowsOf<{ role_id: string; n: number }>(
      await tx.execute(sql`
        select mr.role_id, count(*)::int as n
        from membership_roles mr join memberships m on m.id = mr.membership_id
        where mr.company_id = ${companyId}::uuid and m.status <> 'removed' ${roleId ? sql`and mr.role_id = ${roleId}::uuid` : sql``}
        group by mr.role_id`),
    );
    return new Map(rows.map((r) => [r.role_id, Number(r.n)]));
  }

  private async holders(tx: Tx, companyId: string, roleId: string): Promise<Array<{ membershipId: string; name: string; roleIds: string[] }>> {
    const rows = rowsOf<{ membership_id: string; name: string; role_ids: string[] }>(
      await tx.execute(sql`
        select m.id as membership_id, btrim(u.first_name || ' ' || u.last_name) as name,
          (select array_agg(mr2.role_id) from membership_roles mr2 where mr2.membership_id = m.id) as role_ids
        from membership_roles mr
        join memberships m on m.id = mr.membership_id
        join users u on u.id = m.user_id
        where mr.company_id = ${companyId}::uuid and mr.role_id = ${roleId}::uuid and m.status <> 'removed'`),
    );
    return rows.map((r) => ({ membershipId: r.membership_id, name: r.name, roleIds: (r.role_ids ?? []).map(String) }));
  }

  private validated(dto: CreateRoleDto): RoleGrant[] {
    if (!dto.webAccess && !dto.appAccess) throw ValidationFailedError.field('webAccess', 'Enable web access or mobile login.');
    const { grants, problems } = normaliseGrants(dto.grants, { accessScope: dto.accessScope, webAccess: dto.webAccess, appAccess: dto.appAccess });
    if (problems.length) throw grantProblemsError(problems);
    return grants;
  }

  /** Names are unique per company, ignoring case, including the system role names. */
  private async assertNameFree(tx: Tx, companyId: string, name: string, exceptId?: string): Promise<void> {
    const [row] = rowsOf<{ id: string }>(
      await tx.execute(sql`
        select r.id from roles r
        where r.scope = 'company' and r.archived_at is null and (r.company_id is null or r.company_id = ${companyId}::uuid)
          and lower(r.name) = lower(${name}) ${exceptId ? sql`and r.id <> ${exceptId}::uuid` : sql``}
        limit 1`),
    );
    if (row) throw new ConflictError('DUPLICATE_ROLE_NAME', 'A role with this name already exists.', { field: 'name' });
  }
}

/** 422 listing every permission that can't be granted (C50 "Some permissions can’t be granted"). */
export function grantProblemsError(problems: GrantProblem[]): BusinessRuleError {
  const code = problems.some((p) => p.code === 'PLATFORM_PERMISSION') ? 'PLATFORM_PERMISSION' : problems[0].code;
  return new BusinessRuleError(code, 'Some permissions can’t be granted.', { problems });
}

function auditGrants(grants: RoleGrant[]): string[] {
  return grants.map((g) => `${g.permission}:${g.scope}:${[g.web ? 'web' : '', g.app ? 'app' : ''].filter(Boolean).join('+')}`);
}
