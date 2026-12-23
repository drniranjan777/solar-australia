import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport, newIdempotencyKey, type ApiClient } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { compressImage } from '@solara/ui';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/catalogue/dto/*.response.ts field for field.

export type EquipmentCategory = 'panel' | 'inverter' | 'battery';
export type ProductStatus = 'draft' | 'active' | 'retired';
export type VerificationStatus = 'verified' | 'pending_verification' | 'unverified';
export type DisplayStatus = 'retired' | 'draft' | 'expired' | 'unverified' | 'pending_verification' | 'expiring' | 'active';
export type ProductSource = 'product_register' | 'manufacturer_datasheet' | 'csv_import' | 'manual' | 'demo_only';
export type SerialUnit = 'panel' | 'inverter' | 'module' | 'system';
export type ExpiryFilter = 'any' | 'expired' | 'within_30' | 'within_90' | 'custom';

export type PersonRef = Schemas['PersonRef'];

export interface ProductListItem {
  id: string;
  category: EquipmentCategory;
  manufacturer: string;
  brand: string;
  series: string | null;
  model: string;
  variant: string;
  listingId: string | null;
  panelW: string | null;
  nominalAcKw: string | null;
  nominalKwh: string | null;
  usableKwh: string | null;
  approvedOn: string | null;
  expiresOn: string | null;
  status: ProductStatus;
  verificationStatus: VerificationStatus;
  displayStatus: DisplayStatus;
  revisionNo: number;
  updatedAt: string;
}

export type ProductCategoryCounts = Schemas['ProductCategoryCounts'];

export interface ProductPage {
  items: ProductListItem[];
  page: number;
  pageSize: number;
  total: number;
  counts: ProductCategoryCounts;
  openModelRequests: number;
}

export type ManufacturerList = Schemas['ManufacturerList'];

export interface ProductRevision {
  id: string;
  revisionNo: number;
  status: 'draft' | 'active' | 'superseded' | 'retired';
  category: EquipmentCategory;
  manufacturer: string;
  brand: string;
  series: string | null;
  model: string;
  variant: string;
  listingId: string | null;
  source: ProductSource | null;
  approvedOn: string | null;
  expiresOn: string | null;
  verifiedOn: string | null;
  verificationStatus: VerificationStatus;
  panelW: string | null;
  nominalAcKw: string | null;
  mpptCount: number | null;
  permittedDcLoadingPct: string | null;
  nominalKwh: string | null;
  usableKwh: string | null;
  moduleCount: number | null;
  supportedConfiguration: string | null;
  serialUnit: SerialUnit | null;
  serialPattern: string | null;
  serialExample: string | null;
  hasImage: boolean;
  changeNote: string | null;
  changedFields: string[];
  createdBy: PersonRef | null;
  createdAt: string;
  importId: string | null;
  importReference: string | null;
}

export interface ProductVerificationEntry {
  outcome: VerificationStatus;
  verifiedOn: string;
  sourceReference: string;
  note: string | null;
  revisionNo: number;
  recordedBy: PersonRef | null;
  createdAt: string;
}

export interface ProductDetail {
  id: string;
  category: EquipmentCategory;
  manufacturer: string;
  model: string;
  status: ProductStatus;
  verificationStatus: VerificationStatus;
  displayStatus: DisplayStatus;
  lastVerifiedOn: string | null;
  retiredAt: string | null;
  retiredReason: string | null;
  retiredBy: PersonRef | null;
  usedOnJobs: number;
  currentRevision: ProductRevision;
  lastVerification: ProductVerificationEntry | null;
  verificationBlockedReason: string | null;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRevisionList {
  items: ProductRevision[];
}

export type SignedLink = Schemas['SignedLink'];

/** S09 form body (backend ProductFieldsDto). */
export interface ProductFieldsInput {
  category: EquipmentCategory;
  manufacturer: string;
  brand: string;
  series?: string | null;
  model: string;
  variant?: string | null;
  listingId?: string | null;
  panelW?: number | null;
  nominalAcKw?: number | null;
  mpptCount?: number | null;
  permittedDcLoadingPct?: number | null;
  nominalKwh?: number | null;
  usableKwh?: number | null;
  moduleCount?: number | null;
  supportedConfiguration?: string | null;
  serialUnit?: SerialUnit | null;
  serialPattern?: string | null;
  serialExample?: string | null;
  approvedOn?: string | null;
  expiresOn?: string | null;
  source: ProductSource;
  publication: 'draft' | 'active';
  changeNote?: string | null;
}

// ---------------------------------------------------------------------------------------------- model requests

export type ModelRequestStatus = 'open' | 'in_review' | 'added' | 'rejected';

export interface ModelRequestItem {
  id: string;
  reference: string;
  kind: 'missing' | 'correction';
  category: EquipmentCategory;
  manufacturer: string | null;
  brand: string;
  model: string;
  variant: string | null;
  listingId: string | null;
  notes: string | null;
  jobId: string | null;
  jobNumber: string | null;
  targetProductId: string | null;
  status: ModelRequestStatus;
  resolutionNote: string | null;
  productId: string | null;
  requestedBy: PersonRef | null;
  company: { id: string; code: string; tradingName: string } | null;
  createdAt: string;
  resolvedAt: string | null;
  rowVersion: number;
}

export interface ModelRequestPage {
  items: ModelRequestItem[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<ModelRequestStatus, number>;
}

// ---------------------------------------------------------------------------------------------- imports

export type ImportStatus = 'uploaded' | 'validating' | 'mapping_required' | 'blocked' | 'validated' | 'committed' | 'cancelled' | 'superseded' | 'failed';

export type ImportCounts = Schemas['ImportCounts'];

export interface ImportMappingRow {
  header: string;
  sample: string | null;
  field: string | null;
  recognised: boolean;
}

export interface ImportRef {
  id: string;
  reference: string;
  committedAt: string | null;
}

export interface ImportDetail {
  id: string;
  reference: string;
  fileName: string;
  fileSizeBytes: number | null;
  sourceHash: string;
  status: ImportStatus;
  totalRows: number;
  productTypeCount: number;
  counts: ImportCounts;
  columnsMatched: boolean;
  mapping: ImportMappingRow[];
  unrecognisedColumns: string[];
  failureReason: string | null;
  validatedAt: string | null;
  stale: boolean;
  duplicateOf: ImportRef | null;
  supersedes: ImportRef | null;
  supersededBy: ImportRef | null;
  licence: { required: boolean; active: boolean; sourceName: string | null; expiresOn: string | null };
  uploadedBy: PersonRef | null;
  createdAt: string;
  committedBy: PersonRef | null;
  committedAt: string | null;
  cancelledAt: string | null;
  rowVersion: number;
}

export interface ImportIssueItem {
  rowNo: number;
  model: string;
  column: string | null;
  code: string;
  problem: string;
  correction: string;
  originalValue: string | null;
  severity: 'error' | 'warning';
}

export interface ImportIssuePage {
  items: ImportIssueItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ImportChangeItem {
  id: string;
  changeKind: 'new_product' | 'field_changed';
  productLabel: string;
  productId: string | null;
  columnName: string;
  columnLabel: string;
  previousValue: string | null;
  newValue: string | null;
}

export interface ImportChangePage {
  items: ImportChangeItem[];
  page: number;
  pageSize: number;
  total: number;
}

export type ImportCommitResult = Schemas['ImportCommitResult'];

/** Catalogue columns a file column can map to (backend CATALOGUE_IMPORT_COLUMNS). */
export const IMPORT_COLUMNS = [
  'category',
  'manufacturer',
  'brand',
  'series',
  'model',
  'variant',
  'listing_id',
  'panel_w',
  'nominal_ac_kw',
  'mppt_count',
  'nominal_kwh',
  'usable_kwh',
  'serial_unit',
  'approved_on',
  'expires_on',
  'source',
  'verified_on',
  'status',
  'version',
  'module_count',
  'supported_configuration',
  'permitted_dc_loading_pct',
  'serial_pattern',
] as const;

// ---------------------------------------------------------------------------------------------- queries

export interface ProductFilters {
  category?: EquipmentCategory;
  q?: string;
  manufacturer?: string[];
  listingStatus?: DisplayStatus[];
  expiry?: ExpiryFilter;
  expiryFrom?: string;
  expiryTo?: string;
  sort?: string;
  page: number;
  pageSize: number;
}

export const catalogueKeys = {
  all: ['catalogue'] as const,
  products: (filters: ProductFilters) => ['catalogue', 'products', filters] as const,
  manufacturers: ['catalogue', 'manufacturers'] as const,
  product: (id: string) => ['catalogue', 'product', id] as const,
  revisions: (id: string) => ['catalogue', 'product', id, 'revisions'] as const,
  image: (id: string, revisionId: string) => ['catalogue', 'product', id, 'image', revisionId] as const,
  requests: (status: string) => ['catalogue', 'model-requests', status] as const,
  request: (id: string) => ['catalogue', 'model-request', id] as const,
  import: (id: string) => ['catalogue', 'import', id] as const,
  issues: (id: string, page: number) => ['catalogue', 'import', id, 'issues', page] as const,
  changes: (id: string, page: number) => ['catalogue', 'import', id, 'changes', page] as const,
};

/** Query string of the S08 filters (arrays repeat the parameter). */
export function productQuery(filters: Omit<ProductFilters, 'page' | 'pageSize'> & { page?: number; pageSize?: number }) {
  return {
    category: filters.category,
    q: filters.q || undefined,
    manufacturer: filters.manufacturer?.length ? filters.manufacturer : undefined,
    listingStatus: filters.listingStatus?.length ? filters.listingStatus : undefined,
    expiry: filters.expiry && filters.expiry !== 'any' ? filters.expiry : undefined,
    expiryFrom: filters.expiry === 'custom' ? filters.expiryFrom : undefined,
    expiryTo: filters.expiry === 'custom' ? filters.expiryTo : undefined,
    sort: filters.sort || undefined,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export function useProducts(filters: ProductFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.products(filters),
    queryFn: () => client.request<ProductPage>('/platform/catalogue/products', { query: productQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useManufacturers() {
  const client = useApiClient();
  return useQuery({ queryKey: catalogueKeys.manufacturers, queryFn: () => client.request<ManufacturerList>('/platform/catalogue/manufacturers'), staleTime: 60_000 });
}

export function useProduct(productId: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.product(productId ?? ''),
    queryFn: () => client.request<ProductDetail>(`/platform/catalogue/products/${encodeURIComponent(productId!)}`),
    enabled: !!productId,
  });
}

export function useRevisions(productId: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.revisions(productId),
    queryFn: () => client.request<ProductRevisionList>(`/platform/catalogue/products/${encodeURIComponent(productId)}/revisions`),
    enabled,
  });
}

/** Signed image link of a revision; refreshed before it expires. */
export function useProductImage(productId: string | undefined, revision: ProductRevision | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.image(productId ?? '', revision?.id ?? ''),
    queryFn: () => client.request<SignedLink>(`/platform/catalogue/products/${encodeURIComponent(productId!)}/image`, { query: { revisionId: revision!.id } }),
    enabled: !!productId && !!revision?.hasImage,
    staleTime: 4 * 60_000,
  });
}

export function useModelRequests(status: 'pending' | ModelRequestStatus | 'all', enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.requests(status),
    queryFn: () => client.request<ModelRequestPage>('/platform/catalogue/model-requests', { query: { status: status === 'all' ? undefined : status, pageSize: 100 } }),
    enabled,
  });
}

export function useModelRequest(id: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.request(id ?? ''),
    queryFn: () => client.request<ModelRequestItem>(`/platform/catalogue/model-requests/${encodeURIComponent(id!)}`),
    enabled: !!id,
  });
}

export function useImport(importId: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.import(importId ?? ''),
    queryFn: () => client.request<ImportDetail>(`/platform/catalogue/imports/${encodeURIComponent(importId!)}`),
    enabled: !!importId,
    // A batch is validated within the upload request; poll only if one is ever reported as in progress.
    refetchInterval: (query) => (query.state.data?.status === 'validating' || query.state.data?.status === 'uploaded' ? 2000 : false),
  });
}

export function useImportIssues(importId: string | undefined, page: number, pageSize = 25) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.issues(importId ?? '', page),
    queryFn: () => client.request<ImportIssuePage>(`/platform/catalogue/imports/${encodeURIComponent(importId!)}/issues`, { query: { page, pageSize } }),
    enabled: !!importId,
    placeholderData: keepPreviousData,
  });
}

export function useImportChanges(importId: string | undefined, page: number, pageSize = 20) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.changes(importId ?? '', page),
    queryFn: () => client.request<ImportChangePage>(`/platform/catalogue/imports/${encodeURIComponent(importId!)}/changes`, { query: { page, pageSize } }),
    enabled: !!importId,
    placeholderData: keepPreviousData,
  });
}

// ---------------------------------------------------------------------------------------------- mutations

export function exportProducts(client: ApiClient, filters: Omit<ProductFilters, 'page' | 'pageSize'>) {
  return downloadExport(client, '/platform/catalogue/products/export', productQuery(filters), 'equipment-catalogue.csv');
}

export function downloadTemplate(client: ApiClient) {
  return downloadExport(client, '/platform/catalogue/imports/template', undefined, 'equipment-template.csv');
}

export function exportImportErrors(client: ApiClient, importId: string, reference: string) {
  return downloadExport(client, `/platform/catalogue/imports/${encodeURIComponent(importId)}/errors/export`, undefined, `${reference}-errors.csv`);
}

export function useProductActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: catalogueKeys.all });
  const base = (id: string) => `/platform/catalogue/products/${encodeURIComponent(id)}`;

  const create = useMutation({
    mutationFn: (body: ProductFieldsInput & { modelRequestId?: string }) => client.request<ProductDetail>('/platform/catalogue/products', { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const revise = useMutation({
    mutationFn: ({ productId, ...body }: ProductFieldsInput & { productId: string; rowVersion: number }) =>
      client.request<ProductDetail>(`${base(productId)}/revisions`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const retire = useMutation({
    mutationFn: ({ productId, reason, rowVersion }: { productId: string; reason: string; rowVersion: number }) =>
      stepUp(() => client.request<ProductDetail>(`${base(productId)}/retire`, { method: 'POST', body: { reason, rowVersion } })),
    onSuccess: invalidate,
  });
  const verify = useMutation({
    mutationFn: ({ productId, ...body }: { productId: string; outcome: 'verified' | 'pending_verification'; verifiedOn: string; sourceReference: string; note?: string; rowVersion: number }) =>
      client.request<ProductDetail>(`${base(productId)}/verify`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const replaceImage = useMutation({
    mutationFn: async ({ productId, file: picked, rowVersion }: { productId: string; file: File; rowVersion: number }) => {
      const file = await compressImage(picked);
      const form = new FormData();
      form.append('rowVersion', String(rowVersion));
      form.append('file', file, file.name);
      return client.request<ProductDetail>(`${base(productId)}/image`, { method: 'POST', body: form });
    },
    onSuccess: invalidate,
  });
  return { create, revise, retire, verify, replaceImage };
}

export function useModelRequestActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: catalogueKeys.all });
  const base = (id: string) => `/platform/catalogue/model-requests/${encodeURIComponent(id)}`;
  const decline = useMutation({
    mutationFn: ({ id, reason, rowVersion }: { id: string; reason: string; rowVersion: number }) =>
      client.request<ModelRequestItem>(`${base(id)}/decline`, { method: 'POST', body: { reason, rowVersion } }),
    onSuccess: invalidate,
  });
  const startReview = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<ModelRequestItem>(`${base(id)}/start-review`, { method: 'POST', body: { rowVersion } }),
    onSuccess: invalidate,
  });
  const resolve = useMutation({
    mutationFn: ({ id, productId, rowVersion, note }: { id: string; productId: string; rowVersion: number; note?: string }) =>
      client.request<ModelRequestItem>(`${base(id)}/resolve`, { method: 'POST', body: { productId, rowVersion, note } }),
    onSuccess: invalidate,
  });
  return { decline, startReview, resolve };
}

export function useImportActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: catalogueKeys.all });
  const base = (id: string) => `/platform/catalogue/imports/${encodeURIComponent(id)}`;

  const upload = useMutation({
    mutationFn: ({ file, supersedesImportId }: { file: File; supersedesImportId?: string }) => {
      const form = new FormData();
      if (supersedesImportId) form.append('supersedesImportId', supersedesImportId);
      form.append('file', file, file.name);
      return client.request<ImportDetail>('/platform/catalogue/imports', { method: 'POST', body: form });
    },
    onSuccess: invalidate,
  });
  const applyMapping = useMutation({
    mutationFn: ({ id, columns, rowVersion }: { id: string; columns: Record<string, string>; rowVersion: number }) =>
      client.request<ImportDetail>(`${base(id)}/mapping`, { method: 'PUT', body: { columns, rowVersion } }),
    onSuccess: invalidate,
  });
  const revalidate = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<ImportDetail>(`${base(id)}/revalidate`, { method: 'POST', body: { rowVersion } }),
    onSuccess: invalidate,
  });
  const cancel = useMutation({
    mutationFn: ({ id }: { id: string }) => client.request<ImportDetail>(base(id), { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const commit = useMutation({
    mutationFn: ({ id, rowVersion, idempotencyKey }: { id: string; rowVersion: number; idempotencyKey: string }) =>
      stepUp(() => client.request<ImportCommitResult>(`${base(id)}/commit`, { method: 'POST', body: { rowVersion }, headers: { 'Idempotency-Key': idempotencyKey } })),
    onSuccess: invalidate,
  });
  return { upload, applyMapping, revalidate, cancel, commit };
}

export { newIdempotencyKey };
