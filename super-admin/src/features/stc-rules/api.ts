import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/stc-rules/dto/stc-rules.response.ts field for field.

export type Technology = 'pv' | 'battery';
export type RuleVersionStatus = 'draft' | 'in_review' | 'scheduled' | 'published' | 'superseded' | 'retired';
export type MethodCode = 'pv_postcode_zone_deeming' | 'battery_capacity_band_taper';
export type RoundingMode = 'floor' | 'half_up' | 'half_even' | 'ceil';
export type RevisionReason = 'date_change' | 'factor_change' | 'boundary_change' | 'correction' | 'new_region' | 'other';
export type FixtureStatus = 'not_run' | 'matched' | 'mismatch' | 'error';
export type TestRunStatus = 'passed' | 'failed' | 'error';
export type BoundaryStatus = 'matched' | 'review' | 'mismatch' | 'not_run';

export type PersonRef = Schemas['PersonRef'];

export type VersionRef = Schemas['VersionRef'];

export type ReferenceSourceRef = Schemas['ReferenceSourceRef'];

export type StcRuleVersionSummary = Schemas['StcRuleVersionSummary'];

export type StcRuleVersionPage = Schemas['StcRuleVersionPage'];

export type ValidationIssueItem = Schemas['ValidationIssueItem'];

export type LockReasonItem = Schemas['LockReasonItem'];

export interface BoundaryTestItem {
  table: string;
  index: number;
  status: BoundaryStatus;
  fixtureIds: string[];
}

export type FixturesSummary = Schemas['FixturesSummary'];

export type TestRunResultItem = Schemas['TestRunResultItem'];

export type StcTestRunItem = Schemas['StcTestRunItem'];

export type StcTestRunPage = Schemas['StcTestRunPage'];

export type ApprovalItem = Schemas['ApprovalItem'];

export type VersionActions = Schemas['VersionActions'];

export interface StcRuleVersionDetail extends StcRuleVersionSummary {
  ruleSetName: string;
  parameters: Record<string, unknown>;
  parametersHash: string | null;
  validInputs: Record<string, unknown>;
  roundingMode: RoundingMode;
  roundingConfirmed: boolean;
  roundingConfirmedBy: PersonRef | null;
  roundingConfirmedAt: string | null;
  revisionNote: string | null;
  referenceSource: ReferenceSourceRef | null;
  sourceReference: string;
  sourceUrl: string | null;
  changeNote: string | null;
  basedOnVersion: VersionRef | null;
  closedByVersion: VersionRef | null;
  createdBy: PersonRef | null;
  submissionNo: number;
  submittedBy: PersonRef | null;
  submittedAt: string | null;
  requiredApprovals: number;
  approvalsRecorded: number;
  verifiedBy: PersonRef | null;
  verifiedAt: string | null;
  publishedBy: PersonRef | null;
  supersededAt: string | null;
  retiredBy: PersonRef | null;
  retiredAt: string | null;
  retiredReason: string | null;
  rowVersion: number;
  validationIssues: ValidationIssueItem[];
  lockReasons: LockReasonItem[];
  boundaryTests: BoundaryTestItem[];
  fixturesSummary: FixturesSummary;
  latestTestRun: StcTestRunItem | null;
  approvals: ApprovalItem[];
  actions: VersionActions;
}

export type StcFixtureItem = Schemas['StcFixtureItem'];

export type StcFixtureList = Schemas['StcFixtureList'];

export type StcReferenceSourceItem = Schemas['StcReferenceSourceItem'];

export type StcReferenceSourceList = Schemas['StcReferenceSourceList'];

export type OptionItem = Schemas['OptionItem'];

export interface MethodColumn {
  key: string;
  label: string;
  kind: string;
  decimals?: number;
  optional?: boolean;
}

export interface MethodTable {
  key: string;
  label: string;
  columns: MethodColumn[];
  requiresFixturePerRow: boolean;
}

export interface MethodValidInput {
  key: string;
  label: string;
  kind: string;
  required: boolean;
}

export interface MethodItem {
  code: MethodCode;
  technology: Technology;
  label: string;
  description: string;
  tables: MethodTable[];
  validInputs: MethodValidInput[];
  fixtureInputs: string[];
}

export interface StcRuleControls {
  requiredReviewers: number;
  missingRuleBehaviour: 'block_estimate';
  engineVersion: string;
  illustrativeAllowed: boolean;
  environment: string;
  methods: MethodItem[];
  roundingModes: OptionItem[];
  revisionReasons: OptionItem[];
  regions: OptionItem[];
}

// ---------------------------------------------------------------- request bodies (mirror stc-rules.dto.ts)

export interface CreateRuleVersionBody {
  technology: Technology;
  basedOnVersionId?: string;
  revisionReason: RevisionReason;
  revisionNote?: string;
  name?: string;
}

export interface UpdateRuleVersionBody {
  rowVersion: number;
  name?: string;
  regions?: string[];
  effectiveFrom?: string;
  effectiveTo?: string | null;
  referenceSourceId?: string | null;
  sourceReference?: string;
  sourceUrl?: string | null;
  roundingMode?: RoundingMode;
  roundingConfirmed?: boolean;
  revisionReason?: RevisionReason;
  revisionNote?: string | null;
  changeNote?: string | null;
  isIllustrative?: boolean;
  parameters?: Record<string, unknown>;
  validInputs?: Record<string, unknown>;
}

export interface CreateFixtureBody {
  name: string;
  inputs: {
    installationDate: string;
    postcode?: string;
    capacityKw?: string;
    usableKwh?: string;
    configuration?: string;
    deemingYears?: number;
    systemClass?: string;
  };
  expectedStcs: number;
  referenceSourceId?: string;
  referenceCapturedOn?: string;
  source?: string;
}

export interface ReferenceSourceBody {
  name: string;
  url?: string | null;
  notes?: string | null;
}

// ---------------------------------------------------------------- queries

const BASE = '/platform/stc-rules';

export const stcRulesKeys = {
  all: ['stc-rules'] as const,
  versions: () => ['stc-rules', 'versions'] as const,
  detail: (id: string) => ['stc-rules', 'version', id] as const,
  fixtures: (id: string) => ['stc-rules', 'version', id, 'fixtures'] as const,
  runs: (id: string) => ['stc-rules', 'version', id, 'test-runs'] as const,
  sources: () => ['stc-rules', 'reference-sources'] as const,
  controls: () => ['stc-rules', 'controls'] as const,
};

/** Rule library: every version (both technologies), newest first. */
export function useRuleVersions() {
  const client = useApiClient();
  return useQuery({
    queryKey: stcRulesKeys.versions(),
    queryFn: () => client.request<StcRuleVersionPage>(`${BASE}/versions`, { query: { pageSize: 100, sort: 'versionNo:desc' } }),
  });
}

export function useRuleVersion(id: string | null | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: stcRulesKeys.detail(id ?? ''),
    queryFn: () => client.request<StcRuleVersionDetail>(`${BASE}/versions/${encodeURIComponent(id!)}`),
    enabled: Boolean(id),
  });
}

export function useRuleControls() {
  const client = useApiClient();
  return useQuery({ queryKey: stcRulesKeys.controls(), queryFn: () => client.request<StcRuleControls>(`${BASE}/controls`), staleTime: 60_000 });
}

export function useReferenceSources() {
  const client = useApiClient();
  return useQuery({ queryKey: stcRulesKeys.sources(), queryFn: () => client.request<StcReferenceSourceList>(`${BASE}/reference-sources`) });
}

export function useFixtures(id: string, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: stcRulesKeys.fixtures(id),
    queryFn: () => client.request<StcFixtureList>(`${BASE}/versions/${encodeURIComponent(id)}/fixtures`),
    enabled,
  });
}

export function useTestRuns(id: string, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: stcRulesKeys.runs(id),
    queryFn: () => client.request<StcTestRunPage>(`${BASE}/versions/${encodeURIComponent(id)}/test-runs`, { query: { pageSize: 10 } }),
    enabled,
  });
}

// ---------------------------------------------------------------- mutations

/**
 * Every S07 write. Approval and retirement run through useStepUp(): the API asks for a recent
 * step-up ("Confirm it's you") and the runner retries once confirmed.
 */
export function useRuleActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: stcRulesKeys.all });
  const version = (id: string) => `${BASE}/versions/${encodeURIComponent(id)}`;

  const create = useMutation({
    mutationFn: (body: CreateRuleVersionBody) =>
      client.request<StcRuleVersionDetail>(`${BASE}/versions`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const save = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateRuleVersionBody }) => client.request<StcRuleVersionDetail>(version(id), { method: 'PATCH', body }),
    onSuccess: (detail) => {
      queryClient.setQueryData(stcRulesKeys.detail(detail.id), detail);
      return invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => client.request<void>(version(id), { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const submit = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) =>
      client.request<StcRuleVersionDetail>(`${version(id)}/submit`, { method: 'POST', body: { rowVersion }, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const decide = useMutation({
    mutationFn: ({ id, decision, comment }: { id: string; decision: 'approve' | 'return'; comment?: string }) => {
      const idempotencyKey = newIdempotencyKey();
      const send = () =>
        client.request<StcRuleVersionDetail>(`${version(id)}/approvals`, {
          method: 'POST',
          body: comment ? { decision, comment } : { decision },
          headers: { 'Idempotency-Key': idempotencyKey },
        });
      return decision === 'approve' ? stepUp(send) : send();
    },
    onSuccess: invalidate,
  });
  const retire = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => {
      const idempotencyKey = newIdempotencyKey();
      return stepUp(() =>
        client.request<StcRuleVersionDetail>(`${version(id)}/retire`, { method: 'POST', body: { reason }, headers: { 'Idempotency-Key': idempotencyKey } }),
      );
    },
    onSuccess: invalidate,
  });
  const addFixture = useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateFixtureBody }) =>
      client.request<StcFixtureItem>(`${version(id)}/fixtures`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const removeFixture = useMutation({
    mutationFn: ({ id, fixtureId }: { id: string; fixtureId: string }) =>
      client.request<void>(`${version(id)}/fixtures/${encodeURIComponent(fixtureId)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const runTests = useMutation({
    mutationFn: (id: string) => client.request<StcTestRunItem>(`${version(id)}/test-runs`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const createSource = useMutation({
    mutationFn: (body: ReferenceSourceBody) =>
      client.request<StcReferenceSourceItem>(`${BASE}/reference-sources`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const updateSource = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<ReferenceSourceBody> & { rowVersion: number; active?: boolean } }) =>
      client.request<StcReferenceSourceItem>(`${BASE}/reference-sources/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });

  return { create, save, remove, submit, decide, retire, addFixture, removeFixture, runTests, createSource, updateSource };
}
