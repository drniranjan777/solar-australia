import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey, type ApiClient } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/platform-users/dto/platform-users.response.ts field for field.

export type UserAccessTab = 'platform' | 'company-admins';
export type UserAccessStatus = 'active' | 'invited' | 'suspended' | 'disabled' | 'locked';

export interface UserAccessItem {
  userId: string;
  fullName: string;
  email: string | null;
  roleId: string | null;
  roleCode: string | null;
  roleName: string;
  title: string | null;
  membershipId: string | null;
  companyId: string | null;
  companyCode: string | null;
  companyName: string | null;
  isPrimaryAdmin: boolean;
  suspensionSource: 'company' | 'platform' | null;
  mfaEnrolled: boolean;
  lastSignInAt: string | null;
  status: UserAccessStatus;
  isSelf: boolean;
}

export type UserAccessCounts = Schemas['UserAccessCounts'];

export interface UserAccessPage {
  items: UserAccessItem[];
  page: number;
  pageSize: number;
  total: number;
  counts: UserAccessCounts;
}

export type InvitationStateResponse = Schemas['InvitationStateResponse'];

export type PersonRef = Schemas['PersonRef'];

export interface MfaState {
  enrolled: boolean;
  method: string | null;
  enrolledAt: string | null;
}

export interface PlatformAccess {
  membershipId: string;
  status: 'active' | 'invited' | 'suspended';
  roleId: string;
  roleCode: string | null;
  roleName: string;
  title: string | null;
  invitedAt: string | null;
  invitedBy: PersonRef | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  invitation: InvitationStateResponse | null;
  rowVersion: number;
}

export interface CompanyAdminAccess {
  membershipId: string;
  companyId: string;
  companyCode: string;
  companyName: string;
  companyStatus: string;
  isPrimaryAdmin: boolean;
  status: 'active' | 'invited' | 'suspended' | 'disabled' | 'locked';
  suspensionSource: 'company' | 'platform' | null;
  suspendedReason: string | null;
  roleNames: string;
  invitation: InvitationStateResponse | null;
}

export interface UserAccessDetail {
  userId: string;
  fullName: string;
  email: string | null;
  userStatus: 'invited' | 'active' | 'disabled' | 'locked';
  lastSignInAt: string | null;
  mfa: MfaState;
  activeSessions: number;
  isSelf: boolean;
  platform: PlatformAccess | null;
  companyAdminships: CompanyAdminAccess[];
}

export interface InvitationSentResponse {
  userId: string;
  status: 'invited';
  expiresAt: string;
  channel: 'email' | 'sms' | 'email_sms';
  sentToEmail: string | null;
  sentToMobile: string | null;
}

export type MfaResetResponse = Schemas['MfaResetResponse'];

export type SessionsRevokedResponse = Schemas['SessionsRevokedResponse'];

export interface PlatformRoleResponse {
  id: string;
  code: string | null;
  name: string;
  description: string | null;
  permissions: string[];
  memberCount: number;
}

export interface UserAccessFilters {
  tab: UserAccessTab;
  q?: string;
  roleId?: string;
  companyId?: string;
  status?: string;
  mfa?: string;
  page: number;
  pageSize: number;
}

export interface InviteInput {
  firstName: string;
  lastName: string;
  email: string;
  platformRoleId: string;
  title?: string;
  message?: string;
}

export const usersKeys = {
  all: ['platform-users'] as const,
  list: (filters: UserAccessFilters) => ['platform-users', 'list', filters] as const,
  detail: (userId: string) => ['platform-users', 'detail', userId] as const,
  roles: ['platform-users', 'roles'] as const,
};

export function fetchUsers(client: ApiClient, filters: UserAccessFilters): Promise<UserAccessPage> {
  return client.request<UserAccessPage>('/platform/users', { query: { ...filters } });
}

export function useUsers(filters: UserAccessFilters) {
  const client = useApiClient();
  return useQuery({ queryKey: usersKeys.list(filters), queryFn: () => fetchUsers(client, filters), placeholderData: keepPreviousData });
}

export function useUserDetail(userId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: usersKeys.detail(userId ?? ''),
    queryFn: () => client.request<UserAccessDetail>(`/platform/users/${encodeURIComponent(userId!)}`),
    enabled: !!userId,
  });
}

export function usePlatformRoles() {
  const client = useApiClient();
  return useQuery({ queryKey: usersKeys.roles, queryFn: () => client.request<PlatformRoleResponse[]>('/platform/roles'), staleTime: 60_000 });
}

/** Mutations of UI-03. Each runs through useStepUp(): the API asks for a recent step-up. */
export function useUserActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: usersKeys.all });
  const base = (userId: string) => `/platform/users/${encodeURIComponent(userId)}`;

  const invite = useMutation({
    mutationFn: (input: InviteInput & { idempotencyKey: string }) => {
      const { idempotencyKey, ...body } = input;
      return stepUp(() => client.request<InvitationSentResponse>('/platform/users/invitations', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }));
    },
    onSuccess: invalidate,
  });
  const changeRole = useMutation({
    mutationFn: ({ userId, ...body }: { userId: string; platformRoleId: string; title?: string; reason: string; rowVersion: number }) =>
      stepUp(() => client.request<UserAccessDetail>(base(userId), { method: 'PATCH', body })),
    onSuccess: invalidate,
  });
  const resend = useMutation({
    mutationFn: ({ userId, membershipId }: { userId: string; membershipId?: string }) =>
      client.request<InvitationSentResponse>(`${base(userId)}/invitations/resend`, { method: 'POST', body: membershipId ? { membershipId } : {} }),
    onSuccess: invalidate,
  });
  const resetMfa = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason: string }) => stepUp(() => client.request<MfaResetResponse>(`${base(userId)}/mfa/reset`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const revokeSessions = useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason: string }) =>
      stepUp(() => client.request<SessionsRevokedResponse>(`${base(userId)}/sessions/revoke`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const setAccess = useMutation({
    mutationFn: ({ userId, action, reason, membershipId }: { userId: string; action: 'suspend' | 'reactivate'; reason: string; membershipId?: string }) =>
      stepUp(() => client.request<UserAccessDetail>(`${base(userId)}/${action}`, { method: 'POST', body: membershipId ? { reason, membershipId } : { reason } })),
    onSuccess: invalidate,
  });
  return { invite, changeRole, resend, resetMfa, revokeSessions, setAccess };
}

export { newIdempotencyKey };
