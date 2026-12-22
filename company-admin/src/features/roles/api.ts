import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/roles/dto/roles.response.ts field for field.

export type AccessScope = 'company' | 'assigned';

export interface RoleGrantResponse {
  permission: string;
  scope: AccessScope;
  web: boolean;
  app: boolean;
}

export interface RoleSummary {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  icon: string | null;
  kind: 'system' | 'custom';
  isSystem: boolean;
  memberCount: number;
  accessScope: AccessScope;
  webAccess: boolean;
  appAccess: boolean;
  permissionCount: number;
  regulated: boolean;
  rowVersion: number;
}

export interface RoleDetail extends RoleSummary {
  grants: RoleGrantResponse[];
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PermissionCatalogueItem {
  code: string;
  module: string;
  label: string;
  description: string;
  supportsWeb: boolean;
  supportsApp: boolean;
  scopes: AccessScope[];
  sensitive: boolean;
  regulated: boolean;
  credentialTypes: string[];
  grantableByMe: boolean;
  grantableScopes: AccessScope[];
}

export interface EffectivePermissionItem {
  code: string;
  label: string;
  scope: AccessScope;
  web: boolean;
  app: boolean;
}

export interface EffectivePermissionGroup {
  module: string;
  allowed: boolean;
  summary: string;
  permissions: EffectivePermissionItem[];
}

export interface EffectivePermissionsResponse {
  groups: EffectivePermissionGroup[];
  webAvailable: boolean;
  appAvailable: boolean;
  requiredCredentialTypes: string[];
  combinationProblem: string | null;
}

/** Body of POST /roles and PUT /roles/:roleId (backend dto/roles.dto.ts). */
export interface RoleInput {
  name: string;
  description?: string | null;
  icon?: string | null;
  accessScope: AccessScope;
  webAccess: boolean;
  appAccess: boolean;
  grants: Array<{ permission: string; web: boolean; app: boolean }>;
}

/** One rejected key of a 422 (details.problems). */
export interface GrantProblem {
  permission: string;
  code: string;
  message: string;
}

export const rolesKeys = {
  all: ['roles'] as const,
  list: ['roles', 'list'] as const,
  detail: (id: string) => ['roles', 'detail', id] as const,
  catalogue: ['roles', 'permissions'] as const,
};

export function useRoles() {
  const client = useApiClient();
  return useQuery({ queryKey: rolesKeys.list, queryFn: () => client.request<RoleSummary[]>('/roles') });
}

export function useRole(roleId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: rolesKeys.detail(roleId ?? ''),
    queryFn: () => client.request<RoleDetail>(`/roles/${encodeURIComponent(roleId!)}`),
    enabled: !!roleId,
  });
}

export function usePermissionCatalogue() {
  const client = useApiClient();
  return useQuery({ queryKey: rolesKeys.catalogue, queryFn: () => client.request<PermissionCatalogueItem[]>('/permissions'), staleTime: 5 * 60_000 });
}

/** Role mutations; each runs through useStepUp() (roles.manage is a sensitive permission). */
export function useRoleActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: rolesKeys.all });

  const create = useMutation({
    mutationFn: ({ idempotencyKey, ...body }: RoleInput & { idempotencyKey: string }) =>
      stepUp(() => client.request<RoleDetail>('/roles', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } })),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ roleId, confirmImpact, ...body }: RoleInput & { roleId: string; rowVersion: number; confirmImpact?: boolean }) =>
      stepUp(() =>
        client.request<RoleDetail>(`/roles/${encodeURIComponent(roleId)}`, { method: 'PUT', body, query: confirmImpact ? { confirmImpact: 'true' } : undefined }),
      ),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ roleId, rowVersion }: { roleId: string; rowVersion: number }) =>
      stepUp(() => client.request<void>(`/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE', query: { rowVersion } })),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

export { newIdempotencyKey };
