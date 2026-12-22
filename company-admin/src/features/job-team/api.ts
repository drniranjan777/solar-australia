import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';
import { jobKeys, type JobValidation, type JobView, type ValidationIssue } from '../jobs/api';

/*
 * Response types mirror backend/src/modules/assignments/dto/assignments.response.ts field for field.
 */

/** Job roles the API may return (backend JOB_TEAM_ROLES). field_lead is never offered for selection (OFFERED_JOB_ROLES). */
export type JobRole = 'installer' | 'technician' | 'designer' | 'electrician' | 'field_lead';
export type CredentialCheckStatus = 'verified' | 'not_required' | 'pending' | 'expired' | 'missing' | 'out_of_scope' | 'no_app_access' | 'not_activated' | 'suspended';
export type AvailabilityStatus = 'available' | 'booked' | 'leave' | 'unavailable';

export interface CredentialCheckView {
  status: CredentialCheckStatus;
  label: string;
  tone: 'g' | 'y' | 'r' | 'b' | 'n';
  reason: string | null;
  expiresOn: string | null;
  credentialType: string | null;
}
export interface BookingConflict {
  jobId: string;
  jobNumber: string;
  startsAt: string;
  endsAt: string;
}
export interface AvailabilityView {
  status: AvailabilityStatus;
  conflicts: BookingConflict[];
  note: string | null;
}
export interface TemplateVersionRef {
  id: string;
  label: string;
  versionNo: number;
}
export interface PlanTeamMemberView {
  memberId: string;
  name: string;
  jobRole: JobRole;
  jobRoleLabel: string;
  isPrimary: boolean;
  credentialCheck: CredentialCheckView;
  availability: AvailabilityView;
  assignmentSummary: string | null;
  dueAt: string | null;
  notified: boolean;
}
export interface PlanGroupView {
  code: string;
  label: string;
  shortLabel: string;
  kind: 'field' | 'declaration';
  eligibleRoles: JobRole[];
  taskCodes: string[];
  perInstaller: boolean;
  assigneeMemberId: string | null;
  dueAt: string | null;
  applicable: boolean;
  notRequiredReason: string | null;
  defaultDueTime: string | null;
}
export interface PlanArrival {
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  defaultStart: string | null;
  defaultEnd: string | null;
}
export interface PreviewTask {
  code: string;
  label: string;
  stage: string;
  requiredQuantity: number;
  applicability: 'required' | 'not_required';
  notRequiredReason: string | null;
  groupCode: string | null;
}
export interface DispatchPreview {
  crewCount: number;
  panelScans: number | null;
  batteryScans: number | null;
  signatureRoles: number;
  tasks: PreviewTask[];
}
export interface DispatchCheckIssue {
  code: string;
  field: string | null;
  step: string;
  message: string;
}
export type DispatchCheckState = 'ready' | 'required' | 'review' | 'later';
export interface DispatchCheck {
  key: 'site' | 'equipment' | 'team' | 'details' | 'duplicates' | 'subscription' | 'template' | 'before_approval';
  state: DispatchCheckState;
  title: string;
  detail: string;
  targetStep: string | null;
  issues: DispatchCheckIssue[];
}
export interface EstimateSummaryView {
  status: string;
  totalStcs: number | null;
  reason: string | null;
}
export interface AssignmentPlanResponse {
  jobId: string;
  version: number;
  status: string;
  editable: boolean;
  reassignment: boolean;
  templateVersion: TemplateVersionRef | null;
  templateMessage: string | null;
  timezone: string;
  installationDate: string | null;
  team: PlanTeamMemberView[];
  groups: PlanGroupView[];
  arrival: PlanArrival;
  preview: DispatchPreview;
  issues: ValidationIssue[];
  validation: JobValidation;
  checks: DispatchCheck[];
  estimate: EstimateSummaryView;
}
export interface AssignmentPlanSaveResult {
  plan: AssignmentPlanResponse;
  validation: JobValidation;
}
export interface TeamCandidate {
  memberId: string;
  name: string;
  email: string | null;
  initials: string;
  jobRoles: JobRole[];
  defaultJobRole: JobRole;
  credentialCheck: CredentialCheckView;
  availability: AvailabilityView;
  availabilityText: string;
  onJob: boolean;
}
export interface TeamCandidateList {
  items: TeamCandidate[];
}
export interface AssignmentResult {
  job: JobView;
  tasksCreated: number;
  notified: number;
}
export interface ReassignmentResult {
  job: JobView;
  tasksMoved: number;
  reassignmentId: string;
}
export interface JobTeamAssignment {
  memberId: string;
  name: string;
  jobRole: JobRole;
  jobRoleLabel: string;
  isPrimary: boolean;
  credentialStatus: 'verified' | 'active' | 'expiring' | 'unverified' | 'expired' | 'removed';
  credentialExpiresOn: string | null;
  assignmentSummary: string | null;
  dueAt: string | null;
  status: string;
  notifiedAt: string | null;
}
export interface InstallerRecord {
  memberId: string;
  name: string;
  isPrimary: boolean;
  accreditation: string | null;
  scope: string | null;
  scopeLabel: string | null;
  validUntil: string | null;
}
export interface AssignmentHistoryItem {
  id: string;
  type: 'crew_notified' | 'task_reassigned' | 'plan_updated' | 'member_removed';
  title: string;
  detail: string | null;
  at: string;
  actorName: string | null;
  state: 'sent' | 'reassigned' | 'saved' | 'removed';
}
export interface JobTeamResponse {
  assignments: JobTeamAssignment[];
  installerRecords: InstallerRecord[];
  credentialsVisible: boolean;
  history: AssignmentHistoryItem[];
  alerts: string[];
  timezone: string;
}
export type RequirementState = 'complete' | 'attention' | 'in_progress' | 'on_hold' | 'not_required' | 'not_started';
export interface RequirementGroup {
  key: string;
  label: string;
  stage: string;
  taskIds: string[];
  primaryTaskId: string;
  state: RequirementState;
  received: number;
  required: number;
  notRequiredReason: string | null;
}
export interface RequirementSlot {
  slotNo: number;
  label: string;
  record: string | null;
  state: 'complete' | 'received' | 'missing' | 'flagged' | 'duplicate' | 'resubmitted' | 'not_required';
  assetId: string | null;
}
export interface LatestRecord {
  assetId: string;
  slotNo: number | null;
  slotLabel: string | null;
  serial: string | null;
  capturedByName: string | null;
  capturedAt: string;
  distanceM: number | null;
}
export interface TaskDetail {
  taskId: string;
  code: string;
  label: string;
  groupLabel: string;
  stage: string;
  evidenceType: string;
  status: string;
  state: RequirementState;
  received: number;
  required: number;
  notRequiredReason: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  slotNoun: string;
  slots: RequirementSlot[];
  latest: LatestRecord | null;
  historicMissing: boolean;
  siblingTaskIds: string[];
}
export interface RequirementsResponse {
  title: string;
  jobType: string;
  completedGroups: number;
  totalGroups: number;
  groups: RequirementGroup[];
  focus: TaskDetail | null;
  generated: boolean;
  templateVersion: TemplateVersionRef | null;
  timezone: string;
}
export interface FieldPreviewTask {
  taskId: string;
  code: string;
  label: string;
  state: RequirementState;
  received: number;
  required: number;
  dueAt: string | null;
  notRequiredReason: string | null;
}
export interface FieldPreviewStage {
  stage: string;
  label: string;
  tasks: FieldPreviewTask[];
}
export interface FieldPreviewPerson {
  memberId: string;
  userId: string;
  name: string;
  jobRole: JobRole;
}
export interface FieldPreviewResponse {
  people: FieldPreviewPerson[];
  viewAs: FieldPreviewPerson | null;
  stages: FieldPreviewStage[];
  timezone: string;
}

// ---------------------------------------------------------------- inputs
export interface PlanTeamMemberInput {
  memberId: string;
  jobRole: JobRole;
  isPrimary: boolean;
}
export interface PlanGroupInput {
  code: string;
  assigneeMemberId: string | null;
  dueAt: string | null;
}
export interface PutAssignmentPlanInput {
  expectedVersion: number;
  team: PlanTeamMemberInput[];
  groups: PlanGroupInput[];
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
}
export interface ReassignmentChangeInput {
  groupCode?: string;
  taskId?: string;
  fromMemberId: string | null;
  toMemberId: string;
  dueAt?: string;
}
export interface CreateReassignmentInput {
  expectedVersion: number;
  changes: ReassignmentChangeInput[];
  addMembers?: Array<{ memberId: string; jobRole: JobRole }>;
  removeMemberIds?: string[];
  leadMemberId?: string;
  reason: string;
}

// ---------------------------------------------------------------- keys and hooks
export const teamKeys = {
  plan: (jobId: string) => ['jobs', 'detail', jobId, 'assignment-plan'] as const,
  candidates: (jobId: string, q: string, jobRole: string) => ['jobs', 'detail', jobId, 'team-candidates', q, jobRole] as const,
  team: (jobId: string) => ['jobs', 'detail', jobId, 'team'] as const,
  requirements: (jobId: string, focus: string) => ['jobs', 'detail', jobId, 'requirements', focus] as const,
  task: (jobId: string, taskId: string) => ['jobs', 'detail', jobId, 'tasks', taskId] as const,
  fieldPreview: (jobId: string, userId: string) => ['jobs', 'detail', jobId, 'field-preview', userId] as const,
};

export function useAssignmentPlan(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.plan(jobId), queryFn: () => client.request<AssignmentPlanResponse>(`/jobs/${jobId}/assignment-plan`) });
}

export function useTeamCandidates(jobId: string, q: string, jobRole: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.candidates(jobId, q, jobRole),
    queryFn: () => client.request<TeamCandidateList>(`/jobs/${jobId}/team-candidates`, { query: { ...(q.trim() ? { q: q.trim() } : {}), ...(jobRole ? { jobRole } : {}) } }),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useSaveAssignmentPlan(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PutAssignmentPlanInput) => client.request<AssignmentPlanSaveResult>(`/jobs/${jobId}/assignment-plan`, { method: 'PUT', body }),
    onSuccess: (result) => {
      qc.setQueryData(teamKeys.plan(jobId), result.plan);
      qc.setQueryData(jobKeys.validation(jobId), result.validation);
      void qc.invalidateQueries({ queryKey: jobKeys.detail(jobId), exact: true });
    },
  });
}

export function useAssignJob(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }: { expectedVersion: number; acknowledgedDuplicateJobIds: string[]; idempotencyKey: string }) =>
      client.request<AssignmentResult>(`/jobs/${jobId}/assignments`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: (result) => {
      qc.setQueryData(jobKeys.detail(jobId), result.job);
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      void qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useReassign(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }: CreateReassignmentInput & { idempotencyKey: string }) =>
      client.request<ReassignmentResult>(`/jobs/${jobId}/reassignments`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: (result) => {
      qc.setQueryData(jobKeys.detail(jobId), result.job);
      void qc.invalidateQueries({ queryKey: ['jobs', 'detail', jobId] });
      void qc.invalidateQueries({ queryKey: ['schedule'] });
    },
  });
}

export function useJobTeam(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: teamKeys.team(jobId), queryFn: () => client.request<JobTeamResponse>(`/jobs/${jobId}/team`) });
}

export function useRequirements(jobId: string, focus: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.requirements(jobId, focus),
    queryFn: () => client.request<RequirementsResponse>(`/jobs/${jobId}/requirements`, { query: focus ? { focus } : {} }),
    placeholderData: keepPreviousData,
  });
}

export function useFieldPreview(jobId: string, userId: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: teamKeys.fieldPreview(jobId, userId),
    queryFn: () => client.request<FieldPreviewResponse>(`/jobs/${jobId}/field-preview`, { query: userId ? { userId } : {} }),
    enabled,
    placeholderData: keepPreviousData,
  });
}
