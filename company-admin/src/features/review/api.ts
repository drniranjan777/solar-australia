import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

/*
 * Response types mirror backend/src/modules/review/dto/review.response.ts field for field
 * (the integrator regenerates the typed client; pages call client.request<T>() meanwhile).
 */

export type DisplayStatus = 'draft' | 'waiting_for_assignee' | 'resubmitted' | 'compliance_hold' | 'closed' | 'cancelled';
export type Tone = 'g' | 'y' | 'r' | 'b' | 'n';
export type NotifyChannel = 'in_app' | 'email' | 'sms';

export type PersonRef = Schemas['IssuePersonRef'];
export type AssigneeRef = Schemas['AssigneeRef'];

// ------------------------------------------------------------------ readiness and approval

export type SerialCount = Schemas['SerialCount'];
export interface ReadinessOpenItem {
  code: string;
  label: string;
  count: number;
}
export interface JobReadiness {
  jobId: string;
  jobNumber: string;
  jobStatus: string;
  rowVersion: number;
  revision: number;
  approvedRevision: number | null;
  installerName: string | null;
  productVerification: 'passed' | 'pending' | 'failed';
  installationVerification: 'passed' | 'awaiting_decision' | 'open_issues';
  serialCounts: { pv: SerialCount; inverter: SerialCount; battery: SerialCount };
  pendingEvidenceTasks: number;
  gpsExceptions: number;
  signatures: { signed: number; required: number };
  certificates: 'reviewed' | 'pending' | 'missing' | 'not_required';
  holds: number;
  otherIssues: number;
  estimateStatus: 'current' | 'invalidated' | 'unavailable';
  /** The current estimate rests on an example (illustrative) rule version: approval stays blocked. */
  estimateExampleOnly: boolean;
  openItems: ReadinessOpenItem[];
  openItemCount: number;
  overall: 'ready' | 'blocked';
}
export interface ApproveJobInput {
  decision: 'approve';
  resolveIssueId?: string;
  serialId?: string;
  confirmation?: 'label_matches_register';
  expectedVersion: number;
}
export interface ApproveJobResult {
  status: 'approved';
  approvedRevision: number;
  jobNumber: string;
  rowVersion: number;
  resolvedIssueId: string | null;
}

// ------------------------------------------------------------------ issues

export interface IssueSummary {
  issueId: string;
  issueNumber: string;
  jobId: string;
  jobNumber: string;
  suburb: string | null;
  kind: 'correction' | 'hold' | string;
  taskId: string | null;
  taskLabel: string | null;
  stageLabel: string | null;
  targetLabel: string | null;
  reasonCode: string;
  reasonLabel: string;
  assignee: AssigneeRef | null;
  dueAt: string | null;
  dueLocal: string | null;
  overdue: boolean;
  status: string;
  displayStatus: DisplayStatus;
  raisedAt: string;
  raisedLocal: string;
  resubmittedAt: string | null;
}
export interface JobIssueList {
  items: IssueSummary[];
  timezone: string;
}
export type IssueTab = 'open' | 'resubmitted' | 'compliance_hold' | 'overdue' | 'closed';
export interface IssuesPage {
  items: IssueSummary[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<IssueTab, number>;
  reasons: Array<{ code: string; label: string }>;
  assignees: Array<{ membershipId: string; name: string }>;
  timezone: string;
}
export interface IssueCreated {
  issueId: string;
  issueNumber: string;
  status: string;
  displayStatus: DisplayStatus;
  rowVersion: number;
  jobStatus: string;
}
export interface IssueSlot {
  slotId: string;
  slotNo: number;
  label: string;
  state: string;
  requested: boolean;
}
export type IssueTask = Schemas['IssueTask'];
export interface AttemptHistoryItem {
  attemptId: string;
  attemptNo: number;
  kind: string;
  status: string;
  outcomeLabel: string;
  at: string | null;
  atLocal: string | null;
  actorLabel: string;
  resultCount: string;
  tone: Tone;
}
export interface ResubmissionItem {
  slotId: string;
  slotLabel: string;
  assetId: string | null;
  assetReference: string | null;
  assetStatus: string | null;
  serialId: string | null;
  serialValue: string | null;
  serialStatus: string | null;
  serialRowVersion: number | null;
  labelAssetId: string | null;
  capturedAt: string | null;
  capturedAtLocal: string | null;
  distanceM: number | null;
  accuracyM: number | null;
  carriedForward: boolean;
  duplicateCheck: string;
  duplicateJobNumber: string | null;
}
export interface IssueResubmission {
  attemptId: string;
  attemptNo: number;
  attemptStatus: string;
  submittedAt: string | null;
  submittedAtLocal: string | null;
  submittedBy: PersonRef;
  note: string | null;
  reasonText: string | null;
  changeKind: string | null;
  receivedCount: number;
  requiredCount: number;
  items: ResubmissionItem[];
  ownWork: boolean;
}
export type FailedDelivery = Schemas['FailedDelivery'];
export type IssueRelated = Schemas['IssueRelated'];
export type IssueAction = 'send' | 'discard' | 'cancel' | 'retry_notification' | 'accept_resubmission' | 'return' | 'report_mismatch' | 'approve' | 'accept_records' | 'mark_eligibility_unresolved' | 'resolve_site_review' | 'resolve_field_request';
export interface IssueDetail {
  issueId: string;
  issueNumber: string;
  rowVersion: number;
  jobId: string;
  jobNumber: string;
  jobStatus: string;
  kind: string;
  status: string;
  displayStatus: DisplayStatus;
  statusLabel: string;
  reasonCode: string;
  reasonLabel: string;
  reasonText: string | null;
  instructions: string | null;
  correctionPath: string;
  round: number;
  task: IssueTask | null;
  slots: IssueSlot[];
  slotIds: string[];
  targetLabel: string;
  attemptId: string | null;
  attemptNo: number | null;
  assetId: string | null;
  serialId: string | null;
  assignee: AssigneeRef | null;
  raisedBy: PersonRef | null;
  raisedAt: string;
  raisedAtLocal: string;
  dueAt: string | null;
  dueAtLocal: string | null;
  overdue: boolean;
  notifyChannels: NotifyChannel[];
  sentAt: string | null;
  preservedCount: number;
  failedDeliveries: FailedDelivery[];
  resubmission: IssueResubmission | null;
  attempts: AttemptHistoryItem[];
  resolution: string | null;
  resolutionNote: string | null;
  resolvedBy: PersonRef | null;
  resolvedAt: string | null;
  resolvedAtLocal: string | null;
  escalatedFrom: IssueRelated | null;
  escalatedTo: IssueRelated | null;
  allowedActions: IssueAction[];
  timezone: string;
}
export interface IssueDecisionResult {
  issueId: string;
  status: string;
  displayStatus: DisplayStatus;
  round: number;
  rowVersion: number;
  jobStatus: string;
}
export type NotificationRetryResult = Schemas['NotificationRetryResult'];
export interface FieldPreview {
  title: string;
  statusLabel: string;
  jobNumber: string;
  targetLabel: string;
  requestedLine: string;
  instructions: string | null;
  assigneeName: string | null;
  dueLabel: string;
  dueTime: string | null;
  countLabel: string;
  acceptedCount: number;
  requiredCount: number;
  attemptLabel: string | null;
}
export interface ReasonOption {
  code: string;
  label: string;
}
export type FormSlot = Schemas['FormSlot'];
export type FormTask = Schemas['FormTask'];
export type FormAssignee = Schemas['FormAssignee'];
export type FormActivity = Schemas['FormActivity'];
export interface IssueFormOptions {
  tasks: FormTask[];
  assignees: FormAssignee[];
  reasons: ReasonOption[];
  holdReasons: ReasonOption[];
  defaults: { dueAt: string; notifyChannels: NotifyChannel[] };
  activity: FormActivity[];
  draft: (IssueRelated & { rowVersion: number }) | null;
  openIssues: IssueRelated[];
  locked: boolean;
  lockedReason: string | null;
  timezone: string;
  timezoneAbbreviation: string;
}
export interface CreateIssueInput {
  kind?: 'correction' | 'compliance_hold';
  taskId: string;
  attemptId?: string;
  assetId?: string;
  slots?: string[];
  reasonCode: string;
  instructions?: string;
  details?: string;
  assigneeUserId?: string;
  dueAt?: string;
  notifyChannels?: NotifyChannel[];
  send?: boolean;
}
export type UpdateIssueInput = Omit<CreateIssueInput, 'kind' | 'taskId'> & { expectedVersion: number };
export interface IssueDecisionInput {
  action: 'accept_resubmission' | 'return' | 'report_mismatch' | 'cancel' | 'accept_records' | 'mark_eligibility_unresolved' | 'resolve_site_review' | 'resolve_field_request';
  reasonCode?: string;
  instructions?: string;
  assigneeUserId?: string;
  dueAt?: string;
  notifyChannels?: NotifyChannel[];
  reason?: string;
  expectedVersion: number;
}
export interface SerialVerification {
  serialId: string;
  rowVersion: number;
  status: string;
  model: string | null;
  slotLabel: string;
  labelAssetId: string | null;
  frameAssetId: string | null;
  labelPreviewUrl: string | null;
  labelPreviewExpiresAt: string | null;
  decodedValue: string | null;
  registerValue: string;
  mismatch: boolean;
  originalCaptureAt: string;
  originalCaptureLocal: string;
  receivedAt: string;
  receivedLocal: string;
  duplicateCheck: string;
  duplicateJobNumber: string | null;
  captureMethod: string;
  captureMethodLabel: string;
  correctionReason: string | null;
  correctionNote: string | null;
  capturedBy: PersonRef;
  ownWork: boolean;
}

// ------------------------------------------------------------------ review queue

export type QueueItemType = 'resubmission' | 'document_review' | 'location_flag' | 'duplicate_serial' | 'signature_expired' | 'signature_declined' | 'compliance_hold' | 'field_submitted' | 'ready_for_approval';
export interface ReviewQueueItem {
  itemId: string;
  itemType: QueueItemType | string;
  jobId: string;
  jobNumber: string;
  suburb: string | null;
  subject: string;
  blocking: boolean;
  waitingSince: string;
  waitingLocal: string;
  sourceType: string;
  sourceId: string;
  issueId: string | null;
  assetId: string | null;
  documentId: string | null;
  target: string;
  reviewer: AssigneeRef | null;
  installationDate: string | null;
  accuracyM: number | null;
  distanceM: number | null;
  radiusM: number | null;
  accuracyLimitM: number | null;
  /** The server's result for a flagged capture; null for other item types. */
  locationStatus: string | null;
  hasPosition: boolean | null;
}
export interface ReviewQueuePage {
  items: ReviewQueueItem[];
  page: number;
  pageSize: number;
  total: number;
  reviewers: Array<{ membershipId: string; name: string }>;
  timezone: string;
}
export interface ReviewQueueQuery {
  q?: string;
  reviewerId?: string;
  state?: string;
  installedFrom?: string;
  installedTo?: string;
  page?: number;
  pageSize?: number;
}
export interface IssuesQuery {
  tab?: IssueTab;
  q?: string;
  reasonCode?: string;
  assigneeId?: string;
  dueFrom?: string;
  dueTo?: string;
  page?: number;
  pageSize?: number;
}

// ------------------------------------------------------------------ hooks

export const reviewKeys = {
  all: ['review'] as const,
  job: (jobId: string) => ['review', 'job', jobId] as const,
  jobIssues: (jobId: string) => ['review', 'job', jobId, 'issues'] as const,
  form: (jobId: string, taskId: string | undefined) => ['review', 'job', jobId, 'form', taskId ?? ''] as const,
  issue: (jobId: string, issueId: string) => ['review', 'job', jobId, 'issue', issueId] as const,
  preview: (jobId: string, issueId: string) => ['review', 'job', jobId, 'issue', issueId, 'preview'] as const,
  readiness: (jobId: string) => ['review', 'job', jobId, 'readiness'] as const,
  serial: (jobId: string, serialId: string) => ['review', 'job', jobId, 'serial', serialId] as const,
  queue: (q: ReviewQueueQuery) => ['review', 'queue', q] as const,
  issues: (q: IssuesQuery) => ['review', 'issues', q] as const,
};

export function useJobIssues(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: reviewKeys.jobIssues(jobId), queryFn: () => client.request<JobIssueList>(`/jobs/${jobId}/issues`) });
}

export function useIssueForm(jobId: string, taskId: string | undefined, returnIssueId?: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...reviewKeys.form(jobId, taskId), returnIssueId ?? ''],
    queryFn: () => client.request<IssueFormOptions>(`/jobs/${jobId}/issues/form-options`, { query: { taskId, returnIssueId } }),
    placeholderData: keepPreviousData,
  });
}

export function useIssue(jobId: string, issueId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: reviewKeys.issue(jobId, issueId), queryFn: () => client.request<IssueDetail>(`/jobs/${jobId}/issues/${issueId}`) });
}

export function useFieldPreview(jobId: string, issueId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: reviewKeys.preview(jobId, issueId ?? ''),
    queryFn: () => client.request<FieldPreview>(`/jobs/${jobId}/issues/${issueId}/field-preview`),
    enabled: Boolean(issueId),
  });
}

/** C15 context photo: a short-lived preview link of one evidence item (GET /jobs/:jobId/evidence/:assetId/file). */
export function useAssetPreview(jobId: string, assetId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['review', 'asset-preview', jobId, assetId],
    queryFn: () => client.request<{ url: string; expiresAt: string }>(`/jobs/${jobId}/evidence/${assetId}/file`, { query: { variant: 'preview' } }),
    enabled: Boolean(assetId),
    retry: false,
    staleTime: 60_000,
  });
}

export function useReadiness(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: reviewKeys.readiness(jobId), queryFn: () => client.request<JobReadiness>(`/jobs/${jobId}/readiness`) });
}

export function useSerialVerification(jobId: string, serialId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: reviewKeys.serial(jobId, serialId ?? ''),
    queryFn: () => client.request<SerialVerification>(`/jobs/${jobId}/serials/${serialId}/verification`),
    enabled: Boolean(serialId),
  });
}

export function useReviewQueue(query: ReviewQueueQuery) {
  const client = useApiClient();
  return useQuery({
    queryKey: reviewKeys.queue(query),
    queryFn: () => client.request<ReviewQueuePage>('/review-queue', { query: { ...query } }),
    placeholderData: keepPreviousData,
  });
}

export function useIssuesPage(query: IssuesQuery) {
  const client = useApiClient();
  return useQuery({
    queryKey: reviewKeys.issues(query),
    queryFn: () => client.request<IssuesPage>('/issues', { query: { ...query } }),
    placeholderData: keepPreviousData,
  });
}

function useInvalidateJob(jobId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: reviewKeys.job(jobId) });
    void qc.invalidateQueries({ queryKey: ['review', 'queue'] });
    void qc.invalidateQueries({ queryKey: ['review', 'issues'] });
    void qc.invalidateQueries({ queryKey: ['jobs'] });
    void qc.invalidateQueries({ queryKey: ['evidence'] });
  };
}

export function useCreateIssue(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: (body: CreateIssueInput) => client.request<IssueCreated>(`/jobs/${jobId}/issues`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
}

export function useUpdateIssue(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: ({ issueId, ...body }: UpdateIssueInput & { issueId: string }) => client.request<IssueCreated>(`/jobs/${jobId}/issues/${issueId}`, { method: 'PATCH', body }),
    onSuccess: (_r, v) => {
      if (v.send) invalidate();
    },
  });
}

export function useDiscardIssue(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: (issueId: string) => client.request<void>(`/jobs/${jobId}/issues/${issueId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

export function useIssueDecision(jobId: string, issueId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: (body: IssueDecisionInput) =>
      client.request<IssueDecisionResult>(`/jobs/${jobId}/issues/${issueId}/decisions`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
}

export function useRetryNotification(jobId: string, issueId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: () => client.request<NotificationRetryResult>(`/jobs/${jobId}/issues/${issueId}/notifications/retry`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

/** Approval needs a recent step-up (the provider asks for the code and retries). */
export function useApproveJob(jobId: string) {
  const client = useApiClient();
  const stepUp = useStepUp();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: (body: ApproveJobInput) => {
      const key = newIdempotencyKey();
      return stepUp(() => client.request<ApproveJobResult>(`/jobs/${jobId}/reviews`, { method: 'POST', body, headers: { 'Idempotency-Key': key } }));
    },
    onSuccess: invalidate,
  });
}
