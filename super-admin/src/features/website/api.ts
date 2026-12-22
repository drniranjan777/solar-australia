import type { Schemas } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export type WebsiteEnquiry = Schemas['WebsiteEnquiryResponse'];
export type CompanySignup = Schemas['CompanySignupResponse'];

export interface EnquiryFilters {
  status?: string | undefined;
  kind?: string | undefined;
  q?: string | undefined;
  page: number;
  pageSize: number;
}
export type SignupFilters = Pick<EnquiryFilters, 'q' | 'page' | 'pageSize'>;

const BASE = '/platform/website';
const KEY = ['website'] as const;

const clean = (filters: object): Record<string, string | number> =>
  Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== '')) as Record<string, string | number>;

export function useEnquiries(filters: EnquiryFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...KEY, 'enquiries', filters],
    queryFn: () => client.request<Schemas['WebsiteEnquiryPage']>(`${BASE}/enquiries`, { query: clean(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useSignups(filters: SignupFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...KEY, 'signups', filters],
    queryFn: () => client.request<Schemas['CompanySignupPage']>(`${BASE}/signups`, { query: clean(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useUpdateEnquiry() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: Schemas['UpdateEnquiryDto'] & { id: string }) => client.request<WebsiteEnquiry>(`${BASE}/enquiries/${id}`, { method: 'PATCH', body }),
    // Also after a version conflict, so the list shows what someone else saved.
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
