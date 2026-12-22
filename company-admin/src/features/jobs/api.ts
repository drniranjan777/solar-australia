import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey, type Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import type { CustomerFields, CustomerView } from '../customers/api';

// Response types mirror backend/src/modules/jobs/dto/jobs.response.ts and
// backend/src/modules/customers/dto/customers.response.ts (pins, geocoding) field for field.

export type JobType = 'PV' | 'PVB';
export type JobStatus = 'draft' | 'assigned' | 'in_progress' | 'field_submitted' | 'in_review' | 'correction' | 'on_hold' | 'approved' | 'exported' | 'cancelled';
export type JobTab = 'all' | 'assigned' | 'in_progress' | 'review' | 'corrections' | 'approved' | 'exported' | 'drafts';
export type WizardStepId = 'customer' | 'site' | 'equipment' | 'details' | 'team' | 'review';
export type IssueSeverity = 'required' | 'format' | 'conflict' | 'warning' | 'before_approval';

export interface IdName {
  id: string;
  name: string | null;
}
export interface MemberRef {
  memberId: string;
  name: string;
}
export interface JobListCustomer {
  id: string;
  displayName: string | null;
}
export interface JobListSite {
  shortAddress: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
}
export interface JobSystem {
  dcKw: string | null;
  acKw: string | null;
  batteryUsableKwh: string | null;
  panelCount: number;
  batteryModuleCount: number;
}
export interface JobEstimateSummary {
  status: string;
  totalStcs: number | null;
  pvStcs: number | null;
  batteryStcs: number | null;
  reason: string | null;
}
export interface ExternalStatusView {
  code: string;
  label: string;
  reference: string | null;
  updatedAt: string | null;
}
export interface JobListItem {
  id: string;
  jobNumber: string;
  reference: string | null;
  name: string | null;
  jobType: string;
  status: string;
  statusChangedAt: string;
  installationDate: string | null;
  customer: JobListCustomer | null;
  site: JobListSite | null;
  system: JobSystem;
  estimate: JobEstimateSummary;
  leadInstaller: MemberRef | null;
  externalStatus: ExternalStatusView | null;
  wizardStep?: string;
  missingCount?: number;
  updatedAt: string;
  selectable: boolean;
}
export interface JobPage {
  items: JobListItem[];
  page: number;
  pageSize: number;
  total: number;
}
export interface JobCounts {
  all: number;
  assigned: number;
  inProgress: number;
  review: number;
  corrections: number;
  approved: number;
  exported: number;
  drafts: number;
}
export interface PartnerOption {
  id: string;
  name: string;
  status: string;
  isDefault: boolean;
}
export interface CodeLabel {
  code: string;
  label: string;
}
export interface JobFilterOptions {
  partners: PartnerOption[];
  retailers: PartnerOption[];
  installers: MemberRef[];
  accountManagers: MemberRef[];
  externalStatuses: CodeLabel[];
  eligibleJobTypes: string[];
  defaultJobType: string | null;
}
export interface SelectionRate {
  pvRateCents: number | null;
  batteryRateCents: number | null;
  versionNo: number | null;
}
export interface SelectionSummary {
  count: number;
  stcs: number;
  pvStcs: number;
  batteryStcs: number;
  unavailableCount: number;
  feeCents?: number | null;
  feeAvailable: boolean;
  rate: SelectionRate;
}
export interface AllowedAction {
  allowed: boolean;
  reason: string | null;
}
export interface PostalAddressView {
  line1: string;
  line2: string | null;
  suburb: string;
  state: string;
  postcode: string;
}
export interface JobSiteView {
  id: string;
  unitType: string | null;
  unitNumber: string | null;
  streetNumber: string | null;
  streetName: string | null;
  streetType: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  formattedAddress: string | null;
  timezone: string | null;
  addressLatitude: number | null;
  addressLongitude: number | null;
  latitude: number | null;
  longitude: number | null;
  pinVersion: number;
  pinStatus: string;
  pinSource: string | null;
  pinConfirmedAt: string | null;
  pinConfirmedByName: string | null;
  geocodeStatus: string;
  postalSameAsSite: boolean;
  postalAddress: PostalAddressView | null;
  accessNotes: string | null;
  distanceFromAddressM: number | null;
  sharedWithOtherJobs: boolean;
}
export interface BatteryAnswersView {
  aggregatedControl: boolean | null;
  defaultsChanged: boolean | null;
  changedSettings: string | null;
}
export interface JobTotals {
  dcKw: string | null;
  acKw: string | null;
  dcAcRatio: string | null;
  batteryNominalKwh: string | null;
  batteryUsableKwh: string | null;
  panelCount: number;
  inverterCount: number;
  batteryModuleCount: number;
}
export interface PreviousSystemView {
  description: string | null;
  installedYear: number | null;
  capacityKw: number | null;
}
export interface WizardState {
  step: string;
  completedSteps: string[];
  visitedSteps: string[];
}
export interface CancellationView {
  at: string;
  reasonCode: string;
  reason: string | null;
}
export interface JobView {
  id: string;
  jobNumber: string;
  reference: string | null;
  name: string | null;
  jobType: string;
  status: string;
  statusChangedAt: string;
  installationDate: string | null;
  partner: IdName | null;
  retailer: IdName | null;
  accountManager: MemberRef | null;
  clientType: string | null;
  customer: CustomerView | null;
  site: JobSiteView | null;
  siteTimezone: string | null;
  gridConnection: string | null;
  nmi: string | null;
  nmiMasked: boolean;
  meterNumber: string | null;
  gridApplicationRef: string | null;
  classification: string | null;
  previousSystem: PreviousSystemView | null;
  buildingStatus: string | null;
  propertyUse: string | null;
  storeys: number | null;
  mounting: string | null;
  deemingPeriodMode: string | null;
  deemingPeriodYears: number | null;
  pvSystemClass: string | null;
  previousFailedClaim: boolean | null;
  previousFailedClaimNotes: string | null;
  multipleSystemsAtAddress: boolean | null;
  meterBoxSeparate: boolean | null;
  requiredBoardCount: number;
  coesRequired: boolean;
  notes: string | null;
  battery: BatteryAnswersView;
  totals: JobTotals;
  estimate: JobEstimateSummary;
  externalStatus: ExternalStatusView | null;
  wizard: WizardState;
  validationStatus: string;
  missingRequiredCount: number;
  cancellation: CancellationView | null;
  version: number;
  revision: number;
  approvedRevision: number | null;
  allowedActions: Record<string, AllowedAction>;
  createdAt: string;
  updatedAt: string;
}
export interface StepState {
  complete: boolean;
  issueCount: number;
}
export interface ValidationSteps {
  customer: StepState;
  site: StepState;
  equipment: StepState;
  details: StepState;
  team: StepState;
  review: StepState;
}
export interface ValidationIssue {
  code: string;
  step: string;
  field: string | null;
  severity: IssueSeverity;
  message: string;
}
export interface ValidationCheck {
  code: string;
  label: string;
  result: string;
  detail: string | null;
}
export interface DuplicateRef {
  jobId: string;
  jobNumber: string;
  kind: string;
  status: string;
  installationDate: string | null;
  siteShortAddress: string | null;
  dateDifferenceDays: number | null;
  matchedOn: string | null;
  sharedModels: string[];
  maxQuantityDifferencePercent: number | null;
  warningStatus: string;
  message: string;
}
export interface JobValidation {
  canAssign: boolean;
  steps: ValidationSteps;
  issues: ValidationIssue[];
  checks: ValidationCheck[];
  beforeApproval: ValidationIssue[];
  duplicates: DuplicateRef[];
  missingRequiredCount: number;
  checkedAt: string;
}
export interface JobDuplicates {
  reference: DuplicateRef[];
  siteDate: DuplicateRef[];
  similarEquipment: DuplicateRef[];
}
export interface JobMutationResult {
  job: JobView;
  validation: JobValidation;
}
export interface JobCustomerResult extends JobMutationResult {
  customer: CustomerView;
}
export interface JobSiteResult extends JobMutationResult {
  site: JobSiteView;
}
export interface EquipmentSnapshotView {
  manufacturer: string;
  brand: string;
  series: string | null;
  model: string;
  variant: string;
  versionNo: number;
  listingId: string | null;
  approvedOn: string | null;
  expiresOn: string | null;
  verificationStatus: string;
  panelW: string | null;
  nominalAcKw: string | null;
  maxDcLoadingRatio: string | null;
  nominalKwh: string | null;
  usableKwh: string | null;
  moduleCount: number | null;
  takenAt: string;
}
export interface EquipmentLine {
  id: string;
  lineNo: number;
  category: string;
  productId: string;
  productVersionId: string;
  snapshot: EquipmentSnapshotView;
  snapshotStatus: string;
  listingState: string | null;
  quantity: number;
  unitRatingLabel: string;
  totalLabel: string;
  verificationStatus: string;
  warnings: string[];
}
export interface EquipmentResponse {
  lines: EquipmentLine[];
  totals: JobTotals;
  battery: BatteryAnswersView;
  warnings: ValidationIssue[];
  version: number;
}
export interface EquipmentMutationResult {
  line: EquipmentLine | null;
  totals: JobTotals;
  validation: JobValidation;
  version: number;
  revision: number;
}
export interface DeemingOption {
  mode: string;
  years: number;
  label: string;
}
export interface RuleVersionRef {
  id: string;
  versionNo: number;
  isIllustrative: boolean;
}
export interface PanelCountMinimum {
  value: number;
  source: string;
}
export interface BatteryRuleOptions {
  available: boolean;
  reason: string | null;
  message: string | null;
  ruleVersion: RuleVersionRef | null;
  minUsableKwh: string | null;
  maxUsableKwh: string | null;
  configurations: string[];
}
export interface RuleOptions {
  available: boolean;
  reason: string | null;
  message: string | null;
  ruleVersion: RuleVersionRef | null;
  deemingPeriods: DeemingOption[];
  systemClasses: string[];
  maxEligibleKw: string | null;
  minPanelCount: PanelCountMinimum | null;
  panelCount: number;
  panelCountWarning: string | null;
  battery: BatteryRuleOptions | null;
}
export interface OverviewBlocker {
  type: string;
  severity: string;
  title: string;
  message: string;
  targetRoute: string;
}
export interface OverviewCustomer {
  displayName: string | null;
  mobile: string | null;
  mobileMissingReason: string | null;
  email: string | null;
  emailMissingReason: string | null;
  contactDetailsVisible: boolean;
}
export interface OverviewSite {
  formattedAddress: string | null;
  suburb: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  pinVersion: number;
  pinStatus: string;
}
export interface OverviewRequirements {
  completedGroups: number;
  totalGroups: number;
}
export interface OverviewSystem {
  solarKwDc: string | null;
  inverterKwAc: string | null;
  dcAcRatio: string | null;
  storageNominalKwh: string | null;
  storageUsableKwh: string | null;
  panelCount: number;
  inverterCount: number;
  batteryModuleCount: number;
}
export interface OverviewEstimate {
  status: string;
  totalQuantity: number | null;
  componentsLabel: string;
  reason: string | null;
}
export interface JobOverview {
  customer: OverviewCustomer | null;
  site: OverviewSite | null;
  requirements: OverviewRequirements;
  blockers: OverviewBlocker[];
  system: OverviewSystem;
  estimate: OverviewEstimate;
  externalStatus: ExternalStatusView | null;
  externalStatusOptions: CodeLabel[];
  reference: string | null;
  gridConnection: string | null;
  nmi: string | null;
}
export interface StatusHistoryItem {
  fromStatus: string | null;
  toStatus: string;
  revision: number;
  reasonCode: string | null;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}
export interface StatusHistory {
  items: StatusHistoryItem[];
}

// ---- sites, pins and address lookup (customers module) ----
export interface PersonRef {
  id: string;
  name: string;
}
export interface PinConfirmed {
  siteId: string;
  pinVersion: number;
  pinStatus: string;
  pinSource: string;
  latitude: number;
  longitude: number;
  pinConfirmedAt: string;
  pinConfirmedBy: PersonRef | null;
  distanceFromAddressM: number | null;
  warning: string | null;
  afterAssignment: boolean;
}
export interface PinHistoryItem {
  id: string;
  versionNo: number;
  latitude: number;
  longitude: number;
  source: string;
  reason: string | null;
  distanceFromAddressM: number | null;
  afterAssignment: boolean;
  changedBy: PersonRef | null;
  createdAt: string;
}
export interface PinHistory {
  siteId: string;
  pinStatus: string;
  items: PinHistoryItem[];
}
export interface AddressSuggestion {
  placeId: string;
  label: string;
}
export interface AddressSuggestionList {
  available: boolean;
  provider: string | null;
  reason: string | null;
  message: string | null;
  suggestions: AddressSuggestion[];
}
export interface AddressDetails {
  unitType: string | null;
  unitNumber: string | null;
  streetNumber: string | null;
  streetName: string | null;
  streetType: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  provider: string;
  reference: string;
  geocodeStatus: string;
}

// ---- catalogue picker (backend/src/modules/catalogue/dto/company-catalogue.response.ts) ----
export type ProductSelectability = Schemas['ProductSelectability'];
export type CompanyProductItem = Schemas['CompanyProductItem'];
export type CompanyProductPage = Schemas['CompanyProductPage'];

// ---- activity (backend/src/modules/audit/dto/audit.response.ts ActivityPage) ----
export type ActivityItem = Schemas['ActivityItem'];
export type ActivityPage = Schemas['ActivityPage'];

// ---------------------------------------------------------------- request bodies
export interface JobFieldsInput {
  name?: string | null;
  reference?: string | null;
  partnerId?: string | null;
  retailerId?: string | null;
  accountManagerMembershipId?: string | null;
  installationDate?: string | null;
  clientType?: 'individual' | 'organisation' | null;
  gridConnection?: string | null;
  nmi?: string | null;
  meterNumber?: string | null;
  gridApplicationRef?: string | null;
  classification?: string | null;
  previousSystem?: { description?: string; installedYear?: number; capacityKw?: number } | null;
  buildingStatus?: string | null;
  propertyUse?: string | null;
  storeys?: number | null;
  mounting?: string | null;
  deemingPeriodMode?: string | null;
  deemingPeriodYears?: number | null;
  pvSystemClass?: string | null;
  previousFailedClaim?: boolean | null;
  previousFailedClaimNotes?: string | null;
  multipleSystemsAtAddress?: boolean | null;
  meterBoxSeparate?: boolean | null;
  requiredBoardCount?: number;
  coesRequired?: boolean;
  notes?: string | null;
}
export interface UpdateJobInput extends JobFieldsInput {
  expectedVersion: number;
  jobType?: JobType;
  battery?: Partial<BatteryAnswersView>;
  removeBatteryLines?: boolean;
  wizardStep?: WizardStepId;
  reason?: string;
}
export interface PutSiteInput {
  expectedVersion: number;
  siteId?: string;
  unitType?: string | null;
  unitNumber?: string | null;
  streetNumber?: string | null;
  streetName?: string | null;
  streetType?: string | null;
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
  placeId?: string | null;
  postalSameAsSite?: boolean;
  postalAddress?: { line1: string; line2?: string; suburb: string; state: string; postcode: string } | null;
  accessNotes?: string | null;
  reason?: string;
}

/** Filters of C02/C33, as query parameters (arrays repeat the key). */
export interface JobFilters {
  q?: string;
  jobType?: string;
  installerIds?: string[];
  from?: string;
  to?: string;
  partnerIds?: string[];
  retailerIds?: string[];
  clientType?: string;
  accountManagerIds?: string[];
  productVerified?: string;
  installationVerified?: string;
  status?: string[];
  auditIssues?: string;
  /** C01 "Action needed" card: correction, on hold or an active blocker issue ("true"). */
  actionNeeded?: string;
  externalStatus?: string[];
}

// ---------------------------------------------------------------- query keys
export const jobKeys = {
  all: ['jobs'] as const,
  list: (query: Query) => ['jobs', 'list', query] as const,
  counts: (query: Query) => ['jobs', 'counts', query] as const,
  filterOptions: ['jobs', 'filter-options'] as const,
  detail: (id: string) => ['jobs', 'detail', id] as const,
  validation: (id: string) => ['jobs', 'detail', id, 'validation'] as const,
  equipment: (id: string) => ['jobs', 'detail', id, 'equipment'] as const,
  ruleOptions: (id: string) => ['jobs', 'detail', id, 'rule-options'] as const,
  overview: (id: string) => ['jobs', 'detail', id, 'overview'] as const,
  statusHistory: (id: string) => ['jobs', 'detail', id, 'status-history'] as const,
  duplicates: (id: string) => ['jobs', 'detail', id, 'duplicates'] as const,
  pinHistory: (siteId: string) => ['sites', siteId, 'pin-history'] as const,
};

// ---------------------------------------------------------------- list
export function useJobs(query: Query) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.list(query), queryFn: () => client.request<JobPage>('/jobs', { query }), placeholderData: keepPreviousData });
}

export function useJobCounts(query: Query) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.counts(query), queryFn: () => client.request<JobCounts>('/jobs/counts', { query }), placeholderData: keepPreviousData });
}

export function useJobFilterOptions() {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.filterOptions, queryFn: () => client.request<JobFilterOptions>('/jobs/filter-options'), staleTime: 60_000 });
}

export function useSelectionSummary(jobIds: string[], enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['jobs', 'selection-summary', [...jobIds].sort()],
    queryFn: () => client.request<SelectionSummary>('/jobs/selection-summary', { method: 'POST', body: { jobIds } }),
    enabled: enabled && jobIds.length > 0,
  });
}

// ---------------------------------------------------------------- job
export function useJob(jobId: string | undefined) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.detail(jobId ?? ''), queryFn: () => client.request<JobView>(`/jobs/${jobId}`), enabled: Boolean(jobId) });
}

export function useJobValidation(jobId: string | undefined) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.validation(jobId ?? ''), queryFn: () => client.request<JobValidation>(`/jobs/${jobId}/validation`), enabled: Boolean(jobId) });
}

export function useJobDuplicates(jobId: string, enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.duplicates(jobId), queryFn: () => client.request<JobDuplicates>(`/jobs/${jobId}/duplicates`), enabled });
}

export function useJobEquipment(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.equipment(jobId), queryFn: () => client.request<EquipmentResponse>(`/jobs/${jobId}/equipment`) });
}

export function useRuleOptions(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.ruleOptions(jobId), queryFn: () => client.request<RuleOptions>(`/jobs/${jobId}/rule-options`) });
}

export function useJobOverview(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.overview(jobId), queryFn: () => client.request<JobOverview>(`/jobs/${jobId}/overview`) });
}

export function useStatusHistory(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.statusHistory(jobId), queryFn: () => client.request<StatusHistory>(`/jobs/${jobId}/status-history`) });
}

export function usePinHistory(siteId: string | undefined, enabled: boolean) {
  const client = useApiClient();
  return useQuery({ queryKey: jobKeys.pinHistory(siteId ?? ''), queryFn: () => client.request<PinHistory>(`/sites/${siteId}/pin-history`), enabled: enabled && Boolean(siteId) });
}

/** Record filters of a job activity deep link (C14 "Evidence history", C40 "Audit history"; backend ActivityQueryDto). */
export interface ActivityRecordFilters {
  assetId?: string;
  issueId?: string;
  attemptId?: string;
  taskId?: string;
}

export function useJobActivity(jobId: string, page: number, eventType?: string, records: ActivityRecordFilters = {}) {
  const client = useApiClient();
  const recordQuery = Object.fromEntries(Object.entries(records).filter(([, v]) => Boolean(v))) as ActivityRecordFilters;
  return useQuery({
    queryKey: ['activity', { jobId, page, eventType: eventType ?? null, ...recordQuery }],
    queryFn: () => client.request<ActivityPage>('/activity', { query: { jobId, page, pageSize: 25, ...(eventType ? { eventType } : {}), ...recordQuery } }),
    placeholderData: keepPreviousData,
  });
}

/** Writes the result of a job mutation into the cache so every step sees the new version at once. */
function useStoreResult() {
  const qc = useQueryClient();
  return (result: { job: JobView; validation: JobValidation }) => {
    qc.setQueryData(jobKeys.detail(result.job.id), result.job);
    qc.setQueryData(jobKeys.validation(result.job.id), result.validation);
    void qc.invalidateQueries({ queryKey: ['jobs', 'list'] });
    void qc.invalidateQueries({ queryKey: ['jobs', 'counts'] });
    void qc.invalidateQueries({ queryKey: jobKeys.overview(result.job.id) });
    void qc.invalidateQueries({ queryKey: jobKeys.ruleOptions(result.job.id) });
    void qc.invalidateQueries({ queryKey: jobKeys.duplicates(result.job.id) });
  };
}

export function useCreateJob() {
  const client = useApiClient();
  const store = useStoreResult();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: JobFieldsInput & { jobType: JobType; customerId?: string }; idempotencyKey: string }) =>
      client.request<JobMutationResult>('/jobs', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: store,
  });
}

export function useUpdateJob(jobId: string) {
  const client = useApiClient();
  const store = useStoreResult();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateJobInput) => client.request<JobMutationResult>(`/jobs/${jobId}`, { method: 'PATCH', body }),
    onSuccess: (result) => {
      store(result);
      void qc.invalidateQueries({ queryKey: jobKeys.equipment(jobId) });
    },
  });
}

/** PUT /jobs/:jobId/customer; `jobId` in the variables overrides the hook's (a job created a moment ago). */
export function usePutJobCustomer(jobId: string) {
  const client = useApiClient();
  const store = useStoreResult();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId: target, ...body }: { jobId?: string; expectedVersion: number; customerId?: string; customer?: Partial<CustomerFields>; reason?: string }) =>
      client.request<JobCustomerResult>(`/jobs/${target ?? jobId}/customer`, { method: 'PUT', body }),
    onSuccess: (result) => {
      store(result);
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
}

export function usePutJobSite(jobId: string) {
  const client = useApiClient();
  const store = useStoreResult();
  return useMutation({
    mutationFn: (body: PutSiteInput) => client.request<JobSiteResult>(`/jobs/${jobId}/site`, { method: 'PUT', body }),
    onSuccess: store,
  });
}

export function useConfirmPin(jobId: string, siteId: string | undefined) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { latitude: number; longitude: number; source: 'geocoded' | 'manual' | 'device'; expectedPinVersion: number; reason?: string }) =>
      client.request<PinConfirmed>(`/sites/${siteId}/pin`, { method: 'POST', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: jobKeys.detail(jobId) });
      void qc.invalidateQueries({ queryKey: jobKeys.validation(jobId) });
      if (siteId) void qc.invalidateQueries({ queryKey: jobKeys.pinHistory(siteId) });
    },
  });
}

function useEquipmentResult(jobId: string) {
  const qc = useQueryClient();
  return (result: EquipmentMutationResult) => {
    qc.setQueryData(jobKeys.validation(jobId), result.validation);
    void qc.invalidateQueries({ queryKey: jobKeys.detail(jobId) });
    void qc.invalidateQueries({ queryKey: jobKeys.equipment(jobId) });
    void qc.invalidateQueries({ queryKey: jobKeys.ruleOptions(jobId) });
    void qc.invalidateQueries({ queryKey: jobKeys.overview(jobId) });
    void qc.invalidateQueries({ queryKey: ['jobs', 'list'] });
  };
}

export function useAddEquipment(jobId: string) {
  const client = useApiClient();
  const done = useEquipmentResult(jobId);
  return useMutation({
    mutationFn: (body: { productId: string; quantity: number; expectedVersion: number; reason?: string }) =>
      client.request<EquipmentMutationResult>(`/jobs/${jobId}/equipment`, { method: 'POST', body }),
    onSuccess: done,
  });
}

export function useUpdateEquipment(jobId: string) {
  const client = useApiClient();
  const done = useEquipmentResult(jobId);
  return useMutation({
    mutationFn: ({ lineId, ...body }: { lineId: string; expectedVersion: number; quantity?: number; refreshSnapshot?: boolean; reason?: string }) =>
      client.request<EquipmentMutationResult>(`/jobs/${jobId}/equipment/${lineId}`, { method: 'PATCH', body }),
    onSuccess: done,
  });
}

export function useRemoveEquipment(jobId: string) {
  const client = useApiClient();
  const done = useEquipmentResult(jobId);
  return useMutation({
    mutationFn: ({ lineId, expectedVersion, reason }: { lineId: string; expectedVersion: number; reason?: string }) =>
      client.request<EquipmentMutationResult>(`/jobs/${jobId}/equipment/${lineId}`, { method: 'DELETE', query: { expectedVersion, reason } }),
    onSuccess: done,
  });
}

export function useCancelJob(jobId: string) {
  const client = useApiClient();
  const store = useStoreResult();
  return useMutation({
    mutationFn: (body: { reason: 'draft_discarded' | 'customer_cancelled' | 'duplicate' | 'other'; note?: string; expectedVersion: number }) =>
      client.request<JobMutationResult>(`/jobs/${jobId}/cancel`, { method: 'POST', body }),
    onSuccess: store,
  });
}

export function useSetExternalStatus(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { expectedVersion: number; status: string | null; externalReference?: string | null; note?: string }) =>
      client.request<JobView>(`/jobs/${jobId}/external-status`, { method: 'PUT', body }),
    onSuccess: (job) => {
      qc.setQueryData(jobKeys.detail(jobId), job);
      void qc.invalidateQueries({ queryKey: jobKeys.overview(jobId) });
      void qc.invalidateQueries({ queryKey: ['jobs', 'list'] });
    },
  });
}

// ---------------------------------------------------------------- lookups
export function useAddressLookup() {
  const client = useApiClient();
  return {
    suggest: (q: string, sessionToken: string) => client.request<AddressSuggestionList>('/geo/address-suggestions', { query: { q, sessionToken } }),
    details: (placeId: string, sessionToken: string) => client.request<AddressDetails>(`/geo/address-details/${encodeURIComponent(placeId)}`, { query: { sessionToken } }),
  };
}

export function useCatalogueSearch() {
  const client = useApiClient();
  return (q: string, category?: string) =>
    client.request<CompanyProductPage>('/catalogue/products', { query: { q, category, pageSize: 20 } });
}

export { newIdempotencyKey };
