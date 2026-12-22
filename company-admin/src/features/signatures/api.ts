import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

/*
 * Response types mirror backend/src/modules/signatures/dto/signatures.response.ts field for field.
 */

export type SignerRole = 'installer' | 'designer' | 'electrician' | 'customer';
export type SignatureDisplayStatus = 'signed' | 'awaiting' | 'not_requested' | 'expired' | 'declined' | 'invalidated' | 'not_required' | 'cancelled';
export type CustomerLinkChannel = 'email_and_sms' | 'email' | 'sms';

export interface SignatureActions {
  canRequest: boolean;
  canRemind: boolean;
  canSendLink: boolean;
  canCancelLink: boolean;
  canHandover: boolean;
}

export interface SignatureCardSignature {
  id: string;
  signedAt: string;
  channel: string;
  channelLabel: string;
  witnessName: string | null;
  status: string;
}

export interface SignatureCard {
  requestId: string | null;
  role: SignerRole;
  roleLabel: string;
  signerName: string | null;
  signerIsRepresentative: boolean;
  status: string | null;
  displayStatus: SignatureDisplayStatus;
  channel: string | null;
  channelLabel: string | null;
  declarationId: string | null;
  declarationVersion: number | null;
  wordingConfigured: boolean;
  requestedAt: string | null;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  linkExpiresAt: string | null;
  linkActive: boolean;
  sentToEmailMasked: string | null;
  sentToMobileMasked: string | null;
  declinedAt: string | null;
  declineReasonCode: string | null;
  declineReasonLabel: string | null;
  declineReason: string | null;
  reason: string | null;
  reminderCount: number;
  signature: SignatureCardSignature | null;
  locked: boolean;
  lockReason: string | null;
  actions: SignatureActions;
}

export interface OrderException {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'revoked';
  reasonCode: string;
  reasonLabel: string;
  note: string;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  canDecide: boolean;
  canWithdraw: boolean;
  canRevoke: boolean;
}

export interface ReasonOption {
  code: string;
  label: string;
}

export interface JobSignatures {
  jobId: string;
  jobNumber: string;
  jobStatus: string;
  timezone: string;
  active: boolean;
  inactiveReason: string | null;
  jobVersion: number;
  declarationVersion: number | null;
  supersededVersion: number | null;
  cards: SignatureCard[];
  wording: Array<{ role: SignerRole; roleLabel: string; configured: boolean }>;
  professionalComplete: boolean;
  waitingFor: string[];
  customerUnlocked: boolean;
  lockReason: string | null;
  allSigned: boolean;
  exception: OrderException | null;
  exceptionReasons: ReasonOption[];
  canRequestException: boolean;
}

export interface DeclarationDetail {
  id: string;
  role: SignerRole;
  roleLabel: string;
  versionNo: number;
  status: 'current' | 'superseded';
  jobNumber: string;
  wordingCode: string;
  wordingVersion: number;
  consentVersion: number;
  declarationText: string;
  consentText: string;
  documentHash: string;
  issuedAt: string;
  supersededAt: string | null;
  supersededReason: string | null;
  signatures: SignatureCardSignature[];
}

export interface DownloadUrl {
  url: string;
  expiresAt: string;
  fileName: string;
}

export interface SignatureRequestResult {
  requestIds: string[];
  outcome: 'requested' | 'reminded' | 'link_sent';
  linkExpiresAt: string | null;
  sentToEmailMasked: string | null;
  sentToMobileMasked: string | null;
  replacedPrevious: boolean;
  recipientName: string | null;
}

export interface ActiveLink {
  channel: string;
  sentAt: string | null;
  expiresAt: string;
  sentToEmailMasked: string | null;
  sentToMobileMasked: string | null;
  mode: 'remote' | 'handover';
}

export interface LinkOptions {
  signatureRequestId: string;
  jobNumber: string;
  declarationVersion: number;
  status: string;
  recipient: { name: string; email: string | null; mobile: string | null; mobileDisplay: string | null };
  channels: Array<{ value: CustomerLinkChannel; label: string; available: boolean; unavailableReason: string | null }>;
  defaultChannel: CustomerLinkChannel | null;
  ttlOptionsHours: number[];
  defaultTtlHours: number;
  activeLink: ActiveLink | null;
  unlocked: boolean;
  lockReason: string | null;
  waitingFor: string[];
  timezone: string;
}

export interface MessagePreview {
  templateConfigured: boolean;
  companyName: string;
  title: string | null;
  body: string | null;
  smsText: string | null;
  ctaLabel: string | null;
  previewUrl: string | null;
  previewExpiresAt: string | null;
}

export interface Handover {
  handoverUrl: string;
  signingToken: string;
  signatureRequestId: string;
  expiresAt: string;
}

export type SignatureListCell = Schemas['SignatureListCell'];

export type SignatureListItem = Schemas['SignatureListItem'];

export type SignatureListTab = 'awaiting' | 'expiring' | 'expired_declined' | 'complete' | 'all';

export interface SignatureList {
  items: SignatureListItem[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<SignatureListTab, number>;
  timezone: string;
}

export interface SignatureListQuery {
  tab: SignatureListTab;
  q?: string;
  role?: string;
  channel?: string;
  installedFrom?: string;
  installedTo?: string;
  page?: number;
  pageSize?: number;
}

// ------------------------------------------------------------------ public signing page
export interface SigningSummary {
  state: 'verify' | 'ready' | 'signed' | 'declined' | 'closed';
  mode: 'remote' | 'handover' | 'preview';
  tenantTradingName: string;
  requiresVerification: boolean;
  verificationChannels: Array<{ type: 'email' | 'sms'; masked: string }>;
  resendAvailableAt: string | null;
  codeSendsLeft: number | null;
  codeSentTo: 'email' | 'sms' | null;
  expiresAt: string;
  idleMinutes: number;
  signerFirstName: string | null;
  signerName: string | null;
  jobName: string | null;
  jobNumber: string | null;
  customerName: string | null;
  addressShort: string | null;
  solarKw: string | null;
  storageKwh: string | null;
  hasSolar: boolean;
  hasStorage: boolean;
  installationDate: string | null;
  equipment: string[];
  declaration: {
    version: number;
    wordingVersion: number;
    summaryText: string;
    consentText: string;
    consentTextVersion: number;
    documentHash: string;
    hasFullDocument: boolean;
  } | null;
  privacyNotice: { title: string; body: string; versionNo: number } | null;
  declineReasons: ReasonOption[];
  locked: boolean;
  minInk: { minStrokes: number; minPathPx: number; minBoxWidthPx: number; minBoxHeightPx: number } | null;
  timezone: string | null;
}

export interface SigningComplete {
  reference: string;
  signedAt: string;
  signedAtLocal: string;
  declarationVersion: number;
  copySentToMasked: string | null;
  signerFirstName: string;
}

export type StrokePoint = { x: number; y: number; t: number; pressure?: number };

// ------------------------------------------------------------------ hooks
export const signatureKeys = {
  all: ['signatures'] as const,
  job: (jobId: string) => ['signatures', 'job', jobId] as const,
  declaration: (jobId: string, id: string) => ['signatures', 'job', jobId, 'declaration', id] as const,
  linkOptions: (jobId: string) => ['signatures', 'job', jobId, 'link-options'] as const,
  preview: (jobId: string, input: unknown) => ['signatures', 'job', jobId, 'preview', input] as const,
  list: (q: SignatureListQuery) => ['signatures', 'list', q] as const,
};

export function useJobSignatures(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: signatureKeys.job(jobId), queryFn: () => client.request<JobSignatures>(`/jobs/${jobId}/signatures`) });
}

export function useDeclaration(jobId: string, declarationId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: signatureKeys.declaration(jobId, declarationId ?? ''),
    queryFn: () => client.request<DeclarationDetail>(`/jobs/${jobId}/declarations/${declarationId}`),
    enabled: !!declarationId,
  });
}

export function useDeclarationFile(jobId: string) {
  const client = useApiClient();
  return useMutation({ mutationFn: (declarationId: string) => client.request<DownloadUrl>(`/jobs/${jobId}/declarations/${declarationId}/file`) });
}

/** Every signatures query shares the root key; the job's other tabs (activity) refresh on their own. */
function useInvalidateJob(_jobId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: signatureKeys.all });
}

export interface CreateRequestInput {
  role: SignerRole;
  requestId?: string;
  channel?: string;
  recipient?: { name: string; email?: string | null; mobile?: string | null };
  validForHours?: number;
}

export function useCreateSignatureRequest(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: ({ input, idempotencyKey = newIdempotencyKey() }: { input: CreateRequestInput; idempotencyKey?: string }) =>
      client.request<SignatureRequestResult>(`/jobs/${jobId}/signature-requests`, { method: 'POST', body: input, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: () => invalidate(),
  });
}

export function useLinkOptions(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: signatureKeys.linkOptions(jobId), queryFn: () => client.request<LinkOptions>(`/jobs/${jobId}/signature-requests/customer/link-options`) });
}

export interface PreviewInput {
  channel?: CustomerLinkChannel;
  recipientName?: string;
  validForHours?: number;
}

export function useMessagePreview(jobId: string, input: PreviewInput, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: signatureKeys.preview(jobId, input),
    queryFn: () => client.request<MessagePreview>(`/jobs/${jobId}/signature-requests/preview`, { method: 'POST', body: input }),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function usePreviewPage(jobId: string) {
  const client = useApiClient();
  return useMutation({
    mutationFn: (input: PreviewInput) => client.request<MessagePreview>(`/jobs/${jobId}/signature-requests/preview`, { method: 'POST', body: { ...input, includePageLink: true } }),
  });
}

export function useRevokeLink(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: ({ requestId, reason }: { requestId: string; reason?: string }) =>
      client.request<void>(`/jobs/${jobId}/signature-requests/${requestId}/revoke`, { method: 'POST', body: reason ? { reason } : {} }),
    onSuccess: () => invalidate(),
  });
}

export function useStartHandover(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: () => client.request<Handover>(`/jobs/${jobId}/signing-sessions`, { method: 'POST', body: { role: 'customer', mode: 'in_person' } }),
    onSuccess: () => invalidate(),
  });
}

export function useRequestException(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: (input: { reasonCode: string; note: string }) =>
      client.request<OrderException>(`/jobs/${jobId}/signature-order-exceptions`, { method: 'POST', body: input, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: () => invalidate(),
  });
}

/** Approve, reject and revoke need a recent step-up (signatures.approve_exception); withdraw does not. */
export function useDecideException(jobId: string) {
  const client = useApiClient();
  const stepUp = useStepUp();
  const invalidate = useInvalidateJob(jobId);
  return useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: 'approve' | 'reject' | 'withdraw' | 'revoke'; note?: string }) => {
      const call = () => client.request<OrderException>(`/jobs/${jobId}/signature-order-exceptions/${id}/${decision}`, { method: 'POST', body: note ? { note } : {} });
      return decision === 'withdraw' ? call() : stepUp(call);
    },
    onSuccess: () => invalidate(),
  });
}

function listQuery(q: SignatureListQuery): Record<string, string | number> {
  const out: Record<string, string | number> = { tab: q.tab };
  for (const key of ['q', 'role', 'channel', 'installedFrom', 'installedTo'] as const) if (q[key]) out[key] = q[key]!;
  if (q.page) out.page = q.page;
  if (q.pageSize) out.pageSize = q.pageSize;
  return out;
}

export function useSignatureList(q: SignatureListQuery) {
  const client = useApiClient();
  return useQuery({ queryKey: signatureKeys.list(q), queryFn: () => client.request<SignatureList>('/signatures', { query: listQuery(q) }), placeholderData: keepPreviousData });
}

export { listQuery };
