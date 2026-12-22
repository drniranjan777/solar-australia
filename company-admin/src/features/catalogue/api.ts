import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey, type Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Types mirror backend/src/modules/catalogue/dto/company-catalogue.response.ts, model-request.response.ts and
// product.response.ts (ManufacturerList) field for field.

export type EquipmentCategory = 'panel' | 'inverter' | 'battery';
export type CompanyListingStatus = 'active' | 'expiring' | 'pending_verification' | 'expired' | 'retired';

export type ProductSelectability = Schemas['ProductSelectability'];

export type CompanyProductItem = Schemas['CompanyProductItem'];

export type CompanyProductPage = Schemas['CompanyProductPage'];

export type CompanyProductDetail = Schemas['CompanyProductDetail'];

export interface CompanyCatalogueCounts {
  all: number;
  panel: number;
  inverter: number;
  battery: number;
  requests: number;
  selectionEnabled: boolean;
}

export interface ManufacturerOption {
  name: string;
  productCount: number;
}

export type ModelRequestItem = Schemas['ModelRequestItem'];

export type ModelRequestPage = Schemas['ModelRequestPage'];

export interface CreateModelRequestBody {
  kind: 'missing' | 'correction';
  category: EquipmentCategory;
  brand: string;
  model: string;
  variant?: string | null;
  listingId?: string | null;
  notes?: string | null;
  jobId?: string | null;
  productId?: string | null;
}

export interface JobOption {
  id: string;
  jobNumber: string;
  name: string | null;
}

export interface ProductFilters {
  category?: EquipmentCategory;
  q?: string;
  manufacturer?: string;
  listingStatus?: string;
  expiry?: string;
  validOn?: string;
  page: number;
  pageSize: number;
}

export const catalogueKeys = {
  all: ['catalogue'] as const,
  products: (f: ProductFilters) => ['catalogue', 'products', f] as const,
  counts: (f: Omit<ProductFilters, 'page' | 'pageSize' | 'category'>) => ['catalogue', 'counts', f] as const,
  manufacturers: ['catalogue', 'manufacturers'] as const,
  product: (id: string, validOn?: string) => ['catalogue', 'product', id, validOn ?? ''] as const,
  requests: (page: number) => ['catalogue', 'model-requests', page] as const,
  jobs: ['catalogue', 'job-options'] as const,
};

/** listingStatus "all" sends every status; empty keeps the API default (active, expiring, pending verification). */
export function productQuery(f: Partial<ProductFilters>): Query {
  const q: Record<string, string | number | string[]> = {};
  if (f.category) q.category = f.category;
  if (f.q && f.q.trim().length >= 2) q.q = f.q.trim();
  if (f.manufacturer) q.manufacturer = [f.manufacturer];
  if (f.listingStatus === 'all') q.listingStatus = ['active', 'expiring', 'pending_verification', 'expired', 'retired'];
  else if (f.listingStatus) q.listingStatus = [f.listingStatus];
  if (f.expiry && f.expiry !== 'any') q.expiry = f.expiry;
  if (f.validOn) q.validOn = f.validOn;
  if (f.page) q.page = f.page;
  if (f.pageSize) q.pageSize = f.pageSize;
  return q as Query;
}

export function useProducts(filters: ProductFilters, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.products(filters),
    queryFn: () => client.request<CompanyProductPage>('/catalogue/products', { query: productQuery(filters) }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCatalogueCounts(filters: Omit<ProductFilters, 'page' | 'pageSize' | 'category'>) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.counts(filters),
    queryFn: () => client.request<CompanyCatalogueCounts>('/catalogue/counts', { query: productQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useManufacturers() {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.manufacturers,
    queryFn: async () => (await client.request<{ items: ManufacturerOption[] }>('/catalogue/manufacturers')).items,
    staleTime: 5 * 60_000,
  });
}

export function useProduct(id: string, validOn?: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.product(id, validOn),
    queryFn: () => client.request<CompanyProductDetail>(`/catalogue/products/${encodeURIComponent(id)}`, { query: validOn ? { validOn } : undefined }),
    enabled: !!id,
  });
}

export function useModelRequests(page: number, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.requests(page),
    queryFn: () => client.request<ModelRequestPage>('/catalogue/model-requests', { query: { page, pageSize: 20 } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Related job options: the company's drafts and open jobs (needs jobs.read). */
export function useJobOptions(enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: catalogueKeys.jobs,
    queryFn: async () => (await client.request<{ items: JobOption[] }>('/jobs', { query: { tab: 'all', page: 1, pageSize: 100, sort: 'createdAt:desc' } })).items,
    enabled,
    staleTime: 60_000,
  });
}

export function useCreateModelRequest() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, key }: { body: CreateModelRequestBody; key: string }) =>
      client.request<ModelRequestItem>('/catalogue/model-requests', { method: 'POST', body, headers: { 'Idempotency-Key': key } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: catalogueKeys.all }),
  });
}

export { newIdempotencyKey };
