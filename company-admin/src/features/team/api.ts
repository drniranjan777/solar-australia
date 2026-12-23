import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey, type ApiClient } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { compressImage } from '@solara/ui';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/team/dto/team.response.ts (and roles.response.ts for the
// effective permissions preview) field for field.

export type LoginAccess = 'web' | 'mobile' | 'web_mobile';
export type MemberCredentialStatus = 'verified' | 'expiring' | 'expired' | 'pending' | 'missing' | 'not_applicable';
export type MemberDisplayStatus = 'suspended' | 'invited' | 'invitation_failed' | 'invitation_expired' | 'credential_expired' | 'credential_expiring' | 'active';
export type CredentialType = 'cec_installer' | 'cec_designer' | 'electrical_licence' | 'working_at_heights' | 'white_card' | 'other';
export type CredentialDisplayStatus = 'verified' | 'expiring' | 'expired' | 'pending' | 'rejected' | 'revoked';
export type CredentialScope = 'pv' | 'battery' | 'pv_battery';

export interface PersonRefResponse {
  id: string;
  name: string;
}

export interface MemberRoleRef {
  id: string;
  name: string;
  code: string | null;
  kind: 'system' | 'custom';
}

export interface MemberInvitationResponse {
  id: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked' | 'bounced' | 'locked';
  channel: 'email' | 'sms' | 'email_sms' | null;
  sentAt: string;
  expiresAt: string;
  resendsLeftToday: number;
}

export interface TeamMemberItem {
  id: string;
  userId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  initials: string;
  email: string | null;
  mobile: string | null;
  jobTitle: string | null;
  roles: MemberRoleRef[];
  loginAccess: LoginAccess;
  status: 'invited' | 'active' | 'suspended' | 'removed';
  displayStatus: MemberDisplayStatus;
  invitedAt: string | null;
  credentialStatus: MemberCredentialStatus;
  credentialExpiresOn: string | null;
  openJobs: number;
  isSelf: boolean;
}

export interface SeatUsage {
  used: number;
  limit: number | null;
}

export interface CredentialAlert {
  memberId: string;
  firstName: string;
  kind: 'expiring' | 'expired';
  expiresOn: string;
}

export interface TeamMembersMeta {
  seats: SeatUsage;
  credentialAlerts: CredentialAlert[];
  credentialAlertsMore: number;
  credentialExpiringSoonDays: number;
}

export interface TeamMemberPage {
  items: TeamMemberItem[];
  page: number;
  pageSize: number;
  total: number;
  meta: TeamMembersMeta;
}

export interface CredentialDocumentResponse {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  scanStatus: 'pending' | 'clean' | 'infected' | 'failed' | null;
  uploadedAt: string | null;
}

export interface CredentialResponse {
  id: string;
  type: CredentialType;
  number: string;
  scope: CredentialScope | null;
  state: string | null;
  licenceClass: string | null;
  issuer: string | null;
  expiresOn: string | null;
  status: 'pending' | 'verified' | 'expired' | 'rejected' | 'revoked';
  displayStatus: CredentialDisplayStatus;
  required: boolean;
  document: CredentialDocumentResponse | null;
  verifiedBy: PersonRefResponse | null;
  verifiedAt: string | null;
  rejectedReason: string | null;
  createdAt: string;
  rowVersion: number;
}

export interface TeamMemberDetail extends TeamMemberItem {
  invitedBy: PersonRefResponse | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  suspensionSource: 'company' | 'platform' | null;
  invitation: MemberInvitationResponse | null;
  credentials: CredentialResponse[];
  requiredCredentialTypes: CredentialType[];
  openAssignments: number;
  canResetMfa: boolean;
  isCompanyAdmin: boolean;
  rowVersion: number;
}

export interface InviteRoleOption {
  id: string;
  name: string;
  code: string | null;
  kind: 'system' | 'custom';
  webAccess: boolean;
  appAccess: boolean;
  requiredCredentialTypes: CredentialType[];
  grantableByMe: boolean;
}

export interface InviteBlocker {
  code: 'SEAT_LIMIT' | 'COMPANY_RESTRICTED';
  message: string;
}

export interface InviteOptionsResponse {
  roles: InviteRoleOption[];
  seats: SeatUsage;
  canVerifyCredentials: boolean;
  maxRolesPerMember: number;
  blockers: InviteBlocker[];
  today: string;
}

export interface TeamInvitationSentResponse {
  memberId: string;
  invitationId: string;
  expiresAt: string;
  channel: 'email' | 'sms' | 'email_sms';
  sentToEmail: string | null;
  sentToMobile: string | null;
}

export interface OpenAssignmentItem {
  assignmentId: string;
  kind: 'job_team' | 'task' | 'assignment_group';
  jobId: string;
  jobNumber: string;
  jobStatus: string;
  label: string;
  dueAt: string | null;
}

export interface OpenAssignmentsResponse {
  items: OpenAssignmentItem[];
  jobs: number;
}

export interface MemberAccessChangeResponse {
  member: TeamMemberDetail;
  sessionsRevoked: number;
  openAssignments: number;
}

export interface MfaResetResult {
  factorsRetired: number;
  sessionsRevoked: number;
}

export interface SignedLinkResponse {
  url: string;
  expiresAt: string;
}

export interface UploadSessionResponse {
  fileId: string;
  uploadPath: string;
  method: 'PUT';
  expiresAt: string;
  maxBytes: number;
}

export interface UploadStateResponse {
  fileId: string;
  status: 'open' | 'completed' | 'verified' | 'failed' | 'aborted' | 'expired';
  scanStatus: 'pending' | 'scanning' | 'clean' | 'rejected';
  fileName: string;
  contentType: string;
  sizeBytes: number;
  failureReason: string | null;
}

/** roles.response.ts EffectivePermissionsResponse (GET /roles/effective-permissions). */
export interface EffectivePermissionGroup {
  module: string;
  allowed: boolean;
  summary: string;
  permissions: Array<{ code: string; label: string; scope: 'company' | 'assigned'; web: boolean; app: boolean }>;
}

export interface EffectivePermissionsResponse {
  groups: EffectivePermissionGroup[];
  webAvailable: boolean;
  appAvailable: boolean;
  requiredCredentialTypes: CredentialType[];
  combinationProblem: string | null;
}

// ---------------------------------------------------------------------------------------------- inputs

export interface CredentialInput {
  type: CredentialType;
  number: string;
  scope?: CredentialScope | null;
  state?: string | null;
  licenceClass?: string | null;
  issuer?: string | null;
  expiresOn: string;
  status: 'pending' | 'verified';
  fileId?: string | null;
}

export interface InviteInput {
  firstName: string;
  lastName: string;
  email?: string | null;
  mobile?: string | null;
  jobTitle?: string | null;
  roleIds: string[];
  loginAccess: LoginAccess;
  credentials?: CredentialInput[];
}

export interface UpdateMemberInput {
  rowVersion: number;
  firstName?: string;
  lastName?: string;
  email?: string | null;
  mobile?: string | null;
  jobTitle?: string | null;
  roleIds?: string[];
  loginAccess?: LoginAccess;
}

export interface UpdateCredentialInput {
  rowVersion: number;
  number?: string;
  scope?: CredentialScope | null;
  state?: string | null;
  expiresOn?: string;
  fileId?: string | null;
  status?: 'pending' | 'verified' | 'rejected' | 'revoked';
  reason?: string | null;
}

export interface TeamFilters {
  q?: string;
  roleId?: string;
  access?: LoginAccess;
  credential?: MemberCredentialStatus;
  status?: string;
  sort?: string;
  page: number;
  pageSize: number;
}

// ---------------------------------------------------------------------------------------------- queries

export const teamKeys = {
  all: ['team'] as const,
  list: (filters: TeamFilters) => ['team', 'list', filters] as const,
  detail: (id: string) => ['team', 'detail', id] as const,
  options: ['team', 'invite-options'] as const,
  roles: ['team', 'roles'] as const,
  effective: (roleIds: string[], access: LoginAccess) => ['team', 'effective', [...roleIds].sort().join(','), access] as const,
  openAssignments: (id: string) => ['team', 'open-assignments', id] as const,
};

const member = (id: string) => `/team/members/${encodeURIComponent(id)}`;

export function useTeamMembers(filters: TeamFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.list(filters),
    queryFn: () => client.request<TeamMemberPage>('/team/members', { query: { ...filters } }),
    placeholderData: keepPreviousData,
  });
}

export function useTeamMember(memberId: string | undefined) {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.detail(memberId ?? ''), queryFn: () => client.request<TeamMemberDetail>(member(memberId!)), enabled: !!memberId });
}

export function useInviteOptions(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.options, queryFn: () => client.request<InviteOptionsResponse>('/team/invite-options'), enabled });
}

/** Company roles for the C24 role filter (GET /roles, readable with team.read). */
export function useRoleOptions() {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.roles, queryFn: () => client.request<Array<{ id: string; name: string }>>('/roles'), staleTime: 60_000 });
}

export function useEffectivePermissions(roleIds: string[], access: LoginAccess) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.effective(roleIds, access),
    queryFn: () =>
      client.request<EffectivePermissionsResponse>('/roles/effective-permissions', {
        query: { roleIds: roleIds.join(','), web: access !== 'mobile', app: access !== 'web' },
      }),
    enabled: roleIds.length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useOpenAssignments(memberId: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.openAssignments(memberId), queryFn: () => client.request<OpenAssignmentsResponse>(`${member(memberId)}/open-assignments`), enabled });
}

/** SHA-256 of a file as lower-case hex (Web Crypto). */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Opens an upload, sends the bytes and runs the server scan (POST /files/uploads, PUT content, complete). */
export async function uploadCredentialDocument(client: ApiClient, picked: File): Promise<UploadStateResponse> {
  const file = await compressImage(picked);
  const session = await client.request<UploadSessionResponse>('/files/uploads', {
    method: 'POST',
    body: { purpose: 'credential_document', fileName: file.name, contentType: file.type, sizeBytes: file.size, sha256: await sha256Hex(file) },
  });
  const form = new FormData();
  form.append('file', file, file.name);
  const sent = await client.request<UploadStateResponse>(session.uploadPath, { method: 'PUT', body: form });
  if (sent.status === 'failed') return sent;
  return client.request<UploadStateResponse>(`/files/uploads/${encodeURIComponent(session.fileId)}/complete`, { method: 'POST' });
}

/** Member mutations. Access changes run through useStepUp() (team.manage is sensitive). */
export function useTeamActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: teamKeys.all });

  const invite = useMutation({
    mutationFn: ({ idempotencyKey, ...body }: InviteInput & { idempotencyKey: string }) =>
      stepUp(() => client.request<TeamInvitationSentResponse>('/team/invitations', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } })),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ memberId, ...body }: UpdateMemberInput & { memberId: string }) => stepUp(() => client.request<TeamMemberDetail>(member(memberId), { method: 'PATCH', body })),
    onSuccess: invalidate,
  });
  const suspend = useMutation({
    mutationFn: ({ memberId, reason }: { memberId: string; reason: string }) =>
      stepUp(() => client.request<MemberAccessChangeResponse>(`${member(memberId)}/suspend`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const reactivate = useMutation({
    mutationFn: ({ memberId }: { memberId: string }) => stepUp(() => client.request<MemberAccessChangeResponse>(`${member(memberId)}/reactivate`, { method: 'POST', body: {} })),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ memberId, reason }: { memberId: string; reason: string }) => stepUp(() => client.request<void>(`${member(memberId)}/remove`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const resetMfa = useMutation({
    mutationFn: ({ memberId, reason }: { memberId: string; reason: string }) =>
      stepUp(() => client.request<MfaResetResult>(`${member(memberId)}/mfa/reset`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const resend = useMutation({
    mutationFn: ({ invitationId }: { invitationId: string }) =>
      client.request<TeamInvitationSentResponse>(`/team/invitations/${encodeURIComponent(invitationId)}/resend`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const withdraw = useMutation({
    mutationFn: ({ invitationId }: { invitationId: string }) => client.request<void>(`/team/invitations/${encodeURIComponent(invitationId)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const addCredential = useMutation({
    mutationFn: ({ memberId, idempotencyKey, ...body }: CredentialInput & { memberId: string; idempotencyKey: string }) =>
      client.request<CredentialResponse>(`${member(memberId)}/credentials`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: invalidate,
  });
  const updateCredential = useMutation({
    mutationFn: ({ memberId, credentialId, ...body }: UpdateCredentialInput & { memberId: string; credentialId: string }) =>
      stepUp(() => client.request<CredentialResponse>(`${member(memberId)}/credentials/${encodeURIComponent(credentialId)}`, { method: 'PATCH', body })),
    onSuccess: invalidate,
  });
  const documentLink = (memberId: string, credentialId: string) =>
    client.request<SignedLinkResponse>(`${member(memberId)}/credentials/${encodeURIComponent(credentialId)}/document`);

  return { invite, update, suspend, reactivate, remove, resetMfa, resend, withdraw, addCredential, updateCredential, documentLink };
}

export { newIdempotencyKey };
