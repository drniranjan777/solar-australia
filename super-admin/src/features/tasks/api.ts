import type { Schemas } from '@solara/api-client';
/**
 * Checklist templates and task library API (backend module `checklists`). Response types mirror
 * backend/src/modules/checklists/dto/checklist.response.ts field for field.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// ---------------------------------------------------------------- response types

export type PreviewSampleView = Schemas['PreviewSampleView'];

export interface ValidationProblemView {
  definitionId: string | null;
  taskCode: string | null;
  code: string;
  message: string;
}

export interface ValidationView {
  status: string;
  passed: boolean;
  problems: ValidationProblemView[];
  validatedAt: string | null;
}

export type TemplateVersionStatus = 'draft' | 'in_review' | 'scheduled' | 'published' | 'superseded' | 'archived';

export interface TemplateVersionSummary {
  id: string;
  templateId: string;
  templateName: string;
  templateCode: string;
  jobType: string;
  jobTypeLabel: string;
  versionNo: number;
  status: TemplateVersionStatus;
  statusLabel: string;
  itemCount: number;
  stageCount: number;
  effectiveFrom: string | null;
  effectiveAt: string | null;
  changeNote: string | null;
  authorId: string | null;
  authorName: string | null;
  approverId: string | null;
  approverName: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  validationStatus: string;
  problemCount: number;
  isCurrent: boolean;
  jobCount: number;
}

export interface ChecklistTemplateSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  jobType: string;
  jobTypeLabel: string;
  jobTypeEnabled: boolean;
  status: string;
  currentPublishedVersionId: string | null;
  openVersionId: string | null;
  scheduledVersionId: string | null;
  versions: TemplateVersionSummary[];
}

export interface ChecklistTemplateList {
  items: ChecklistTemplateSummary[];
}

export type ChecklistTemplateDetail = ChecklistTemplateSummary;

export type VersionStatusCounts = Schemas['VersionStatusCounts'];

export interface TemplateVersionPage {
  items: TemplateVersionSummary[];
  page: number;
  pageSize: number;
  total: number;
  counts: VersionStatusCounts;
}

export interface TaskDefinitionSummary {
  id: string;
  code: string;
  label: string;
  stage: string;
  stageLabel: string;
  displayOrder: number;
  jobTypes: string[];
  evidenceType: string;
  evidenceLabel: string;
  eligibleRoles: string[];
  primaryRoleLabel: string;
  roleLabels: string[];
  quantityRule: string;
  quantityLabel: string;
  applicability: string;
  previewGroup: string | null;
  problemCount: number;
}

export interface AssignmentGroupView {
  code: string;
  label: string;
  shortLabel: string;
  kind: string;
  jobTypes: string[];
}

export interface ReadinessReferenceView {
  id: string;
  reference: string;
  kind: string;
  title: string;
  status: string;
  gate: string | null;
  documentReference: string | null;
  requiredApproverRole: string;
  approvedAt: string | null;
}

export interface ReadinessRequirementView {
  requirement: string;
  label: string;
  satisfied: boolean;
  reference: string | null;
}

export interface ApprovalDecisionView {
  decision: string;
  submissionNo: number;
  reviewerId: string;
  reviewerName: string;
  comment: string | null;
  decidedAt: string;
}

export interface TemplateVersionDetail extends TemplateVersionSummary {
  templateDescription: string | null;
  basedOnVersionId: string | null;
  basedOnVersionNo: number | null;
  compareVersionId: string | null;
  compareVersionNo: number | null;
  submissionNo: number;
  submittedById: string | null;
  submittedByName: string | null;
  supersededAt: string | null;
  archiveReason: string | null;
  previewDefaults: PreviewSampleView;
  validation: ValidationView;
  definitions: TaskDefinitionSummary[];
  assignmentGroups: AssignmentGroupView[];
  readiness: ReadinessReferenceView[];
  readinessRequirements: ReadinessRequirementView[];
  decisions: ApprovalDecisionView[];
  scheduledConflict: string | null;
  rowVersion: number;
}

export interface LocationPolicyView {
  required: boolean;
  strict: boolean | null;
  radiusMetres: number | null;
  maxAccuracyMetres: number | null;
  maxFixAgeSeconds: number | null;
}

export type LocationDefaultsView = Schemas['LocationDefaultsView'];

export interface CheckDependencyView {
  code: string;
  label: string;
  required: boolean;
}

export interface TaskDependencyView {
  dependsOnId: string;
  code: string;
  label: string;
  evidenceType: string;
  required: boolean;
}

export interface VersionRefView {
  id: string;
  versionNo: number;
  status: TemplateVersionStatus;
  statusLabel: string;
  templateId: string;
  templateName: string;
  jobType: string;
  editable: boolean;
  previewDefaults: PreviewSampleView;
}

export interface TaskDefinitionDetail {
  id: string;
  version: VersionRefView;
  libraryItemId: string;
  codeLocked: boolean;
  code: string;
  label: string;
  instructions: string;
  displayOrder: number;
  stage: string;
  stageLabel: string | null;
  jobTypes: string[];
  applicability: string;
  conditionKey: string | null;
  notRequiredReason: string | null;
  evidenceType: string;
  cameraDefault: string | null;
  eligibleRoles: string[];
  requiresAccreditation: boolean;
  quantityRule: string;
  quantityCategory: string | null;
  minCount: number;
  quantityLabel: string;
  slotLabel: string | null;
  requiredBefore: string;
  locationPolicy: LocationPolicyView;
  locationDefaults: LocationDefaultsView;
  correctionPolicy: string;
  timeSensitive: boolean;
  allowSharedEnclosure: boolean;
  acceptsBarcode: boolean;
  checks: CheckDependencyView[];
  dependencies: TaskDependencyView[];
  checklistGroupCode: string | null;
  checklistGroupLabel: string | null;
  assignmentGroupCode: string | null;
  handoffGroup: string;
  evidenceSection: string;
  viewerTitle: string | null;
  galleryCaption: string | null;
  previewIcon: string | null;
  previewGroup: string | null;
  reviewScreens: string | null;
  problems: ValidationProblemView[];
  readiness: ReadinessReferenceView[];
  updatedAt: string;
  rowVersion: number;
}

export type TaskDefinitionPlacement = Schemas['TaskDefinitionPlacement'];

export interface TaskDefinitionRow {
  definitionId: string;
  templateVersionId: string;
  code: string;
  label: string;
  stage: string;
  stageLabel: string;
  primaryRoleLabel: string;
  roleLabels: string[];
  quantityLabel: string;
  displayOrder: number;
  latestStatus: TemplateVersionStatus;
  drafts: TaskDefinitionPlacement[];
  published: TaskDefinitionPlacement[];
}

export interface TaskDefinitionList {
  items: TaskDefinitionRow[];
  total: number;
}

export interface PreviewRequirementView {
  definitionIds: string[];
  codes: string[];
  label: string;
  roleLabel: string;
  quantity: number;
  noun: string;
  icon: string;
  applicable: boolean;
  reason: string | null;
}

export interface ChecklistPreview {
  templateVersionId: string;
  versionNo: number;
  status: TemplateVersionStatus;
  templateName: string;
  jobType: string;
  sample: PreviewSampleView;
  requirements: PreviewRequirementView[];
  validation: ValidationView;
  itemCount: number;
  stageCount: number;
}

export interface DiffEntryView {
  taskCode: string;
  change: 'added' | 'removed' | 'changed';
  field: string | null;
  fieldLabel: string | null;
  previous: string | null;
  next: string | null;
}

export type DiffSummaryView = Schemas['DiffSummaryView'];

export interface TemplateVersionDiff {
  versionId: string;
  versionNo: number;
  againstVersionId: string | null;
  againstVersionNo: number | null;
  summary: DiffSummaryView;
  entries: DiffEntryView[];
}

export interface ApproverView {
  userId: string;
  name: string;
  email: string | null;
  roleName: string;
}

export interface ApproverList {
  items: ApproverView[];
}

// ---------------------------------------------------------------- request bodies (backend dto/checklist.dto.ts)

export interface LocationPolicyInput {
  required: boolean;
  strict?: boolean;
  radiusMetres?: number | null;
  maxAccuracyMetres?: number | null;
  maxFixAgeSeconds?: number | null;
}

export interface TaskDefinitionInput {
  code?: string;
  label?: string;
  instructions?: string;
  displayOrder?: number;
  stage?: string;
  jobTypes?: string[];
  applicability?: string;
  conditionKey?: string | null;
  notRequiredReason?: string | null;
  evidenceType?: string;
  eligibleRoles?: string[];
  requiresAccreditation?: boolean;
  quantityRule?: string;
  quantityCategory?: string | null;
  minCount?: number;
  requiredBefore?: string;
  locationPolicy?: LocationPolicyInput;
  correctionPolicy?: string;
  checks?: Array<{ code: string; required: boolean }>;
  dependencies?: Array<{ dependsOnId: string; required: boolean }>;
}

export type VersionStatusFilter = 'all' | 'published' | 'drafts' | 'archived';

// ---------------------------------------------------------------- query keys

export const checklistKeys = {
  all: ['checklists'] as const,
  templates: () => [...checklistKeys.all, 'templates'] as const,
  template: (id: string) => [...checklistKeys.all, 'template', id] as const,
  versions: (status: VersionStatusFilter) => [...checklistKeys.all, 'versions', status] as const,
  version: (id: string) => [...checklistKeys.all, 'version', id] as const,
  definitions: (stage: string | null, versionId: string | null) => [...checklistKeys.all, 'definitions', stage ?? 'all', versionId ?? 'latest'] as const,
  definition: (versionId: string, id: string) => [...checklistKeys.all, 'definition', versionId, id] as const,
  preview: (versionId: string, sample: Partial<PreviewSampleView>) => [...checklistKeys.all, 'preview', versionId, sample] as const,
  diff: (versionId: string, against: string | null) => [...checklistKeys.all, 'diff', versionId, against ?? 'baseline'] as const,
  approvers: (versionId: string | null) => [...checklistKeys.all, 'approvers', versionId ?? 'any'] as const,
};

const BASE = '/platform/checklist-templates';

// ---------------------------------------------------------------- reads

export function useChecklistTemplates() {
  const client = useApiClient();
  return useQuery({ queryKey: checklistKeys.templates(), queryFn: () => client.request<ChecklistTemplateList>(BASE) });
}

export function useChecklistTemplate(templateId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: checklistKeys.template(templateId), queryFn: () => client.request<ChecklistTemplateDetail>(`${BASE}/${templateId}`) });
}

export function useTemplateVersions(status: VersionStatusFilter) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.versions(status),
    queryFn: () => client.request<TemplateVersionPage>(`${BASE}/versions`, { query: { status, pageSize: 100 } }),
    placeholderData: keepPreviousData,
  });
}

export function useTemplateVersion(versionId: string | null | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.version(versionId ?? ''),
    queryFn: () => client.request<TemplateVersionDetail>(`${BASE}/versions/${versionId}`),
    enabled: !!versionId,
  });
}

export function useTaskDefinitions(stage: string | null, versionId: string | null = null) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.definitions(stage, versionId),
    queryFn: () =>
      client.request<TaskDefinitionList>('/platform/task-definitions', {
        query: { stage: stage ?? undefined, templateVersionId: versionId ?? undefined },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useTaskDefinition(versionId: string, definitionId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.definition(versionId, definitionId ?? ''),
    queryFn: () => client.request<TaskDefinitionDetail>(`${BASE}/versions/${versionId}/definitions/${definitionId}`),
    enabled: !!definitionId,
  });
}

export function useChecklistPreview(versionId: string, sample: Partial<PreviewSampleView>) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.preview(versionId, sample),
    queryFn: () => client.request<ChecklistPreview>(`${BASE}/versions/${versionId}/preview`, { method: 'POST', body: sample }),
    placeholderData: keepPreviousData,
  });
}

export function useVersionDiff(versionId: string | null, against: string | null, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.diff(versionId ?? '', against),
    queryFn: () => client.request<TemplateVersionDiff>(`${BASE}/versions/${versionId}/diff`, { query: { against: against ?? undefined } }),
    enabled: enabled && !!versionId,
  });
}

export function useApprovers(versionId: string | null, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: checklistKeys.approvers(versionId),
    queryFn: () => client.request<ApproverList>(`${BASE}/approvers`, { query: { versionId: versionId ?? undefined } }),
    enabled,
  });
}

// ---------------------------------------------------------------- mutations

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: checklistKeys.all });
}

export function useCreateDraft() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { templateId: string; fromVersionId?: string; changeNote?: string }) =>
      client.request<TemplateVersionDetail>(`${BASE}/${input.templateId}/versions`, {
        method: 'POST',
        body: { fromVersionId: input.fromVersionId, changeNote: input.changeNote || undefined },
        headers: { 'Idempotency-Key': newIdempotencyKey() },
      }),
    onSuccess: invalidate,
  });
}

export function useDiscardDraft() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (versionId: string) => client.request<void>(`${BASE}/versions/${versionId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export function useSubmitVersion() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { versionId: string; changeNote: string; approverId?: string }) =>
      client.request<TemplateVersionDetail>(`${BASE}/versions/${input.versionId}/submit`, {
        method: 'POST',
        body: { changeNote: input.changeNote, approverId: input.approverId || undefined },
      }),
    onSuccess: invalidate,
  });
}

export function useWithdrawVersion() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (versionId: string) => client.request<TemplateVersionDetail>(`${BASE}/versions/${versionId}/withdraw`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useReturnVersion() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { versionId: string; reason: string }) =>
      client.request<TemplateVersionDetail>(`${BASE}/versions/${input.versionId}/return`, { method: 'POST', body: { reason: input.reason } }),
    onSuccess: invalidate,
  });
}

/** Publish (S13, UI-08-A). The caller wraps it in useStepUp(); the idempotency key is kept across the step-up retry. */
export function usePublishVersion() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { versionId: string; effectiveFrom: string; changeNote?: string; idempotencyKey: string }) =>
      client.request<TemplateVersionDetail>(`${BASE}/versions/${input.versionId}/publish`, {
        method: 'POST',
        body: { effectiveFrom: input.effectiveFrom, changeNote: input.changeNote || undefined },
        headers: { 'Idempotency-Key': input.idempotencyKey },
      }),
    onSuccess: invalidate,
  });
}

export function useArchiveVersion() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { versionId: string; reason: string }) =>
      client.request<TemplateVersionDetail>(`${BASE}/versions/${input.versionId}/archive`, { method: 'POST', body: { reason: input.reason } }),
    onSuccess: invalidate,
  });
}

export function useSaveDefinition(versionId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { definitionId: string | null; rowVersion?: number; body: TaskDefinitionInput }) =>
      input.definitionId
        ? client.request<TaskDefinitionDetail>(`${BASE}/versions/${versionId}/definitions/${input.definitionId}`, {
            method: 'PATCH',
            body: { ...input.body, rowVersion: input.rowVersion },
          })
        : client.request<TaskDefinitionDetail>(`${BASE}/versions/${versionId}/definitions`, {
            method: 'POST',
            body: input.body,
            headers: { 'Idempotency-Key': newIdempotencyKey() },
          }),
    onSuccess: invalidate,
  });
}

export function useRemoveDefinition(versionId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (definitionId: string) => client.request<void>(`${BASE}/versions/${versionId}/definitions/${definitionId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
