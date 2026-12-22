import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/platform-settings/{settings,readiness,terms,declarations}/dto/*.response.ts
// field for field.

export type PersonRef = Schemas['PersonRef'];

// ---------------------------------------------------------------- settings registry (S21, UI-13)

export type SettingAllowedValue = Schemas['SettingAllowedValue'];

export interface PlatformSettingItem {
  key: string;
  label: string;
  category: string;
  categoryLabel: string;
  valueType: 'boolean' | 'integer' | 'string' | 'string_array' | 'integer_array' | 'object' | string;
  value: unknown;
  defaultValue: unknown;
  unit: string | null;
  description: string;
  nullable: boolean;
  locked: boolean;
  requiresStepUp: boolean;
  min: number | null;
  max: number | null;
  allowed: SettingAllowedValue[] | null;
  updatedBy: PersonRef | null;
  updatedAt: string | null;
  rowVersion: number;
}

export interface SettingCategoryOption {
  value: string;
  label: string;
  count: number;
}

export interface PlatformSettingsResponse {
  items: PlatformSettingItem[];
  categories: SettingCategoryOption[];
  timeZones: string[];
  canManage: boolean;
}

export interface JobTypeItem {
  code: string;
  label: string;
  description: string;
  icon: string;
  enabled: boolean;
  restricted: boolean;
  sortOrder: number;
  updatedBy: PersonRef | null;
  updatedAt: string;
  rowVersion: number;
}

export interface JobTypeList {
  items: JobTypeItem[];
}

// ---------------------------------------------------------------- release readiness register (BRD p2-50, p18-03)

export type ReadinessOption = Schemas['ReadinessOption'];

export type ReadinessGateOption = Schemas['ReadinessGateOption'];

export type ReadinessOptions = Schemas['ReadinessOptions'];

export interface ReadinessDecisionView {
  id: string;
  submissionNo: number;
  decision: string;
  decisionLabel: string;
  requestedBy: PersonRef;
  decidedBy: PersonRef;
  approverName: string;
  approverRole: string;
  approverRoleLabel: string;
  evidenceReference: string | null;
  comment: string | null;
  decidedAt: string;
}

export interface ReadinessItemSummary {
  id: string;
  reference: string;
  kind: string;
  kindLabel: string;
  title: string;
  gate: string | null;
  gateLabel: string | null;
  subjectType: string | null;
  subjectId: string | null;
  subjectKey: string | null;
  subjectLabel: string | null;
  documentReference: string | null;
  requiredApproverRole: string;
  requiredApproverRoleLabel: string;
  status: 'draft' | 'pending_approval' | 'approved' | 'returned' | 'withdrawn' | 'revoked' | string;
  statusLabel: string;
  submissionNo: number;
  createdBy: PersonRef;
  requestedBy: PersonRef | null;
  requestedAt: string | null;
  approvedAt: string | null;
  updatedAt: string;
  rowVersion: number;
}

export interface ReadinessItemPage {
  items: ReadinessItemSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export type ReadinessItemActions = Schemas['ReadinessItemActions'];

export interface ReadinessItemDetail extends ReadinessItemSummary {
  description: string | null;
  approvalDecision: ReadinessDecisionView | null;
  decisions: ReadinessDecisionView[];
  withdrawnBy: PersonRef | null;
  withdrawnAt: string | null;
  revokedBy: PersonRef | null;
  revokedAt: string | null;
  revokedReason: string | null;
  actions: ReadinessItemActions;
}

export interface ReadinessGateState {
  gate: string;
  label: string;
  enforced: boolean;
  approved: boolean;
  approvedReference: string | null;
  pendingCount: number;
}

export interface ReadinessSummary {
  gates: ReadinessGateState[];
  countsByStatus: Record<string, number>;
}

export interface ReadinessContentInput {
  kind: string;
  title: string;
  description?: string | null;
  gate?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  subjectKey?: string | null;
  subjectLabel?: string | null;
  documentReference?: string | null;
  requiredApproverRole: string;
}

export interface ReadinessDecisionInput {
  decision: string;
  approverName: string;
  approverRole: string;
  evidenceReference?: string;
  comment?: string;
  rowVersion: number;
}

// ---------------------------------------------------------------- terms of use (BRD p2-52)

export interface TermsSummary {
  id: string;
  kind: string;
  kindLabel: string;
  audience: string;
  audienceLabel: string;
  versionNo: number;
  status: 'draft' | 'published' | 'superseded' | 'retired' | string;
  title: string;
  changeNote: string | null;
  requiresReacceptance: boolean;
  effectiveFrom: string | null;
  publishedAt: string | null;
  publishedBy: PersonRef | null;
  retiredAt: string | null;
  acceptanceCount: number;
  updatedAt: string;
  rowVersion: number;
}

export interface TermsList {
  items: TermsSummary[];
  publicationGateEnforced: boolean;
}

export type TermsApprovalRef = Schemas['TermsApprovalRef'];

export type TermsActions = Schemas['TermsActions'];

export interface TermsDetail extends TermsSummary {
  body: string;
  bodySha256: string | null;
  basedOnVersionId: string | null;
  createdBy: PersonRef;
  retiredBy: PersonRef | null;
  retiredReason: string | null;
  supersededAt: string | null;
  approvals: TermsApprovalRef[];
  publicationGateEnforced: boolean;
  actions: TermsActions;
}

// ---------------------------------------------------------------- declaration wording (BRD p17-20)

export interface DeclarationSummary {
  id: string;
  code: string;
  role: string;
  roleLabel: string;
  versionNo: number;
  title: string;
  status: 'draft' | 'in_review' | 'published' | 'superseded' | 'retired' | string;
  consentVersion: number;
  changeNote: string | null;
  isSampleWording: boolean;
  publishedAt: string | null;
  updatedAt: string;
  rowVersion: number;
}

export interface DeclarationRoleGroup {
  role: string;
  roleLabel: string;
  published: DeclarationSummary | null;
  open: DeclarationSummary | null;
  history: DeclarationSummary[];
}

export interface DeclarationList {
  roles: DeclarationRoleGroup[];
}

export interface DeclarationReview {
  id: string;
  submissionNo: number;
  decision: string;
  reviewer: PersonRef;
  comment: string | null;
  decidedAt: string;
}

export type DeclarationActions = Schemas['DeclarationActions'];

export interface DeclarationDetail extends DeclarationSummary {
  body: string;
  consentText: string;
  prerequisiteTaskCodes: string[];
  bodyHash: string | null;
  consentTextHash: string | null;
  basedOnVersionId: string | null;
  createdBy: PersonRef | null;
  submissionNo: number;
  submittedBy: PersonRef | null;
  submittedAt: string | null;
  approvedBy: PersonRef | null;
  approvedAt: string | null;
  supersededAt: string | null;
  retiredAt: string | null;
  retiredReason: string | null;
  reviews: DeclarationReview[];
  actions: DeclarationActions;
}

// ---------------------------------------------------------------- hooks

export const settingsKeys = {
  all: ['platform-settings'] as const,
  registry: () => ['platform-settings', 'registry'] as const,
  jobTypes: () => ['platform-settings', 'job-types'] as const,
  readiness: ['platform-settings', 'readiness'] as const,
  readinessOptions: () => ['platform-settings', 'readiness', 'options'] as const,
  readinessSummary: () => ['platform-settings', 'readiness', 'summary'] as const,
  readinessList: (q: Record<string, unknown>) => ['platform-settings', 'readiness', 'list', q] as const,
  readinessItem: (id: string) => ['platform-settings', 'readiness', 'item', id] as const,
  terms: ['platform-settings', 'terms'] as const,
  termsList: () => ['platform-settings', 'terms', 'list'] as const,
  termsItem: (id: string) => ['platform-settings', 'terms', 'item', id] as const,
  declarations: ['platform-settings', 'declarations'] as const,
  declarationList: () => ['platform-settings', 'declarations', 'list'] as const,
  declarationItem: (id: string) => ['platform-settings', 'declarations', 'item', id] as const,
};

function clean(q: Record<string, unknown>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '' && v !== null) out[k] = v as string | number;
  return out;
}

export function usePlatformSettings() {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.registry(), queryFn: () => client.request<PlatformSettingsResponse>('/platform/settings') });
}

export function useJobTypes() {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.jobTypes(), queryFn: () => client.request<JobTypeList>('/platform/job-types') });
}

export function useSettingsActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const saveSettings = useMutation({
    mutationFn: (body: { changes: Array<{ key: string; value: unknown; rowVersion: number }>; reason?: string }) =>
      client.request<PlatformSettingsResponse>('/platform/settings', { method: 'PUT', body }),
    onSuccess: (data) => queryClient.setQueryData(settingsKeys.registry(), data),
  });
  const updateJobType = useMutation({
    mutationFn: ({ code, ...body }: { code: string; enabled?: boolean; label?: string; description?: string; reason?: string; rowVersion: number }) =>
      client.request<JobTypeItem>(`/platform/job-types/${encodeURIComponent(code)}`, { method: 'PATCH', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKeys.jobTypes() }),
  });
  return { saveSettings, updateJobType };
}

export function useReadinessOptions(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.readinessOptions(), queryFn: () => client.request<ReadinessOptions>('/platform/readiness/options'), staleTime: 60_000, enabled });
}

export function useReadinessSummary(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.readinessSummary(), queryFn: () => client.request<ReadinessSummary>('/platform/readiness/summary'), enabled });
}

export function useReadinessItems(query: { status?: string; gate?: string; kind?: string; subjectType?: string; subjectId?: string; page?: number; pageSize?: number }, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: settingsKeys.readinessList(query),
    queryFn: () => client.request<ReadinessItemPage>('/platform/readiness/items', { query: clean(query) }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useReadinessItem(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.readinessItem(id), queryFn: () => client.request<ReadinessItemDetail>(`/platform/readiness/items/${encodeURIComponent(id)}`) });
}

export function useReadinessActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: settingsKeys.all });
  const path = (id: string, suffix = '') => `/platform/readiness/items/${encodeURIComponent(id)}${suffix}`;
  const create = useMutation({
    mutationFn: (body: ReadinessContentInput & { submit?: boolean }) => client.request<ReadinessItemDetail>('/platform/readiness/items', { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: ReadinessContentInput & { id: string; rowVersion: number }) => client.request<ReadinessItemDetail>(path(id), { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
  const submit = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<ReadinessItemDetail>(path(id, '/submit'), { method: 'POST', body: { rowVersion } }),
    onSuccess: invalidate,
  });
  const withdraw = useMutation({
    mutationFn: ({ id, rowVersion, reason }: { id: string; rowVersion: number; reason?: string }) =>
      client.request<ReadinessItemDetail>(path(id, '/withdraw'), { method: 'POST', body: { rowVersion, reason } }),
    onSuccess: invalidate,
  });
  const decide = useMutation({
    mutationFn: ({ id, ...body }: ReadinessDecisionInput & { id: string }) => client.request<ReadinessItemDetail>(path(id, '/decisions'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const revoke = useMutation({
    mutationFn: ({ id, rowVersion, reason }: { id: string; rowVersion: number; reason: string }) =>
      client.request<ReadinessItemDetail>(path(id, '/revoke'), { method: 'POST', body: { rowVersion, reason } }),
    onSuccess: invalidate,
  });
  return { create, update, submit, withdraw, decide, revoke };
}

export function useTermsList(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.termsList(), queryFn: () => client.request<TermsList>('/platform/terms'), enabled });
}

export function useTerms(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.termsItem(id), queryFn: () => client.request<TermsDetail>(`/platform/terms/${encodeURIComponent(id)}`) });
}

export function useTermsActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: settingsKeys.all });
  const path = (id: string, suffix = '') => `/platform/terms/${encodeURIComponent(id)}${suffix}`;
  const create = useMutation({
    mutationFn: (body: { kind: string; audience: string; title?: string; body?: string }) => client.request<TermsDetail>('/platform/terms', { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; title?: string; body?: string; requiresReacceptance?: boolean; rowVersion: number }) =>
      client.request<TermsDetail>(path(id), { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<void>(path(id), { method: 'DELETE', query: { rowVersion } }),
    onSuccess: invalidate,
  });
  const publish = useMutation({
    mutationFn: ({ id, ...body }: { id: string; changeNote: string; effectiveFrom?: string; readinessItemId?: string; rowVersion: number }) =>
      client.request<TermsDetail>(path(id, '/publish'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const retire = useMutation({
    mutationFn: ({ id, ...body }: { id: string; reason: string; rowVersion: number }) => client.request<TermsDetail>(path(id, '/retire'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  return { create, update, remove, publish, retire };
}

export function useDeclarations(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.declarationList(), queryFn: () => client.request<DeclarationList>('/platform/declarations'), enabled });
}

export function useDeclaration(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: settingsKeys.declarationItem(id), queryFn: () => client.request<DeclarationDetail>(`/platform/declarations/${encodeURIComponent(id)}`) });
}

export function useDeclarationActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: settingsKeys.all });
  const path = (id: string, suffix = '') => `/platform/declarations/${encodeURIComponent(id)}${suffix}`;
  const create = useMutation({
    mutationFn: (role: string) => client.request<DeclarationDetail>('/platform/declarations', { method: 'POST', body: { role } }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; title?: string; body?: string; consentText?: string; prerequisiteTaskCodes?: string[]; changeNote?: string; rowVersion: number }) =>
      client.request<DeclarationDetail>(path(id), { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<void>(path(id), { method: 'DELETE', query: { rowVersion } }),
    onSuccess: invalidate,
  });
  const submit = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<DeclarationDetail>(path(id, '/submit'), { method: 'POST', body: { rowVersion } }),
    onSuccess: invalidate,
  });
  const approve = useMutation({
    mutationFn: ({ id, ...body }: { id: string; comment?: string; rowVersion: number }) => client.request<DeclarationDetail>(path(id, '/approve'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const returnForChanges = useMutation({
    mutationFn: ({ id, ...body }: { id: string; comment: string; rowVersion: number }) => client.request<DeclarationDetail>(path(id, '/return'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const retire = useMutation({
    mutationFn: ({ id, ...body }: { id: string; reason: string; rowVersion: number }) => client.request<DeclarationDetail>(path(id, '/retire'), { method: 'POST', body }),
    onSuccess: invalidate,
  });
  return { create, update, remove, submit, approve, returnForChanges, retire };
}
